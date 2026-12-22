import { useCallback, useEffect, useState } from 'react';
import { INITIAL_STATE } from '../data/defaults';
import type {
  AndroidAppEntry,
  DnsSettings,
  DomainExclusion,
  HostsFilterSettings,
  HostsSource,
  QuicSettings,
  RoutingProfile,
  SplitTunnelSettings,
  VpnConfigState,
} from '../types/vpn';

const STORAGE_KEY = 'packetbridge_vpn_state_v1';

function loadInitialState(): VpnConfigState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_STATE;
    const parsed = JSON.parse(raw) as Partial<VpnConfigState>;
    return {
      ...INITIAL_STATE,
      ...parsed,
      hosts: { ...INITIAL_STATE.hosts, ...(parsed.hosts || {}) },
      splitTunnel: { ...INITIAL_STATE.splitTunnel, ...(parsed.splitTunnel || {}) },
      dns: { ...INITIAL_STATE.dns, ...(parsed.dns || {}) },
      quic: { ...INITIAL_STATE.quic, ...(parsed.quic || {}) },
      profiles:
        Array.isArray(parsed.profiles) && parsed.profiles.length > 0
          ? parsed.profiles
          : INITIAL_STATE.profiles,
      exclusions: Array.isArray(parsed.exclusions) ? parsed.exclusions : INITIAL_STATE.exclusions,
    };
  } catch {
    return INITIAL_STATE;
  }
}

