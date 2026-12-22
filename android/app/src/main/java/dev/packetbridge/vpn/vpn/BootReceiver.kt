package dev.packetbridge.vpn.vpn

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.VpnService
import android.os.Build
import dev.packetbridge.vpn.model.VpnConfigStore

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) {
            return
        }

        val config = VpnConfigStore.load(context)
        if (!config.autoStartOnBoot || !VpnConfigStore.wasRunning(context)) return

        // Only restart automatically if user has already granted VPN permission
        if (VpnService.prepare(context) == null) {
            val serviceIntent = Intent(context, PacketBridgeVpnService::class.java)
                .setAction(PacketBridgeVpnService.ACTION_START)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(serviceIntent)
            } else {
                context.startService(serviceIntent)
            }
        }
    }
}
