package dev.packetbridge.vpn.vpn

import android.content.Context
import dev.packetbridge.vpn.model.BlockAction
import dev.packetbridge.vpn.model.DomainWhitelistEntry
import dev.packetbridge.vpn.model.ExclusionScope
import java.io.File
import java.util.concurrent.ConcurrentHashMap

class HostsFilter(
    @Volatile var enabled: Boolean = true,
    @Volatile var matchSubdomains: Boolean = true,
    @Volatile var blockAction: BlockAction = BlockAction.NXDOMAIN
) {
    private val blockedDomains = ConcurrentHashMap.newKeySet<String>()
    @Volatile
    private var whitelist: List<DomainWhitelistEntry> = emptyList()

    fun ruleCount(): Int = blockedDomains.size

    fun setWhitelist(entries: List<DomainWhitelistEntry>) {
        whitelist = entries.map {
            it.copy(pattern = normalizeHost(it.pattern))
        }.filter { it.pattern.isNotEmpty() }
    }

    fun loadFromAssetsAndStorage(context: Context) {
        blockedDomains.clear()
        runCatching {
            context.assets.open("hosts_blocklist.txt").bufferedReader().useLines { lines ->
                lines.forEach { parseAndAddLine(it) }
            }
        }
        val customFile = File(context.filesDir, CUSTOM_HOSTS_FILE)
        if (customFile.exists()) {
            runCatching {
                customFile.bufferedReader().useLines { lines ->
                    lines.forEach { parseAndAddLine(it) }
                }
            }
        }
    }

    fun saveCustomHostsText(context: Context, rawText: String): Int {
        val parsed = mutableSetOf<String>()
        rawText.lineSequence().forEach { raw ->
            extractDomain(raw)?.let { parsed.add(it) }
        }
        val customFile = File(context.filesDir, CUSTOM_HOSTS_FILE)
        customFile.writeText(parsed.joinToString("\n") { "0.0.0.0 $it" })
        blockedDomains.addAll(parsed)
        return parsed.size
    }

    private fun parseAndAddLine(raw: String) {
        extractDomain(raw)?.let { blockedDomains.add(it) }
    }

    fun findWhitelistMatch(input: String): DomainWhitelistEntry? {
        val host = normalizeHost(input)
        if (host.isEmpty()) return null
        return whitelist.firstOrNull { entry ->
            val pat = entry.pattern
            if (pat.startsWith("*.")) {
                val suffix = pat.removePrefix("*.")
                host == suffix || host.endsWith(".$suffix")
            } else {
                host == pat || host.endsWith(".$pat")
            }
        }
    }

    fun isBlocked(input: String): Boolean {
        if (!enabled) return false
        val host = normalizeHost(input)
        if (host.isEmpty()) return false

        val whitelisted = findWhitelistMatch(host)
        if (whitelisted != null &&
            (whitelisted.scope == ExclusionScope.FULL_BYPASS ||
                whitelisted.scope == ExclusionScope.SKIP_FILTERING)
        ) {
            return false
        }

        if (blockedDomains.contains(host)) return true
        if (!matchSubdomains) return false

        var dotIndex = host.indexOf('.')
        while (dotIndex != -1 && dotIndex < host.length - 1) {
            val parent = host.substring(dotIndex + 1)
            if (blockedDomains.contains(parent)) return true
            dotIndex = host.indexOf('.', dotIndex + 1)
        }
        return false
    }

    companion object {
        const val CUSTOM_HOSTS_FILE = "custom_hosts.txt"

        fun normalizeHost(raw: String): String {
            return raw.trim()
                .lowercase()
                .removePrefix("https://")
                .removePrefix("http://")
                .substringBefore('/')
                .substringBefore(':')
                .trimEnd('.')
        }

        fun extractDomain(rawLine: String): String? {
            val line = rawLine.substringBefore('#').substringBefore('!').trim()
            if (line.isEmpty()) return null
            val candidate = when {
                line.startsWith("||") && line.contains('^') ->
                    line.removePrefix("||").substringBefore('^').lowercase()
                line.startsWith("0.0.0.0 ") ||
                    line.startsWith("127.0.0.1 ") ||
                    line.startsWith(":: ") ->
                    line.split(Regex("\\s+")).getOrNull(1)?.lowercase() ?: return null
                else -> line.lowercase()
            }
            if (candidate == "localhost" || candidate == "broadcasthost" || !candidate.contains('.')) {
                return null
            }
            return candidate
        }
    }
}
