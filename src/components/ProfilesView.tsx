import { useMemo, useState } from 'react';
import { Check, Copy, Plus, Trash2 } from 'lucide-react';
import type {
  FragmentMethod,
  HttpHostMixMode,
  RoutingProfile,
  SplitPositionMode,
} from '../types/vpn';
import { computePacketSegments } from '../utils/packetEngine';
import { PacketSplitDiagram } from './PacketSplitDiagram';

interface ProfilesViewProps {
  profiles: RoutingProfile[];
  activeProfileId: string;
  onSelectProfile: (id: string) => void;
  onSaveProfile: (profile: RoutingProfile) => void;
  onDeleteProfile: (id: string) => void;
}

const METHOD_LABELS: Record<FragmentMethod, string> = {
  none: 'Direct (No Modification)',
  tcp_split: 'TCP Split',
  tls_rec_split: 'TLS Record Split',
  disorder: 'Out-of-Order Disorder',
  fake_ttl: 'Decoy Packet + TTL',
  oob_byte: 'OOB Urgent Byte + Split',
};

const SPLIT_MODE_LABELS: Record<SplitPositionMode, string> = {
  sni_midpoint: 'SNI Midpoint',
  byte_offset: 'Fixed Byte Offset',
  host_header: 'HTTP Host Header',
  random: 'Random Offset',
};

const HOST_MIX_LABELS: Record<HttpHostMixMode, string> = {
  normal: 'Normal (Host:)',
  mixed_case: 'Mixed Case (hOsT:)',
  space_before_colon: 'Space Before Colon',
};

