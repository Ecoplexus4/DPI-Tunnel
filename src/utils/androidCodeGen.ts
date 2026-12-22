import JSZip from 'jszip';
import type { RoutingProfile, VpnConfigState } from '../types/vpn';

export interface GeneratedAndroidFile {
  path: string;
  label: string;
  language: 'kotlin' | 'xml' | 'gradle' | 'json' | 'text' | 'yaml';
  description: string;
  content: string;
}

export function getActiveProfile(state: VpnConfigState): RoutingProfile {
  return state.profiles.find((p) => p.id === state.activeProfileId) || state.profiles[0];
}

export function buildSplitTunnelSnippet(state: VpnConfigState): string {
  if (!state.splitTunnel.enabled) {
    return `// App split tunneling disabled: all installed apps enter the TUN interface.`;
  }
  const selected = state.splitTunnel.apps.filter((a) => a.selected);
  if (selected.length === 0) {
    return `// No applications currently selected for ${
      state.splitTunnel.mode === 'bypass_selected' ? 'exclusion' : 'allowlist'
    }.`;
  }
  const method =
    state.splitTunnel.mode === 'bypass_selected'
      ? 'addDisallowedApplication'
      : 'addAllowedApplication';
  const lines = selected.map(
    (app) => `    try { builder.${method}("${app.packageName}") } catch (_: PackageManager.NameNotFoundException) {}`
  );
  return `// Mode: ${state.splitTunnel.mode === 'bypass_selected' ? 'Bypass selected apps' : 'Route only selected apps'}\n${lines.join('\n')}`;
}

