package dev.packetbridge.vpn.model

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

enum class FragmentMethod {
    NONE,
    TCP_SPLIT,
    TLS_REC_SPLIT,
    DISORDER,
    FAKE_TTL,
    OOB_BYTE
}

enum class DnsProtocol {
    UDP,
    DOH,
    DOT
}

enum class QuicPolicy {
    ICMP_UNREACHABLE,
    DROP_SILENT,
    ALLOW
}

enum class BlockAction {
    NXDOMAIN,
    ZERO_IP,
    TCP_RST
}

enum class ExclusionScope {
    FULL_BYPASS,
    SKIP_FRAGMENTATION,
    SKIP_FILTERING
}

enum class SplitTunnelMode {
    BYPASS_SELECTED,
    ROUTE_ONLY_SELECTED
}

data class RoutingProfile(
    val id: String,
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
    val mtu: Int,
    val targetPorts: Set<Int>
)

data class DomainWhitelistEntry(
    val pattern: String,
    val scope: ExclusionScope = ExclusionScope.FULL_BYPASS
)

data class VpnConfig(
    val activeProfileId: String = "tls-split",
    val customProfile: RoutingProfile = builtInProfiles().first(),
    val hostsFilterEnabled: Boolean = true,
    val matchSubdomains: Boolean = true,
    val blockAction: BlockAction = BlockAction.NXDOMAIN,
    val blocklistUrls: List<String> = emptyList(),
    val whitelist: List<DomainWhitelistEntry> = listOf(
        DomainWhitelistEntry("*.local", ExclusionScope.FULL_BYPASS),
        DomainWhitelistEntry("localhost", ExclusionScope.FULL_BYPASS),
        DomainWhitelistEntry("*.gov", ExclusionScope.FULL_BYPASS)
    ),
    val splitTunnelEnabled: Boolean = true,
    val splitTunnelMode: SplitTunnelMode = SplitTunnelMode.BYPASS_SELECTED,
    val splitTunnelPackages: List<String> = emptyList(),
    val dnsProtocol: DnsProtocol = DnsProtocol.DOH,
    val udpPrimary: String = "1.1.1.1",
    val udpPort: Int = 53,
    val dohUrl: String = "https://cloudflare-dns.com/dns-query",
    val dotHost: String = "one.one.one.one",
    val dotPort: Int = 853,
    val bootstrapIp: String = "1.1.1.1",
    val ipv6Enabled: Boolean = true,
    val quicPolicy: QuicPolicy = QuicPolicy.ICMP_UNREACHABLE,
    val blockUdp853: Boolean = true,
    val autoStartOnBoot: Boolean = true
) {
    fun activeProfile(): RoutingProfile {
        return builtInProfiles().firstOrNull { it.id == activeProfileId } ?: customProfile
    }

    companion object {
        fun builtInProfiles(): List<RoutingProfile> = listOf(
            RoutingProfile(
                id = "tls-split",
                name = "TLS ClientHello Split",
                method = FragmentMethod.TLS_REC_SPLIT,
                splitOffset = 42,
                segmentSize = 40,
                fragmentCount = 2,
                delayMs = 2L,
                fakeTtl = 0,
                autoTtl = false,
                oobByte = false,
                tlsRecordSplit = true,
                mtu = 1400,
                targetPorts = setOf(443, 8443)
            ),
            RoutingProfile(
                id = "tcp-seg",
                name = "TCP Segmentation",
                method = FragmentMethod.TCP_SPLIT,
                splitOffset = 16,
                segmentSize = 16,
                fragmentCount = 4,
                delayMs = 3L,
                fakeTtl = 0,
                autoTtl = false,
                oobByte = false,
                tlsRecordSplit = false,
                mtu = 1400,
                targetPorts = setOf(80, 443)
            ),
            RoutingProfile(
                id = "disorder",
                name = "Out-of-Order Disorder",
                method = FragmentMethod.DISORDER,
                splitOffset = 45,
                segmentSize = 32,
                fragmentCount = 3,
                delayMs = 1L,
                fakeTtl = 3,
                autoTtl = true,
                oobByte = false,
                tlsRecordSplit = true,
                mtu = 1380,
                targetPorts = setOf(443, 8443)
            ),
            RoutingProfile(
                id = "oob-aggressive",
                name = "Aggressive Fragment + OOB",
                method = FragmentMethod.OOB_BYTE,
                splitOffset = 1,
                segmentSize = 8,
                fragmentCount = 5,
                delayMs = 4L,
                fakeTtl = 4,
                autoTtl = true,
                oobByte = true,
                tlsRecordSplit = true,
                mtu = 1360,
                targetPorts = setOf(80, 443, 8443)
            ),
            RoutingProfile(
                id = "direct",
                name = "Standard Direct",
                method = FragmentMethod.NONE,
                splitOffset = 0,
                segmentSize = 1400,
                fragmentCount = 1,
                delayMs = 0L,
                fakeTtl = 0,
                autoTtl = false,
                oobByte = false,
                tlsRecordSplit = false,
                mtu = 1500,
                targetPorts = setOf(80, 443)
            )
        )
    }
}

object VpnConfigStore {
    private const val PREFS_NAME = "packetbridge_prefs"
    private const val KEY_CONFIG = "vpn_config_json"
    private const val KEY_WAS_RUNNING = "vpn_was_running"

