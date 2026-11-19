import React, { useEffect, useState } from 'react';
import { wsService } from '../../services/websocket';
import { WebSocketEvent } from '../../types';
import { LifeBuoy, ShieldAlert, Radio } from 'lucide-react';
import { formatTime24IST } from '../../utils/formatters';

interface RecoveryLogItem {
  id: string;
  job_id: number;
  attempt_id: number;
  action: string;
  retry_count: number;
  reason: string;
  timestamp: string;
}

export const RecoveryLogPage: React.FC = () => {
  const [logs, setLogs] = useState<RecoveryLogItem[]>([
    // Baseline sample recovery entry to demonstrate the 4-step workflow
    {
      id: 'demo-1',
      job_id: 1042,
      attempt_id: 1,
      action: 'requeued',
      retry_count: 1,
      reason: 'Worker heartbeat lost after 6.0s threshold (timeout sweep)',
      timestamp: formatTime24IST(new Date()),
    },
  ]);

  useEffect(() => {
    const unsub = wsService.subscribe('recovery_event', (evt: WebSocketEvent) => {
      const d = evt.data;
      const entry: RecoveryLogItem = {
        id: Math.random().toString(),
        job_id: d.job_id,
        attempt_id: d.attempt_id,
        action: d.action,
        retry_count: d.retry_count,
        reason: d.reason || 'Worker loss detected by E4 heartbeat monitor',
        timestamp: formatTime24IST(new Date()),
      };
      setLogs((prev) => [entry, ...prev]);
    });

    return () => {
      unsub();
    };
  }, []);

  return (
    <div className="space-y-6">
      {/* Title */}
      <div>
        <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
          <LifeBuoy className="w-5 h-5 text-rose-400" />
          Worker Liveness & Auto-Recovery Audit Log
        </h1>
        <p className="text-xs text-slate-400 font-mono mt-0.5">
          E4 Heartbeat Monitor ➔ E1 Stop & Confirm ➔ E3 Resource Release ➔ E2 Requeue (max 2 retries)
        </p>
      </div>

      {/* Explanation Banner */}
      <div className="glass-card p-5 border border-rose-500/20 bg-rose-500/5">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-rose-500/10 text-rose-400 border border-rose-500/20 flex-shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-semibold text-xs text-slate-200 mb-1">
              Deterministic 4-Step Recovery Protocol (BR-11, BR-12)
            </h3>
            <ol className="text-xs text-slate-400 space-y-1 list-decimal list-inside font-mono">
              <li>E4 worker liveness sweep flags worker lost if no heartbeat received for &gt; 6.0 seconds.</li>
              <li>E1 supervisor issues SIGTERM, waits 2.0s grace period, issues SIGKILL, and polls proc.poll() until termination is confirmed.</li>
              <li>E3 releases allocated CPU, RAM, and GPU capacity back into authoritative resource pool.</li>
              <li>E2 requeues job into scheduling structures preserving initial submission timestamp if retry_count &lt; 2.</li>
            </ol>
          </div>
        </div>
      </div>

      {/* Recovery Log Table */}
      <div className="glass-card overflow-hidden border border-white/10 shadow-xl">
        <div className="p-4 border-b border-white/10 flex items-center justify-between bg-slate-900/60">
          <span className="font-semibold text-xs text-slate-200 flex items-center gap-2">
            <Radio className="w-3.5 h-3.5 text-rose-400 animate-pulse" />
            Recovery Events ({logs.length})
          </span>
          <span className="text-[11px] font-mono text-slate-400">Deterministic Recovery Guarantee &le; 10s</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead>
              <tr className="border-b border-white/10 text-slate-400 uppercase text-[11px]">
                <th className="py-3 px-4">Job ID</th>
                <th className="py-3 px-4">Attempt</th>
                <th className="py-3 px-4">Recovery Action</th>
                <th className="py-3 px-4">Retry Count</th>
                <th className="py-3 px-4">Failure Reason</th>
                <th className="py-3 px-4 text-right">Event Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-white/5 transition-colors">
                  <td className="py-3 px-4 font-bold text-slate-200">#{log.job_id}</td>
                  <td className="py-3 px-4 text-slate-300">Attempt #{log.attempt_id}</td>
                  <td className="py-3 px-4">
                    <span className="px-2 py-0.5 rounded text-[11px] uppercase font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      {log.action}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-slate-300 font-bold">
                    {log.retry_count} / 2
                  </td>
                  <td className="py-3 px-4 text-slate-400 font-sans text-xs">
                    {log.reason}
                  </td>
                  <td className="py-3 px-4 text-right text-slate-400">
                    {log.timestamp}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
