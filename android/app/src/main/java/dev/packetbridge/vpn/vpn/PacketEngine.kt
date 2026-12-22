package dev.packetbridge.vpn.vpn

import android.net.VpnService
import dev.packetbridge.vpn.model.ExclusionScope
import dev.packetbridge.vpn.model.FragmentMethod
import dev.packetbridge.vpn.model.QuicPolicy
import dev.packetbridge.vpn.model.RoutingProfile
import kotlinx.coroutines.delay
import java.io.OutputStream
import java.net.Socket

class PacketEngine(
    private val vpnService: VpnService,
    private val profile: RoutingProfile,
    private val quicPolicy: QuicPolicy,
    private val blockUdp853: Boolean,
    private val hostsFilter: HostsFilter,
    private val dnsForwarder: DnsForwarder
) {
    fun processPacket(packet: ByteArray, length: Int, tunOut: OutputStream) {
        if (length < 20) return
        val version = (packet[0].toInt() ushr 4) and 0x0F
        if (version != 4) return

        val ihl = (packet[0].toInt() and 0x0F) * 4
        if (length < ihl + 8) return
        val protocol = packet[9].toInt() and 0xFF
        val dstPort = readU16(packet, ihl + 2)

        if (protocol == 17) {
            if (dstPort == 53) {
                dnsForwarder.handleUdpDnsPacket(packet, length, ihl, tunOut)
                return
            }
            if (dstPort == 443 && quicPolicy != QuicPolicy.ALLOW) {
                if (quicPolicy == QuicPolicy.ICMP_UNREACHABLE) {
                    writeIcmpPortUnreachable(packet, length, tunOut)
                }
                return
            }
            if (dstPort == 853 && blockUdp853) {
                return
            }
            return
        }

        if (protocol == 6 && profile.targetPorts.contains(dstPort)) {
            if (length < ihl + 20) return
            val tcpHeaderLen = ((packet[ihl + 12].toInt() ushr 4) and 0x0F) * 4
            val payloadOffset = ihl + tcpHeaderLen
            if (payloadOffset < length) {
                val payload = packet.copyOfRange(payloadOffset, length)
                val sni = extractTlsSni(payload) ?: return
                val whitelisted = hostsFilter.findWhitelistMatch(sni)
                if (whitelisted == null ||
                    (whitelisted.scope != ExclusionScope.FULL_BYPASS &&
                        whitelisted.scope != ExclusionScope.SKIP_FILTERING)
                ) {
                    if (hostsFilter.isBlocked(sni)) {
                        return
                    }
                }
            }
        }
    }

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
            val size = profile.segmentSize.coerceAtLeast(4)
            payload.toList().chunked(size).map { it.toByteArray() }
        }

        val ordered = if (profile.method == FragmentMethod.DISORDER) chunks.reversed() else chunks
        for (chunk in ordered) {
            out.write(chunk)
            out.flush()
            if (profile.delayMs > 0L) delay(profile.delayMs)
        }

        if (profile.oobByte) {
            runCatching { socket.sendUrgentData(0x00) }
        }
    }

    private fun extractTlsSni(data: ByteArray): String? {
        if (data.size < 44 || data[0].toInt() != 0x16) return null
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
        val icmpPayloadLen = length.coerceAtMost(56)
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
        synchronized(tunOut) {
            tunOut.write(reply)
        }
    }

    private fun readU16(buf: ByteArray, off: Int): Int =
        ((buf[off].toInt() and 0xFF) shl 8) or (buf[off + 1].toInt() and 0xFF)

    private fun writeU16(buf: ByteArray, off: Int, value: Int) {
        buf[off] = ((value ushr 8) and 0xFF).toByte()
        buf[off + 1] = (value and 0xFF).toByte()
    }
}
