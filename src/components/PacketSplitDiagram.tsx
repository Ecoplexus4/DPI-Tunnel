import type { PacketSegment } from '../types/vpn';

interface PacketSplitDiagramProps {
  segments: PacketSegment[];
  totalBytes: number;
  title?: string;
}

const KIND_STYLES: Record<
  PacketSegment['kind'],
  { fill: string; stroke: string; label: string; textClass: string }
> = {
  header: {
    fill: '#0F766E',
    stroke: '#0D9488',
    label: 'Header / Prefix',
    textClass: 'text-teal-700 dark:text-teal-300',
  },
  sni: {
    fill: '#B45309',
    stroke: '#D97706',
    label: 'SNI / Host Boundary',
    textClass: 'text-amber-700 dark:text-amber-300',
  },
  payload: {
    fill: '#475569',
    stroke: '#64748B',
    label: 'Payload',
    textClass: 'text-slate-700 dark:text-slate-300',
  },
  fake: {
    fill: '#DC2626',
    stroke: '#EF4444',
    label: 'Decoy TTL',
    textClass: 'text-red-700 dark:text-red-300',
  },
  oob: {
    fill: '#1D4ED8',
    stroke: '#3B82F6',
    label: 'OOB URG Byte',
    textClass: 'text-blue-700 dark:text-blue-300',
  },
};

export function PacketSplitDiagram({
  segments,
  totalBytes,
  title = 'Outbound Byte-Stream Transmission Order',
}: PacketSplitDiagramProps) {
  if (segments.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 px-4 py-6 text-center text-sm text-slate-500 dark:text-slate-400">
        Connection blocked before TCP/TLS payload transmission.
      </div>
    );
  }

  const safeTotal = Math.max(1, totalBytes);
  const viewWidth = 680;
  const barHeight = 32;
  const rowGap = 14;
  const padX = 16;
  const usableWidth = viewWidth - padX * 2;
  const viewHeight = 46 + segments.length * (barHeight + rowGap);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-slate-700 dark:text-slate-200">{title}</span>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-500 dark:text-slate-400">
          {Array.from(new Set(segments.map((s) => s.kind))).map((kind) => (
            <span key={kind} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-sm"
                style={{ backgroundColor: KIND_STYLES[kind].fill }}
              />
              <span>{KIND_STYLES[kind].label}</span>
            </span>
          ))}
        </div>
      </div>

      <div className="w-full overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0E1319] p-2">
        <svg
          viewBox={`0 0 ${viewWidth} ${viewHeight}`}
          className="w-full min-w-[460px] h-auto block"
          role="img"
          aria-label="Packet segmentation byte-stream transmission diagram"
        >
          {/* Byte ruler */}
          <line
            x1={padX}
            y1={24}
            x2={viewWidth - padX}
            y2={24}
            stroke="currentColor"
            className="text-slate-300 dark:text-slate-700"
            strokeWidth={1}
          />
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const x = padX + usableWidth * frac;
            const byteLabel = Math.round(safeTotal * frac);
            return (
              <g key={frac}>
                <line
                  x1={x}
                  y1={20}
                  x2={x}
                  y2={viewHeight - 10}
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-800"
                  strokeWidth={1}
                  strokeDasharray={frac === 0 || frac === 1 ? undefined : '3 3'}
                />
                <text
                  x={x}
                  y={14}
                  textAnchor={frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle'}
                  className="fill-slate-500 dark:fill-slate-400 font-mono"
                  fontSize="10"
                >
                  {byteLabel}B
                </text>
              </g>
            );
          })}

          {/* Segment rows */}
          {segments.map((seg, idx) => {
            const y = 36 + idx * (barHeight + rowGap);
            const rawX = padX + (seg.start / safeTotal) * usableWidth;
            const rawW = Math.max(
              seg.kind === 'oob' ? 14 : 26,
              ((seg.end - seg.start) / safeTotal) * usableWidth,
            );
            const clampedW = Math.min(rawW, viewWidth - padX - rawX);
            const style = KIND_STYLES[seg.kind];
            const byteSpan = Math.max(1, seg.end - seg.start);

            return (
              <g key={`${seg.label}-${idx}`}>
                <rect
                  x={padX}
                  y={y}
                  width={usableWidth}
                  height={barHeight}
                  rx={5}
                  className="fill-white/60 dark:fill-slate-900/50 stroke-slate-200/80 dark:stroke-slate-800"
                  strokeWidth={1}
                />
                <rect
                  x={rawX}
                  y={y + 3}
                  width={Math.max(10, clampedW)}
                  height={barHeight - 6}
                  rx={4}
                  fill={style.fill}
                  fillOpacity={0.92}
                />
                <text
                  x={rawX + Math.max(10, clampedW) + 8 < viewWidth - 135 ? rawX + Math.max(10, clampedW) + 8 : rawX - 8}
                  y={y + 20}
                  textAnchor={rawX + Math.max(10, clampedW) + 8 < viewWidth - 135 ? 'start' : 'end'}
                  className="fill-slate-700 dark:fill-slate-200 font-mono"
                  fontSize="10.5"
                >
                  {`#${seg.order} ${seg.label} · ${byteSpan}B${seg.ttl ? ` · TTL ${seg.ttl}` : ''}${seg.delayMs ? ` · +${seg.delayMs}ms` : ''}`}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
