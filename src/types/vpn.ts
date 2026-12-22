export type AppTab =
  | 'overview'
  | 'profiles'
  | 'hosts'
  | 'exclusions'
  | 'split-tunnel'
  | 'dns-quic'
  | 'android-code';

export type FragmentMethod =
  | 'none'
  | 'tcp_split'
  | 'tls_rec_split'
  | 'disorder'
  | 'fake_ttl'
  | 'oob_byte';

export type SplitPositionMode =
  | 'byte_offset'
  | 'sni_midpoint'
  | 'host_header'
  | 'random';

export type HttpHostMixMode = 'normal' | 'mixed_case' | 'space_before_colon';

export interface RoutingProfile {
  id: string;
  name: string;
  description: string;
  isBuiltIn: boolean;
  method: FragmentMethod;
  splitMode: SplitPositionMode;
  splitOffset: number;
  segmentSize: number;
  fragmentCount: number;
  delayMs: number;
  fakeTtl: number;
  autoTtl: boolean;
  oobByte: boolean;
  tlsRecordSplit: boolean;
  httpHostMix: HttpHostMixMode;
  mtu: number;
  ports: number[];
}

export type FilterBlockAction = 'nxdomain' | 'zero_ip' | 'tcp_rst';
export type FilterMatchMode = 'subdomains' | 'exact';

export interface HostsSource {
  id: string;
  name: string;
  category: 'Ads & Analytics' | 'Telemetry' | 'Malware & Phishing' | 'Custom File' | 'Remote URL';
  sourceType: 'builtin' | 'file' | 'url';
  url?: string;
  enabled: boolean;
  rules: string[];
  lastUpdated: string;
  updateInterval?: '6h' | '12h' | '24h' | '7d';
}

export interface HostsFilterSettings {
  enabled: boolean;
  matchMode: FilterMatchMode;
  blockAction: FilterBlockAction;
  sources: HostsSource[];
  manualBlockedDomains: string[];
}

export type ExclusionScope = 'full_bypass' | 'skip_fragmentation' | 'skip_filtering';

export interface DomainExclusion {
  id: string;
  pattern: string;
  scope: ExclusionScope;
  note: string;
  enabled: boolean;
}

export type SplitTunnelMode = 'bypass_selected' | 'route_only_selected';

export interface AndroidAppEntry {
  id: string;
  name: string;
  packageName: string;
  category: 'Browsers' | 'Messaging' | 'Media' | 'Banking' | 'System' | 'Utilities' | 'Custom';
  uid: number;
  isCustom?: boolean;
  selected: boolean;
}

export interface SplitTunnelSettings {
  enabled: boolean;
  mode: SplitTunnelMode;
  apps: AndroidAppEntry[];
}

export type DnsProtocol = 'udp' | 'doh' | 'dot';

export interface DnsPreset {
  id: string;
  name: string;
  udpPrimary: string;
  udpSecondary: string;
  dohUrl: string;
  dotHost: string;
  bootstrapIp: string;
  description: string;
}

export interface DnsSettings {
  protocol: DnsProtocol;
  presetId: string;
  udpPrimary: string;
  udpSecondary: string;
  udpPort: number;
  dohUrl: string;
  dohMethod: 'POST' | 'GET';
  dotHost: string;
  dotPort: number;
  bootstrapIp: string;
  ipv6Enabled: boolean;
  forceThroughTunnel: boolean;
  fallbackToSystem: boolean;
  cacheEnabled: boolean;
  cacheMaxEntries: number;
  cacheTtlSeconds: number;
}

export type QuicAction = 'drop_silent' | 'icmp_unreachable' | 'allow';

export interface QuicSettings {
  action: QuicAction;
  respectDomainExclusions: boolean;
  respectSplitTunnel: boolean;
  blockUdp853: boolean;
  customBlockedUdpPorts: number[];
}

export interface TunnelStats {
  passed: number;
  fragmented: number;
  blocked: number;
  quicDropped: number;
  bypassed: number;
  dnsQueries: number;
}

export interface PacketTestInput {
  domain: string;
  appPackage: string;
  protocol: 'TLS' | 'HTTP' | 'QUIC' | 'DNS';
  port: number;
  payloadBytes: number;
}

export interface PipelineStepResult {
  stage: string;
  outcome: 'pass' | 'skip' | 'block' | 'modify' | 'fallback' | 'bypass';
  summary: string;
  detail: string;
}

export interface PacketSegment {
  label: string;
  start: number;
  end: number;
  kind: 'header' | 'payload' | 'sni' | 'fake' | 'oob';
  ttl?: number;
  order: number;
  delayMs?: number;
}

export interface PacketTraceResult {
  id: string;
  timestamp: string;
  input: PacketTestInput;
  finalAction: 'Forwarded' | 'Fragmented & Forwarded' | 'Blocked' | 'QUIC Fallback → TCP' | 'Bypassed Tunnel' | 'Resolved via Custom DNS';
  steps: PipelineStepResult[];
  segments: PacketSegment[];
  totalPacketBytes: number;
  matchedRule?: string;
  matchedSource?: string;
  matchedExclusion?: DomainExclusion;
  dnsEndpointUsed?: string;
}

export interface VpnConfigState {
  tunnelActive: boolean;
  activeProfileId: string;
  profiles: RoutingProfile[];
  hosts: HostsFilterSettings;
  exclusions: DomainExclusion[];
  splitTunnel: SplitTunnelSettings;
  dns: DnsSettings;
  quic: QuicSettings;
  theme: 'light' | 'dark';
}