    fun load(context: Context): VpnConfig {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_CONFIG, null) ?: return VpnConfig()
        return runCatching { fromJson(JSONObject(raw)) }.getOrDefault(VpnConfig())
    }

    fun save(context: Context, config: VpnConfig) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putString(KEY_CONFIG, toJson(config).toString()).apply()
    }

    fun setWasRunning(context: Context, running: Boolean) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        prefs.edit().putBoolean(KEY_WAS_RUNNING, running).apply()
    }

    fun wasRunning(context: Context): Boolean {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getBoolean(KEY_WAS_RUNNING, false)
    }

    private fun toJson(cfg: VpnConfig): JSONObject {
        val whitelistArr = JSONArray()
        cfg.whitelist.forEach {
            whitelistArr.put(
                JSONObject()
                    .put("pattern", it.pattern)
                    .put("scope", it.scope.name)
            )
        }
        return JSONObject()
            .put("activeProfileId", cfg.activeProfileId)
            .put("hostsFilterEnabled", cfg.hostsFilterEnabled)
            .put("matchSubdomains", cfg.matchSubdomains)
            .put("blockAction", cfg.blockAction.name)
            .put("blocklistUrls", JSONArray(cfg.blocklistUrls))
            .put("whitelist", whitelistArr)
            .put("splitTunnelEnabled", cfg.splitTunnelEnabled)
            .put("splitTunnelMode", cfg.splitTunnelMode.name)
            .put("splitTunnelPackages", JSONArray(cfg.splitTunnelPackages))
            .put("dnsProtocol", cfg.dnsProtocol.name)
            .put("udpPrimary", cfg.udpPrimary)
            .put("udpPort", cfg.udpPort)
            .put("dohUrl", cfg.dohUrl)
            .put("dotHost", cfg.dotHost)
            .put("dotPort", cfg.dotPort)
            .put("bootstrapIp", cfg.bootstrapIp)
            .put("ipv6Enabled", cfg.ipv6Enabled)
            .put("quicPolicy", cfg.quicPolicy.name)
            .put("blockUdp853", cfg.blockUdp853)
            .put("autoStartOnBoot", cfg.autoStartOnBoot)
    }

    private fun fromJson(obj: JSONObject): VpnConfig {
        val urls = mutableListOf<String>()
        obj.optJSONArray("blocklistUrls")?.let { arr ->
            for (i in 0 until arr.length()) urls.add(arr.optString(i))
        }
        val whitelist = mutableListOf<DomainWhitelistEntry>()
        obj.optJSONArray("whitelist")?.let { arr ->
            for (i in 0 until arr.length()) {
                val item = arr.optJSONObject(i) ?: continue
                val pat = item.optString("pattern").trim()
                if (pat.isNotEmpty()) {
                    val scope = runCatching {
                        ExclusionScope.valueOf(item.optString("scope", "FULL_BYPASS"))
                    }.getOrDefault(ExclusionScope.FULL_BYPASS)
                    whitelist.add(DomainWhitelistEntry(pat, scope))
                }
            }
        }
        val pkgs = mutableListOf<String>()
        obj.optJSONArray("splitTunnelPackages")?.let { arr ->
            for (i in 0 until arr.length()) pkgs.add(arr.optString(i))
        }
        return VpnConfig(
            activeProfileId = obj.optString("activeProfileId", "tls-split"),
            hostsFilterEnabled = obj.optBoolean("hostsFilterEnabled", true),
            matchSubdomains = obj.optBoolean("matchSubdomains", true),
            blockAction = runCatching {
                BlockAction.valueOf(obj.optString("blockAction", "NXDOMAIN"))
            }.getOrDefault(BlockAction.NXDOMAIN),
            blocklistUrls = urls,
            whitelist = whitelist.ifEmpty { VpnConfig().whitelist },
            splitTunnelEnabled = obj.optBoolean("splitTunnelEnabled", true),
            splitTunnelMode = runCatching {
                SplitTunnelMode.valueOf(obj.optString("splitTunnelMode", "BYPASS_SELECTED"))
            }.getOrDefault(SplitTunnelMode.BYPASS_SELECTED),
            splitTunnelPackages = pkgs,
            dnsProtocol = runCatching {
                DnsProtocol.valueOf(obj.optString("dnsProtocol", "DOH"))
            }.getOrDefault(DnsProtocol.DOH),
            udpPrimary = obj.optString("udpPrimary", "1.1.1.1"),
            udpPort = obj.optInt("udpPort", 53),
            dohUrl = obj.optString("dohUrl", "https://cloudflare-dns.com/dns-query"),
            dotHost = obj.optString("dotHost", "one.one.one.one"),
            dotPort = obj.optInt("dotPort", 853),
            bootstrapIp = obj.optString("bootstrapIp", "1.1.1.1"),
            ipv6Enabled = obj.optBoolean("ipv6Enabled", true),
            quicPolicy = runCatching {
                QuicPolicy.valueOf(obj.optString("quicPolicy", "ICMP_UNREACHABLE"))
            }.getOrDefault(QuicPolicy.ICMP_UNREACHABLE),
            blockUdp853 = obj.optBoolean("blockUdp853", true),
            autoStartOnBoot = obj.optBoolean("autoStartOnBoot", true)
        )
    }
}
