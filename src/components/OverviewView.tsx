import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Play,
  Power,
  RotateCcw,
  ShieldBan,
  ShieldCheck,
  Split,
  Zap,
} from 'lucide-react';
import { QUICK_TEST_SCENARIOS } from '../data/defaults';
import type {
  AppTab,
  PacketTestInput,
  PacketTraceResult,
  TunnelStats,
  VpnConfigState,
} from '../types/vpn';
import {
  formatDnsEndpoint,
  getActiveHostsCount,
  tracePacketPipeline,
} from '../utils/packetEngine';
import { PacketSplitDiagram } from './PacketSplitDiagram';

interface OverviewViewProps {
  state: VpnConfigState;
  onToggleTunnel: () => void;
  onNavigate: (tab: AppTab) => void;
}

const INITIAL_STATS: TunnelStats = {
  passed: 0,
  fragmented: 0,
  blocked: 0,
  quicDropped: 0,
  bypassed: 0,
  dnsQueries: 0,
};

function applyTraceToStats(prev: TunnelStats, trace: PacketTraceResult): TunnelStats {
  const next = { ...prev };
  switch (trace.finalAction) {
    case 'Fragmented & Forwarded':
      next.fragmented += 1;
      break;
    case 'Blocked':
      next.blocked += 1;
      break;
    case 'QUIC Fallback → TCP':
      next.quicDropped += 1;
      break;
    case 'Bypassed Tunnel':
      next.bypassed += 1;
      break;
    case 'Resolved via Custom DNS':
      next.dnsQueries += 1;
      break;
    default:
      next.passed += 1;
  }
  return next;
}

const OUTCOME_LABELS: Record<
  PacketTraceResult['steps'][number]['outcome'],
  { label: string; color: string }
> = {
  pass: { label: 'Pass', color: 'text-emerald-700 dark:text-emerald-400' },
  skip: { label: 'Skip', color: 'text-slate-500 dark:text-slate-400' },
  block: { label: 'Block', color: 'text-red-700 dark:text-red-400' },
  modify: { label: 'Modify', color: 'text-teal-700 dark:text-teal-400' },
  fallback: { label: 'Fallback', color: 'text-amber-700 dark:text-amber-400' },
  bypass: { label: 'Bypass', color: 'text-slate-600 dark:text-slate-300' },
};

