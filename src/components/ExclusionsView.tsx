import { useMemo, useState } from 'react';
import { AlertTriangle, Download, Plus, Trash2 } from 'lucide-react';
import type { DomainExclusion, ExclusionScope, HostsFilterSettings } from '../types/vpn';
import { isValidDomainPattern, matchHostsRule, normalizeDomain } from '../utils/packetEngine';

interface ExclusionsViewProps {
  exclusions: DomainExclusion[];
  hosts: HostsFilterSettings;
  onAddExclusion: (exclusion: DomainExclusion) => void;
  onUpdateExclusion: (id: string, patch: Partial<DomainExclusion>) => void;
  onDeleteExclusion: (id: string) => void;
}

const SCOPE_LABELS: Record<ExclusionScope, string> = {
  full_bypass: 'Full Direct Bypass',
  skip_fragmentation: 'Skip Fragmentation Only',
  skip_filtering: 'Skip Filtering Only',
};

export function ExclusionsView({
  exclusions,
  hosts,
  onAddExclusion,
  onUpdateExclusion,
  onDeleteExclusion,
}: ExclusionsViewProps) {
  const [pattern, setPattern] = useState('');
  const [scope, setScope] = useState<ExclusionScope>('full_bypass');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [showBulk, setShowBulk] = useState(false);

  const conflicts = useMemo(() => {
    const map = new Map<string, string>();
    for (const excl of exclusions) {
      if (!excl.enabled) continue;
      const sampleHost = excl.pattern.replace(/^\*\./, '');
      const match = matchHostsRule(sampleHost, hosts);
      if (match) {
        map.set(excl.id, `${match.matchedRule} (${match.sourceName})`);
      }
    }
    return map;
  }, [exclusions, hosts]);

  const handleAdd = () => {
    const normalized = normalizeDomain(pattern);
    if (!isValidDomainPattern(normalized)) {
      setError('Enter a valid domain, wildcard (*.example.com), or IPv4 address.');
      return;
    }
    if (exclusions.some((e) => e.pattern.toLowerCase() === normalized)) {
      setError('This domain pattern is already in your exclusion list.');
      return;
    }
    setError('');
    onAddExclusion({
      id: `excl-${Date.now()}`,
      pattern: normalized,
      scope,
      note: note.trim(),
      enabled: true,
    });
    setPattern('');
    setNote('');
  };

  const handleBulkAdd = () => {
    const lines = bulkText
      .split(/[\r\n,;]+/)
      .map((l) => normalizeDomain(l))
      .filter((l) => isValidDomainPattern(l));
    const unique = Array.from(new Set(lines)).filter(
      (d) => !exclusions.some((e) => e.pattern.toLowerCase() === d),
    );
    unique.forEach((d, idx) => {
      onAddExclusion({
        id: `excl-bulk-${Date.now()}-${idx}`,
        pattern: d,
        scope,
        note: 'Bulk imported exclusion',
        enabled: true,
      });
    });
    setBulkText('');
    setShowBulk(false);
  };

  const handleExportTxt = () => {
    const text = exclusions.map((e) => `${e.pattern}\t# ${e.scope}${e.note ? ` - ${e.note}` : ''}`).join('\n');
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'packetbridge-exclusions.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            URL & Domain Whitelist
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Whitelist full URLs, domains, or wildcards to bypass content filtering and/or packet modification. Full URLs are normalized to their hostname for Android VpnService SNI and DNS matching.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowBulk((v) => !v)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131922] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {showBulk ? 'Hide Bulk Import' : 'Bulk Import'}
          </button>
          <button
            type="button"
            onClick={handleExportTxt}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131922] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export .txt</span>
          </button>
        </div>
      </div>

      {/* Add Exclusion Form */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <label className="md:col-span-4 block">
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              URL, Domain, or Wildcard
            </span>
            <input
              type="text"
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
              placeholder="https://example.com or *.site.org"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
            />
          </label>

          <label className="md:col-span-3 block">
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Whitelist Scope
            </span>
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value as ExclusionScope)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
            >
              {Object.entries(SCOPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>

          <label className="md:col-span-3 block">
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Note (optional)
            </span>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Reason for exclusion"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
            />
          </label>

          <button
            type="button"
            onClick={handleAdd}
            className="md:col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 px-4 py-2 text-sm font-medium text-white transition-colors min-h-[38px] cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Whitelist</span>
          </button>
        </div>

        {error && <p className="text-xs text-red-700 dark:text-red-400">{error}</p>}

        {showBulk && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-2">
            <textarea
              rows={4}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={'Paste domains separated by newlines or commas:\n*.internal.corp\nportal.example.org'}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={handleBulkAdd}
              className="rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 px-4 py-2 text-xs font-medium text-white transition-colors cursor-pointer"
            >
              Add Valid Patterns
            </button>
          </div>
        )}
      </div>

      {/* Exclusions List */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
            Whitelisted URLs & Domains
          </span>
          <span className="tabular-nums">
            {exclusions.filter((e) => e.enabled).length} enabled / {exclusions.length} total
          </span>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {exclusions.map((item) => {
            const conflictRule = conflicts.get(item.id);
            return (
              <div
                key={item.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    onChange={(e) => onUpdateExclusion(item.id, { enabled: e.target.checked })}
                    className="mt-1 h-4 w-4 rounded accent-teal-700 shrink-0 cursor-pointer"
                    aria-label={`Toggle ${item.pattern}`}
                  />
                  <div className="min-w-0">
                    <div className="font-mono text-sm font-medium text-slate-900 dark:text-slate-100">
                      {item.pattern}
                    </div>
                    {item.note && (
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {item.note}
                      </div>
                    )}
                    {conflictRule && (
                      <div className="mt-1 inline-flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          Also in blocklist {conflictRule} — exclusion takes precedence.
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 pl-7 sm:pl-0 shrink-0">
                  <select
                    value={item.scope}
                    onChange={(e) =>
                      onUpdateExclusion(item.id, { scope: e.target.value as ExclusionScope })
                    }
                    className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
                  >
                    {Object.entries(SCOPE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => onDeleteExclusion(item.id)}
                    className="p-2 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
                    aria-label={`Delete ${item.pattern}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
          {exclusions.length === 0 && (
            <div className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No whitelisted URLs or domains yet. Add a site above to bypass filtering or packet modification.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
