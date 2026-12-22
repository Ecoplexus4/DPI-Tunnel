import type {
  DnsSettings,
  DomainExclusion,
  HostsFilterSettings,
  PacketSegment,
  PacketTestInput,
  PacketTraceResult,
  PipelineStepResult,
  RoutingProfile,
  VpnConfigState,
} from '../types/vpn';

export function normalizeDomain(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .replace(/^\*\./, '*.')
    .replace(/\.+$/, '');
}

export function isValidDomainPattern(pattern: string): boolean {
  const cleaned = pattern.trim().toLowerCase();
  if (!cleaned) return false;
  if (cleaned === 'localhost') return true;
  const withoutWild = cleaned.startsWith('*.') ? cleaned.slice(2) : cleaned;
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(withoutWild) ||
    /^(?:\d{1,3}\.){3}\d{1,3}$/.test(withoutWild);
}

export function isValidAndroidPackage(pkg: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(pkg.trim());
}

export function isValidIpv4(ip: string): boolean {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => /^\d+$/.test(p) && Number(p) >= 0 && Number(p) <= 255);
}

export function isValidIpv6(ip: string): boolean {
  const trimmed = ip.trim();
  if (!trimmed.includes(':')) return false;
  return /^[0-9a-fA-F:]+$/.test(trimmed);
}

export function isValidDnsIp(ip: string): boolean {
  return isValidIpv4(ip) || isValidIpv6(ip);
}

export function isValidDohUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' && parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

export function isValidHostname(host: string): boolean {
  return /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$/.test(host.trim());
}

export function parseHostsText(rawText: string): {
  domains: string[];
  duplicates: number;
  skippedLines: number;
} {
  const lines = rawText.split(/\r?\n/);
  const seen = new Set<string>();
  const domains: string[] = [];
  let duplicates = 0;
  let skippedLines = 0;

  for (const rawLine of lines) {
    const line = rawLine.split('#')[0].split('!')[0].trim();
    if (!line) continue;

    let candidate = '';
    // AdBlock style: ||example.com^
    const abMatch = line.match(/^\|\|([a-zA-Z0-9.-]+)\^/);
    if (abMatch) {
      candidate = abMatch[1].toLowerCase();
    } else if (/^(?:0\.0\.0\.0|127\.0\.0\.1|::1?|::)\s+/.test(line)) {
      const parts = line.split(/\s+/);
      candidate = (parts[1] || '').toLowerCase();
    } else if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(line)) {
      candidate = line.toLowerCase();
    } else {
      skippedLines += 1;
      continue;
    }

    if (
      !candidate ||
      candidate === 'localhost' ||
      candidate === 'localhost.localdomain' ||
      candidate === 'broadcasthost' ||
      candidate === 'local' ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(candidate)
    ) {
      skippedLines += 1;
      continue;
    }

    if (seen.has(candidate)) {
      duplicates += 1;
    } else {
      seen.add(candidate);
      domains.push(candidate);
    }
  }

  return { domains, duplicates, skippedLines };
}

export function matchExclusion(
  domain: string,
  exclusions: DomainExclusion[],
): DomainExclusion | undefined {
  const normalized = normalizeDomain(domain);
  return exclusions.find((item) => {
    if (!item.enabled) return false;
    const pat = item.pattern.trim().toLowerCase();
    if (!pat) return false;
    if (pat.startsWith('*.')) {
      const suffix = pat.slice(2);
      return normalized === suffix || normalized.endsWith(`.${suffix}`);
    }
    return normalized === pat || normalized.endsWith(`.${pat}`);
  });
}

export function matchHostsRule(
  domain: string,
  hosts: HostsFilterSettings,
): { matchedRule: string; sourceName: string } | undefined {
  if (!hosts.enabled) return undefined;
  const normalized = normalizeDomain(domain);

  const checkRule = (rule: string): boolean => {
    const r = rule.trim().toLowerCase();
    if (!r) return false;
    if (hosts.matchMode === 'exact') return normalized === r;
    return normalized === r || normalized.endsWith(`.${r}`);
  };

  for (const manual of hosts.manualBlockedDomains) {
    if (checkRule(manual)) {
      return { matchedRule: manual, sourceName: 'Manual Block Rules' };
    }
  }

  for (const source of hosts.sources) {
    if (!source.enabled) continue;
    for (const rule of source.rules) {
      if (checkRule(rule)) {
        return { matchedRule: rule, sourceName: source.name };
      }
    }
  }

  return undefined;
}

