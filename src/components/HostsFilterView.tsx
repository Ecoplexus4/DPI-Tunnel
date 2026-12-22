import { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  FileUp,
  Globe,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  DomainExclusion,
  FilterBlockAction,
  FilterMatchMode,
  HostsFilterSettings,
  HostsSource,
} from '../types/vpn';
import {
  getActiveHostsCount,
  isValidDomainPattern,
  matchExclusion,
  matchHostsRule,
  normalizeDomain,
  parseHostsText,
} from '../utils/packetEngine';

interface HostsFilterViewProps {
  hosts: HostsFilterSettings;
  exclusions: DomainExclusion[];
  onUpdateHosts: (patch: Partial<HostsFilterSettings>) => void;
  onAddSource: (source: HostsSource) => void;
  onToggleSource: (id: string) => void;
  onDeleteSource: (id: string) => void;
  onUpdateSourceRules: (id: string, rules: string[]) => void;
  onAddManualDomain: (domain: string) => void;
  onRemoveManualDomain: (domain: string) => void;
  onAddExclusion: (exclusion: DomainExclusion) => void;
  onOpenWhitelist: () => void;
}

export function HostsFilterView({
  hosts,
  exclusions,
  onUpdateHosts,
  onAddSource,
  onToggleSource,
  onDeleteSource,
  onUpdateSourceRules,
  onAddManualDomain,
  onRemoveManualDomain,
  onAddExclusion,
  onOpenWhitelist,
}: HostsFilterViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [urlName, setUrlName] = useState('');
  const [urlValue, setUrlValue] = useState('');
  const [urlInterval, setUrlInterval] = useState<'6h' | '12h' | '24h' | '7d'>('24h');
  const [urlStatus, setUrlStatus] = useState<{ kind: 'idle' | 'loading' | 'ok' | 'error'; message: string }>({
    kind: 'idle',
    message: '',
  });

  const [pasteName, setPasteName] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [whitelistInput, setWhitelistInput] = useState('');
  const [whitelistNotice, setWhitelistNotice] = useState('');
  const [importFeedback, setImportFeedback] = useState('');

  const [manualInput, setManualInput] = useState('');
  const [manualError, setManualError] = useState('');

  const [ruleSearch, setRuleSearch] = useState('');
  const [testDomain, setTestDomain] = useState('ads.tracker.net');

  const totalUniqueRules = useMemo(() => getActiveHostsCount(hosts), [hosts]);

  const allSearchableRules = useMemo(() => {
    const entries: Array<{ domain: string; source: string; isManual: boolean }> = [];
    for (const d of hosts.manualBlockedDomains) {
      entries.push({ domain: d, source: 'Manual Block Rules', isManual: true });
    }
    for (const s of hosts.sources) {
      if (!s.enabled) continue;
      for (const d of s.rules) {
        entries.push({ domain: d, source: s.name, isManual: false });
      }
    }
    const q = ruleSearch.trim().toLowerCase();
    return q
      ? entries.filter((e) => e.domain.includes(q) || e.source.toLowerCase().includes(q))
      : entries;
  }, [hosts, ruleSearch]);

  const testResult = useMemo(() => {
    const cleaned = normalizeDomain(testDomain);
    if (!cleaned) return null;
    const excl = matchExclusion(cleaned, exclusions);
    const rule = matchHostsRule(cleaned, hosts);
    return { domain: cleaned, excl, rule };
  }, [testDomain, exclusions, hosts]);

  const handleFileImport = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      const parsed = parseHostsText(content);
      if (parsed.domains.length === 0) {
        setImportFeedback('No valid host entries found in file.');
        return;
      }
      onAddSource({
        id: `file-${Date.now()}`,
        name: file.name.replace(/\.(txt|hosts|list)$/i, ''),
        category: 'Custom File',
        sourceType: 'file',
        enabled: true,
        rules: parsed.domains,
        lastUpdated: new Date().toISOString().slice(0, 10),
      });
      setImportFeedback(
        `Imported ${parsed.domains.length} unique rules from ${file.name} (${parsed.duplicates} duplicates, ${parsed.skippedLines} skipped).`,
      );
    };
    reader.readAsText(file);
  };

  const handlePasteImport = () => {
    const parsed = parseHostsText(pasteText);
    if (parsed.domains.length === 0) {
      setImportFeedback('Paste at least one valid domain or hosts line (e.g., 0.0.0.0 ads.example.com).');
      return;
    }
    onAddSource({
      id: `paste-${Date.now()}`,
      name: pasteName.trim() || 'Pasted Hosts List',
      category: 'Custom File',
      sourceType: 'file',
      enabled: true,
      rules: parsed.domains,
      lastUpdated: new Date().toISOString().slice(0, 10),
    });
    setPasteName('');
    setPasteText('');
    setImportFeedback(
      `Added ${parsed.domains.length} unique rules (${parsed.duplicates} duplicates removed).`,
    );
  };

  const handleAddUrlSource = async () => {
    const trimmedUrl = urlValue.trim();
    try {
      const parsed = new URL(trimmedUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('Invalid protocol');
    } catch {
      setUrlStatus({ kind: 'error', message: 'Enter a valid http:// or https:// blocklist URL.' });
      return;
    }

    setUrlStatus({ kind: 'loading', message: 'Fetching remote blocklist...' });
    let fetchedRules: string[] = [];
    let note = '';

    try {
      const res = await fetch(trimmedUrl, { method: 'GET' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const parsed = parseHostsText(text);
      fetchedRules = parsed.domains.slice(0, 5000);
      note = `Fetched ${parsed.domains.length} rules${parsed.domains.length > 5000 ? ' (stored first 5,000 in browser)' : ''}.`;
    } catch {
      note =
        'URL saved for Android sync (browser CORS prevented live preview download; paste raw list below if you want local rules immediately).';
    }

    onAddSource({
      id: `url-${Date.now()}`,
      name: urlName.trim() || new URL(trimmedUrl).hostname,
      category: 'Remote URL',
      sourceType: 'url',
      url: trimmedUrl,
      enabled: true,
      rules: fetchedRules,
      lastUpdated: new Date().toISOString().slice(0, 10),
      updateInterval: urlInterval,
    });

    setUrlName('');
    setUrlValue('');
    setUrlStatus({ kind: 'ok', message: note });
  };

  const handleRefreshUrl = async (source: HostsSource) => {
    if (!source.url) return;
    setUrlStatus({ kind: 'loading', message: `Refreshing ${source.name}...` });
    try {
      const res = await fetch(source.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const parsed = parseHostsText(text);
      onUpdateSourceRules(source.id, parsed.domains.slice(0, 5000));
      setUrlStatus({ kind: 'ok', message: `Refreshed ${source.name}: ${parsed.domains.length} rules parsed.` });
    } catch {
      setUrlStatus({
        kind: 'error',
        message: `Could not refresh ${source.name} in browser due to CORS or network error. Android VpnService fetches it natively without CORS restrictions.`,
      });
    }
  };

  const handleAddManual = () => {
    const clean = normalizeDomain(manualInput);
    if (!isValidDomainPattern(clean)) {
      setManualError('Enter a valid hostname (e.g., tracker.example.com).');
      return;
    }
    setManualError('');
    onAddManualDomain(clean);
    setManualInput('');
  };

  const handleQuickWhitelist = () => {
    const clean = normalizeDomain(whitelistInput);
    if (!isValidDomainPattern(clean)) {
      setWhitelistNotice('Enter a valid URL or domain (e.g., https://example.com or *.site.org).');
      return;
    }
    if (exclusions.some((e) => e.pattern.toLowerCase() === clean)) {
      setWhitelistNotice(`${clean} is already in your URL Whitelist.`);
      return;
    }
    onAddExclusion({
      id: `excl-${Date.now()}`,
      pattern: clean,
      scope: 'full_bypass',
      note: 'Whitelisted from Hosts Filter',
      enabled: true,
    });
    setWhitelistInput('');
    setWhitelistNotice(`Whitelisted ${clean} (full direct bypass, overrides blocklists).`);
  };

  return (
    <div className="space-y-6">
      {/* Header & Global Controls */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Hosts-Based Content Filtering
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Operates concurrently with packet fragmentation. Import custom hosts files or subscribe to blocklist URLs.
          </p>
        </div>

        <label className="inline-flex items-center gap-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131922] px-4 py-2.5 text-sm font-medium cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={hosts.enabled}
            onChange={(e) => onUpdateHosts({ enabled: e.target.checked })}
            className="h-4 w-4 rounded accent-teal-700"
          />
          <span className="text-slate-900 dark:text-slate-100 whitespace-nowrap">
            {hosts.enabled ? 'Filtering Enabled' : 'Filtering Disabled'}
          </span>
        </label>
      </div>

      {/* Filter Engine Settings + Live Tester */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Active Unique Rules</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {totalUniqueRules}
            </div>
            <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {hosts.sources.filter((s) => s.enabled).length} of {hosts.sources.length} lists active
            </div>
          </div>

          <label className="block">
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Match Scope
            </span>
            <select
              value={hosts.matchMode}
              onChange={(e) => onUpdateHosts({ matchMode: e.target.value as FilterMatchMode })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="subdomains">Exact + Subdomains</option>
              <option value="exact">Exact Host Only</option>
            </select>
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Block Response
            </span>
            <select
              value={hosts.blockAction}
              onChange={(e) => onUpdateHosts({ blockAction: e.target.value as FilterBlockAction })}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="nxdomain">Synthetic NXDOMAIN</option>
              <option value="zero_ip">0.0.0.0 / :: Sinkhole</option>
              <option value="tcp_rst">TCP RST Drop</option>
            </select>
          </label>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5 flex flex-col justify-between gap-2">
          <label className="block">
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
              Test Domain Against Concurrent Filter
            </span>
            <input
              type="text"
              value={testDomain}
              onChange={(e) => setTestDomain(e.target.value)}
              placeholder="e.g. ads.tracker.net"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
            />
          </label>
          {testResult && (
            <div className="text-xs leading-relaxed">
              {testResult.excl && (testResult.excl.scope === 'full_bypass' || testResult.excl.scope === 'skip_filtering') ? (
                <span className="font-medium text-teal-700 dark:text-teal-400">
                  Allowed by exclusion rule "{testResult.excl.pattern}" (overrides blocklists).
                </span>
              ) : testResult.rule ? (
                <span className="font-medium text-red-700 dark:text-red-400">
                  Blocked · matched "{testResult.rule.matchedRule}" ({testResult.rule.sourceName}).
                </span>
              ) : (
                <span className="font-medium text-emerald-700 dark:text-emerald-400">
                  Allowed · no matching blocklist rule.
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Blocklist Sources & Importers */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Configured Hosts Lists
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {hosts.sources.length} sources
            </span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {hosts.sources.map((source) => (
              <div
                key={source.id}
                className="px-5 py-4 flex items-start justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <input
                    type="checkbox"
                    checked={source.enabled}
                    onChange={() => onToggleSource(source.id)}
                    className="mt-1 h-4 w-4 rounded accent-teal-700 shrink-0 cursor-pointer"
                    aria-label={`Toggle ${source.name}`}
                  />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {source.name}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2">
                      <span>{source.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{source.rules.length} rules</span>
                      <span aria-hidden="true">·</span>
                      <span>Updated {source.lastUpdated}</span>
                      {source.updateInterval && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Sync {source.updateInterval}</span>
                        </>
                      )}
                    </div>
                    {source.url && (
                      <div className="mt-1 text-xs font-mono text-slate-400 dark:text-slate-500 truncate max-w-md">
                        {source.url}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {source.sourceType === 'url' && (
                    <button
                      type="button"
                      onClick={() => handleRefreshUrl(source)}
                      title="Refresh remote list"
                      className="p-2 rounded-md text-slate-400 hover:text-teal-700 hover:bg-slate-100 dark:hover:text-teal-400 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onDeleteSource(source.id)}
                    title="Remove hosts list"
                    className="p-2 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Import File / Add URL / Paste */}
        <div className="xl:col-span-5 space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <FileUp className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <span>Import Hosts File</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Supports standard <code className="font-mono">0.0.0.0 domain</code>, <code className="font-mono">127.0.0.1</code>, AdBlock <code className="font-mono">||domain^</code>, and plain domain lists.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.hosts,.list"
              onChange={(e) => {
                handleFileImport(e.target.files?.[0]);
                e.target.value = '';
              }}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-teal-600 dark:hover:border-teal-400 py-4 px-4 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
            >
              Choose .txt / .hosts file from device
            </button>

            <div className="pt-2 space-y-2 border-t border-slate-100 dark:border-slate-800/80">
              <input
                type="text"
                value={pasteName}
                onChange={(e) => setPasteName(e.target.value)}
                placeholder="List name (optional)"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
              <textarea
                rows={3}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={'0.0.0.0 ads.example.com\n||tracker.example.org^'}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={handlePasteImport}
                className="rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white px-3.5 py-1.5 text-xs font-medium text-white transition-colors cursor-pointer"
              >
                Parse & Add List
              </button>
              {importFeedback && (
                <p className="text-xs text-teal-700 dark:text-teal-400">{importFeedback}</p>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Globe className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <span>Add Blocklist URL</span>
            </h3>
            <div className="space-y-2.5">
              <input
                type="text"
                value={urlName}
                onChange={(e) => setUrlName(e.target.value)}
                placeholder="Label (e.g. StevenBlack Unified)"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
              <input
                type="url"
                value={urlValue}
                onChange={(e) => setUrlValue(e.target.value)}
                placeholder="https://raw.githubusercontent.com/.../hosts"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
              <div className="flex items-center gap-2">
                <select
                  value={urlInterval}
                  onChange={(e) => setUrlInterval(e.target.value as '6h' | '12h' | '24h' | '7d')}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                >
                  <option value="6h">Sync every 6h</option>
                  <option value="12h">Sync every 12h</option>
                  <option value="24h">Sync daily</option>
                  <option value="7d">Sync weekly</option>
                </select>
                <button
                  type="button"
                  onClick={handleAddUrlSource}
                  className="flex-1 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 px-3.5 py-2 text-xs font-medium text-white transition-colors cursor-pointer"
                >
                  Subscribe URL
                </button>
              </div>
              {urlStatus.message && (
                <p
                  className={`text-xs leading-relaxed ${
                    urlStatus.kind === 'error'
                      ? 'text-red-700 dark:text-red-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {urlStatus.message}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Manual Rules & Live Search */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex-1 flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={manualInput}
              onChange={(e) => setManualInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAddManual()}
              placeholder="Manually block domain (e.g. tracking.site.com)"
              className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
            />
            <button
              type="button"
              onClick={handleAddManual}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white px-4 py-2 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Rule</span>
            </button>
          </div>

          <div className="relative sm:w-64">
            <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={ruleSearch}
              onChange={(e) => setRuleSearch(e.target.value)}
              placeholder="Search active rules..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>
        {manualError && <p className="text-xs text-red-700 dark:text-red-400">{manualError}</p>}

        <div className="max-h-72 overflow-y-auto utility-scroll divide-y divide-slate-100 dark:divide-slate-800/70 border border-slate-200 dark:border-slate-800 rounded-lg">
          {allSearchableRules.slice(0, 120).map((entry) => (
            <div
              key={`${entry.source}-${entry.domain}`}
              className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/30"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="font-mono text-slate-900 dark:text-slate-100 truncate">
                  {entry.domain}
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                <span className="text-slate-500 dark:text-slate-400 truncate">
                  {entry.source}
                </span>
              </div>
              {entry.isManual && (
                <button
                  type="button"
                  onClick={() => onRemoveManualDomain(entry.domain)}
                  className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                  aria-label={`Remove ${entry.domain}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
          {allSearchableRules.length === 0 && (
            <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No active rules match your search.
            </div>
          )}
        </div>
      </div>

      {/* Quick URL Whitelist Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <ShieldCheck className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            <span>Quick URL Whitelist</span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span className="text-xs font-normal text-slate-500 dark:text-slate-400 tabular-nums">
              {exclusions.filter((e) => e.enabled).length} whitelisted
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenWhitelist}
            className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline self-start sm:self-auto cursor-pointer"
          >
            <span>Manage full URL Whitelist</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={whitelistInput}
            onChange={(e) => setWhitelistInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleQuickWhitelist()}
            placeholder="https://trusted-site.com or *.example.org"
            className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={handleQuickWhitelist}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 px-4 py-2 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add to Whitelist</span>
          </button>
        </div>
        {whitelistNotice && (
          <p className="text-xs text-teal-700 dark:text-teal-400">{whitelistNotice}</p>
        )}
      </div>
    </div>
  );
}
