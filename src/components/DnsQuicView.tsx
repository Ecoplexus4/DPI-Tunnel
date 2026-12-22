import { useState } from 'react';
import { Activity, ShieldAlert } from 'lucide-react';
import { DNS_PRESETS } from '../data/defaults';
import type {
  DnsProtocol,
  DnsSettings,
  QuicAction,
  QuicSettings,
} from '../types/vpn';
import {
  isValidDnsIp,
  isValidDohUrl,
  isValidHostname,
} from '../utils/packetEngine';

interface DnsQuicViewProps {
  dns: DnsSettings;
  quic: QuicSettings;
  onUpdateDns: (patch: Partial<DnsSettings>) => void;
  onUpdateQuic: (patch: Partial<QuicSettings>) => void;
}

export function DnsQuicView({
  dns,
  quic,
  onUpdateDns,
  onUpdateQuic,
}: DnsQuicViewProps) {
  const [probeDomain, setProbeDomain] = useState('example.com');
  const [probeState, setProbeState] = useState<{
    loading: boolean;
    message: string;
    records?: string[];
  }>({ loading: false, message: '' });

  const [customUdpPortInput, setCustomUdpPortInput] = useState('');

  const udpValid = isValidDnsIp(dns.udpPrimary) && (!dns.udpSecondary || isValidDnsIp(dns.udpSecondary));
  const dohValid = isValidDohUrl(dns.dohUrl);
  const dotValid = isValidHostname(dns.dotHost);
  const bootstrapValid = isValidDnsIp(dns.bootstrapIp);

  const applyPreset = (presetId: string) => {
    const preset = DNS_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    onUpdateDns({
      presetId: preset.id,
      udpPrimary: preset.udpPrimary,
      udpSecondary: preset.udpSecondary,
      dohUrl: preset.dohUrl,
      dotHost: preset.dotHost,
      bootstrapIp: preset.bootstrapIp,
    });
    setProbeState({ loading: false, message: '' });
  };

  const handleTestResolver = async () => {
    const domain = probeDomain.trim() || 'example.com';
    if (dns.protocol !== 'doh') {
      setProbeState({
        loading: false,
        message: `Direct ${dns.protocol.toUpperCase()} sockets (port ${dns.protocol === 'udp' ? dns.udpPort : dns.dotPort}) run natively inside Android VpnService via DnsForwarder.kt. Browsers restrict raw UDP/TLS DNS sockets; switch to DoH above for a live lookup test.`,
      });
      return;
    }

    if (!dohValid) {
      setProbeState({ loading: false, message: 'Enter a valid https:// DoH endpoint URL first.' });
      return;
    }

    setProbeState({ loading: true, message: `Querying ${dns.dohUrl}...` });
    try {
      const start = performance.now();
      const targetUrl =
        dns.dohUrl.includes('dns.google')
          ? `https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=A`
          : `${dns.dohUrl}?name=${encodeURIComponent(domain)}&type=A`;
      const res = await fetch(targetUrl, {
        headers: { Accept: 'application/dns-json' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { Answer?: Array<{ data: string; TTL: number }> };
      const elapsed = Math.round(performance.now() - start);
      const answers = (json.Answer || []).map((a) => `${a.data} (TTL ${a.TTL}s)`);
      setProbeState({
        loading: false,
        message:
          answers.length > 0
            ? `Resolved ${domain} in ${elapsed} ms via ${dns.dohUrl}.`
            : `No A records returned (${elapsed} ms).`,
        records: answers,
      });
    } catch {
      setProbeState({
        loading: false,
        message:
          'Endpoint saved. Live browser test could not reach the resolver (CORS or endpoint does not expose application/dns-json); Android OkHttp DoH POST uses binary application/dns-message natively.',
      });
    }
  };

  const handleAddCustomUdpPort = () => {
    const port = Number(customUdpPortInput.trim());
    if (!Number.isInteger(port) || port < 1 || port > 65535) return;
    if (quic.customBlockedUdpPorts.includes(port)) return;
    onUpdateQuic({
      customBlockedUdpPorts: [...quic.customBlockedUdpPorts, port].sort((a, b) => a - b),
    });
    setCustomUdpPortInput('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Custom DNS & QUIC Control
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Configure standard UDP DNS, encrypted DoH (HTTPS), or DoT (TLS) resolvers alongside QUIC / UDP 443 fallback policy.
        </p>
      </div>

      {/* Custom DNS Configuration */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800/80 pb-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Custom DNS Resolver
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              All DNS queries captured on the TUN interface route through this transport.
            </p>
          </div>

          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            {(
              [
                { id: 'udp', label: 'UDP DNS' },
                { id: 'doh', label: 'DoH (HTTPS)' },
                { id: 'dot', label: 'DoT (TLS)' },
              ] as Array<{ id: DnsProtocol; label: string }>
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onUpdateDns({ protocol: item.id })}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  dns.protocol === item.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Presets */}
        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-600 dark:text-slate-400">
            Resolver Presets
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {DNS_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.id)}
                className={`rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                  dns.presetId === preset.id
                    ? 'border-teal-600 bg-teal-50/70 text-teal-900 dark:border-teal-400 dark:bg-teal-950/35 dark:text-teal-200'
                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="text-xs font-semibold truncate">{preset.name}</div>
                <div className="mt-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                  {preset.udpPrimary}
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Protocol-specific fields */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {dns.protocol === 'udp' && (
            <>
              <label className="block">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Primary DNS IP (IPv4 / IPv6)
                </span>
                <input
                  type="text"
                  value={dns.udpPrimary}
                  onChange={(e) => onUpdateDns({ udpPrimary: e.target.value, presetId: 'custom' })}
                  className={`w-full rounded-lg border px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-[#0E1319] text-slate-900 dark:text-slate-100 ${
                    isValidDnsIp(dns.udpPrimary)
                      ? 'border-slate-200 dark:border-slate-700'
                      : 'border-red-500'
                  }`}
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Secondary DNS IP (Optional)
                </span>
                <input
                  type="text"
                  value={dns.udpSecondary}
                  onChange={(e) => onUpdateDns({ udpSecondary: e.target.value, presetId: 'custom' })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  UDP Port
                </span>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={dns.udpPort}
                  onChange={(e) => onUpdateDns({ udpPort: Number(e.target.value) || 53 })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </label>
              {!udpValid && (
                <p className="md:col-span-2 text-xs text-red-700 dark:text-red-400">
                  Enter valid IPv4 or IPv6 resolver addresses.
                </p>
              )}
            </>
          )}

          {dns.protocol === 'doh' && (
            <>
              <label className="block md:col-span-2">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  DoH Endpoint URL (HTTPS)
                </span>
                <input
                  type="url"
                  value={dns.dohUrl}
                  onChange={(e) => onUpdateDns({ dohUrl: e.target.value, presetId: 'custom' })}
                  placeholder="https://cloudflare-dns.com/dns-query"
                  className={`w-full rounded-lg border px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-[#0E1319] text-slate-900 dark:text-slate-100 ${
                    dohValid ? 'border-slate-200 dark:border-slate-700' : 'border-red-500'
                  }`}
                />
                {!dohValid && (
                  <span className="mt-1 block text-xs text-red-700 dark:text-red-400">
                    DoH requires a valid https:// URL.
                  </span>
                )}
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  HTTP Method
                </span>
                <select
                  value={dns.dohMethod}
                  onChange={(e) => onUpdateDns({ dohMethod: e.target.value as 'POST' | 'GET' })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="POST">POST (binary application/dns-message)</option>
                  <option value="GET">GET (base64url dns parameter)</option>
                </select>
              </label>
            </>
          )}

          {dns.protocol === 'dot' && (
            <>
              <label className="block">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  DoT TLS Hostname (SNI & Certificate)
                </span>
                <input
                  type="text"
                  value={dns.dotHost}
                  onChange={(e) => onUpdateDns({ dotHost: e.target.value, presetId: 'custom' })}
                  placeholder="one.one.one.one"
                  className={`w-full rounded-lg border px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-[#0E1319] text-slate-900 dark:text-slate-100 ${
                    dotValid ? 'border-slate-200 dark:border-slate-700' : 'border-red-500'
                  }`}
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  DoT Port
                </span>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={dns.dotPort}
                  onChange={(e) => onUpdateDns({ dotPort: Number(e.target.value) || 853 })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </label>
            </>
          )}

          <label className="block">
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Bootstrap Resolver IP (avoids DNS loop)
            </span>
            <input
              type="text"
              value={dns.bootstrapIp}
              onChange={(e) => onUpdateDns({ bootstrapIp: e.target.value })}
              className={`w-full rounded-lg border px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-[#0E1319] text-slate-900 dark:text-slate-100 ${
                bootstrapValid ? 'border-slate-200 dark:border-slate-700' : 'border-red-500'
              }`}
            />
          </label>
        </div>

        {/* DNS Options */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800/80 text-sm">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={dns.ipv6Enabled}
              onChange={(e) => onUpdateDns({ ipv6Enabled: e.target.checked })}
              className="h-4 w-4 rounded accent-teal-700"
            />
            <span className="text-slate-700 dark:text-slate-300 text-xs">Route IPv6 DNS</span>
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={dns.forceThroughTunnel}
              onChange={(e) => onUpdateDns({ forceThroughTunnel: e.target.checked })}
              className="h-4 w-4 rounded accent-teal-700"
            />
            <span className="text-slate-700 dark:text-slate-300 text-xs">Force DNS in Tunnel</span>
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={dns.cacheEnabled}
              onChange={(e) => onUpdateDns({ cacheEnabled: e.target.checked })}
              className="h-4 w-4 rounded accent-teal-700"
            />
            <span className="text-slate-700 dark:text-slate-300 text-xs">
              Local Cache ({dns.cacheTtlSeconds}s TTL)
            </span>
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={dns.fallbackToSystem}
              onChange={(e) => onUpdateDns({ fallbackToSystem: e.target.checked })}
              className="h-4 w-4 rounded accent-teal-700"
            />
            <span className="text-slate-700 dark:text-slate-300 text-xs">Fallback to System DNS</span>
          </label>
        </div>

        {/* Live DoH Lookup Tester */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80 space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={probeDomain}
              onChange={(e) => setProbeDomain(e.target.value)}
              placeholder="example.com"
              className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={handleTestResolver}
              disabled={probeState.loading}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white px-4 py-2 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <Activity className="h-3.5 w-3.5" />
              <span>{probeState.loading ? 'Testing...' : 'Test Resolver'}</span>
            </button>
          </div>

          {probeState.message && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1319] px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-300 space-y-1">
              <p>{probeState.message}</p>
              {probeState.records && probeState.records.length > 0 && (
                <div className="font-mono text-teal-700 dark:text-teal-400">
                  {probeState.records.join(' · ')}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* QUIC / UDP 443 Control */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-700 dark:text-amber-400" />
              <span>QUIC / UDP 443 Control</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Drop HTTP/3 QUIC datagrams on UDP port 443 so apps cleanly fall back to standard TCP/TLS where fragmentation profiles apply.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {(
            [
              {
                id: 'icmp_unreachable',
                title: 'ICMP Port Unreachable',
                desc: 'Synthesizes local ICMP Type 3 Code 3 reply into TUN for near-instant TCP/TLS HTTP/2 fallback without waiting for handshake timeout.',
              },
              {
                id: 'drop_silent',
                title: 'Drop Silently',
                desc: 'Discards outbound UDP 443 datagrams quietly. Compatible with strict firewalls; clients retry over TCP after a brief timeout.',
              },
              {
                id: 'allow',
                title: 'Allow QUIC (HTTP/3)',
                desc: 'Forwards UDP 443 traffic untouched. Note that TCP/TLS fragmentation profiles do not apply to QUIC streams.',
              },
            ] as Array<{ id: QuicAction; title: string; desc: string }>
          ).map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => onUpdateQuic({ action: option.id })}
              className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                quic.action === option.id
                  ? 'border-teal-600 bg-teal-50/70 dark:border-teal-400 dark:bg-teal-950/30'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
              }`}
            >
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {option.title}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                {option.desc}
              </p>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-6 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={quic.respectDomainExclusions}
              onChange={(e) => onUpdateQuic({ respectDomainExclusions: e.target.checked })}
              className="h-4 w-4 rounded accent-teal-700"
            />
            <span className="text-slate-700 dark:text-slate-300">Respect Domain Exclusions</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={quic.respectSplitTunnel}
              onChange={(e) => onUpdateQuic({ respectSplitTunnel: e.target.checked })}
              className="h-4 w-4 rounded accent-teal-700"
            />
            <span className="text-slate-700 dark:text-slate-300">Respect App Split Tunneling</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={quic.blockUdp853}
              onChange={(e) => onUpdateQuic({ blockUdp853: e.target.checked })}
              className="h-4 w-4 rounded accent-teal-700"
            />
            <span className="text-slate-700 dark:text-slate-300">Block Unmanaged UDP 853 (DoQ)</span>
          </label>
        </div>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-600 dark:text-slate-400">
            <span className="font-medium text-slate-900 dark:text-slate-100">Additional blocked UDP ports:</span>{' '}
            {quic.customBlockedUdpPorts.length > 0 ? (
              <span className="font-mono">
                {quic.customBlockedUdpPorts.map((port) => (
                  <button
                    key={port}
                    type="button"
                    onClick={() =>
                      onUpdateQuic({
                        customBlockedUdpPorts: quic.customBlockedUdpPorts.filter((p) => p !== port),
                      })
                    }
                    className="mr-2 hover:text-red-600 underline decoration-dotted cursor-pointer"
                    title="Click to remove"
                  >
                    {port}
                  </button>
                ))}
              </span>
            ) : (
              <span>None (UDP 443 only)</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="number"
              min={1}
              max={65535}
              value={customUdpPortInput}
              onChange={(e) => setCustomUdpPortInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAddCustomUdpPort()}
              placeholder="e.g. 8443"
              className="w-28 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={handleAddCustomUdpPort}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Add Port
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