export function getActiveHostsCount(hosts: HostsFilterSettings): number {
  const set = new Set<string>();
  for (const d of hosts.manualBlockedDomains) set.add(d.toLowerCase());
  for (const s of hosts.sources) {
    if (!s.enabled) continue;
    for (const d of s.rules) set.add(d.toLowerCase());
  }
  return set.size;
}

export function formatDnsEndpoint(dns: DnsSettings): string {
  if (dns.protocol === 'doh') return dns.dohUrl;
  if (dns.protocol === 'dot') return `tls://${dns.dotHost}:${dns.dotPort}`;
  return `${dns.udpPrimary}:${dns.udpPort}`;
}

export function computePacketSegments(
  profile: RoutingProfile,
  payloadBytes = 186,
  isTls = true,
): PacketSegment[] {
  const total = Math.max(64, payloadBytes);
  const sniStart = isTls ? Math.min(38, Math.floor(total * 0.24)) : Math.min(18, Math.floor(total * 0.14));
  const sniEnd = isTls ? Math.min(sniStart + 26, Math.floor(total * 0.56)) : Math.min(sniStart + 22, Math.floor(total * 0.45));

  if (profile.method === 'none') {
    return [
      { label: isTls ? 'TLS ClientHello (Unmodified)' : 'TCP Payload (Unmodified)', start: 0, end: total, kind: 'payload', order: 1 },
    ];
  }

  const segments: PacketSegment[] = [];

  if (profile.method === 'fake_ttl' || profile.method === 'disorder' || (profile.fakeTtl > 0 && profile.method === 'oob_byte')) {
    segments.push({
      label: profile.autoTtl ? 'Decoy TTL (Auto)' : `Decoy TTL=${profile.fakeTtl}`,
      start: 0,
      end: Math.min(36, total),
      kind: 'fake',
      ttl: profile.autoTtl ? 3 : profile.fakeTtl,
      order: 1,
      delayMs: 0,
    });
  }

  let splitPoints: number[] = [];
  if (profile.splitMode === 'sni_midpoint') {
    const mid = Math.floor((sniStart + sniEnd) / 2);
    if (profile.fragmentCount <= 2) {
      splitPoints = [mid];
    } else {
      const step = Math.max(4, profile.segmentSize || Math.floor(total / profile.fragmentCount));
      splitPoints = [Math.max(1, sniStart - 2), mid, Math.min(total - 8, sniEnd + 2)];
      let cursor = sniEnd + step;
      while (splitPoints.length < profile.fragmentCount - 1 && cursor < total - 6) {
        splitPoints.push(cursor);
        cursor += step;
      }
    }
  } else if (profile.splitMode === 'host_header') {
    splitPoints = [sniStart + 4, sniEnd];
  } else if (profile.splitMode === 'random') {
    const count = Math.max(2, Math.min(5, profile.fragmentCount));
    for (let i = 1; i < count; i++) {
      splitPoints.push(Math.floor((total / count) * i));
    }
  } else {
    const size = Math.max(4, profile.segmentSize || 16);
    const maxSplits = Math.max(1, Math.min(5, profile.fragmentCount - 1));
    let pos = profile.splitOffset > 0 ? Math.min(profile.splitOffset, total - 8) : size;
    for (let i = 0; i < maxSplits && pos < total - 4; i++) {
      splitPoints.push(pos);
      pos += size;
    }
  }

  const uniqueSorted = Array.from(new Set(splitPoints.filter((n) => n > 0 && n < total))).sort((a, b) => a - b);
  const boundaries = [0, ...uniqueSorted, total];

  const dataSegments: PacketSegment[] = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = boundaries[i];
    const end = boundaries[i + 1];
    const overlapsSni = start < sniEnd && end > sniStart;
    dataSegments.push({
      label: `Seg ${i + 1}`,
      start,
      end,
      kind: i === 0 && start === 0 ? 'header' : overlapsSni ? 'sni' : 'payload',
      order: i + 1,
      delayMs: i === 0 ? 0 : profile.delayMs,
    });
  }

  if (profile.method === 'disorder' && dataSegments.length >= 2) {
    // Transmit tail segment(s) before first segment to break stateless middlebox reassembly
    const reversed = [...dataSegments].reverse();
    reversed.forEach((seg, idx) => {
      segments.push({ ...seg, order: segments.length + 1, delayMs: idx === 0 ? 0 : profile.delayMs });
    });
  } else {
    dataSegments.forEach((seg) => {
      segments.push({ ...seg, order: segments.length + 1 });
    });
  }

  if (profile.oobByte || profile.method === 'oob_byte') {
    segments.push({
      label: 'OOB URG 0x00',
      start: Math.max(1, sniStart),
      end: Math.max(2, sniStart + 1),
      kind: 'oob',
      order: segments.length + 1,
      delayMs: 1,
    });
  }

  return segments;
}