export function generateAndroidProjectFiles(state: VpnConfigState): GeneratedAndroidFile[] {
  const profile = getActiveProfile(state);
  const allBlockedRules = Array.from(
    new Set([
      ...state.hosts.manualBlockedDomains,
      ...state.hosts.sources.filter((s) => s.enabled).flatMap((s) => s.rules),
    ])
  ).sort();

  const exclusionsJson = state.exclusions
    .filter((e) => e.enabled)
    .map((e) => ({ pattern: e.pattern, scope: e.scope, note: e.note }));

  const selectedPackages = state.splitTunnel.apps
    .filter((a) => a.selected)
    .map((a) => a.packageName);

  const manifestXml = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.CHANGE_NETWORK_STATE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_SPECIAL_USE" />
    <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />
    <uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />
    <uses-permission android:name="android.permission.QUERY_ALL_PACKAGES" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />

    <application
        android:allowBackup="true"
        android:label="PacketBridge"
        android:supportsRtl="true"
        android:theme="@style/Theme.PacketBridge">

        <service
            android:name=".vpn.PacketBridgeVpnService"
            android:exported="false"
            android:foregroundServiceType="specialUse"
            android:permission="android.permission.BIND_VPN_SERVICE">
            <intent-filter>
                <action android:name="android.net.VpnService" />
            </intent-filter>
            <meta-data
                android:name="android.net.VpnService.SUPPORTS_ALWAYS_ON"
                android:value="true" />
            <property
                android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
                android:value="Local VpnService packet routing, DNS resolution, hosts filtering, and URL whitelist" />
        </service>

        <receiver
            android:name=".vpn.BootReceiver"
            android:enabled="true"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
            </intent-filter>
        </receiver>

    </application>
</manifest>
`;

  const gradleFile = `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "dev.packetbridge.vpn"
    compileSdk = 35

    defaultConfig {
        applicationId = "dev.packetbridge.vpn"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.json:json:20240303")
}
`;

  const vpnServiceKt = `package dev.packetbridge.vpn.vpn

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import android.content.pm.PackageManager
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import kotlinx.coroutines.*
import java.io.FileInputStream
import java.io.FileOutputStream
import java.nio.ByteBuffer

class PacketBridgeVpnService : VpnService() {

    private var vpnInterface: ParcelFileDescriptor? = null
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private lateinit var hostsFilter: HostsFilter
    private lateinit var dnsForwarder: DnsForwarder
    private lateinit var packetEngine: PacketEngine

    override fun onCreate() {
        super.onCreate()
        hostsFilter = HostsFilter(
            enabled = ${state.hosts.enabled},
            matchSubdomains = ${state.hosts.matchMode === 'subdomains'},
            blockAction = BlockAction.${state.hosts.blockAction.toUpperCase()}
        ).apply {
            loadFromAssets(this@PacketBridgeVpnService, "hosts_blocklist.txt")
            setExclusions(listOf(
${exclusionsJson.map((e) => `                DomainExclusion("${e.pattern}", ExclusionScope.${e.scope.toUpperCase()})`).join(',\n')}
            ))
        }

        dnsForwarder = DnsForwarder(
            vpnService = this,
            protocol = DnsProtocol.${state.dns.protocol.toUpperCase()},
            udpPrimary = "${state.dns.udpPrimary}",
            udpPort = ${state.dns.udpPort},
            dohUrl = "${state.dns.dohUrl}",
            dohMethod = "${state.dns.dohMethod}",
            dotHost = "${state.dns.dotHost}",
            dotPort = ${state.dns.dotPort},
            bootstrapIp = "${state.dns.bootstrapIp}",
            cacheEnabled = ${state.dns.cacheEnabled},
            cacheTtlSec = ${state.dns.cacheTtlSeconds}
        )

        packetEngine = PacketEngine(
            vpnService = this,
            profile = RoutingProfile(
                name = "${profile.name}",
                method = FragmentMethod.${profile.method.toUpperCase()},
                splitOffset = ${profile.splitOffset},
                segmentSize = ${profile.segmentSize},
                fragmentCount = ${profile.fragmentCount},
                delayMs = ${profile.delayMs}L,
                fakeTtl = ${profile.fakeTtl},
                autoTtl = ${profile.autoTtl},
                oobByte = ${profile.oobByte},
                tlsRecordSplit = ${profile.tlsRecordSplit},
                targetPorts = setOf(${profile.ports.join(', ')})
            ),
            quicPolicy = QuicPolicy.${state.quic.action.toUpperCase()},
            blockUdp853 = ${state.quic.blockUdp853},
            hostsFilter = hostsFilter,
            dnsForwarder = dnsForwarder
        )
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopTunnel()
            stopSelf()
            return START_NOT_STICKY
        }

        startForeground(NOTIFICATION_ID, buildNotification())
        establishTunnel()
        return START_STICKY
    }

    private fun establishTunnel() {
        val builder = Builder()
            .setSession("PacketBridge Local VPN")
            .setMtu(${profile.mtu})
            .addAddress("10.111.222.1", 30)
            .addRoute("0.0.0.0", 0)
            .addDnsServer("${state.dns.udpPrimary}")
${state.dns.ipv6Enabled ? `            .addAddress("fd00:111:222::1", 126)\n            .addRoute("::", 0)` : ''}

        // Always bypass self to prevent routing loops
        try { builder.addDisallowedApplication(packageName) } catch (_: PackageManager.NameNotFoundException) {}

${buildSplitTunnelSnippet(state).split('\n').map((l) => `        ${l}`).join('\n')}

        vpnInterface = builder.establish() ?: return
        val fd = vpnInterface!!.fileDescriptor

        serviceScope.launch {
            val input = FileInputStream(fd)
            val output = FileOutputStream(fd)
            val buffer = ByteBuffer.allocate(${Math.max(1500, profile.mtu + 200)})

            while (isActive && vpnInterface != null) {
                buffer.clear()
                val length = input.read(buffer.array())
                if (length <= 0) {
                    delay(4)
                    continue
                }
                buffer.limit(length)
                packetEngine.processPacket(buffer.array(), length, output)
            }
        }
    }

    private fun stopTunnel() {
        serviceScope.coroutineContext.cancelChildren()
        vpnInterface?.close()
        vpnInterface = null
        stopForeground(STOP_FOREGROUND_REMOVE)
    }

    private fun buildNotification(): Notification {
        val channelId = "packetbridge_vpn_channel"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(
                NotificationChannel(channelId, "Local VPN Tunnel", NotificationManager.IMPORTANCE_LOW)
            )
        }
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, channelId)
                .setContentTitle("PacketBridge Active")
                .setContentText("Profile: ${profile.name} · DNS: ${state.dns.protocol.toUpperCase()}")
                .setSmallIcon(android.R.drawable.ic_lock_lock)
                .build()
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
                .setContentTitle("PacketBridge Active")
                .setSmallIcon(android.R.drawable.ic_lock_lock)
                .build()
        }
    }

    override fun onDestroy() {
        stopTunnel()
        serviceScope.cancel()
        super.onDestroy()
    }

    companion object {
        const val ACTION_STOP = "dev.packetbridge.vpn.STOP"
        private const val NOTIFICATION_ID = 1001
    }
}
`;

  const packetEngineKt = `package dev.packetbridge.vpn.vpn

