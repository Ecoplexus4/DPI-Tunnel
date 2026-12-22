package dev.packetbridge.vpn.vpn

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import dev.packetbridge.vpn.MainActivity
import dev.packetbridge.vpn.R
import dev.packetbridge.vpn.model.SplitTunnelMode
import dev.packetbridge.vpn.model.VpnConfigStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.io.FileInputStream
import java.io.FileOutputStream

class PacketBridgeVpnService : VpnService() {

    private var vpnInterface: ParcelFileDescriptor? = null
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                VpnConfigStore.setWasRunning(this, false)
                stopTunnel()
                stopSelf()
                return START_NOT_STICKY
            }
            else -> {
                startForegroundSafely()
                restartTunnel()
                VpnConfigStore.setWasRunning(this, true)
                return START_STICKY
            }
        }
    }

    private fun startForegroundSafely() {
        val notification = buildNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun restartTunnel() {
        serviceScope.coroutineContext.cancelChildren()
        vpnInterface?.close()
        vpnInterface = null

        val config = VpnConfigStore.load(this)
        val profile = config.activeProfile()

        val hostsFilter = HostsFilter(
            enabled = config.hostsFilterEnabled,
            matchSubdomains = config.matchSubdomains,
            blockAction = config.blockAction
        ).apply {
            loadFromAssetsAndStorage(this@PacketBridgeVpnService)
            setWhitelist(config.whitelist)
        }

        val dnsForwarder = DnsForwarder(
            vpnService = this,
            protocol = config.dnsProtocol,
            udpPrimary = config.udpPrimary,
            udpPort = config.udpPort,
            dohUrl = config.dohUrl,
            dotHost = config.dotHost,
            dotPort = config.dotPort,
            bootstrapIp = config.bootstrapIp
        )

        val packetEngine = PacketEngine(
            vpnService = this,
            profile = profile,
            quicPolicy = config.quicPolicy,
            blockUdp853 = config.blockUdp853,
            hostsFilter = hostsFilter,
            dnsForwarder = dnsForwarder
        )

        val builder = Builder()
            .setSession("PacketBridge Local VPN")
            .setMtu(profile.mtu)
            .addAddress("10.111.222.1", 30)
            .addRoute("0.0.0.0", 0)
            .addDnsServer(config.udpPrimary)

        if (config.ipv6Enabled) {
            builder.addAddress("fd00:111:222::1", 126)
            builder.addRoute("::", 0)
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            builder.setMetered(false)
        }

        // Always exclude our own package to prevent socket loops
        try {
            builder.addDisallowedApplication(packageName)
        } catch (_: PackageManager.NameNotFoundException) {
        }

        if (config.splitTunnelEnabled) {
            config.splitTunnelPackages.forEach { pkg ->
                if (pkg == packageName) return@forEach
                try {
                    if (config.splitTunnelMode == SplitTunnelMode.BYPASS_SELECTED) {
                        builder.addDisallowedApplication(pkg)
                    } else {
                        builder.addAllowedApplication(pkg)
                    }
                } catch (_: PackageManager.NameNotFoundException) {
                }
            }
        }

        val pfd = builder.establish() ?: return
        vpnInterface = pfd
        isServiceRunning = true

        serviceScope.launch {
            val fd = pfd.fileDescriptor
            val input = FileInputStream(fd)
            val output = FileOutputStream(fd)
            val buffer = ByteArray(maxOf(1500, profile.mtu + 200))

            while (isActive && vpnInterface != null) {
                val length = runCatching { input.read(buffer) }.getOrDefault(-1)
                if (length <= 0) {
                    delay(4L)
                    continue
                }
                packetEngine.processPacket(buffer, length, output)
            }
        }
    }

    private fun stopTunnel() {
        isServiceRunning = false
        serviceScope.coroutineContext.cancelChildren()
        vpnInterface?.close()
        vpnInterface = null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
    }

    private fun buildNotification(): Notification {
        val channelId = "packetbridge_vpn_channel"
        val config = VpnConfigStore.load(this)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(
                NotificationChannel(
                    channelId,
                    getString(R.string.vpn_channel_name),
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = getString(R.string.vpn_channel_desc)
                }
            )
        }

        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val stopIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, PacketBridgeVpnService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val alwaysOnSuffix = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && isAlwaysOn) {
            " · Always-on"
        } else {
            ""
        }

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, channelId)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        return builder
            .setContentTitle("PacketBridge Active$alwaysOnSuffix")
            .setContentText("${config.activeProfile().name} · ${config.dnsProtocol.name} DNS")
            .setSmallIcon(R.drawable.ic_vpn_shield)
            .setContentIntent(openIntent)
            .setOngoing(true)
            .addAction(
                Notification.Action.Builder(
                    null,
                    "Disconnect",
                    stopIntent
                ).build()
            )
            .build()
    }

    override fun onRevoke() {
        VpnConfigStore.setWasRunning(this, false)
        stopTunnel()
        super.onRevoke()
    }

    override fun onDestroy() {
        stopTunnel()
        serviceScope.cancel()
        super.onDestroy()
    }

    companion object {
        const val ACTION_START = "dev.packetbridge.vpn.ACTION_START"
        const val ACTION_STOP = "dev.packetbridge.vpn.ACTION_STOP"
        private const val NOTIFICATION_ID = 1001

        @Volatile
        var isServiceRunning: Boolean = false
            private set
    }
}