export function ProfilesView({
  profiles,
  activeProfileId,
  onSelectProfile,
  onSaveProfile,
  onDeleteProfile,
}: ProfilesViewProps) {
  const activeProfile =
    profiles.find((p) => p.id === activeProfileId) || profiles[0];

  const [draft, setDraft] = useState<RoutingProfile>(activeProfile);
  const [portsText, setPortsText] = useState(activeProfile.ports.join(', '));
  const [previewMode, setPreviewMode] = useState<'TLS' | 'HTTP'>('TLS');
  const [savedNotice, setSavedNotice] = useState('');

  const loadProfileIntoEditor = (profile: RoutingProfile) => {
    setDraft(profile);
    setPortsText(profile.ports.join(', '));
    setSavedNotice('');
  };

  const handleSelectProfile = (profile: RoutingProfile) => {
    onSelectProfile(profile.id);
    loadProfileIntoEditor(profile);
  };

  const handleCreateCustom = () => {
    const newProfile: RoutingProfile = {
      ...activeProfile,
      id: `custom-${Date.now()}`,
      name: `Custom Profile ${profiles.filter((p) => !p.isBuiltIn).length + 1}`,
      description: 'User-defined packet fragmentation and TCP/TLS routing profile.',
      isBuiltIn: false,
    };
    onSaveProfile(newProfile);
    loadProfileIntoEditor(newProfile);
    setSavedNotice('Created new custom profile.');
  };

  const handleDuplicate = (profile: RoutingProfile) => {
    const copy: RoutingProfile = {
      ...profile,
      id: `custom-${Date.now()}`,
      name: `${profile.name} (Copy)`,
      isBuiltIn: false,
    };
    onSaveProfile(copy);
    loadProfileIntoEditor(copy);
    setSavedNotice('Duplicated profile for editing.');
  };

  const handleSave = () => {
    const parsedPorts = portsText
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 65535);
    const updated: RoutingProfile = {
      ...draft,
      name: draft.name.trim() || 'Untitled Profile',
      ports: parsedPorts.length > 0 ? Array.from(new Set(parsedPorts)) : [443],
    };
    onSaveProfile(updated);
    setDraft(updated);
    setPortsText(updated.ports.join(', '));
    setSavedNotice('Saved and activated profile.');
    setTimeout(() => setSavedNotice(''), 2500);
  };

  const segments = useMemo(
    () => computePacketSegments(draft, previewMode === 'TLS' ? 186 : 148, previewMode === 'TLS'),
    [draft, previewMode],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Packet Fragmentation & TCP/TLS Profiles
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Choose a built-in connection optimization profile or customize exact split offsets, decoy TTL, OOB bytes, and MTU parameters.
          </p>
        </div>
        <button
          type="button"
          onClick={handleCreateCustom}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400 px-4 py-2 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span>New Custom Profile</span>
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Built-in & Custom Profile List */}
        <div className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] divide-y divide-slate-100 dark:divide-slate-800/80 overflow-hidden">
          {profiles.map((profile) => {
            const isActive = profile.id === activeProfileId;
            const isEditing = profile.id === draft.id;
            return (
              <div
                key={profile.id}
                onClick={() => handleSelectProfile(profile)}
                className={`p-4 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-teal-50/70 dark:bg-teal-950/25'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      <span className="truncate">{profile.name}</span>
                      {isActive && (
                        <Check className="h-4 w-4 text-teal-700 dark:text-teal-400 shrink-0" />
                      )}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {profile.isBuiltIn ? 'Built-in' : 'Custom'} · {METHOD_LABELS[profile.method]} · MTU {profile.mtu}
                    </div>
                  </div>
                  <div
                    className="flex items-center gap-1 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => handleDuplicate(profile)}
                      title="Duplicate as custom profile"
                      className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    {!profile.isBuiltIn && profiles.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteProfile(profile.id);
                          const fallback = profiles.find((p) => p.id !== profile.id) || profiles[0];
                          loadProfileIntoEditor(fallback);
                        }}
                        title="Delete custom profile"
                        className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {profile.description}
                </p>
                {isEditing && !isActive && (
                  <p className="mt-1.5 text-xs font-medium text-teal-700 dark:text-teal-400">
                    Loaded in editor
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {/* Manual Parameter Editor + Live Diagram */}
        <div className="xl:col-span-7 space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Manual Parameters
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Editing: {draft.name} ({draft.isBuiltIn ? 'saving updates this profile locally' : 'custom profile'})
                </p>
              </div>
              <div className="flex items-center gap-2">
                {savedNotice && (
                  <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    {savedNotice}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleSave}
                  className="rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white px-4 py-2 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Apply & Save
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block sm:col-span-2">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Profile Name
                </span>
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Fragmentation Method
                </span>
                <select
                  value={draft.method}
                  onChange={(e) => setDraft({ ...draft, method: e.target.value as FragmentMethod })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                >
                  {Object.entries(METHOD_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Split Position Mode
                </span>
                <select
                  value={draft.splitMode}
                  onChange={(e) =>
                    setDraft({ ...draft, splitMode: e.target.value as SplitPositionMode })
                  }
                  disabled={draft.method === 'none'}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                >
                  {Object.entries(SPLIT_MODE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">
                    Segment / Chunk Size
                  </span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {draft.segmentSize} B
                  </span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={128}
                  step={2}
                  value={draft.segmentSize}
                  onChange={(e) => setDraft({ ...draft, segmentSize: Number(e.target.value) })}
                  className="w-full accent-teal-700 dark:accent-teal-400"
                />
              </label>

              <label className="block">
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">
                    Fragment Count
                  </span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {draft.fragmentCount} parts
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={8}
                  step={1}
                  value={draft.fragmentCount}
                  onChange={(e) => setDraft({ ...draft, fragmentCount: Number(e.target.value) })}
                  className="w-full accent-teal-700 dark:accent-teal-400"
                />
              </label>

              <label className="block">
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">
                    Inter-Packet Delay
                  </span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {draft.delayMs} ms
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={25}
                  step={1}
                  value={draft.delayMs}
                  onChange={(e) => setDraft({ ...draft, delayMs: Number(e.target.value) })}
                  className="w-full accent-teal-700 dark:accent-teal-400"
                />
              </label>

              <label className="block">
                <div className="flex justify-between text-xs mb-1">
                  <span className="font-medium text-slate-600 dark:text-slate-400">
                    TUN Interface MTU
                  </span>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {draft.mtu} B
                  </span>
                </div>
                <input
                  type="range"
                  min={1280}
                  max={1500}
                  step={10}
                  value={draft.mtu}
                  onChange={(e) => setDraft({ ...draft, mtu: Number(e.target.value) })}
                  className="w-full accent-teal-700 dark:accent-teal-400"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Byte Split Offset
                </span>
                <input
                  type="number"
                  min={0}
                  max={512}
                  value={draft.splitOffset}
                  onChange={(e) => setDraft({ ...draft, splitOffset: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Decoy Fake TTL (0 = off)
                </span>
                <input
                  type="number"
                  min={0}
                  max={16}
                  value={draft.fakeTtl}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      fakeTtl: Math.min(16, Math.max(0, Number(e.target.value) || 0)),
                    })
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  HTTP Host Header Handling
                </span>
                <select
                  value={draft.httpHostMix}
                  onChange={(e) =>
                    setDraft({ ...draft, httpHostMix: e.target.value as HttpHostMixMode })
                  }
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                >
                  {Object.entries(HOST_MIX_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Target TCP Ports (comma separated)
                </span>
                <input
                  type="text"
                  value={portsText}
                  onChange={(e) => setPortsText(e.target.value)}
                  placeholder="80, 443, 8443"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0E1319] px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-6 pt-3 border-t border-slate-100 dark:border-slate-800/80 text-sm">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.tlsRecordSplit}
                  onChange={(e) => setDraft({ ...draft, tlsRecordSplit: e.target.checked })}
                  className="h-4 w-4 rounded accent-teal-700"
                />
                <span className="text-slate-700 dark:text-slate-300">TLS Record Split</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.oobByte}
                  onChange={(e) => setDraft({ ...draft, oobByte: e.target.checked })}
                  className="h-4 w-4 rounded accent-teal-700"
                />
                <span className="text-slate-700 dark:text-slate-300">Send OOB Urgent Byte</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.autoTtl}
                  onChange={(e) => setDraft({ ...draft, autoTtl: e.target.checked })}
                  className="h-4 w-4 rounded accent-teal-700"
                />
                <span className="text-slate-700 dark:text-slate-300">Auto-TTL Estimation</span>
              </label>
            </div>
          </div>

          {/* Live Byte-Stream Visualizer */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131922] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Live Segmentation Preview
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Updates instantly as you modify split parameters above.
                </p>
              </div>
              <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
                {(['TLS', 'HTTP'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPreviewMode(mode)}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      previewMode === mode
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {mode === 'TLS' ? 'TLS 1.3 ClientHello' : 'HTTP Request'}
                  </button>
                ))}
              </div>
            </div>

            <PacketSplitDiagram
              segments={segments}
              totalBytes={previewMode === 'TLS' ? 186 : 148}
              title={
                previewMode === 'TLS'
                  ? 'Sample TLS 1.3 ClientHello (186 bytes · SNI at 38–64B)'
                  : 'Sample HTTP/1.1 GET Request (148 bytes · Host header at 18–40B)'
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
}