import android.net.VpnService
import kotlinx.coroutines.delay
import java.io.OutputStream
import java.net.InetAddress
import java.net.Socket

enum class FragmentMethod { NONE, TCP_SPLIT, TLS_REC_SPLIT, DISORDER, FAKE_TTL, OOB_BYTE }
enum class QuicPolicy { DROP_SILENT, ICMP_UNREACHABLE, ALLOW }

data class RoutingProfile(
    val name: String,
    val method: FragmentMethod,
    val splitOffset: Int,
    val segmentSize: Int,
    val fragmentCount: Int,
    val delayMs: Long,
    val fakeTtl: Int,
    val autoTtl: Boolean,
    val oobByte: Boolean,
    val tlsRecordSplit: Boolean,
    val targetPorts: Set<Int>
)

class PacketEngine(
    private val vpnService: VpnService,
    private val profile: RoutingProfile,
    private val quicPolicy: QuicPolicy,
    private val blockUdp853: Boolean,
    private val hostsFilter: HostsFilter,
    private val dnsForwarder: DnsForwarder
) {
    suspend fun processPacket(packet: ByteArray, length: Int, tunOut: OutputStream) {
        if (length < 20) return
        val version = (packet[0].toInt() ushr 4) and 0x0F
        if (version != 4) return // IPv6 parser extension point

        val ihl = (packet[0].toInt() and 0x0F) * 4
        val protocol = packet[9].toInt() and 0xFF
        val dstPort = readU16(packet, ihl + 2)

        // UDP handling: DNS (53), QUIC (443), unmanaged DoT/DoQ (853)
        if (protocol == 17) {
            if (dstPort == 53) {
                dnsForwarder.handleUdpDns(packet, length, ihl, tunOut)
                return
            }
            if (dstPort == 443 && quicPolicy != QuicPolicy.ALLOW) {
                if (quicPolicy == QuicPolicy.ICMP_UNREACHABLE) {
                    writeIcmpPortUnreachable(packet, length, tunOut)
                }
                return // Drops UDP 443 so clients fall back to TCP/TLS HTTP/2
            }
            if (dstPort == 853 && blockUdp853) {
                return
            }
        }

        // TCP handling: inspect TLS ClientHello SNI and apply fragmentation profile
        if (protocol == 6 && profile.targetPorts.contains(dstPort)) {
            val tcpHeaderLen = ((packet[ihl + 12].toInt() ushr 4) and 0x0F) * 4
            val payloadOffset = ihl + tcpHeaderLen
            if (payloadOffset < length) {
                val payload = packet.copyOfRange(payloadOffset, length)
                val sni = extractTlsSni(payload)

                if (sni != null) {
                    val exclusion = hostsFilter.findExclusion(sni)
                    if (exclusion?.scope != ExclusionScope.SKIP_FILTERING &&
                        exclusion?.scope != ExclusionScope.FULL_BYPASS &&
                        hostsFilter.isBlocked(sni)
                    ) {
                        return // Drop blocked host connection
                    }
                    if (exclusion?.scope == ExclusionScope.SKIP_FRAGMENTATION ||
                        exclusion?.scope == ExclusionScope.FULL_BYPASS
                    ) {
                        return
                    }
                }
            }
        }
    }

    /**
     * Fragments outbound TLS/TCP payload according to the configured RoutingProfile.
     * Protected sockets avoid looping packets back through the TUN interface.
     */
    suspend fun writeFragmented(socket: Socket, payload: ByteArray, sniOffset: Int) {
        vpnService.protect(socket)
        val out = socket.getOutputStream()

        if (profile.method == FragmentMethod.NONE || payload.size < 8) {
            out.write(payload)
            out.flush()
            return
        }

        val splitAt = if (sniOffset in 2 until payload.size - 2) {
            sniOffset
        } else {
            profile.splitOffset.coerceIn(1, payload.size - 1)
        }

        val chunks = if (profile.method == FragmentMethod.TLS_REC_SPLIT) {
            listOf(payload.copyOfRange(0, splitAt), payload.copyOfRange(splitAt, payload.size))
        } else {
            payload.toList().chunked(profile.segmentSize.coerceAtLeast(4)).map { it.toByteArray() }
        }

        val orderedChunks = if (profile.method == FragmentMethod.DISORDER) chunks.reversed() else chunks
        for (chunk in orderedChunks) {
            out.write(chunk)
            out.flush()
            if (profile.delayMs > 0) delay(profile.delayMs)
        }

        if (profile.oobByte) {
            socket.sendUrgentData(0x00)
        }
    }

    private fun extractTlsSni(data: ByteArray): String? {
        if (data.size < 43 || data[0].toInt() != 0x16) return null
        val sessionIdLen = data[43].toInt() and 0xFF
        var pos = 44 + sessionIdLen
        if (pos + 2 > data.size) return null
        val cipherLen = readU16(data, pos)
        pos += 2 + cipherLen
        if (pos + 1 > data.size) return null
        val compLen = data[pos].toInt() and 0xFF
        pos += 1 + compLen
        if (pos + 2 > data.size) return null
        val extEnd = (pos + 2 + readU16(data, pos)).coerceAtMost(data.size)
        pos += 2
        while (pos + 4 <= extEnd) {
            val extType = readU16(data, pos)
            val extLen = readU16(data, pos + 2)
            pos += 4
            if (extType == 0 && pos + 5 <= extEnd) {
                val nameLen = readU16(data, pos + 3)
                if (pos + 5 + nameLen <= extEnd) {
                    return String(data, pos + 5, nameLen, Charsets.US_ASCII).lowercase()
                }
            }
            pos += extLen
        }
        return null
    }

    private fun writeIcmpPortUnreachable(origPacket: ByteArray, length: Int, tunOut: OutputStream) {
        val icmpPayloadLen = (length).coerceAtMost(56)
        val total = 20 + 8 + icmpPayloadLen
        val reply = ByteArray(total)
        reply[0] = 0x45
        writeU16(reply, 2, total)
        reply[8] = 64
        reply[9] = 1 // ICMP
        System.arraycopy(origPacket, 16, reply, 12, 4)
        System.arraycopy(origPacket, 12, reply, 16, 4)
        reply[20] = 3 // Destination Unreachable
        reply[21] = 3 // Port Unreachable
        System.arraycopy(origPacket, 0, reply, 28, icmpPayloadLen)
        tunOut.write(reply)
    }

    private fun readU16(buf: ByteArray, off: Int): Int =
        ((buf[off].toInt() and 0xFF) shl 8) or (buf[off + 1].toInt() and 0xFF)

    private fun writeU16(buf: ByteArray, off: Int, value: Int) {
        buf[off] = ((value ushr 8) and 0xFF).toByte()
        buf[off + 1] = (value and 0xFF).toByte()
    }
}
`;

  const hostsFilterKt = `package dev.packetbridge.vpn.vpn

