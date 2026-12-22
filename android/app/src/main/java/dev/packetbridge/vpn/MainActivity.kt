package dev.packetbridge.vpn

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.view.View
import android.widget.AdapterView
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Spinner
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import dev.packetbridge.vpn.model.DnsProtocol
import dev.packetbridge.vpn.model.DomainWhitelistEntry
import dev.packetbridge.vpn.model.ExclusionScope
import dev.packetbridge.vpn.model.QuicPolicy
import dev.packetbridge.vpn.model.SplitTunnelMode
import dev.packetbridge.vpn.model.VpnConfig
import dev.packetbridge.vpn.model.VpnConfigStore
import dev.packetbridge.vpn.vpn.HostsFilter
import dev.packetbridge.vpn.vpn.PacketBridgeVpnService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request

class MainActivity : AppCompatActivity() {

    private lateinit var config: VpnConfig
    private lateinit var statusText: TextView
    private lateinit var toggleVpnButton: Button
    private lateinit var hostsCountText: TextView
    private lateinit var splitCountText: TextView
    private lateinit var whitelistInput: EditText
    private lateinit var hostsUrlInput: EditText
    private lateinit var dnsPrimaryInput: EditText
    private lateinit var dnsBootstrapInput: EditText

    private val vpnPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            startVpnService()
        } else {
            toast("VPN permission is required to start the local tunnel.")
        }
    }

    private val notifPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { }

    private val hostsFileLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri: Uri? ->
        if (uri == null) return@registerForActivityResult
        lifecycleScope.launch(Dispatchers.IO) {
            val content = runCatching {
                contentResolver.openInputStream(uri)?.bufferedReader()?.use { it.readText() }
            }.getOrNull()
            if (content.isNullOrBlank()) {
                withContext(Dispatchers.Main) { toast("Could not read selected hosts file.") }
                return@launch
            }
            val filter = HostsFilter()
            val imported = filter.saveCustomHostsText(this@MainActivity, content)
            withContext(Dispatchers.Main) {
                hostsCountText.text = "Imported $imported custom host rules."
                toast("Imported $imported hosts rules.")
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        config = VpnConfigStore.load(this)
        requestNotificationPermissionIfNeeded()
        setContentView(buildUi())
        refreshStatus()
    }

    override fun onResume() {
        super.onResume()
        refreshStatus()
    }

    private fun buildUi(): View {
        val scroll = ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#F4F6F9"))
        }
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val pad = dp(16)
            setPadding(pad, dp(24), pad, dp(32))
        }

        // Header
        root.addView(TextView(this).apply {
            text = "PacketBridge"
            textSize = 24f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#0F172A"))
        })
        root.addView(TextView(this).apply {
            text = "Android Local VpnService Networking Utility"
            textSize = 13f
            setTextColor(Color.parseColor("#475569"))
            setPadding(0, dp(2), 0, dp(16))
        })

        // Tunnel Control Card
        val controlCard = makeCard()
        statusText = TextView(this).apply {
            textSize = 14f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#0F766E"))
            setPadding(0, 0, 0, dp(10))
        }
        controlCard.addView(statusText)

        toggleVpnButton = Button(this).apply {
            setBackgroundColor(Color.parseColor("#0F766E"))
            setTextColor(Color.WHITE)
            setOnClickListener {
                saveInputsIntoConfig()
                if (PacketBridgeVpnService.isServiceRunning) {
                    stopVpnService()
                } else {
                    prepareAndStartVpn()
                }
            }
        }
        controlCard.addView(toggleVpnButton)

        val vpnSettingsBtn = Button(this).apply {
            text = "Always-on VPN System Settings"
            setOnClickListener {
                runCatching { startActivity(Intent(Settings.ACTION_VPN_SETTINGS)) }
            }
        }
        controlCard.addView(vpnSettingsBtn)

        val batteryBtn = Button(this).apply {
            text = "Ignore Battery Optimization"
            setOnClickListener { requestIgnoreBatteryOptimizations() }
        }
        controlCard.addView(batteryBtn)

        val bootCheck = CheckBox(this).apply {
            text = "Auto-start tunnel after device reboot"
            isChecked = config.autoStartOnBoot
            setOnCheckedChangeListener { _, checked ->
                config = config.copy(autoStartOnBoot = checked)
                VpnConfigStore.save(this@MainActivity, config)
            }
        }
        controlCard.addView(bootCheck)
        root.addView(controlCard)

        // 1. Packet Fragmentation & Routing Profiles
        val profileCard = makeCard()
        profileCard.addView(sectionTitle("1. Packet Fragmentation Profile"))
        val profiles = VpnConfig.builtInProfiles()
        val profileSpinner = Spinner(this).apply {
            adapter = ArrayAdapter(
                this@MainActivity,
                android.R.layout.simple_spinner_dropdown_item,
                profiles.map { "${it.name} (MTU ${it.mtu})" }
            )
            val idx = profiles.indexOfFirst { it.id == config.activeProfileId }.coerceAtLeast(0)
            setSelection(idx)
            onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(parent: AdapterView<*>?, view: View?, pos: Int, id: Long) {
                    config = config.copy(activeProfileId = profiles[pos].id)
                    VpnConfigStore.save(this@MainActivity, config)
                }
                override fun onNothingSelected(parent: AdapterView<*>?) {}
            }
        }
        profileCard.addView(profileSpinner)
        root.addView(profileCard)

        // 2. Hosts-Based Content Filtering
        val hostsCard = makeCard()
        hostsCard.addView(sectionTitle("2. Hosts-Based Content Filtering"))
        hostsCard.addView(CheckBox(this).apply {
            text = "Enable local hosts filtering"
            isChecked = config.hostsFilterEnabled
            setOnCheckedChangeListener { _, checked ->
                config = config.copy(hostsFilterEnabled = checked)
                VpnConfigStore.save(this@MainActivity, config)
            }
        })
        hostsCountText = TextView(this).apply {
            text = "Bundled + custom hosts filter active."
            textSize = 12f
            setTextColor(Color.parseColor("#64748B"))
        }
        hostsCard.addView(hostsCountText)

        hostsCard.addView(Button(this).apply {
            text = "Import Custom Hosts File (.txt)"
            setOnClickListener { hostsFileLauncher.launch(arrayOf("text/*", "*/*")) }
        })

        hostsUrlInput = EditText(this).apply {
            hint = "Blocklist URL (https://.../hosts)"
            textSize = 13f
        }
        hostsCard.addView(hostsUrlInput)
        hostsCard.addView(Button(this).apply {
            text = "Download Blocklist URL"
            setOnClickListener { downloadBlocklistUrl() }
        })
        root.addView(hostsCard)

        // 3. URL & Domain Whitelist
        val whitelistCard = makeCard()
        whitelistCard.addView(sectionTitle("3. URL & Domain Whitelist"))
        whitelistInput = EditText(this).apply {
            hint = "One URL/domain per line (e.g. https://site.com, *.local)"
            minLines = 3
            textSize = 13f
            setText(config.whitelist.joinToString("\n") { it.pattern })
        }
        whitelistCard.addView(whitelistInput)
        root.addView(whitelistCard)

        // 4. App Split Tunneling
        val splitCard = makeCard()
        splitCard.addView(sectionTitle("4. App Split Tunneling"))
        val splitModes = listOf("Bypass selected apps", "Route only selected apps")
        val modeSpinner = Spinner(this).apply {
            adapter = ArrayAdapter(
                this@MainActivity,
                android.R.layout.simple_spinner_dropdown_item,
                splitModes
            )
            setSelection(if (config.splitTunnelMode == SplitTunnelMode.BYPASS_SELECTED) 0 else 1)
            onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(parent: AdapterView<*>?, view: View?, pos: Int, id: Long) {
                    val mode = if (pos == 0) SplitTunnelMode.BYPASS_SELECTED else SplitTunnelMode.ROUTE_ONLY_SELECTED
                    config = config.copy(splitTunnelMode = mode)
                    VpnConfigStore.save(this@MainActivity, config)
                }
                override fun onNothingSelected(parent: AdapterView<*>?) {}
            }
        }
        splitCard.addView(modeSpinner)
        splitCountText = TextView(this).apply {
            text = "${config.splitTunnelPackages.size} apps selected"
            textSize = 12f
            setTextColor(Color.parseColor("#64748B"))
        }
        splitCard.addView(splitCountText)
        splitCard.addView(Button(this).apply {
            text = "Select Installed Apps"
            setOnClickListener { showAppPickerDialog() }
        })
        root.addView(splitCard)

        // 5. Custom DNS Configuration (UDP / DoH / DoT)
        val dnsCard = makeCard()
        dnsCard.addView(sectionTitle("5. Custom DNS Resolver"))
        val protocols = DnsProtocol.values()
        dnsCard.addView(Spinner(this).apply {
            adapter = ArrayAdapter(
                this@MainActivity,
                android.R.layout.simple_spinner_dropdown_item,
                listOf("UDP DNS (port 53)", "DoH (DNS over HTTPS)", "DoT (DNS over TLS)")
            )
            setSelection(protocols.indexOf(config.dnsProtocol).coerceAtLeast(0))
            onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(parent: AdapterView<*>?, view: View?, pos: Int, id: Long) {
                    config = config.copy(dnsProtocol = protocols[pos])
                    updateDnsHint()
                }
                override fun onNothingSelected(parent: AdapterView<*>?) {}
            }
        })
        dnsPrimaryInput = EditText(this).apply {
            textSize = 13f
        }
        dnsBootstrapInput = EditText(this).apply {
            hint = "Bootstrap IP (e.g. 1.1.1.1)"
            textSize = 13f
            setText(config.bootstrapIp)
        }
        updateDnsHint()
        dnsCard.addView(dnsPrimaryInput)
        dnsCard.addView(dnsBootstrapInput)
        root.addView(dnsCard)

        // 6. QUIC / UDP 443 Control
        val quicCard = makeCard()
        quicCard.addView(sectionTitle("6. QUIC / UDP 443 Control"))
        val quicPolicies = QuicPolicy.values()
        quicCard.addView(Spinner(this).apply {
            adapter = ArrayAdapter(
                this@MainActivity,
                android.R.layout.simple_spinner_dropdown_item,
                listOf(
                    "ICMP Unreachable (Fast TCP/TLS Fallback)",
                    "Drop Silently (UDP 443)",
                    "Allow QUIC (HTTP/3)"
                )
            )
            setSelection(quicPolicies.indexOf(config.quicPolicy).coerceAtLeast(0))
            onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
                override fun onItemSelected(parent: AdapterView<*>?, view: View?, pos: Int, id: Long) {
                    config = config.copy(quicPolicy = quicPolicies[pos])
                    VpnConfigStore.save(this@MainActivity, config)
                }
                override fun onNothingSelected(parent: AdapterView<*>?) {}
            }
        })
        quicCard.addView(CheckBox(this).apply {
            text = "Block unmanaged UDP 853 (DoQ)"
            isChecked = config.blockUdp853
            setOnCheckedChangeListener { _, checked ->
                config = config.copy(blockUdp853 = checked)
                VpnConfigStore.save(this@MainActivity, config)
            }
        })
        root.addView(quicCard)

        // Save & Apply button
        root.addView(Button(this).apply {
            text = "Save Settings & Restart Tunnel"
            setBackgroundColor(Color.parseColor("#0F172A"))
            setTextColor(Color.WHITE)
            setOnClickListener {
                saveInputsIntoConfig()
                if (PacketBridgeVpnService.isServiceRunning) {
                    startVpnService()
                    toast("Saved and restarted VPN tunnel.")
                } else {
                    toast("Settings saved.")
                }
            }
        })

        scroll.addView(root)
        return scroll
    }

    private fun updateDnsHint() {
        when (config.dnsProtocol) {
            DnsProtocol.UDP -> {
                dnsPrimaryInput.hint = "Primary UDP DNS IP (e.g. 1.1.1.1)"
                dnsPrimaryInput.setText(config.udpPrimary)
            }
            DnsProtocol.DOH -> {
                dnsPrimaryInput.hint = "DoH URL (https://cloudflare-dns.com/dns-query)"
                dnsPrimaryInput.setText(config.dohUrl)
            }
            DnsProtocol.DOT -> {
                dnsPrimaryInput.hint = "DoT Hostname (one.one.one.one)"
                dnsPrimaryInput.setText(config.dotHost)
            }
        }
    }

    private fun saveInputsIntoConfig() {
        val entries = whitelistInput.text.toString()
            .lineSequence()
            .map { HostsFilter.normalizeHost(it) }
            .filter { it.isNotEmpty() }
            .distinct()
            .map { DomainWhitelistEntry(it, ExclusionScope.FULL_BYPASS) }
            .toList()

        val dnsValue = dnsPrimaryInput.text.toString().trim()
        val bootstrap = dnsBootstrapInput.text.toString().trim().ifEmpty { "1.1.1.1" }

        config = when (config.dnsProtocol) {
            DnsProtocol.UDP -> config.copy(
                whitelist = entries,
                udpPrimary = dnsValue.ifEmpty { "1.1.1.1" },
                bootstrapIp = bootstrap
            )
            DnsProtocol.DOH -> config.copy(
                whitelist = entries,
                dohUrl = dnsValue.ifEmpty { "https://cloudflare-dns.com/dns-query" },
                bootstrapIp = bootstrap
            )
            DnsProtocol.DOT -> config.copy(
                whitelist = entries,
                dotHost = dnsValue.ifEmpty { "one.one.one.one" },
                bootstrapIp = bootstrap
            )
        }
        VpnConfigStore.save(this, config)
    }

    private fun downloadBlocklistUrl() {
        val url = hostsUrlInput.text.toString().trim()
        if (!url.startsWith("https://") && !url.startsWith("http://")) {
            toast("Enter a valid http(s) blocklist URL.")
            return
        }
        hostsCountText.text = "Downloading blocklist..."
        lifecycleScope.launch(Dispatchers.IO) {
            val client = OkHttpClient()
            val body = runCatching {
                client.newCall(Request.Builder().url(url).build()).execute().use { res ->
                    if (!res.isSuccessful) null else res.body?.string()
                }
            }.getOrNull()
            withContext(Dispatchers.Main) {
                if (body.isNullOrBlank()) {
                    hostsCountText.text = "Download failed. Check URL or network."
                    return@withContext
                }
                val count = HostsFilter().saveCustomHostsText(this@MainActivity, body)
                config = config.copy(blocklistUrls = (config.blocklistUrls + url).distinct())
                VpnConfigStore.save(this@MainActivity, config)
                hostsCountText.text = "Downloaded $count rules from URL."
                toast("Loaded $count rules.")
            }
        }
    }

    private fun showAppPickerDialog() {
        val pm = packageManager
        val installed = pm.getInstalledApplications(PackageManager.GET_META_DATA)
            .filter { it.packageName != packageName && pm.getLaunchIntentForPackage(it.packageName) != null }
            .sortedBy { pm.getApplicationLabel(it).toString().lowercase() }

        val labels = installed.map { pm.getApplicationLabel(it).toString() }.toTypedArray()
        val pkgs = installed.map { it.packageName }
        val selected = BooleanArray(pkgs.size) { config.splitTunnelPackages.contains(pkgs[it]) }

        AlertDialog.Builder(this)
            .setTitle("Select Apps for Split Tunnel")
            .setMultiChoiceItems(labels, selected) { _, which, isChecked ->
                selected[which] = isChecked
            }
            .setPositiveButton("Save") { _, _ ->
                val chosen = pkgs.filterIndexed { index, _ -> selected[index] }
                config = config.copy(splitTunnelPackages = chosen)
                VpnConfigStore.save(this, config)
                splitCountText.text = "${chosen.size} apps selected"
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun prepareAndStartVpn() {
        val intent = VpnService.prepare(this)
        if (intent != null) {
            vpnPermissionLauncher.launch(intent)
        } else {
            startVpnService()
        }
    }

    private fun startVpnService() {
        val intent = Intent(this, PacketBridgeVpnService::class.java)
            .setAction(PacketBridgeVpnService.ACTION_START)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(intent)
        } else {
            startService(intent)
        }
        statusText.postDelayed({ refreshStatus() }, 300)
    }

    private fun stopVpnService() {
        val intent = Intent(this, PacketBridgeVpnService::class.java)
            .setAction(PacketBridgeVpnService.ACTION_STOP)
        startService(intent)
        statusText.postDelayed({ refreshStatus() }, 300)
    }

    private fun requestIgnoreBatteryOptimizations() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            val pm = getSystemService(PowerManager::class.java)
            if (!pm.isIgnoringBatteryOptimizations(packageName)) {
                runCatching {
                    startActivity(
                        Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS)
                            .setData(Uri.parse("package:$packageName"))
                    )
                }
            } else {
                toast("Battery optimization already ignored.")
            }
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    private fun refreshStatus() {
        val running = PacketBridgeVpnService.isServiceRunning
        statusText.text = if (running) {
            "Tunnel Status: Active · ${config.activeProfile().name}"
        } else {
            "Tunnel Status: Disconnected"
        }
        toggleVpnButton.text = if (running) "Disconnect Tunnel" else "Start Local VPN Tunnel"
    }

    private fun makeCard(): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable().apply {
                setColor(Color.WHITE)
                cornerRadius = dp(12).toFloat()
                setStroke(dp(1), Color.parseColor("#E2E8F0"))
            }
            val p = dp(16)
            setPadding(p, p, p, p)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                bottomMargin = dp(12)
            }
        }
    }

    private fun sectionTitle(title: String): TextView {
        return TextView(this).apply {
            text = title
            textSize = 15f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#0F172A"))
            setPadding(0, 0, 0, dp(8))
        }
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun toast(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
    }
}
