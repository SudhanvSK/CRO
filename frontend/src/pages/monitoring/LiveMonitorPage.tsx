import React, { useEffect, useState } from 'react';
import { ResourcePool, QueueStatus, WebSocketEvent } from '../../types';
import { api } from '../../services/api';
import { wsService } from '../../services/websocket';
import { ResourceGauge } from '../../components/common/ResourceGauge';
import {
  Activity,
  RefreshCw,
  Radio,
  ListFilter,
  Server,
  Cpu,
  HardDrive,
  HeartPulse,
  Terminal
} from 'lucide-react';

export const LiveMonitorPage: React.FC = () => {
  const [resources, setResources] = useState<ResourcePool[]>([]);
  const [queueStatus, setQueueStatus] = useState<QueueStatus | null>(null);
  const [systemInfo, setSystemInfo] = useState<any>(null);
  const [activeEngineTab, setActiveEngineTab] = useState<'all' | 'e1' | 'e2' | 'e3' | 'e4'>('all');
  const [eventLogs, setEventLogs] = useState<Array<{ id: string; type: string; text: string; time: string }>>([]);

  const fetchTelemetry = async () => {
    try {
      const [resData, qData, sysData] = await Promise.all([
        api.getResources(),
        api.getQueueStatus(),
        api.getSystemInfo().catch(() => null),
      ]);
      setResources(resData.resources || []);
      setQueueStatus(qData);
      if (sysData) setSystemInfo(sysData);
    } catch (err) {
      console.error('Failed to load telemetry:', err);
    }
  };

  useEffect(() => {
    fetchTelemetry();

    // Subscribe to capacity updates
    const unsubCap = wsService.subscribe('capacity', () => {
      fetchTelemetry();
      addLog('capacity', `E3 Capacity snapshot updated across CPU, RAM, and GPU pools`);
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
    setEventLogs((prev) => [entry, ...prev].slice(0, 40));
  };

  const cpuRes = resources.find((r) => r.kind === 'cpu');
  const ramRes = resources.find((r) => r.kind === 'ram');
  const gpuResources = resources.filter((r) => r.kind === 'vram');

  return (
    <div className="space-y-6">
      {/* Title Bar & Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-100 dark:text-slate-100 text-slate-800 flex items-center gap-2">
              <Activity className="w-5 h-5 text-sky-400" />
              Live Telemetry & Engine Orchestration
            </h1>
            <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs font-mono">
              <Radio className="w-3 h-3 animate-pulse" /> Sub-2s Guarantee
            </span>
          </div>
          <p className="text-xs text-slate-400 dark:text-slate-400 text-slate-500 font-mono mt-0.5">
            Authoritative E1 Execution • E2 Scheduling • E3 Allocation • E4 Monitoring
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

      {/* Central Server Hardware Discovery Card */}
      {systemInfo && (
        <div className="glass-card p-4 border border-sky-500/20 bg-sky-500/5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/5 dark:border-white/5 border-slate-200">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-sky-500/10 text-sky-400 border border-sky-500/20">
                <Server className="w-4 h-4" />
              </div>
              <div>
                <span className="text-xs font-bold text-slate-200 dark:text-slate-200 text-slate-800 flex items-center gap-2">
                  Central Server Host: {systemInfo.hostname}
                  <span className="px-1.5 py-0.2 rounded text-[10px] font-mono bg-sky-500/20 text-sky-300">
                    {systemInfo.capacity_mode === 'real_hardware' ? 'REAL HARDWARE' : 'BENCHMARK EMULATION'}
                  </span>
                </span>
                <span className="text-[11px] font-mono text-slate-400 dark:text-slate-400 text-slate-500">
                  {systemInfo.os} • LAN IP: <strong className="text-sky-400">{systemInfo.lan_ip}</strong>:8000
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs font-mono">
              <span className="px-2.5 py-1 rounded-md bg-white/5 dark:bg-white/5 bg-slate-100 border border-white/10 dark:border-white/10 border-slate-200 text-slate-300 dark:text-slate-300 text-slate-700">
                Host Reserve: <strong className="text-amber-400">{systemInfo.server_reserve_percent}%</strong> (Protected)
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3 text-xs font-mono">
            <div>
              <span className="text-[11px] text-slate-400 block">CPU Hardware</span>
              <span className="font-semibold text-slate-200 dark:text-slate-200 text-slate-800">
                {systemInfo.cpu_model || 'Intel'} ({systemInfo.cpu_cores} Cores)
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-400 block">Total RAM</span>
              <span className="font-semibold text-slate-200 dark:text-slate-200 text-slate-800">
                {systemInfo.total_ram_mib} MiB (~{(systemInfo.total_ram_mib / 1024).toFixed(1)} GB)
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-400 block">Available RAM</span>
              <span className="font-semibold text-emerald-400">
                {systemInfo.available_ram_mib} MiB
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-400 block">Discrete GPUs</span>
              <span className={`font-semibold ${systemInfo.gpu_count > 0 ? 'text-purple-400' : 'text-slate-400'}`}>
                {systemInfo.gpu_count > 0 ? `${systemInfo.gpu_count} GPU(s)` : '0 GPUs (Host Has No NVIDIA GPU)'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Engine Switcher Tabs */}
      <div className="flex items-center gap-1.5 p-1 glass-card border border-white/5 w-fit">
        {[
          { id: 'all', label: 'Overview (All Engines)', icon: <Activity className="w-3.5 h-3.5" /> },
          { id: 'e1', label: 'E1: Execution', icon: <Terminal className="w-3.5 h-3.5" /> },
          { id: 'e2', label: 'E2: Scheduling', icon: <ListFilter className="w-3.5 h-3.5" /> },
          { id: 'e3', label: 'E3: Allocation', icon: <Cpu className="w-3.5 h-3.5" /> },
          { id: 'e4', label: 'E4: Recovery & Liveness', icon: <HeartPulse className="w-3.5 h-3.5" /> },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveEngineTab(tab.id as any)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
              activeEngineTab === tab.id
                ? 'bg-sky-500/20 text-sky-300 dark:text-sky-300 text-sky-700 border border-sky-500/30'
                : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {/* Authoritative Resource Gauges */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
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

        {gpuResources.length > 0 ? (
          gpuResources.map((gpu) => (
            <ResourceGauge
              key={gpu.resource_id}
              kind="vram"
              gpuIndex={gpu.gpu_index ?? 0}
              total={gpu.total}
              reserved={gpu.reserved}
              allocated={gpu.allocated}
              free={gpu.free}
            />
          ))
        ) : (
          <div className="glass-card p-5 border border-purple-500/20 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <HardDrive className="w-4 h-4 text-purple-400" />
                  GPU / VRAM Pool
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-purple-500/10 text-purple-400 border border-purple-500/20">
                  REAL HARDWARE
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Host laptop has 0 discrete NVIDIA GPUs detected. E3 correctly protects against fabricated GPU resources.
              </p>
            </div>
            <div className="mt-4 pt-3 border-t border-white/5 text-[11px] font-mono text-purple-300">
              VRAM requests: Handled safely (NO_SUITABLE_GPU)
            </div>
          </div>
        )}
      </div>

      {/* Queue State and Live Events Split View */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Queue Status & Engine Metrics (7 cols) */}
        <div className="lg:col-span-7 space-y-4">
          <div className="glass-card p-5 border border-white/10 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <ListFilter className="w-5 h-5 text-sky-400" />
                <div>
                  <h2 className="font-bold text-slate-100 dark:text-slate-100 text-slate-800 text-sm">
                    E2 Workload Scheduling Queue
                  </h2>
                  <p className="text-xs text-slate-400">0.5s admission cycle • 60s Starvation Guard</p>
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
                        Queue is currently empty. All submitted workloads are allocated or completed.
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
                <h2 className="font-bold text-slate-100 dark:text-slate-100 text-slate-800 text-sm">
                  WebSocket Event Feed
                </h2>
              </div>
              <span className="text-[10px] font-mono text-slate-400">Sub-2s Real-time</span>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 pr-1 font-mono text-xs">
              {eventLogs.length === 0 ? (
                <div className="text-center py-16 text-slate-500">
                  Awaiting live engine events from central server...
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
                        : 'bg-slate-900/60 border-white/5 text-slate-300 dark:text-slate-300 text-slate-700'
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