export function tracePacketPipeline(
  state: VpnConfigState,
  input: PacketTestInput,
): PacketTraceResult {
  const activeProfile =
    state.profiles.find((p) => p.id === state.activeProfileId) || state.profiles[0];
  const domain = normalizeDomain(input.domain || 'example.com');
  const now = new Date();
  const timestamp = now.toTimeString().slice(0, 8);
  const steps: PipelineStepResult[] = [];
  const dnsEndpoint = formatDnsEndpoint(state.dns);

  if (!state.tunnelActive) {
    return {
      id: `pkt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp,
      input: { ...input, domain },
      finalAction: 'Bypassed Tunnel',
      steps: [
        {
          stage: 'Local VPN Tunnel',
          outcome: 'bypass',
          summary: 'Tunnel is stopped',
          detail: 'Traffic routes directly through Android system interface without inspection or filtering.',
        },
      ],
      segments: [
        { label: `${input.protocol} Payload`, start: 0, end: input.payloadBytes, kind: 'payload', order: 1 },
      ],
      totalPacketBytes: input.payloadBytes,
      dnsEndpointUsed: dnsEndpoint,
    };
  }

  // Stage 1: App Split Tunneling
  if (state.splitTunnel.enabled) {
    const app = state.splitTunnel.apps.find((a) => a.packageName === input.appPackage);
    const isSelected = Boolean(app?.selected);
    const bypassed =
      state.splitTunnel.mode === 'bypass_selected' ? isSelected : !isSelected;

    if (bypassed) {
      steps.push({
        stage: 'App Split Tunnel',
        outcome: 'bypass',
        summary: `Bypassed (${app?.name || input.appPackage})`,
        detail:
          state.splitTunnel.mode === 'bypass_selected'
            ? `Excluded via VpnService.Builder.addDisallowedApplication("${input.appPackage}").`
            : `Not included in addAllowedApplication() allowlist; routed directly outside TUN.`,
      });
      return {
        id: `pkt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp,
        input: { ...input, domain },
        finalAction: 'Bypassed Tunnel',
        steps,
        segments: [
          { label: 'Direct Socket', start: 0, end: input.payloadBytes, kind: 'payload', order: 1 },
        ],
        totalPacketBytes: input.payloadBytes,
      };
    } else {
      steps.push({
        stage: 'App Split Tunnel',
        outcome: 'pass',
        summary: `Captured into TUN (${app?.name || input.appPackage})`,
        detail: `App routed through local VpnService interface (MTU ${activeProfile.mtu}).`,
      });
    }
  } else {
    steps.push({
      stage: 'App Split Tunnel',
      outcome: 'skip',
      summary: 'Split tunneling disabled',
      detail: 'All device applications enter the local VPN interface.',
    });
  }

  // Stage 2: Domain Exclusions
  const exclusion = matchExclusion(domain, state.exclusions);
  let skipFilter = false;
  let skipFragment = false;

  if (exclusion) {
    if (exclusion.scope === 'full_bypass') {
      steps.push({
        stage: 'Domain Exclusions',
        outcome: 'bypass',
        summary: `Full bypass matched "${exclusion.pattern}"`,
        detail: exclusion.note || 'Routed directly without filtering or packet modification.',
      });
      return {
        id: `pkt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp,
        input: { ...input, domain },
        finalAction: 'Bypassed Tunnel',
        steps,
        segments: [
          { label: 'Excluded Direct Flow', start: 0, end: input.payloadBytes, kind: 'payload', order: 1 },
        ],
        totalPacketBytes: input.payloadBytes,
        matchedExclusion: exclusion,
      };
    }
    if (exclusion.scope === 'skip_filtering') {
      skipFilter = true;
      steps.push({
        stage: 'Domain Exclusions',
        outcome: 'skip',
        summary: `Skip filtering ("${exclusion.pattern}")`,
        detail: 'Overrides active hosts blocklists; packet fragmentation rules remain active.',
      });
    }
    if (exclusion.scope === 'skip_fragmentation') {
      skipFragment = true;
      steps.push({
        stage: 'Domain Exclusions',
        outcome: 'skip',
        summary: `Skip fragmentation ("${exclusion.pattern}")`,
        detail: 'Keeps TLS/TCP records intact while hosts filtering remains active.',
      });
    }
  } else {
    steps.push({
      stage: 'Domain Exclusions',
      outcome: 'pass',
      summary: 'No exclusion rule matched',
      detail: `${domain} continues to concurrent filter and routing stages.`,
    });
  }

  // Stage 3: Hosts-Based Content Filtering
  if (skipFilter) {
    steps.push({
      stage: 'Hosts Filter',
      outcome: 'skip',
      summary: 'Bypassed by domain exclusion',
      detail: 'Exclusion rule takes priority over local hosts blocklists.',
    });
  } else if (!state.hosts.enabled) {
    steps.push({
      stage: 'Hosts Filter',
      outcome: 'skip',
      summary: 'Filtering module disabled',
      detail: 'Local hosts lookup skipped.',
    });
  } else {
    const match = matchHostsRule(domain, state.hosts);
    if (match) {
      const actionDesc =
        state.hosts.blockAction === 'nxdomain'
          ? 'Returned synthetic NXDOMAIN response'
          : state.hosts.blockAction === 'zero_ip'
            ? 'Resolved host to 0.0.0.0 / ::'
            : 'Injected TCP RST to close connection immediately';
      steps.push({
        stage: 'Hosts Filter',
        outcome: 'block',
        summary: `Blocked via "${match.matchedRule}"`,
        detail: `${match.sourceName} · ${actionDesc}.`,
      });
      return {
        id: `pkt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp,
        input: { ...input, domain },
        finalAction: 'Blocked',
        steps,
        segments: [],
        totalPacketBytes: input.payloadBytes,
        matchedRule: match.matchedRule,
        matchedSource: match.sourceName,
      };
    }
    steps.push({
      stage: 'Hosts Filter',
      outcome: 'pass',
      summary: `Allowed (${getActiveHostsCount(state.hosts)} rules checked)`,
      detail: `Match mode: ${state.hosts.matchMode === 'subdomains' ? 'exact + subdomains' : 'exact host only'}.`,
    });
  }

  // Stage 4: QUIC / UDP 443 Control
  if (input.protocol === 'QUIC') {
    if (state.quic.action === 'allow') {
      steps.push({
        stage: 'QUIC / UDP 443 Control',
        outcome: 'pass',
        summary: 'UDP 443 passed through',
        detail: 'QUIC policy is set to Allow; HTTP/3 datagrams forwarded normally.',
      });
    } else if (state.quic.respectDomainExclusions && exclusion?.scope === 'skip_fragmentation') {
      steps.push({
        stage: 'QUIC / UDP 443 Control',
        outcome: 'skip',
        summary: 'Respected exclusion policy',
        detail: 'UDP 443 left untouched for excluded host.',
      });
    } else {
      const desc =
        state.quic.action === 'icmp_unreachable'
          ? 'Sent local ICMP Type 3 Code 3 (Port Unreachable) to trigger instant client fallback to TCP/TLS HTTP/2.'
          : 'Dropped UDP 443 silently; client falls back to TCP/TLS HTTP/2 after handshake timeout.';
      steps.push({
        stage: 'QUIC / UDP 443 Control',
        outcome: 'fallback',
        summary:
          state.quic.action === 'icmp_unreachable'
            ? 'ICMP Unreachable → TCP/TLS Fallback'
            : 'Dropped UDP 443 → TCP/TLS Fallback',
        detail: desc,
      });
      return {
        id: `pkt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp,
        input: { ...input, domain },
        finalAction: 'QUIC Fallback → TCP',
        steps,
        segments: computePacketSegments(activeProfile, 186, true),
        totalPacketBytes: input.payloadBytes,
      };
    }
  } else {
    steps.push({
      stage: 'QUIC / UDP 443 Control',
      outcome: 'skip',
      summary: `Not QUIC (${input.protocol} port ${input.port})`,
      detail: state.quic.blockUdp853
        ? 'UDP 853 blocking active to prevent unmanaged DNS-over-QUIC/TLS bypass.'
        : 'Proceeds to DNS / packet shaping.',
    });
  }

  // Stage 5: Custom DNS Resolution
  if (input.protocol === 'DNS') {
    const protoLabel =
      state.dns.protocol === 'doh'
        ? `DoH (${state.dns.dohMethod})`
        : state.dns.protocol === 'dot'
          ? `DoT (TLS ${state.dns.dotPort})`
          : `UDP DNS (${state.dns.udpPort})`;
    steps.push({
      stage: 'Custom DNS Resolver',
      outcome: 'modify',
      summary: `Resolved via ${protoLabel}`,
      detail: `Endpoint: ${dnsEndpoint} · Bootstrap: ${state.dns.bootstrapIp}${state.dns.cacheEnabled ? ` · Local cache (${state.dns.cacheTtlSeconds}s TTL)` : ''}.`,
    });
    return {
      id: `pkt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp,
      input: { ...input, domain },
      finalAction: 'Resolved via Custom DNS',
      steps,
      segments: [
        { label: `DNS Query (${protoLabel})`, start: 0, end: input.payloadBytes, kind: 'header', order: 1 },
      ],
      totalPacketBytes: input.payloadBytes,
      dnsEndpointUsed: dnsEndpoint,
    };
  } else {
    steps.push({
      stage: 'Custom DNS Resolver',
      outcome: 'pass',
      summary: `Prepared via ${state.dns.protocol.toUpperCase()}`,
      detail: `${dnsEndpoint}${state.dns.forceThroughTunnel ? ' (forced inside tunnel)' : ''}.`,
    });
  }

  // Stage 6: TCP / TLS Packet Fragmentation
  const appliesPort = activeProfile.ports.includes(input.port);
  if (skipFragment || activeProfile.method === 'none' || !appliesPort || input.protocol === 'QUIC') {
    steps.push({
      stage: 'Packet Fragmentation',
      outcome: 'skip',
      summary: skipFragment
        ? 'Skipped by domain exclusion'
        : activeProfile.method === 'none'
          ? `Profile "${activeProfile.name}" sends unmodified`
          : `Port ${input.port} not in profile target ports`,
      detail: 'Outbound payload transmitted in a single segment.',
    });
    return {
      id: `pkt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp,
      input: { ...input, domain },
      finalAction: 'Forwarded',
      steps,
      segments: [
        { label: `${input.protocol} Payload`, start: 0, end: input.payloadBytes, kind: 'payload', order: 1 },
      ],
      totalPacketBytes: input.payloadBytes,
      dnsEndpointUsed: dnsEndpoint,
    };
  }

  const segments = computePacketSegments(activeProfile, input.payloadBytes, input.protocol === 'TLS');
  const methodNames: Record<RoutingProfile['method'], string> = {
    none: 'Direct',
    tcp_split: 'TCP Split',
    tls_rec_split: 'TLS Record Split',
    disorder: 'Out-of-Order Disorder',
    fake_ttl: 'Decoy Fake TTL',
    oob_byte: 'OOB Urgent Byte + Split',
  };

  steps.push({
    stage: 'Packet Fragmentation',
    outcome: 'modify',
    summary: `${methodNames[activeProfile.method]} · ${segments.length} segments`,
    detail: `Profile "${activeProfile.name}" · Mode: ${activeProfile.splitMode.replace('_', ' ')} · Delay: ${activeProfile.delayMs}ms · MTU: ${activeProfile.mtu}B${input.protocol === 'HTTP' && activeProfile.httpHostMix !== 'normal' ? ` · Host header: ${activeProfile.httpHostMix.replace(/_/g, ' ')}` : ''}.`,
  });

  return {
    id: `pkt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp,
    input: { ...input, domain },
    finalAction: 'Fragmented & Forwarded',
    steps,
    segments,
    totalPacketBytes: input.payloadBytes,
    dnsEndpointUsed: dnsEndpoint,
  };
}
