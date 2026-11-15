import React from 'react';
import { Cpu, Server, HardDrive } from 'lucide-react';

interface ResourceGaugeProps {
  kind: 'cpu' | 'ram' | 'vram';
  gpuIndex?: number | null;
  total: number;
  reserved: number;
  allocated: number;
  free: number;
}

export const ResourceGauge: React.FC<ResourceGaugeProps> = ({
  kind,
  gpuIndex,
  total,
  reserved,
  allocated,
  free,
}) => {
  const allocPercent = total > 0 ? Math.min(100, Math.round((allocated / total) * 100)) : 0;
  const reservePercent = total > 0 ? Math.min(100, Math.round((reserved / total) * 100)) : 10;
  const freePercent = Math.max(0, 100 - allocPercent - reservePercent);

  let title = 'CPU Capacity';
  let unit = 'm';
  let icon = <Cpu className="w-5 h-5 text-cyan-400" />;
  let barGradient = 'from-cyan-500 to-teal-400';

  if (kind === 'ram') {
    title = 'RAM Memory';
    unit = 'MiB';
    icon = <Server className="w-5 h-5 text-purple-400" />;
    barGradient = 'from-purple-500 to-indigo-400';
  } else if (kind === 'vram') {
    title = `GPU ${gpuIndex ?? 0} VRAM`;
    unit = 'MiB';
    icon = <HardDrive className={`w-5 h-5 ${gpuIndex === 1 ? 'text-orange-400' : 'text-amber-400'}`} />;
    barGradient = gpuIndex === 1 ? 'from-orange-500 to-amber-400' : 'from-amber-500 to-yellow-400';
  }

  // Format large numbers
  const formatVal = (val: number) => {
    if (kind === 'cpu') {
      return `${(val / 1000).toFixed(1)}c`;
    } else {
      if (val >= 1024) {
        return `${(val / 1024).toFixed(1)}G`;
      }
      return `${val}M`;
    }
  };

  return (
    <div className="glass-card glass-card-interactive p-5 flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-white/5 border border-white/10">
              {icon}
            </div>
            <div>
              <h3 className="font-semibold text-slate-100 text-sm tracking-wide">{title}</h3>
              <p className="text-xs text-slate-400">Host Reserve: {reservePercent}%</p>
            </div>
          </div>
          <span className="text-xl font-bold font-mono tracking-tight text-slate-100">
            {allocPercent}%
          </span>
        </div>

        {/* Progress Bar with 3 segments: Allocated, Reserved (10%), Free */}
        <div className="h-3 w-full bg-slate-950/60 rounded-full overflow-hidden p-0.5 border border-white/5 flex gap-0.5 mb-4">
          <div
            className={`h-full rounded-l-full bg-gradient-to-r ${barGradient} transition-all duration-500 shadow-sm`}
            style={{ width: `${allocPercent}%` }}
            title={`Allocated: ${allocated} ${unit} (${allocPercent}%)`}
          />
          <div
            className="h-full bg-slate-600/50 transition-all duration-500"
            style={{ width: `${reservePercent}%` }}
            title={`Host Reserved 10%: ${reserved} ${unit}`}
          />
          <div
            className="h-full rounded-r-full bg-emerald-500/20 transition-all duration-500"
            style={{ width: `${freePercent}%` }}
            title={`Free: ${free} ${unit} (${freePercent}%)`}
          />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/5 text-xs">
        <div>
          <span className="text-slate-400 block text-[11px]">Allocated</span>
          <span className="font-mono font-medium text-slate-200">{formatVal(allocated)}</span>
        </div>
        <div>
          <span className="text-slate-400 block text-[11px]">Free</span>
          <span className="font-mono font-medium text-emerald-400">{formatVal(free)}</span>
        </div>
        <div>
          <span className="text-slate-400 block text-[11px]">Total Pool</span>
          <span className="font-mono font-medium text-slate-400">{formatVal(total)}</span>
        </div>
      </div>
    </div>
  );
};
