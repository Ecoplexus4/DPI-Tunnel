import { useState } from 'react';
import {
  Activity,
  Code2,
  GlobeLock,
  Layers,
  Menu,
  Moon,
  Power,
  RotateCcw,
  ShieldBan,
  ShieldCheck,
  Split,
  Sun,
  X,
} from 'lucide-react';
import { AndroidCodeView } from './components/AndroidCodeView';
import { DnsQuicView } from './components/DnsQuicView';
import { ExclusionsView } from './components/ExclusionsView';
import { HostsFilterView } from './components/HostsFilterView';
import { OverviewView } from './components/OverviewView';
import { ProfilesView } from './components/ProfilesView';
import { SplitTunnelView } from './components/SplitTunnelView';
import { useVpnStore } from './hooks/useVpnStore';
import type { AppTab } from './types/vpn';

const NAV_ITEMS: Array<{ id: AppTab; label: string; shortLabel: string; icon: typeof Activity }> = [
  { id: 'overview', label: 'Tunnel Overview', shortLabel: 'Tunnel', icon: Activity },
  { id: 'profiles', label: 'Routing Profiles', shortLabel: 'Profiles', icon: Layers },
  { id: 'hosts', label: 'Hosts Filter', shortLabel: 'Hosts', icon: ShieldBan },
  { id: 'exclusions', label: 'URL Whitelist', shortLabel: 'Whitelist', icon: ShieldCheck },
  { id: 'split-tunnel', label: 'App Split Tunnel', shortLabel: 'Apps', icon: Split },
  { id: 'dns-quic', label: 'DNS & QUIC Control', shortLabel: 'DNS/QUIC', icon: GlobeLock },
  { id: 'android-code', label: 'Android Export', shortLabel: 'Export', icon: Code2 },
];

const MOBILE_PRIMARY_TABS: AppTab[] = ['overview', 'profiles', 'hosts', 'dns-quic'];

export default function App() {
  const store = useVpnStore();
  const { state } = store;
  const [activeTab, setActiveTab] = useState<AppTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const currentNav = NAV_ITEMS.find((item) => item.id === activeTab) || NAV_ITEMS[0];

  const navigate = (tab: AppTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex bg-[#F4F6F9] text-slate-900 dark:bg-[#0B0F14] dark:text-slate-100 transition-colors">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F151D] z-30">
        <div className="h-16 px-6 flex items-center border-b border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => navigate('overview')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            PacketBridge
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto utility-scroll" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-teal-50 text-teal-800 dark:bg-teal-950/45 dark:text-teal-300'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800/50'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1">
          <button
            type="button"
            onClick={store.toggleTheme}
            className="w-full flex items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
          >
            {state.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            <span>{state.theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
          </button>
          <button
            type="button"
            onClick={store.resetDefaults}
            className="w-full flex items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Reset Defaults</span>
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar (Compact 52px mobile / 64px desktop) */}
        <header className="sticky top-0 z-20 h-[52px] lg:h-16 bg-white/90 dark:bg-[#0F151D]/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="lg:hidden font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
              PacketBridge
            </span>
            <span aria-hidden="true" className="lg:hidden text-slate-300 dark:text-slate-700">/</span>
            <h1 className="text-sm lg:text-base font-semibold text-slate-800 dark:text-slate-100 truncate">
              {currentNav.label}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={store.toggleTunnel}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                state.tunnelActive
                  ? 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131922] text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  : 'bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400'
              }`}
            >
              <Power className="h-3.5 w-3.5" />
              <span>{state.tunnelActive ? 'Tunnel On' : 'Start Tunnel'}</span>
            </button>
          </div>
        </header>

        {/* Active Module Viewport */}
        <main className="flex-1 px-4 py-6 lg:px-8 lg:py-8 pb-24 lg:pb-10 max-w-[1280px] w-full mx-auto">
          {activeTab === 'overview' && (
            <OverviewView
              state={state}
              onToggleTunnel={store.toggleTunnel}
              onNavigate={navigate}
            />
          )}
          {activeTab === 'profiles' && (
            <ProfilesView
              profiles={state.profiles}
              activeProfileId={state.activeProfileId}
              onSelectProfile={store.setActiveProfile}
              onSaveProfile={store.saveProfile}
              onDeleteProfile={store.deleteProfile}
            />
          )}
          {activeTab === 'hosts' && (
            <HostsFilterView
              hosts={state.hosts}
              exclusions={state.exclusions}
              onUpdateHosts={store.updateHosts}
              onAddSource={store.addHostsSource}
              onToggleSource={store.toggleHostsSource}
              onDeleteSource={store.deleteHostsSource}
              onUpdateSourceRules={store.updateHostsSourceRules}
              onAddManualDomain={store.addManualBlockedDomain}
              onRemoveManualDomain={store.removeManualBlockedDomain}
              onAddExclusion={store.addExclusion}
              onOpenWhitelist={() => navigate('exclusions')}
            />
          )}
          {activeTab === 'exclusions' && (
            <ExclusionsView
              exclusions={state.exclusions}
              hosts={state.hosts}
              onAddExclusion={store.addExclusion}
              onUpdateExclusion={store.updateExclusion}
              onDeleteExclusion={store.deleteExclusion}
            />
          )}
          {activeTab === 'split-tunnel' && (
            <SplitTunnelView
              state={state}
              onUpdateSplitTunnel={store.updateSplitTunnel}
              onToggleApp={store.toggleAppSelection}
              onAddCustomApp={store.addCustomApp}
              onRemoveCustomApp={store.removeCustomApp}
            />
          )}
          {activeTab === 'dns-quic' && (
            <DnsQuicView
              dns={state.dns}
              quic={state.quic}
              onUpdateDns={store.updateDns}
              onUpdateQuic={store.updateQuic}
            />
          )}
          {activeTab === 'android-code' && (
            <AndroidCodeView
              state={state}
              onImportConfig={store.importFullConfig}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (56px height, keeping total sticky <= 15% of viewport) */}
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-white/95 dark:bg-[#0F151D]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-5"
        aria-label="Mobile navigation"
      >
        {MOBILE_PRIMARY_TABS.map((tabId) => {
          const item = NAV_ITEMS.find((n) => n.id === tabId)!;
          const Icon = item.icon;
          const active = activeTab === tabId;
          return (
            <button
              key={tabId}
              type="button"
              onClick={() => navigate(tabId)}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[11px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'text-teal-700 dark:text-teal-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="truncate">{item.shortLabel}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[11px] font-medium transition-colors cursor-pointer ${
            mobileMenuOpen || !MOBILE_PRIMARY_TABS.includes(activeTab)
              ? 'text-teal-700 dark:text-teal-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          <span>More</span>
        </button>
      </nav>

      {/* Mobile Bottom Sheet for secondary modules & utilities */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-black/40 backdrop-blur-xs flex items-end"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-full rounded-t-2xl bg-white dark:bg-[#131922] border-t border-slate-200 dark:border-slate-800 p-4 pb-6 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mb-3" />
            {NAV_ITEMS.filter((n) => !MOBILE_PRIMARY_TABS.includes(n.id)).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`w-full flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium cursor-pointer ${
                    activeTab === item.id
                      ? 'bg-teal-50 text-teal-800 dark:bg-teal-950/40 dark:text-teal-300'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
            <div className="pt-2 mt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={store.toggleTheme}
                className="flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                {state.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                <span>{state.theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  store.resetDefaults();
                  setMobileMenuOpen(false);
                }}
                className="flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Reset Defaults</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
