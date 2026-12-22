package dev.packetbridge.vpn.vpn

import android.net.VpnService
import dev.packetbridge.vpn.model.DnsProtocol
import okhttp3.Dns
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.InputStream
import java.io.OutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.Socket
import java.util.concurrent.TimeUnit
import javax.net.SocketFactory
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory

class DnsForwarder(
    private val vpnService: VpnService,
    private val protocol: DnsProtocol,
    private val udpPrimary: String,
    private val udpPort: Int,
    private val dohUrl: String,
    private val dotHost: String,
    private val dotPort: Int,
    private val bootstrapIp: String
) {
    private val protectedSocketFactory: SocketFactory = object : SocketFactory() {
        private val delegate = getDefault()
        override fun createSocket(): Socket = delegate.createSocket().also { vpnService.protect(it) }
        override fun createSocket(host: String?, port: Int): Socket =
            delegate.createSocket(host, port).also { vpnService.protect(it) }
        override fun createSocket(host: String?, port: Int, localHost: InetAddress?, localPort: Int): Socket =
            delegate.createSocket(host, port, localHost, localPort).also { vpnService.protect(it) }
        override fun createSocket(host: InetAddress?, port: Int): Socket =
            delegate.createSocket(host, port).also { vpnService.protect(it) }
        override fun createSocket(address: InetAddress?, port: Int, localAddress: InetAddress?, localPort: Int): Socket =
            delegate.createSocket(address, port, localAddress, localPort).also { vpnService.protect(it) }
    }

    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .socketFactory(protectedSocketFactory)
        .dns(object : Dns {
            override fun lookup(hostname: String): List<InetAddress> {
                return listOf(InetAddress.getByName(bootstrapIp))
            }
        })
        .connectTimeout(4, TimeUnit.SECONDS)
        .readTimeout(4, TimeUnit.SECONDS)
        .build()

    fun resolveRawDns(queryBytes: ByteArray): ByteArray? {
        return runCatching {
            when (protocol) {
                DnsProtocol.DOH -> queryDoH(queryBytes)
                DnsProtocol.DOT -> queryDoT(queryBytes)
                DnsProtocol.UDP -> queryUdp(queryBytes)
            }
        }.getOrNull()
    }

    fun handleUdpDnsPacket(origPacket: ByteArray, length: Int, ipHeaderLen: Int, tunOut: OutputStream) {
        val dnsOffset = ipHeaderLen + 8
        if (dnsOffset >= length) return
        val query = origPacket.copyOfRange(dnsOffset, length)
        val response = resolveRawDns(query) ?: return
        val wrapped = buildIpv4UdpReply(origPacket, ipHeaderLen, response)
        synchronized(tunOut) {
            tunOut.write(wrapped)
        }
    }

    private fun queryUdp(query: ByteArray): ByteArray? {
        val socket = DatagramSocket()
        vpnService.protect(socket)
        socket.soTimeout = 4000
        return socket.use {
            val addr = InetAddress.getByName(udpPrimary)
            it.send(DatagramPacket(query, query.size, addr, udpPort))
            val buf = ByteArray(1500)
            val dp = DatagramPacket(buf, buf.size)
            it.receive(dp)
            buf.copyOfRange(0, dp.length)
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
        val sslFactory = SSLSocketFactory.getDefault() as SSLSocketFactory
        val rawSocket = Socket()
        vpnService.protect(rawSocket)
        rawSocket.connect(java.net.InetSocketAddress(bootstrapIp, dotPort), 4000)
        rawSocket.soTimeout = 4000
        val tlsSocket = sslFactory.createSocket(rawSocket, dotHost, dotPort, true) as SSLSocket
        return tlsSocket.use { socket ->
            socket.startHandshake()
            val out = socket.outputStream
            out.write((query.size ushr 8) and 0xFF)
            out.write(query.size and 0xFF)
            out.write(query)
            out.flush()
            val inp = socket.inputStream
            val hi = inp.read()
            val lo = inp.read()
            if (hi < 0 || lo < 0) return null
            val len = ((hi and 0xFF) shl 8) or (lo and 0xFF)
            if (len <= 0 || len > 4096) return null
            readFully(inp, len)
        }
    }

    private fun readFully(inp: InputStream, size: Int): ByteArray {
        val out = ByteArray(size)
        var offset = 0
        while (offset < size) {
            val read = inp.read(out, offset, size - offset)
            if (read <= 0) break
            offset += read
        }
        return if (offset == size) out else out.copyOfRange(0, offset)
    }

    private fun buildIpv4UdpReply(orig: ByteArray, ipHeaderLen: Int, dnsPayload: ByteArray): ByteArray {
        val udpLen = 8 + dnsPayload.size
        val totalLen = 20 + udpLen
        val reply = ByteArray(totalLen)
        reply[0] = 0x45
        writeU16(reply, 2, totalLen)
        reply[8] = 64
        reply[9] = 17 // UDP
        // Swap source and destination IP
        System.arraycopy(orig, 16, reply, 12, 4)
        System.arraycopy(orig, 12, reply, 16, 4)
        writeU16(reply, 10, ipv4Checksum(reply, 20))
        // Swap source and destination UDP port
        reply[20] = orig[ipHeaderLen + 2]
        reply[21] = orig[ipHeaderLen + 3]
        reply[22] = orig[ipHeaderLen]
        reply[23] = orig[ipHeaderLen + 1]
        writeU16(reply, 24, udpLen)
        System.arraycopy(dnsPayload, 0, reply, 28, dnsPayload.size)
        return reply
    }

    private fun ipv4Checksum(buf: ByteArray, len: Int): Int {
        var sum = 0
        var i = 0
        while (i < len) {
            val word = ((buf[i].toInt() and 0xFF) shl 8) or (buf[i + 1].toInt() and 0xFF)
            sum += word
            i += 2
        }
        while ((sum ushr 16) != 0) {
            sum = (sum and 0xFFFF) + (sum ushr 16)
        }
        return sum.inv() and 0xFFFF
    }

    private fun writeU16(buf: ByteArray, off: Int, value: Int) {
        buf[off] = ((value ushr 8) and 0xFF).toByte()
        buf[off + 1] = (value and 0xFF).toByte()
    }
}