export function useVpnStore() {
  const [state, setState] = useState<VpnConfigState>(loadInitialState);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore quota errors gracefully
    }
  }, [state]);

  useEffect(() => {
    const root = document.documentElement;
    if (state.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [state.theme]);

  const toggleTheme = useCallback(() => {
    setState((prev) => ({ ...prev, theme: prev.theme === 'dark' ? 'light' : 'dark' }));
  }, []);

  const toggleTunnel = useCallback(() => {
    setState((prev) => ({ ...prev, tunnelActive: !prev.tunnelActive }));
  }, []);

  const setActiveProfile = useCallback((profileId: string) => {
    setState((prev) => ({ ...prev, activeProfileId: profileId }));
  }, []);

  const saveProfile = useCallback((profile: RoutingProfile) => {
    setState((prev) => {
      const exists = prev.profiles.some((p) => p.id === profile.id);
      const profiles = exists
        ? prev.profiles.map((p) => (p.id === profile.id ? profile : p))
        : [profile, ...prev.profiles];
      return { ...prev, profiles, activeProfileId: profile.id };
    });
  }, []);

  const deleteProfile = useCallback((profileId: string) => {
    setState((prev) => {
      const next = prev.profiles.filter((p) => p.id !== profileId);
      if (next.length === 0) return prev;
      const activeProfileId =
        prev.activeProfileId === profileId ? next[0].id : prev.activeProfileId;
      return { ...prev, profiles: next, activeProfileId };
    });
  }, []);

  const updateHosts = useCallback((patch: Partial<HostsFilterSettings>) => {
    setState((prev) => ({ ...prev, hosts: { ...prev.hosts, ...patch } }));
  }, []);

  const addHostsSource = useCallback((source: HostsSource) => {
    setState((prev) => ({
      ...prev,
      hosts: { ...prev.hosts, sources: [source, ...prev.hosts.sources] },
    }));
  }, []);

  const toggleHostsSource = useCallback((sourceId: string) => {
    setState((prev) => ({
      ...prev,
      hosts: {
        ...prev.hosts,
        sources: prev.hosts.sources.map((s) =>
          s.id === sourceId ? { ...s, enabled: !s.enabled } : s
        ),
      },
    }));
  }, []);

  const deleteHostsSource = useCallback((sourceId: string) => {
    setState((prev) => ({
      ...prev,
      hosts: {
        ...prev.hosts,
        sources: prev.hosts.sources.filter((s) => s.id !== sourceId),
      },
    }));
  }, []);

  const updateHostsSourceRules = useCallback((sourceId: string, rules: string[]) => {
    setState((prev) => ({
      ...prev,
      hosts: {
        ...prev.hosts,
        sources: prev.hosts.sources.map((s) =>
          s.id === sourceId
            ? { ...s, rules, lastUpdated: new Date().toISOString().slice(0, 10) }
            : s
        ),
      },
    }));
  }, []);

  const addManualBlockedDomain = useCallback((domain: string) => {
    const clean = domain.trim().toLowerCase();
    if (!clean) return;
    setState((prev) => {
      if (prev.hosts.manualBlockedDomains.includes(clean)) return prev;
      return {
        ...prev,
        hosts: {
          ...prev.hosts,
          manualBlockedDomains: [clean, ...prev.hosts.manualBlockedDomains],
        },
      };
    });
  }, []);

  const removeManualBlockedDomain = useCallback((domain: string) => {
    setState((prev) => ({
      ...prev,
      hosts: {
        ...prev.hosts,
        manualBlockedDomains: prev.hosts.manualBlockedDomains.filter((d) => d !== domain),
      },
    }));
  }, []);

  const addExclusion = useCallback((exclusion: DomainExclusion) => {
    setState((prev) => ({ ...prev, exclusions: [exclusion, ...prev.exclusions] }));
  }, []);

  const updateExclusion = useCallback((id: string, patch: Partial<DomainExclusion>) => {
    setState((prev) => ({
      ...prev,
      exclusions: prev.exclusions.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    }));
  }, []);

  const deleteExclusion = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      exclusions: prev.exclusions.filter((e) => e.id !== id),
    }));
  }, []);

  const updateSplitTunnel = useCallback((patch: Partial<SplitTunnelSettings>) => {
    setState((prev) => ({
      ...prev,
      splitTunnel: { ...prev.splitTunnel, ...patch },
    }));
  }, []);

  const toggleAppSelection = useCallback((appId: string) => {
    setState((prev) => ({
      ...prev,
      splitTunnel: {
        ...prev.splitTunnel,
        apps: prev.splitTunnel.apps.map((a) =>
          a.id === appId ? { ...a, selected: !a.selected } : a
        ),
      },
    }));
  }, []);

  const addCustomApp = useCallback((app: AndroidAppEntry) => {
    setState((prev) => ({
      ...prev,
      splitTunnel: {
        ...prev.splitTunnel,
        apps: [app, ...prev.splitTunnel.apps],
      },
    }));
  }, []);

  const removeCustomApp = useCallback((appId: string) => {
    setState((prev) => ({
      ...prev,
      splitTunnel: {
        ...prev.splitTunnel,
        apps: prev.splitTunnel.apps.filter((a) => a.id !== appId),
      },
    }));
  }, []);

  const updateDns = useCallback((patch: Partial<DnsSettings>) => {
    setState((prev) => ({ ...prev, dns: { ...prev.dns, ...patch } }));
  }, []);

  const updateQuic = useCallback((patch: Partial<QuicSettings>) => {
    setState((prev) => ({ ...prev, quic: { ...prev.quic, ...patch } }));
  }, []);

  const importFullConfig = useCallback((next: VpnConfigState) => {
    setState({
      ...INITIAL_STATE,
      ...next,
      theme: next.theme || 'light',
    });
  }, []);

  const resetDefaults = useCallback(() => {
    setState((prev) => ({ ...INITIAL_STATE, theme: prev.theme }));
  }, []);

  return {
    state,
    toggleTheme,
    toggleTunnel,
    setActiveProfile,
    saveProfile,
    deleteProfile,
    updateHosts,
    addHostsSource,
    toggleHostsSource,
    deleteHostsSource,
    updateHostsSourceRules,
    addManualBlockedDomain,
    removeManualBlockedDomain,
    addExclusion,
    updateExclusion,
    deleteExclusion,
    updateSplitTunnel,
    toggleAppSelection,
    addCustomApp,
    removeCustomApp,
    updateDns,
    updateQuic,
    importFullConfig,
    resetDefaults,
  };
}