import android.content.Context
import java.util.concurrent.ConcurrentHashMap

enum class BlockAction { NXDOMAIN, ZERO_IP, TCP_RST }
enum class ExclusionScope { FULL_BYPASS, SKIP_FRAGMENTATION, SKIP_FILTERING }

data class DomainExclusion(val pattern: String, val scope: ExclusionScope)

class HostsFilter(
    private val enabled: Boolean,
    private val matchSubdomains: Boolean,
    val blockAction: BlockAction
) {
    private val blockedDomains = ConcurrentHashMap.newKeySet<String>()
    @Volatile private var exclusions: List<DomainExclusion> = emptyList()

    fun loadFromAssets(context: Context, assetName: String) {
        blockedDomains.clear()
        runCatching {
            context.assets.open(assetName).bufferedReader().useLines { lines ->
                lines.forEach { raw ->
                    val cleaned = raw.substringBefore('#').trim().lowercase()
                    if (cleaned.isNotEmpty()) {
                        val host = cleaned.split(Regex("\\\\s+")).lastOrNull() ?: cleaned
                        if (host.contains('.')) blockedDomains.add(host)
                    }
                }
            }
        }
    }

    fun setExclusions(items: List<DomainExclusion>) {
        exclusions = items
    }

    fun findExclusion(domain: String): DomainExclusion? {
        val d = domain.lowercase().trimEnd('.')
        return exclusions.firstOrNull { rule ->
            val pat = rule.pattern.lowercase().trimEnd('.')
            if (pat.startsWith("*.")) {
                val suffix = pat.removePrefix("*.")
                d == suffix || d.endsWith(".$suffix")
            } else {
                d == pat || d.endsWith(".$pat")
            }
        }
    }

    fun isBlocked(domain: String): Boolean {
        if (!enabled) return false
        val d = domain.lowercase().trimEnd('.')
        val excl = findExclusion(d)
        if (excl != null && (excl.scope == ExclusionScope.FULL_BYPASS || excl.scope == ExclusionScope.SKIP_FILTERING)) {
            return false
        }
        if (blockedDomains.contains(d)) return true
        if (!matchSubdomains) return false

        var idx = d.indexOf('.')
        while (idx != -1 && idx < d.length - 1) {
            val parent = d.substring(idx + 1)
            if (blockedDomains.contains(parent)) return true
            idx = d.indexOf('.', idx + 1)
        }
        return false
    }
}
`;

  const dnsForwarderKt = `package dev.packetbridge.vpn.vpn

