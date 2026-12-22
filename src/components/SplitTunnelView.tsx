import { useMemo, useState } from 'react';
import { Check, Copy, Plus, Search, Trash2 } from 'lucide-react';
import type {
  AndroidAppEntry,
  SplitTunnelMode,
  SplitTunnelSettings,
  VpnConfigState,
} from '../types/vpn';
import { buildSplitTunnelSnippet } from '../utils/androidCodeGen';
import { isValidAndroidPackage } from '../utils/packetEngine';

interface SplitTunnelViewProps {
  state: VpnConfigState;
  onUpdateSplitTunnel: (patch: Partial<SplitTunnelSettings>) => void;
  onToggleApp: (appId: string) => void;
  onAddCustomApp: (app: AndroidAppEntry) => void;
  onRemoveCustomApp: (appId: string) => void;
}

const CATEGORIES = ['All', 'Browsers', 'Messaging', 'Media', 'Banking', 'System', 'Utilities', 'Custom'] as const;

export function SplitTunnelView({
  state,
  onUpdateSplitTunnel,
  onToggleApp,
  onAddCustomApp,
  onRemoveCustomApp,
}: SplitTunnelViewProps) {
  const { splitTunnel } = state;
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [customName, setCustomName] = useState('');
  const [customPackage, setCustomPackage] = useState('');
  const [customError, setCustomError] = useState('');
  const [copied, setCopied] = useState(false);

  const filteredApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    return splitTunnel.apps.filter((app) => {
      if (category !== 'All' && app.category !== category) return false;
      if (!q) return true;
      return (
        app.name.toLowerCase().includes(q) ||
        app.packageName.toLowerCase().includes(q)
      );
    });
  }, [splitTunnel.apps, search, category]);

  const selectedCount = splitTunnel.apps.filter((a) => a.selected).length;
  const kotlinSnippet = useMemo(() => buildSplitTunnelSnippet(state), [state]);

  const handleAddCustom = () => {
    const pkg = customPackage.trim();
    if (!isValidAndroidPackage(pkg)) {
      setCustomError('Use a valid Android package name (e.g. com.example.myapp).');
      return;
    }
    if (splitTunnel.apps.some((a) => a.packageName === pkg)) {
      setCustomError('That package name is already in the list.');
      return;
    }
    setCustomError('');
    onAddCustomApp({
      id: `custom-app-${Date.now()}`,
      name: customName.trim() || pkg.split('.').slice(-1)[0],
      packageName: pkg,
      category: 'Custom',
      uid: 10300 + splitTunnel.apps.length,
      isCustom: true,
      selected: true,
    });
    setCustomName('');
    setCustomPackage('');
  };

  const handleCopySnippet = async () => {
    try {
      await navigator.clipboard.writeText(kotlinSnippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            App Split Tunneling
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Choose installed Android apps to bypass the local VPN service entirely or restrict the tunnel to selected packages.
          </p>
        </div>

        <label className="inline-flex items-center gap-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131922] px-4 py-2.5 text-sm font-medium cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={splitTunnel.enabled}
            onChange={(e) => onUpdateSplitTunnel({ enabled: e.target.checked })}
            className="h-4 w-4 rounded accent-teal-700"
          />
          <span className="text-slate-900 dark:text-slate-100 whitespace-nowrap">
            {splitTunnel.enabled ? 'Split Tunnel Active' : 'Split Tunnel Off'}
          </span>
        </label>
      </div>

      {/* Mode Switcher */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="inline-flex flex-wrap gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
          {(
            [
              { id: 'bypass_selected', label: 'Bypass Selected (Disallowed)' },
              { id: 'route_only_selected', label: 'Route Only Selected (Allowed)' },
            ] as Array<{ id: SplitTunnelMode; label: string }>
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => onUpdateSplitTunnel({ mode: mode.id })}
              className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                splitTunnel.mode === mode.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        <div className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {selectedCount} apps selected
          </span>
          <span aria-hidden="true" className="mx-2">·</span>
          <span>
            {splitTunnel.mode === 'bypass_selected'
              ? 'Uses VpnService.Builder.addDisallowedApplication()'
              : 'Uses VpnService.Builder.addAllowedApplication()'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Apps List */}
        <div className="xl:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search app name or package..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[480px] overflow-y-auto utility-scroll">
            {filteredApps.map((app) => {
              const effectiveState = !splitTunnel.enabled
                ? 'Tunneled'
                : splitTunnel.mode === 'bypass_selected'
                  ? app.selected
                    ? 'Bypassed'
                    : 'Tunneled'
                  : app.selected
                    ? 'Tunneled'
                    : 'Bypassed';

              return (
                <div
                  key={app.id}
                  onClick={() => onToggleApp(app.id)}
                  className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={app.selected}
                      onChange={() => onToggleApp(app.id)}
                      onClick={(e) => e.stopPropagation()}
                      className="h-4 w-4 rounded accent-teal-700 shrink-0 cursor-pointer"
                      aria-label={`Select ${app.name}`}
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {app.name}
                      </div>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                        {app.packageName} · {app.category} · UID {app.uid}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-xs font-medium ${
                        effectiveState === 'Bypassed'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-teal-700 dark:text-teal-400'
                      }`}
                    >
                      {effectiveState}
                    </span>
                    {app.isCustom && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveCustomApp(app.id);
                        }}
                        className="p-1.5 rounded text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                        aria-label={`Remove ${app.packageName}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {filteredApps.length === 0 && (
              <div className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No apps match your search filter.
              </div>
            )}
          </div>
        </div>

        {/* Add Custom Package + Generated Builder Snippet */}
        <div className="xl:col-span-4 space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Add Custom Package Name
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Include sideloaded or internal Android apps in your split-tunnel configuration.
            </p>
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="Display name (optional)"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            />
            <input
              type="text"
              value={customPackage}
              onChange={(e) => setCustomPackage(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAddCustom()}
              placeholder="com.example.myapp"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
            />
            {customError && <p className="text-xs text-red-700 dark:text-red-400">{customError}</p>}
            <button
              type="button"
              onClick={handleAddCustom}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 px-3.5 py-2 text-xs font-medium text-white transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Package</span>
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                VpnService.Builder Snippet
              </h3>
              <button
                type="button"
                onClick={handleCopySnippet}
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <pre className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0E1319] p-3 text-[11px] leading-relaxed font-mono text-slate-700 dark:text-slate-300 overflow-x-auto utility-scroll max-h-60">
              {kotlinSnippet}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
