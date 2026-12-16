import React from 'react';
import { Cpu, Server, HardDrive } from 'lucide-react';

interface ResourceGaugeProps {
  kind: 'cpu' | 'ram' | 'vram';
  gpuIndex?: number | null;
  total: number;
  reserved: number;
  allocated: number;
  free: number;
  sessionAllocated?: number;
}

const HATCH_STYLE = {
  backgroundImage:
    'repeating-linear-gradient(-45deg, rgba(217, 119, 6, 0.85), rgba(217, 119, 6, 0.85) 2.5px, transparent 2.5px, transparent 6px)',
};

export const CapacityBarRow: React.FC<{
  label: string;
  unitLabel: string;
  total: number;
  reserved: number;
  allocated: number;
  free: number;
  segments?: number;
  sessionAllocated?: number;
}> = ({
  label,
  unitLabel,
  total,
  reserved,
  allocated,
  free,
  segments = 16,
  sessionAllocated = 0,
}) => {
  const safeTotal = Math.max(1, total);
  const safeReserved = Math.max(0, Math.min(safeTotal, reserved));
  const safeAllocated = Math.max(0, Math.min(safeTotal - safeReserved, allocated));
  const safeFree = Math.max(0, Math.min(safeTotal - safeReserved - safeAllocated, free));

  const allocWidthPct = (safeAllocated / safeTotal) * 100;
  const reserveWidthPct = (safeReserved / safeTotal) * 100;
  const segmentCount = Math.max(1, segments);

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-sm font-bold text-slate-900 dark:text-slate-100">{label}</span>
        <span className="text-xs font-semibold font-mono text-slate-800 dark:text-slate-200">
          {safeAllocated.toLocaleString()} of {safeTotal.toLocaleString()} {unitLabel} in use
        </span>
      </div>

      <div
        className="relative h-8 w-full border border-slate-700 dark:border-slate-500/70 bg-white dark:bg-slate-950/90 overflow-hidden select-none"
        title={`In use: ${safeAllocated.toLocaleString()} ${unitLabel} | Free: ${safeFree.toLocaleString()} ${unitLabel} | Reserved: ${safeReserved.toLocaleString()} ${unitLabel}`}
      >
        {/* Blue bar: in use (fills left to right) */}
        {allocWidthPct > 0 && (
          <div
            className="absolute inset-y-0 left-0 bg-[#2563EB] dark:bg-blue-600 transition-all duration-500"
            style={{ width: `${allocWidthPct}%` }}
          />
        )}

        {/* Hatched amber bar: reserved, never allocated (pinned on right) */}
        {reserveWidthPct > 0 && (
          <div
            className="absolute inset-y-0 right-0 border-l-2 border-amber-700/80 dark:border-amber-500/80 bg-amber-500/10 transition-all duration-500"
            style={{ width: `${reserveWidthPct}%`, ...HATCH_STYLE }}
          />
        )}

        {/* Segment tick dividers */}
        <div
          className="pointer-events-none absolute inset-0 grid"
          style={{ gridTemplateColumns: `repeat(${segmentCount}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: segmentCount }).map((_, idx) => (
            <div
              key={idx}
              className={
                idx < segmentCount - 1
                  ? 'border-r border-slate-400/40 dark:border-slate-500/35 h-full'
                  : 'h-full'
              }
            />
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-600 dark:text-slate-400">
        {sessionAllocated > 0 ? (
          <span>
            <strong className="text-indigo-700 dark:text-indigo-300">{sessionAllocated.toLocaleString()} {unitLabel} session reserved</strong> · {safeReserved.toLocaleString()} host guard · {safeFree.toLocaleString()} free
          </span>
        ) : (
          <span>
            {safeReserved.toLocaleString()} host reserve, {safeFree.toLocaleString()} free
          </span>
        )}
      </div>
    </div>
  );
};

export const ResourceGauge: React.FC<ResourceGaugeProps> = ({
  kind,
  gpuIndex,
  total,
  reserved,
  allocated,
  free,
  sessionAllocated = 0,
}) => {
  let label = 'CPU';
  let unitLabel = 'millicores';
  let segments = Math.max(4, Math.min(32, Math.round(total / 1000) || 16));
  let icon = <Cpu className="w-4 h-4 text-blue-500" />;

  if (kind === 'ram') {
    label = 'Memory';
    unitLabel = 'MiB';
    segments = Math.max(4, Math.min(16, Math.round(total / 2048) || 8));
    icon = <Server className="w-4 h-4 text-purple-500" />;
  } else if (kind === 'vram') {
    label = `GPU ${gpuIndex ?? 0} VRAM`;
    unitLabel = 'MiB';
    segments = Math.max(4, Math.min(16, Math.round(total / 2048) || 8));
    icon = <HardDrive className="w-4 h-4 text-amber-500" />;
  }

  return (
    <div className="glass-card glass-card-interactive p-5 space-y-3">
      <div className="flex items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
        {icon}
        <span>{label} Capacity</span>
      </div>
      <CapacityBarRow
        label={label}
        unitLabel={unitLabel}
        total={total}
        reserved={reserved}
        allocated={allocated}
        free={free}
        segments={segments}
        sessionAllocated={sessionAllocated}
      />
    </div>
  );
};