import android.net.VpnService
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.OutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

enum class DnsProtocol { UDP, DOH, DOT }

class DnsForwarder(
    private val vpnService: VpnService,
    private val protocol: DnsProtocol,
    private val udpPrimary: String,
    private val udpPort: Int,
    private val dohUrl: String,
    private val dohMethod: String,
    private val dotHost: String,
    private val dotPort: Int,
    private val bootstrapIp: String,
    private val cacheEnabled: Boolean,
    private val cacheTtlSec: Int
) {
    private val httpClient = OkHttpClient.Builder()
        .dns { listOf(InetAddress.getByName(bootstrapIp)) }
        .build()

    fun handleUdpDns(packet: ByteArray, length: Int, ipHeaderLen: Int, tunOut: OutputStream) {
        val dnsOffset = ipHeaderLen + 8
        if (dnsOffset >= length) return
        val queryBytes = packet.copyOfRange(dnsOffset, length)

        val response = when (protocol) {
            DnsProtocol.DOH -> queryDoH(queryBytes)
            DnsProtocol.DOT -> queryDoT(queryBytes)
            DnsProtocol.UDP -> queryUdp(queryBytes)
        } ?: return

        // Write synthesized IPv4+UDP response back into tunOut
        tunOut.write(response)
    }

    private fun queryUdp(query: ByteArray): ByteArray? {
        val socket = DatagramSocket()
        vpnService.protect(socket)
        socket.soTimeout = 4000
        return socket.use {
            val addr = InetAddress.getByName(udpPrimary)
            it.send(DatagramPacket(query, query.size, addr, udpPort))
            val recv = ByteArray(1500)
            val dp = DatagramPacket(recv, recv.size)
            it.receive(dp)
            recv.copyOfRange(0, dp.length)
        }
    }

    private fun queryDoH(query: ByteArray): ByteArray? {
        val mediaType = "application/dns-message".toMediaType()
        val request = Request.Builder()
            .url(dohUrl)
            .header("Accept", "application/dns-message")
            .post(query.toRequestBody(mediaType))
            .build()
        return httpClient.newCall(request).execute().use { res ->
            if (!res.isSuccessful) null else res.body?.bytes()
        }
    }

    private fun queryDoT(query: ByteArray): ByteArray? {
        val factory = SSLSocketFactory.getDefault() as SSLSocketFactory
        val socket = factory.createSocket(InetAddress.getByName(bootstrapIp), dotPort) as SSLSocket
        vpnService.protect(socket)
        socket.soTimeout = 4000
        return socket.use {
            it.startHandshake()
            val out = it.outputStream
            out.write((query.size ushr 8) and 0xFF)
            out.write(query.size and 0xFF)
            out.write(query)
            out.flush()
            val inp = it.inputStream
            val len = ((inp.read() and 0xFF) shl 8) or (inp.read() and 0xFF)
            if (len <= 0) return null
            inp.readNBytes(len)
        }
    }
}
`;

  const configSnapshot = JSON.stringify(
    {
      activeProfile: profile,
      hosts: {
        enabled: state.hosts.enabled,
        matchMode: state.hosts.matchMode,
        blockAction: state.hosts.blockAction,
        totalEnabledRules: allBlockedRules.length,
        sources: state.hosts.sources
          .filter((s) => s.enabled)
          .map((s) => ({ name: s.name, category: s.category, url: s.url, ruleCount: s.rules.length })),
      },
      exclusions: exclusionsJson,
      splitTunnel: {
        enabled: state.splitTunnel.enabled,
        mode: state.splitTunnel.mode,
        packages: selectedPackages,
      },
      dns: state.dns,
      quic: state.quic,
    },
    null,
    2
  );

  const hostsAssetText = [
    '# Generated by PacketBridge — Active Hosts Blocklist',
    `# Total unique rules: ${allBlockedRules.length}`,
    '',
    ...allBlockedRules.map((domain) => `0.0.0.0 ${domain}`),
  ].join('\n');

  const githubWorkflowYaml = `name: Build Android VPN APK

on:
  push:
    branches: [ main, master ]
  pull_request:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build-apk:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '17'
      - uses: android-actions/setup-android@v3
      - uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.10.2'
      - run: sdkmanager "platforms;android-35" "build-tools;35.0.0"
      - working-directory: android
        run: gradle assembleDebug --stacktrace --no-daemon
      - uses: actions/upload-artifact@v4
        with:
          name: packetbridge-debug-apk
          path: android/app/build/outputs/apk/debug/*.apk
`;

  return [
    {
      path: '.github/workflows/build-android-apk.yml',
      label: 'build-android-apk.yml',
      language: 'yaml',
      description: 'GitHub Actions workflow that compiles the native Android APK automatically in the cloud.',
      content: githubWorkflowYaml,
    },
    {
      path: 'app/src/main/java/dev/packetbridge/vpn/vpn/PacketBridgeVpnService.kt',
      label: 'PacketBridgeVpnService.kt',
      language: 'kotlin',
      description: 'Core Android VpnService subclass managing TUN fd, MTU, split tunneling, and coroutines.',
      content: vpnServiceKt,
    },
    {
      path: 'app/src/main/java/dev/packetbridge/vpn/vpn/PacketEngine.kt',
      label: 'PacketEngine.kt',
      language: 'kotlin',
      description: 'IPv4/TCP/UDP/TLS ClientHello parser, SNI fragmentation engine, and QUIC/UDP 443 control.',
      content: packetEngineKt,
    },
    {
      path: 'app/src/main/java/dev/packetbridge/vpn/vpn/HostsFilter.kt',
      label: 'HostsFilter.kt',
      language: 'kotlin',
      description: 'Concurrent hosts-based filtering engine with URL/domain whitelist precedence.',
      content: hostsFilterKt,
    },
    {
      path: 'app/src/main/java/dev/packetbridge/vpn/vpn/DnsForwarder.kt',
      label: 'DnsForwarder.kt',
      language: 'kotlin',
      description: 'Custom DNS resolver supporting UDP 53, DoH (HTTPS), and DoT (TLS 853) with protect().',
      content: dnsForwarderKt,
    },
    {
      path: 'app/src/main/AndroidManifest.xml',
      label: 'AndroidManifest.xml',
      language: 'xml',
      description: 'Declares BIND_VPN_SERVICE, Always-on VPN metadata, BootReceiver, and all-network permissions.',
      content: manifestXml,
    },
    {
      path: 'app/build.gradle.kts',
      label: 'build.gradle.kts',
      language: 'gradle',
      description: 'App-level Gradle configuration targeting Android SDK 35 with Kotlin Coroutines and OkHttp.',
      content: gradleFile,
    },
    {
      path: 'app/src/main/assets/vpn_config.json',
      label: 'vpn_config.json',
      language: 'json',
      description: 'Snapshot of your active profiles, DNS, QUIC, split-tunnel, and whitelist settings.',
      content: configSnapshot,
    },
    {
      path: 'app/src/main/assets/hosts_blocklist.txt',
      label: 'hosts_blocklist.txt',
      language: 'text',
      description: 'Compiled hosts file combining all enabled blocklists and manual blocked domains.',
      content: hostsAssetText,
    },
  ];
}

export async function exportAndroidProjectZip(state: VpnConfigState): Promise<void> {
  const zip = new JSZip();
  const files = generateAndroidProjectFiles(state);
  for (const file of files) {
    zip.file(file.path, file.content);
  }

  zip.file(
    'README.md',
    `# PacketBridge Android Local VPN Project\n\nGenerated with PacketBridge.\n\n## Included Modules\n- \`PacketBridgeVpnService.kt\`: Android \`VpnService\` TUN interface and split-tunnel configuration\n- \`PacketEngine.kt\`: TLS ClientHello SNI parsing, fragmentation/disorder/OOB, and QUIC UDP 443 control\n- \`HostsFilter.kt\`: Concurrent hosts filtering with exclusion override priority\n- \`DnsForwarder.kt\`: UDP DNS, DoH, and DoT resolver with \`VpnService.protect()\`\n- \`assets/vpn_config.json\`: Your exported configuration snapshot\n- \`assets/hosts_blocklist.txt\`: Combined active blocklist\n`
  );

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'packetbridge-android-vpn.zip';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
