# Keep OkHttp and VpnService reflection targets intact
-dontwarn okhttp3.**
-dontwarn okio.**
-keep class dev.packetbridge.vpn.vpn.** { *; }
-keep class dev.packetbridge.vpn.model.** { *; }