export function OverviewView({ state, onToggleTunnel, onNavigate }: OverviewViewProps) {
  const activeProfile =
    state.profiles.find((p) => p.id === state.activeProfileId) || state.profiles[0];
  const activeHostsCount = useMemo(() => getActiveHostsCount(state.hosts), [state.hosts]);
  const enabledExclusionsCount = state.exclusions.filter((e) => e.enabled).length;
  const selectedAppsCount = state.splitTunnel.apps.filter((a) => a.selected).length;

  const [testInput, setTestInput] = useState<PacketTestInput>(QUICK_TEST_SCENARIOS[0].input);
  const [traces, setTraces] = useState<PacketTraceResult[]>(() => [
    tracePacketPipeline(state, QUICK_TEST_SCENARIOS[0].input),
  ]);
  const [stats, setStats] = useState<TunnelStats>(() =>
    applyTraceToStats(INITIAL_STATS, tracePacketPipeline(state, QUICK_TEST_SCENARIOS[0].input)),
  );

  const selectedTrace = traces[0] || null;

  const runSingleTest = (input: PacketTestInput = testInput) => {
    const result = tracePacketPipeline(state, input);
    setTraces((prev) => [result, ...prev].slice(0, 12));
    setStats((prev) => applyTraceToStats(prev, result));
  };

  const runTrafficBurst = () => {
    const batch = QUICK_TEST_SCENARIOS.map((s) => tracePacketPipeline(state, s.input));
    setTraces((prev) => [...batch.reverse(), ...prev].slice(0, 12));
    setStats((prev) => batch.reduce((acc, item) => applyTraceToStats(acc, item), prev));
  };

  const clearTraceHistory = () => {
    setTraces([]);
    setStats(INITIAL_STATS);
  };

  return (
    <div className="space-y-6">
      {/* Top Tunnel Control Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-6 flex flex-col justify-between gap-6">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5">
            <div className="space-y-2 max-w-xl">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                <span
                  className={`inline-block h-2 w-2 rounded-full ${
                    state.tunnelActive ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-slate-400 dark:bg-slate-600'
                  }`}
                />
                <span>{state.tunnelActive ? 'Local VPN Tunnel Active' : 'Local VPN Tunnel Stopped'}</span>
                <span aria-hidden="true">·</span>
                <span>Android VpnService</span>
              </div>
              <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                {activeProfile.name}
              </h2>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                {activeProfile.description}
              </p>
            </div>

            <button
              type="button"
              onClick={onToggleTunnel}
              className={`inline-flex items-center justify-center gap-2 rounded-lg px-5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 min-h-[44px] cursor-pointer ${
                state.tunnelActive
                  ? 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white'
                  : 'bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400'
              }`}
            >
              <Power className="h-4 w-4" />
              <span>{state.tunnelActive ? 'Disconnect' : 'Start Tunnel'}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800/80 text-xs">
            <div>
              <div className="text-slate-500 dark:text-slate-400">DNS Resolver</div>
              <div className="mt-1 font-mono font-medium text-slate-900 dark:text-slate-100 truncate">
                {state.dns.protocol.toUpperCase()} · {state.dns.protocol === 'doh' ? state.dns.dohUrl.replace(/^https:\/\//, '').split('/')[0] : state.dns.protocol === 'dot' ? state.dns.dotHost : state.dns.udpPrimary}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">QUIC / UDP 443</div>
              <div className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                {state.quic.action === 'icmp_unreachable'
                  ? 'ICMP Fallback'
                  : state.quic.action === 'drop_silent'
                    ? 'Silent Drop'
                    : 'Allowed'}
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Interface MTU</div>
              <div className="mt-1 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                {activeProfile.mtu} bytes
              </div>
            </div>
            <div>
              <div className="text-slate-500 dark:text-slate-400">Target Ports</div>
              <div className="mt-1 font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                {activeProfile.ports.join(', ')}
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-6 flex flex-col justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Session Counters
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Simulated packets evaluated through your live pipeline rules.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-4 tabular-nums">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Fragmented</div>
              <div className="text-2xl font-semibold text-teal-700 dark:text-teal-400">
                {stats.fragmented}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Blocked Hosts</div>
              <div className="text-2xl font-semibold text-red-700 dark:text-red-400">
                {stats.blocked}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">QUIC Fallbacks</div>
              <div className="text-2xl font-semibold text-amber-700 dark:text-amber-400">
                {stats.quicDropped}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Bypassed</div>
              <div className="text-2xl font-semibold text-slate-800 dark:text-slate-200">
                {stats.bypassed}
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400">
            <span className="tabular-nums">
              Passed {stats.passed} · DNS {stats.dnsQueries}
            </span>
            <button
              type="button"
              onClick={clearTraceHistory}
              className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>
      </section>

      {/* 4-Column Quick Navigation Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('profiles')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-4 hover:border-teal-600/50 dark:hover:border-teal-400/50 transition-colors group cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Routing Profiles</span>
            <ArrowRight className="h-3.5 w-3.5 opacity-60 group-hover:opacity-100 transition-opacity" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {state.profiles.length}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
            {activeProfile.method === 'none' ? 'Direct pass-through' : `${activeProfile.segmentSize}B chunks · ${activeProfile.delayMs}ms delay`}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('hosts')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-4 hover:border-teal-600/50 dark:hover:border-teal-400/50 transition-colors group cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Hosts Filter Rules</span>
            <ShieldBan className="h-3.5 w-3.5 opacity-60 group-hover:opacity-100 transition-opacity" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {activeHostsCount}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
            {state.hosts.enabled ? `${state.hosts.sources.filter((s) => s.enabled).length} lists active · ${state.hosts.blockAction.toUpperCase()}` : 'Filtering paused'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('exclusions')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-4 hover:border-teal-600/50 dark:hover:border-teal-400/50 transition-colors group cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>URL Whitelist</span>
            <ShieldCheck className="h-3.5 w-3.5 opacity-60 group-hover:opacity-100 transition-opacity" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {enabledExclusionsCount}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
            Whitelisted URLs, domains & bypasses
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('split-tunnel')}
          className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-4 hover:border-teal-600/50 dark:hover:border-teal-400/50 transition-colors group cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Split Tunnel Apps</span>
            <Split className="h-3.5 w-3.5 opacity-60 group-hover:opacity-100 transition-opacity" />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
            {selectedAppsCount}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">
            {state.splitTunnel.enabled
              ? state.splitTunnel.mode === 'bypass_selected'
                ? 'Bypass selected mode'
                : 'Route only selected mode'
              : 'Split tunnel disabled'}
          </div>
        </button>
      </section>

      {/* Interactive Packet Pipeline Simulator */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] overflow-hidden">
        <div className="p-6 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Packet Pipeline Simulator
            </h3>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Trace how your active VpnService configuration processes an outbound packet across every module.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={runTrafficBurst}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Zap className="h-3.5 w-3.5" />
              <span>Run 6 Scenarios</span>
            </button>
            <button
              type="button"
              onClick={() => runSingleTest()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 px-4 py-2 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Trace Packet</span>
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6">
          {/* Quick Scenario Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            {QUICK_TEST_SCENARIOS.map((scenario) => (
              <button
                key={scenario.label}
                type="button"
                onClick={() => {
                  setTestInput(scenario.input);
                  runSingleTest(scenario.input);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                  testInput.domain === scenario.input.domain &&
                  testInput.protocol === scenario.input.protocol &&
                  testInput.appPackage === scenario.input.appPackage
                    ? 'border-teal-600 bg-teal-50 text-teal-800 dark:border-teal-400 dark:bg-teal-950/50 dark:text-teal-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                }`}
              >
                {scenario.label}
              </button>
            ))}
          </div>

          {/* Custom Test Input Form */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <label className="lg:col-span-2 block">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Destination Domain / SNI
              </span>
              <input
                type="text"
                value={testInput.domain}
                onChange={(e) => setTestInput((prev) => ({ ...prev, domain: e.target.value }))}
                placeholder="example.com"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Source App
              </span>
              <select
                value={testInput.appPackage}
                onChange={(e) => setTestInput((prev) => ({ ...prev, appPackage: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
              >
                {state.splitTunnel.apps.map((app) => (
                  <option key={app.id} value={app.packageName}>
                    {app.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Protocol
              </span>
              <select
                value={testInput.protocol}
                onChange={(e) => {
                  const proto = e.target.value as PacketTestInput['protocol'];
                  setTestInput((prev) => ({
                    ...prev,
                    protocol: proto,
                    port: proto === 'HTTP' ? 80 : proto === 'DNS' ? 53 : 443,
                  }));
                }}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
              >
                <option value="TLS">TLS (HTTPS)</option>
                <option value="HTTP">HTTP</option>
                <option value="QUIC">QUIC (UDP 443)</option>
                <option value="DNS">DNS Query</option>
              </select>
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Port
              </span>
              <input
                type="number"
                min={1}
                max={65535}
                value={testInput.port}
                onChange={(e) =>
                  setTestInput((prev) => ({ ...prev, port: Number(e.target.value) || 443 }))
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
              />
            </label>
          </div>

          {/* Active Trace Result */}
          {selectedTrace && (
            <div className="space-y-5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm">
                  <CheckCircle2 className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" />
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {selectedTrace.finalAction}
                  </span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                  <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
                    {selectedTrace.input.domain}:{selectedTrace.input.port}
                  </span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    {selectedTrace.input.protocol}
                  </span>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  DNS: {formatDnsEndpoint(state.dns)} · {selectedTrace.timestamp}
                </span>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-200 dark:border-slate-800 rounded-lg">
                {selectedTrace.steps.map((step, index) => {
                  const meta = OUTCOME_LABELS[step.outcome];
                  return (
                    <div
                      key={`${step.stage}-${index}`}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs tabular-nums text-slate-400">
                            0{index + 1}
                          </span>
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {step.stage}
                          </span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                          <span className="text-slate-600 dark:text-slate-300 truncate">
                            {step.summary}
                          </span>
                        </div>
                        <p className="mt-0.5 pl-6 text-xs text-slate-500 dark:text-slate-400">
                          {step.detail}
                        </p>
                      </div>
                      <span className={`text-xs font-semibold shrink-0 pl-6 sm:pl-0 ${meta.color}`}>
                        {meta.label}
                      </span>
                    </div>
                  );
                })}
              </div>

              <PacketSplitDiagram
                segments={selectedTrace.segments}
                totalBytes={
                  selectedTrace.finalAction === 'QUIC Fallback → TCP'
                    ? 186
                    : selectedTrace.totalPacketBytes
                }
                title={
                  selectedTrace.finalAction === 'QUIC Fallback → TCP'
                    ? 'Resulting Fallback TCP/TLS ClientHello Segmentation'
                    : 'Packet Byte-Stream Output'
                }
              />
            </div>
          )}

          {/* Recent Trace History Table */}
          {traces.length > 1 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80">
              <h4 className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-3">
                Recent Simulated Packets
              </h4>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-4 font-medium">Time</th>
                      <th className="py-2 pr-4 font-medium">Host</th>
                      <th className="py-2 pr-4 font-medium">Protocol</th>
                      <th className="py-2 pr-4 font-medium">App</th>
                      <th className="py-2 font-medium text-right">Outcome</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {traces.slice(0, 8).map((item) => (
                      <tr
                        key={item.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors"
                      >
                        <td className="py-2 pr-4 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {item.timestamp}
                        </td>
                        <td className="py-2 pr-4 font-mono text-slate-900 dark:text-slate-100">
                          {item.input.domain}:{item.input.port}
                        </td>
                        <td className="py-2 pr-4 text-slate-600 dark:text-slate-300">
                          {item.input.protocol}
                        </td>
                        <td className="py-2 pr-4 font-mono text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                          {item.input.appPackage}
                        </td>
                        <td className="py-2 text-right font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                          {item.finalAction}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
