import React, { useEffect, useState } from 'react';
import { ResourcePool, QueueStatus, WebSocketEvent } from '../../types';
import { api } from '../../services/api';
import { wsService } from '../../services/websocket';
import { ResourceGauge } from '../../components/common/ResourceGauge';
import { Activity, RefreshCw, Radio, ListFilter } from 'lucide-react';

export const LiveMonitorPage: React.FC = () => {
  const [resources, setResources] = useState<ResourcePool[]>([]);
  const [queueStatus, setQueueStatus] = useState<QueueStatus | null>(null);
  const [eventLogs, setEventLogs] = useState<Array<{ id: string; type: string; text: string; time: string }>>([]);

  const fetchTelemetry = async () => {
    try {
      const [resData, qData] = await Promise.all([
        api.getResources(),
        api.getQueueStatus(),
      ]);
      setResources(resData.resources);
      setQueueStatus(qData);
    } catch (err) {
      console.error('Failed to load telemetry:', err);
    }
  };

  useEffect(() => {
    fetchTelemetry();

    // Subscribe to capacity updates
    const unsubCap = wsService.subscribe('capacity', () => {
      fetchTelemetry();
      addLog('capacity', `Capacity snapshot updated across CPU, RAM, and GPU pools`);
    });

    // Subscribe to job state changes
    const unsubState = wsService.subscribe('job_state', (evt: WebSocketEvent) => {
      fetchTelemetry();
      const d = evt.data;
      addLog('job_state', `Job #${d.job_id} [${d.user_id}] state: ${d.from_state} ➔ ${d.to_state} (${d.reason})`);
    });

    // Subscribe to recovery events
    const unsubRecov = wsService.subscribe('recovery_event', (evt: WebSocketEvent) => {
      fetchTelemetry();
      const d = evt.data;
      addLog('recovery_event', `CRITICAL RECOVERY: Worker lost for Job #${d.job_id}. Action: ${d.action} (retry ${d.retry_count}/2)`);
    });

    return () => {
      unsubCap();
      unsubState();
      unsubRecov();
    };
  }, []);

  const addLog = (type: string, text: string) => {
    const entry = {
      id: Math.random().toString(),
      type,
      text,
      time: new Date().toLocaleTimeString(),
    };
    setEventLogs((prev) => [entry, ...prev].slice(0, 30));
  };

  const cpuRes = resources.find((r) => r.kind === 'cpu');
  const ramRes = resources.find((r) => r.kind === 'ram');
  const gpu0Res = resources.find((r) => r.kind === 'vram' && r.gpu_index === 0);
  const gpu1Res = resources.find((r) => r.kind === 'vram' && r.gpu_index === 1);

  return (
    <div className="space-y-6">
      {/* Title Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-100 flex items-center gap-2">
              <Activity className="w-5 h-5 text-sky-400" />
              Live Telemetry & Resource Pools
            </h1>
            <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs font-mono">
              <Radio className="w-3 h-3 animate-pulse" /> Sub-2s Guarantee
            </span>
          </div>
          <p className="text-xs text-slate-400 font-mono mt-0.5">
            Authoritative E3 allocations with 10% host reserve and row-level locking protection
          </p>
        </div>

        <button
          onClick={fetchTelemetry}
          className="tactile-btn tactile-btn-secondary px-3.5 py-2 rounded-xl text-xs flex items-center gap-2 self-start"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh Telemetry
        </button>
      </div>

      {/* 4 Authoritative Resource Gauges */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {cpuRes ? (
          <ResourceGauge
            kind="cpu"
            total={cpuRes.total}
            reserved={cpuRes.reserved}
            allocated={cpuRes.allocated}
            free={cpuRes.free}
          />
        ) : (
          <div className="glass-card p-5 animate-pulse text-xs text-slate-400">Loading CPU Pool...</div>
        )}

        {ramRes ? (
          <ResourceGauge
            kind="ram"
            total={ramRes.total}
            reserved={ramRes.reserved}
            allocated={ramRes.allocated}
            free={ramRes.free}
          />
        ) : (
          <div className="glass-card p-5 animate-pulse text-xs text-slate-400">Loading RAM Pool...</div>
        )}

        {gpu0Res ? (
          <ResourceGauge
            kind="vram"
            gpuIndex={0}
            total={gpu0Res.total}
            reserved={gpu0Res.reserved}
            allocated={gpu0Res.allocated}
            free={gpu0Res.free}
          />
        ) : (
          <div className="glass-card p-5 animate-pulse text-xs text-slate-400">Loading GPU 0...</div>
        )}

        {gpu1Res ? (
          <ResourceGauge
            kind="vram"
            gpuIndex={1}
            total={gpu1Res.total}
            reserved={gpu1Res.reserved}
            allocated={gpu1Res.allocated}
            free={gpu1Res.free}
          />
        ) : (
          <div className="glass-card p-5 animate-pulse text-xs text-slate-400">Loading GPU 1...</div>
        )}
      </div>

      {/* Queue State and Live Events Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Queue Status (7 cols) */}
        <div className="lg:col-span-7 space-y-4">
          <div className="glass-card p-5 border border-white/10 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <ListFilter className="w-5 h-5 text-sky-400" />
                <div>
                  <h2 className="font-bold text-slate-100 text-sm">E2 Workload Scheduling Queue</h2>
                  <p className="text-xs text-slate-400">0.5s admission cycle evaluation</p>
                </div>
              </div>

              {queueStatus && (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono uppercase px-2.5 py-1 rounded-md bg-white/5 border border-white/10 text-slate-300">
                    Policy: <strong className="text-sky-300">{queueStatus.active_policy}</strong>
                  </span>
                  <span className={`text-xs font-mono uppercase px-2 py-1 rounded-md border ${
                    queueStatus.admission_paused
                      ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                      : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  }`}>
                    {queueStatus.admission_paused ? 'Admissions Paused' : 'Active'}
                  </span>
                </div>
              )}
            </div>

            {/* Queue Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400 font-semibold uppercase text-[11px]">
                    <th className="pb-2.5">Job ID</th>
                    <th className="pb-2.5">User</th>
                    <th className="pb-2.5">Need Class</th>
                    <th className="pb-2.5">Requested Resources</th>
                    <th className="pb-2.5 text-right">Queued At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 font-mono">
                  {!queueStatus || queueStatus.items.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        Queue is currently empty. All submitted workloads are allocated or finished.
                      </td>
                    </tr>
                  ) : (
                    queueStatus.items.map((item) => (
                      <tr key={item.job_id} className="hover:bg-white/5">
                        <td className="py-2.5 font-bold text-slate-200">#{item.job_id}</td>
                        <td className="py-2.5 text-slate-300">{item.user_id}</td>
                        <td className="py-2.5">
                          <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                            item.need_class === 1
                              ? 'bg-rose-500/10 text-rose-300 border border-rose-500/20'
                              : item.need_class === 2
                              ? 'bg-amber-500/10 text-amber-300 border border-amber-500/20'
                              : 'bg-slate-700/30 text-slate-300'
                          }`}>
                            Class {item.need_class}
                          </span>
                        </td>
                        <td className="py-2.5 text-slate-300">
                          {item.cpu_milli}m / {item.ram_mib}M {item.vram_mib > 0 ? `/ ${item.vram_mib}M GPU` : ''}
                        </td>
                        <td className="py-2.5 text-right text-slate-400">
                          {new Date(item.submitted_at).toLocaleTimeString()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right: Live Event Stream Terminal (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="glass-card p-5 border border-white/10 shadow-xl flex flex-col h-[400px]">
            <div className="flex items-center justify-between mb-3 pb-2 border-b border-white/10">
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-emerald-400" />
                <h2 className="font-bold text-slate-100 text-sm">WebSocket Event Feed</h2>
              </div>
              <span className="text-[10px] font-mono text-slate-400">Sub-2s Real-time</span>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1 font-mono text-xs">
              {eventLogs.length === 0 ? (
                <div className="text-center py-16 text-slate-500">
                  Awaiting live engine events...
                </div>
              ) : (
                eventLogs.map((log) => (
                  <div
                    key={log.id}
                    className={`p-2.5 rounded-lg border text-[11px] leading-relaxed transition-all ${
                      log.type === 'recovery_event'
                        ? 'bg-rose-950/40 border-rose-500/30 text-rose-200'
                        : log.type === 'capacity'
                        ? 'bg-cyan-950/30 border-cyan-500/20 text-cyan-200'
                        : 'bg-slate-900/60 border-white/5 text-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] text-slate-400 mb-0.5">
                      <span className="uppercase tracking-wider font-semibold">{log.type}</span>
                      <span>{log.time}</span>
                    </div>
                    <div className="break-words">{log.text}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
