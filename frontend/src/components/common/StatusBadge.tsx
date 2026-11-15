import React from 'react';
import { JobState } from '../../types';

interface StatusBadgeProps {
  state: JobState | string;
  size?: 'sm' | 'md';
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ state, size = 'md' }) => {
  const normState = state.toLowerCase();

  let colorClasses = 'bg-slate-800 text-slate-300 border-slate-700';
  let dotColor = 'bg-slate-400';

  switch (normState) {
    case 'queued':
      colorClasses = 'bg-amber-500/10 text-amber-300 border-amber-500/30';
      dotColor = 'bg-amber-400 animate-pulse';
      break;
    case 'admitted':
      colorClasses = 'bg-blue-500/10 text-blue-300 border-blue-500/30';
      dotColor = 'bg-blue-400';
      break;
    case 'allocated':
      colorClasses = 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30';
      dotColor = 'bg-cyan-400 animate-pulse';
      break;
    case 'running':
      colorClasses = 'bg-indigo-500/15 text-indigo-300 border-indigo-500/40';
      dotColor = 'bg-indigo-400 animate-ping';
      break;
    case 'completed':
      colorClasses = 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30';
      dotColor = 'bg-emerald-400';
      break;
    case 'failed':
      colorClasses = 'bg-rose-500/10 text-rose-300 border-rose-500/30';
      dotColor = 'bg-rose-400';
      break;
    case 'cancelled':
      colorClasses = 'bg-slate-700/30 text-slate-400 border-slate-600/30';
      dotColor = 'bg-slate-500';
      break;
    case 'released':
      colorClasses = 'bg-teal-500/10 text-teal-300 border-teal-500/30';
      dotColor = 'bg-teal-400';
      break;
  }

  const padding = size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs';

  return (
    <span className={`inline-flex items-center gap-1.5 font-medium rounded-full border ${padding} ${colorClasses} tracking-wide uppercase font-mono`}>
      <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
      {normState}
    </span>
  );
};
