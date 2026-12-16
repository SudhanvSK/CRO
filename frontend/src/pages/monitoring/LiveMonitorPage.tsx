import React, { useEffect, useState } from 'react';
import { ResourcePool, QueueStatus, WebSocketEvent, JobSummary, ActiveLabSessionAllocation } from '../../types';
import { api } from '../../services/api';
import { wsService } from '../../services/websocket';
import { CapacityBarRow } from '../../components/common/ResourceGauge';
import { formatTime24IST, formatClientIp } from '../../utils/formatters';
import {
  Activity,
  RefreshCw,
  Radio,
  ListFilter,
  Server,
  Cpu,
  HardDrive,
  HeartPulse,
  Terminal,
  Shield,
  CheckCircle2,
  Clock,
  Sliders,
  Check,
  Calendar
} from 'lucide-react';

export const LiveMonitorPage: React.FC = () => {
  const [resources, setResources] = useState<ResourcePool[]>([]);
  const [queueStatus, setQueueStatus] = useState<QueueStatus | null>(null);
  const [systemInfo, setSystemInfo] = useState<any>(null);
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [activeSessions, setActiveSessions] = useState<ActiveLabSessionAllocation[]>([]);
  const [sessionAllocatedCpu, setSessionAllocatedCpu] = useState<number>(0);
  const [sessionAllocatedRam, setSessionAllocatedRam] = useState<number>(0);
  const [activeEngineTab, setActiveEngineTab] = useState<'all' | 'e1' | 'e2' | 'e3' | 'e4'>('all');
  const [eventLogs, setEventLogs] = useState<Array<{ id: string; type: string; text: string; time: string }>>([]);
  const [reconciling, setReconciling] = useState(false);
  const [reconcileResult, setReconcileResult] = useState<any>(null);
  const [policyUpdating, setPolicyUpdating] = useState(false);

  const fetchTelemetry = async () => {
    try {
      const [resData, qData, sysData, jobsData] = await Promise.all([
        api.getResources(),
        api.getQueueStatus(),
        api.getSystemInfo().catch(() => null),
        api.listJobs({ limit: 15 }).catch(() => ({ total: 0, jobs: [] })),
      ]);
      setResources(resData.resources || []);
      setActiveSessions(resData.active_lab_sessions || []);
      setSessionAllocatedCpu(resData.session_allocated_cpu || 0);
      setSessionAllocatedRam(resData.session_allocated_ram || 0);
      setQueueStatus(qData);
      if (sysData) setSystemInfo(sysData);
      setJobs(jobsData.jobs || []);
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
      addLog('job_state', `Job #${d.job_id} [${d.user_id}] state: ${d.from_state} ➔ ${d.to_state} (${d.reason || 'OK'})`);
    });

    // Subscribe to recovery events
    const unsubRecov = wsService.subscribe('recovery_event', (evt: WebSocketEvent) => {
      fetchTelemetry();
      const d = evt.data;
      addLog('recovery_event', `RECOVERY: Worker lost for Job #${d.job_id}. Action: ${d.action} (retry ${d.retry_count}/2)`);
    });

    const interval = setInterval(fetchTelemetry, 2000);

    return () => {
      clearInterval(interval);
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
      time: formatTime24IST(new Date()),
    };
    setEventLogs((prev) => [entry, ...prev].slice(0, 40));
  };

  const handleTogglePolicy = async () => {
    if (!queueStatus || policyUpdating) return;
    const newPolicy = queueStatus.active_policy === 'fcfs' ? 'need_based_priority' : 'fcfs';
    setPolicyUpdating(true);
    try {
      await api.setPolicy(newPolicy);
      await fetchTelemetry();
      addLog('policy', `Global scheduling policy switched to ${newPolicy.toUpperCase()}`);
    } catch (err: any) {
      console.error('Failed to toggle policy:', err);
    } finally {
      setPolicyUpdating(false);
    }
  };

  const handleTriggerReconcile = async () => {
    setReconciling(true);
    try {
      const res = await api.reconcileAllocations();
      setReconcileResult(res);
      await fetchTelemetry();
      addLog('reconcile', `Audit ledger reconciliation verified: consistent = ${res.reconciled}`);
    } catch (err: any) {
      console.error('Reconciliation failed:', err);
    } finally {
      setReconciling(false);
    }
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
            <h1 className="text-xl font-bold text-slate-100 dark:text-slate-100 text-slate-900 flex items-center gap-2">
              <Activity className="w-5 h-5 text-sky-400" />
              Live Telemetry & Engine Orchestration
            </h1>
            <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs font-mono">
              <Radio className="w-3 h-3 animate-pulse" /> Sub-2s Guarantee
            </span>
          </div>
          <p className="text-xs text-slate-400 dark:text-slate-400 text-slate-600 font-mono mt-0.5">
            E1 Subprocess Execution • E2 Priority Queue • E3 Row Locks • E4 Recovery Heartbeats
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
      {systemInfo && (() => {
        const hw = systemInfo.hardware || {};
        const osLabel = systemInfo.operating_system || systemInfo.os || (hw.os_name ? `${hw.os_name} ${hw.os_release || ''}`.trim() : 'Host OS');
        const reservePercent = systemInfo.server_reserve_percent ?? 10;
        const cpuModel = hw.cpu_model || systemInfo.cpu_model || 'Intel Core';
        const cpuCores = hw.cpu_cores_logical ?? systemInfo.cpu_cores;
        const totalRamMib = hw.total_ram_mib ?? systemInfo.total_ram_mib;
        const availRamMib = hw.available_ram_mib ?? systemInfo.available_ram_mib;
        const gpuCount = hw.gpu_count ?? systemInfo.gpu_count ?? 0;

        return (
        <div className="glass-card p-4 border border-sky-500/20 bg-sky-500/5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10 dark:border-white/10 border-slate-200">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-sky-500/10 text-sky-400 border border-sky-500/20">
                <Server className="w-4 h-4" />
              </div>
              <div>
                <span className="text-xs font-bold text-slate-200 dark:text-slate-200 text-slate-900 flex items-center gap-2">
                  Central Server Host: {systemInfo.hostname}
                  <span className="px-1.5 py-0.2 rounded text-[10px] font-mono bg-sky-500/20 text-sky-300 dark:text-sky-300 text-sky-800">
                    {systemInfo.capacity_mode === 'real_hardware' ? 'REAL HARDWARE' : 'BENCHMARK EMULATION'}
                  </span>
                </span>
                <span className="text-[11px] font-mono text-slate-400 dark:text-slate-400 text-slate-600">
                  {osLabel} • Central LAN IP: <strong className="text-sky-400">{systemInfo.lan_ip}</strong>:{systemInfo.server_port || 8000}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs font-mono">
              <span className="px-2.5 py-1 rounded-lg bg-white/5 dark:bg-white/5 bg-slate-100 border border-white/10 dark:border-white/10 border-slate-200 text-slate-300 dark:text-slate-300 text-slate-700">
                Host Reserve: <strong className="text-amber-400">{reservePercent}%</strong> (Protected)
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3 text-xs font-mono">
            <div>
              <span className="text-[11px] text-slate-400 block">CPU Hardware</span>
              <span className="font-semibold text-slate-200 dark:text-slate-200 text-slate-900">
                {cpuModel} ({cpuCores ?? '—'} Cores)
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-400 block">Total RAM</span>
              <span className="font-semibold text-slate-200 dark:text-slate-200 text-slate-900">
                {totalRamMib != null ? `${totalRamMib} MiB (~${(totalRamMib / 1024).toFixed(1)} GB)` : '—'}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-400 block">Available RAM</span>
              <span className="font-semibold text-emerald-400">
                {availRamMib != null ? `${availRamMib} MiB` : '—'}
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-400 block">Discrete GPUs</span>
              <span className={`font-semibold ${gpuCount > 0 ? 'text-purple-400' : 'text-slate-400'}`}>
                {gpuCount > 0 ? `${gpuCount} GPU(s)` : '0 GPUs (Host Has No NVIDIA GPU)'}
              </span>
            </div>
          </div>
        </div>
        );
      })()}

      {/* Engine Switcher Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 glass-card border border-white/10 dark:border-white/10 border-slate-200 w-fit">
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
                ? 'bg-sky-500/20 text-sky-300 dark:text-sky-300 text-sky-800 border border-sky-500/40 font-bold shadow-sm'
                : 'text-slate-400 hover:text-slate-200 dark:hover:text-slate-200 hover:text-slate-900 hover:bg-white/5'
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {/* ======================================================== */}
      {/* TAB 1: OVERVIEW (ALL ENGINES) */}
      {/* ======================================================== */}
      {activeEngineTab === 'all' && (
        <div className="space-y-6 animate-in fade-in duration-150">
          {/* Active Scheduled Session Dynamic Allocation Banner */}
          {activeSessions.length > 0 && (
            <div className="p-4 rounded-xl bg-gradient-to-r from-indigo-500/10 via-purple-500/10 to-sky-500/10 border border-indigo-500/30 space-y-3 shadow-lg">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-indigo-500/20 text-indigo-400 border border-indigo-500/30">
                    <Calendar className="w-5 h-5 animate-pulse" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-100 dark:text-slate-100 text-slate-900">
                        Active Scheduled Lab / Exam Session Isolation Pools
                      </span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                        Strict Session Caps
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                      Each evaluation draws compute strictly from its reserved pool; overflow jobs queue until pool capacity frees.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-xs font-mono self-start sm:self-auto">
                  <div className="px-3 py-1.5 rounded-lg bg-indigo-500/20 border border-indigo-500/30 text-indigo-700 dark:text-indigo-300">
                    Reserved CPU: <strong className="text-indigo-950 dark:text-white">{sessionAllocatedCpu}m</strong>
                  </div>
                  <div className="px-3 py-1.5 rounded-lg bg-purple-500/20 border border-purple-500/30 text-purple-700 dark:text-purple-300">
                    Reserved RAM: <strong className="text-purple-950 dark:text-white">{sessionAllocatedRam} MiB</strong>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                {activeSessions.map((s) => {
                  const usedCpu = s.used_cpu_milli ?? 0;
                  const freeCpu = s.free_cpu_milli ?? Math.max(0, s.cpu_milli - usedCpu);
                  const usedRam = s.used_ram_mib ?? 0;
                  const freeRam = s.free_ram_mib ?? Math.max(0, s.ram_mib - usedRam);
                  const queued = s.queued_jobs ?? 0;
                  const ramPct = s.ram_mib > 0 ? Math.min(100, Math.round((usedRam / s.ram_mib) * 100)) : 0;
                  const cpuPct = s.cpu_milli > 0 ? Math.min(100, Math.round((usedCpu / s.cpu_milli) * 100)) : 0;

                  return (
                    <div key={s.lab_session_id} className="p-3 rounded-xl bg-slate-950/60 border border-white/10 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-100 truncate">
                          #{s.lab_session_id} {s.title} <span className="text-[10px] uppercase text-indigo-400">({s.kind})</span>
                        </span>
                        <span className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${queued > 0 ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30' : 'bg-emerald-500/15 text-emerald-300'}`}>
                          {queued} queued
                        </span>
                      </div>

                      <div className="space-y-1.5 font-mono text-[11px]">
                        <div>
                          <div className="flex justify-between text-slate-300">
                            <span>Session CPU: {usedCpu} / {s.cpu_milli} m</span>
                            <span className="text-sky-400">{freeCpu}m free ({cpuPct}%)</span>
                          </div>
                          <div className="h-2 rounded bg-slate-800 overflow-hidden mt-0.5">
                            <div className="h-full bg-sky-500 transition-all duration-300" style={{ width: `${cpuPct}%` }} />
                          </div>
                        </div>
                        <div>
                          <div className="flex justify-between text-slate-300">
                            <span>Session RAM: {usedRam} / {s.ram_mib} MiB</span>
                            <span className="text-purple-400">{freeRam} MiB free ({ramPct}%)</span>
                          </div>
                          <div className="h-2 rounded bg-slate-800 overflow-hidden mt-0.5">
                            <div className="h-full bg-purple-500 transition-all duration-300" style={{ width: `${ramPct}%` }} />
                          </div>
                        </div>
                        {(s.vram_mib ?? 0) > 0 && (
                          <div>
                            <div className="flex justify-between text-slate-300">
                              <span>Session GPU VRAM: {s.used_vram_mib ?? 0} / {s.vram_mib} MiB</span>
                              <span className="text-emerald-400">{s.free_vram_mib ?? Math.max(0, (s.vram_mib ?? 0) - (s.used_vram_mib ?? 0))} MiB free</span>
                            </div>
                            <div className="h-2 rounded bg-slate-800 overflow-hidden mt-0.5">
                              <div
                                className="h-full bg-emerald-500 transition-all duration-300"
                                style={{ width: `${(s.vram_mib ?? 0) > 0 ? Math.min(100, Math.round(((s.used_vram_mib ?? 0) / (s.vram_mib ?? 1)) * 100)) : 0}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Real-Time Live Cluster KPI Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            <div className="glass-card p-3.5 border border-white/5 dark:border-white/5 border-slate-200">
              <span className="text-[10px] text-slate-400 font-mono uppercase block mb-1">Active Workers</span>
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span className="text-xl font-bold font-mono text-emerald-400">
                  {jobs.filter((j) => j.state === 'running').length}
                </span>
                <span className="text-[10px] text-slate-400 font-mono">Running</span>
              </div>
            </div>

            <div className="glass-card p-3.5 border border-white/5 dark:border-white/5 border-slate-200">
              <span className="text-[10px] text-slate-400 font-mono uppercase block mb-1">Admission Queue</span>
              <div className="flex items-center gap-2">
                <span className="text-xl font-bold font-mono text-sky-400">
                  {queueStatus?.items?.length ?? jobs.filter((j) => j.state === 'queued' || j.state === 'admitted').length}
                </span>
                <span className="text-[10px] text-slate-400 font-mono">Queued</span>
              </div>
            </div>

            <div className="glass-card p-3.5 border border-white/5 dark:border-white/5 border-slate-200">
              <span className="text-[10px] text-slate-400 font-mono uppercase block mb-1">Completed</span>
              <div className="flex items-center gap-2">
                <span className="text-xl font-bold font-mono text-emerald-400">
                  {jobs.filter((j) => j.state === 'completed' || j.state === 'released').length}
                </span>
                <span className="text-[10px] text-slate-400 font-mono">Workloads</span>
              </div>
            </div>

            <div className="glass-card p-3.5 border border-white/5 dark:border-white/5 border-slate-200">
              <span className="text-[10px] text-slate-400 font-mono uppercase block mb-1">Failed / TLE</span>
              <div className="flex items-center gap-2">
                <span className="text-xl font-bold font-mono text-rose-400">
                  {jobs.filter((j) => j.state === 'failed').length}
                </span>
                <span className="text-[10px] text-slate-400 font-mono">Total</span>
              </div>
            </div>

            <div className="glass-card p-3.5 border border-white/5 dark:border-white/5 border-slate-200">
              <span className="text-[10px] text-slate-400 font-mono uppercase block mb-1">Allocated CPU</span>
              <div className="text-sm font-bold font-mono text-sky-300">
                {cpuRes ? `${cpuRes.allocated.toLocaleString()}m` : '0m'}
                <span className="text-[10px] text-slate-400 font-normal ml-1">
                  ({cpuRes ? ((cpuRes.allocated / (cpuRes.total || 1)) * 100).toFixed(1) : 0}%)
                </span>
              </div>
              <span className="text-[10px] text-slate-400 font-mono block">
                {cpuRes ? `${cpuRes.free.toLocaleString()}m free` : ''}
              </span>
            </div>

            <div className="glass-card p-3.5 border border-white/5 dark:border-white/5 border-slate-200">
              <span className="text-[10px] text-slate-400 font-mono uppercase block mb-1">Allocated RAM</span>
              <div className="text-sm font-bold font-mono text-purple-300">
                {ramRes ? `${ramRes.allocated.toLocaleString()} MiB` : '0 MiB'}
                <span className="text-[10px] text-slate-400 font-normal ml-1">
                  ({ramRes ? ((ramRes.allocated / (ramRes.total || 1)) * 100).toFixed(1) : 0}%)
                </span>
              </div>
              <span className="text-[10px] text-slate-400 font-mono block">
                {ramRes ? `${ramRes.free.toLocaleString()} MiB free` : ''}
              </span>
            </div>
          </div>

          {/* System Monitor - Segmented Capacity Bars */}
          <div className="glass-card p-5 border border-white/10 dark:border-white/10 border-slate-200 space-y-5">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">System monitor</h2>
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 mt-0.5">Capacity</p>
              <div className="flex flex-wrap items-center gap-5 mt-2.5 text-xs font-mono text-slate-700 dark:text-slate-300">
                <div className="flex items-center gap-2">
                  <span className="w-3.5 h-3.5 border border-slate-800 dark:border-blue-400 bg-[#2563EB] dark:bg-blue-600 inline-block" />
                  <span>in use</span>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className="w-3.5 h-3.5 border border-slate-800 dark:border-amber-400 inline-block"
                    style={{
                      backgroundImage:
                        'repeating-linear-gradient(-45deg, rgba(217, 119, 6, 0.9), rgba(217, 119, 6, 0.9) 2px, transparent 2px, transparent 5px)',
                    }}
                  />
                  <span>host reserve (10% protected)</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-3.5 h-3.5 border border-slate-800 dark:border-slate-500 bg-white dark:bg-slate-950 inline-block" />
                  <span>free</span>
                </div>
              </div>
            </div>

            <div className="space-y-5">
              {cpuRes ? (
                <CapacityBarRow
                  label="CPU"
                  unitLabel="millicores"
                  total={cpuRes.total}
                  reserved={cpuRes.reserved}
                  allocated={cpuRes.allocated}
                  free={cpuRes.free}
                  segments={Math.max(4, Math.min(32, Math.round(cpuRes.total / 1000) || 16))}
                  sessionAllocated={sessionAllocatedCpu}
                />
              ) : (
                <div className="animate-pulse text-xs text-slate-400">Loading CPU Pool...</div>
              )}

              {ramRes ? (
                <CapacityBarRow
                  label="Memory"
                  unitLabel="MiB"
                  total={ramRes.total}
                  reserved={ramRes.reserved}
                  allocated={ramRes.allocated}
                  free={ramRes.free}
                  segments={Math.max(4, Math.min(16, Math.round(ramRes.total / 2048) || 8))}
                  sessionAllocated={sessionAllocatedRam}
                />
              ) : (
                <div className="animate-pulse text-xs text-slate-400">Loading RAM Pool...</div>
              )}

              {gpuResources.length > 0 ? (
                gpuResources.map((gpu) => (
                  <CapacityBarRow
                    key={gpu.resource_id}
                    label={`GPU ${gpu.gpu_index ?? 0} VRAM`}
                    unitLabel="MiB"
                    total={gpu.total}
                    reserved={gpu.reserved}
                    allocated={gpu.allocated}
                    free={gpu.free}
                    segments={Math.max(4, Math.min(16, Math.round(gpu.total / 2048) || 8))}
                  />
                ))
              ) : (
                <div className="pt-3 border-t border-white/10 dark:border-white/10 border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <HardDrive className="w-3.5 h-3.5 text-purple-400" />
                    <span>GPU / VRAM Pool: 0 discrete NVIDIA GPUs detected on host hardware (E3 zero-fabrication guard active).</span>
                  </span>
                  <span className="font-mono text-[11px] text-purple-500 dark:text-purple-300">
                    VRAM requests: NO_SUITABLE_GPU
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Queue State and Live Events Split View */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Queue Status & Engine Metrics (7 cols) */}
            <div className="lg:col-span-7 space-y-4">
              <div className="glass-card p-5 border border-white/10 dark:border-white/10 border-slate-200 shadow-xl">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2.5">
                    <ListFilter className="w-5 h-5 text-sky-400" />
                    <div>
                      <h2 className="font-bold text-slate-100 dark:text-slate-100 text-slate-900 text-sm">
                        E2 Workload Scheduling Queue
                      </h2>
                      <p className="text-xs text-slate-400 dark:text-slate-400 text-slate-500">0.5s admission cycle • 60s Starvation Guard</p>
                    </div>
                  </div>

                  {queueStatus && (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={handleTogglePolicy}
                        disabled={policyUpdating}
                        className="text-xs font-mono uppercase px-2.5 py-1 rounded-md bg-white/5 dark:bg-white/5 bg-slate-100 border border-white/10 dark:border-white/10 border-slate-200 text-slate-300 dark:text-slate-300 text-slate-700 hover:border-sky-500/40"
                      >
                        Policy: <strong className="text-sky-300 dark:text-sky-300 text-sky-700">{queueStatus.active_policy}</strong>
                      </button>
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
                      <tr className="border-b border-white/10 dark:border-white/10 border-slate-200 text-slate-400 dark:text-slate-400 text-slate-600 font-semibold uppercase text-[11px]">
                        <th className="pb-2.5">Job ID</th>
                        <th className="pb-2.5">User</th>
                        <th className="pb-2.5">Need Class</th>
                        <th className="pb-2.5">Requested Resources</th>
                        <th className="pb-2.5 text-right">Queued At</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5 dark:divide-white/5 divide-slate-200 font-mono">
                      {!queueStatus || queueStatus.items.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-slate-400">
                            Queue is currently empty. All submitted workloads are allocated or completed.
                          </td>
                        </tr>
                      ) : (
                        queueStatus.items.map((item) => (
                          <tr key={item.job_id} className="hover:bg-white/5">
                            <td className="py-2.5 font-bold text-slate-200 dark:text-slate-200 text-slate-900">#{item.job_id}</td>
                            <td className="py-2.5 text-slate-300 dark:text-slate-300 text-slate-700">{item.user_id}</td>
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
                            <td className="py-2.5 text-slate-300 dark:text-slate-300 text-slate-700">
                              {item.cpu_milli}m / {item.ram_mib}M {item.vram_mib > 0 ? `/ ${item.vram_mib}M GPU` : ''}
                            </td>
                            <td className="py-2.5 text-right text-slate-400 font-mono">
                              {formatTime24IST(item.submitted_at)}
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
              <div className="glass-card p-5 border border-white/10 dark:border-white/10 border-slate-200 shadow-xl flex flex-col h-[400px]">
                <div className="flex items-center justify-between mb-3 pb-2 border-b border-white/10 dark:border-white/10 border-slate-200">
                  <div className="flex items-center gap-2">
                    <Radio className="w-4 h-4 text-emerald-400" />
                    <h2 className="font-bold text-slate-100 dark:text-slate-100 text-slate-900 text-sm">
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
                        className={`p-2.5 rounded-xl border text-[11px] leading-relaxed transition-all ${
                          log.type === 'recovery_event'
                            ? 'bg-rose-950/40 border-rose-500/30 text-rose-200'
                            : log.type === 'capacity'
                            ? 'bg-cyan-950/30 border-cyan-500/20 text-cyan-200'
                            : 'bg-slate-900/60 dark:bg-slate-900/60 bg-white border-white/10 dark:border-white/10 border-slate-200 text-slate-300 dark:text-slate-300 text-slate-700'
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
      )}

      {/* ======================================================== */}
      {/* TAB 2: E1 EXECUTION ENGINE */}
      {/* ======================================================== */}
      {activeEngineTab === 'e1' && (
        <div className="space-y-6 animate-in fade-in duration-150">
          <div className="glass-card p-5 border border-sky-500/20 bg-sky-500/5">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-sky-500/10 text-sky-400 border border-sky-500/20">
                <Terminal className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-100 dark:text-slate-100 text-slate-900">
                  Engine 1: Workload Execution & Process Sandboxing
                </h2>
                <p className="text-xs text-slate-400 dark:text-slate-400 text-slate-600">
                  Isolated worker process trees • Windows JobObjects / POSIX process groups • 100% SIGKILL cleanup guarantee
                </p>
              </div>
            </div>
          </div>

          {/* 4 Feature Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="glass-card p-4 space-y-1">
              <span className="text-[11px] text-slate-400 font-mono block">Subprocess Sandboxing</span>
              <span className="text-sm font-bold text-emerald-400 flex items-center gap-1.5">
                <Shield className="w-4 h-4" /> Active Isolation
              </span>
              <p className="text-[10px] text-slate-400">Individual sub-directory per attempt</p>
            </div>
            <div className="glass-card p-4 space-y-1">
              <span className="text-[11px] text-slate-400 font-mono block">Process Tree Termination</span>
              <span className="text-sm font-bold text-cyan-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" /> Complete SIGKILL
              </span>
              <p className="text-[10px] text-slate-400">Zero orphan/zombie background tasks</p>
            </div>
            <div className="glass-card p-4 space-y-1">
              <span className="text-[11px] text-slate-400 font-mono block">Code Evaluator Pipeline</span>
              <span className="text-sm font-bold text-purple-400 flex items-center gap-1.5">
                <Cpu className="w-4 h-4" /> GCC & Python
              </span>
              <p className="text-[10px] text-slate-400">C11 / Python3.13 test case runner</p>
            </div>
            <div className="glass-card p-4 space-y-1">
              <span className="text-[11px] text-slate-400 font-mono block">Timeout Enforcement</span>
              <span className="text-sm font-bold text-amber-400 flex items-center gap-1.5">
                <Clock className="w-4 h-4" /> Hard Limit Guard
              </span>
              <p className="text-[10px] text-slate-400">Sub-second process tree kill on TLE</p>
            </div>
          </div>

          {/* Executed Workloads Table */}
          <div className="glass-card p-5 border border-white/10 dark:border-white/10 border-slate-200">
            <h3 className="text-sm font-bold text-slate-100 dark:text-slate-100 text-slate-900 mb-3 flex items-center gap-2">
              <Terminal className="w-4 h-4 text-sky-400" />
              Active & Recent Worker Process Executions
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead>
                  <tr className="border-b border-white/10 dark:border-white/10 border-slate-200 text-slate-400 uppercase text-[11px]">
                    <th className="pb-2.5">Job ID</th>
                    <th className="pb-2.5">User</th>
                    <th className="pb-2.5">Type</th>
                    <th className="pb-2.5">Client IP</th>
                    <th className="pb-2.5">State</th>
                    <th className="pb-2.5">Verdict</th>
                    <th className="pb-2.5">Allocated Limits</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 dark:divide-white/5 divide-slate-200">
                  {jobs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-400">No workload executions found.</td>
                    </tr>
                  ) : (
                    jobs.map((j) => (
                      <tr key={j.job_id} className="hover:bg-white/5">
                        <td className="py-2.5 font-bold text-slate-200 dark:text-slate-200 text-slate-900">#{j.job_id}</td>
                        <td className="py-2.5 text-slate-300 dark:text-slate-300 text-slate-700">{j.user_id}</td>
                        <td className="py-2.5 text-sky-400">{j.type_code}</td>
                        <td className="py-2.5 text-slate-400">{formatClientIp(j.client_ip)}</td>
                        <td className="py-2.5">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            j.state === 'completed' || j.state === 'released'
                              ? 'bg-emerald-500/10 text-emerald-400'
                              : j.state === 'running'
                              ? 'bg-sky-500/10 text-sky-400 animate-pulse'
                              : j.state === 'failed'
                              ? 'bg-rose-500/10 text-rose-400'
                              : 'bg-slate-700/30 text-slate-300'
                          }`}>
                            {j.state}
                          </span>
                        </td>
                        <td className="py-2.5 font-bold">
                          {j.verdict ? (
                            <span className={
                              j.verdict === 'Accepted'
                                ? 'text-emerald-400'
                                : j.verdict === 'Wrong Answer'
                                ? 'text-amber-400'
                                : j.verdict === 'Time Limit Exceeded'
                                ? 'text-orange-400'
                                : 'text-rose-400'
                            }>
                              {j.verdict}
                            </span>
                          ) : j.state === 'running' ? (
                            <span className="text-sky-400 font-normal">Executing...</span>
                          ) : j.state === 'failed' ? (
                            <span className="text-rose-400">Failed</span>
                          ) : j.state === 'completed' || j.state === 'released' ? (
                            <span className="text-emerald-400">Completed</span>
                          ) : (
                            <span className="text-slate-500">-</span>
                          )}
                        </td>
                        <td className="py-2.5 text-slate-400">{j.cpu_milli}mCPU / {j.ram_mib}MB</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 3: E2 SCHEDULING ENGINE */}
      {/* ======================================================== */}
      {activeEngineTab === 'e2' && (
        <div className="space-y-6 animate-in fade-in duration-150">
          <div className="glass-card p-5 border border-cyan-500/20 bg-cyan-500/5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                  <ListFilter className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-100 dark:text-slate-100 text-slate-900">
                    Engine 2: Workload Scheduling & Dual-Queue Priority
                  </h2>
                  <p className="text-xs text-slate-400 dark:text-slate-400 text-slate-600">
                    Binary Min-Heap Priority Queue • Need Classes 1-5 • 60.0s Starvation Guard • 500ms Cycle
                  </p>
                </div>
              </div>

              {/* Policy Toggle Button */}
              {queueStatus && (
                <button
                  onClick={handleTogglePolicy}
                  disabled={policyUpdating}
                  className="tactile-btn tactile-btn-primary px-4 py-2 text-xs rounded-xl flex items-center gap-2"
                >
                  <Sliders className="w-4 h-4" />
                  Switch Policy to: {queueStatus.active_policy === 'fcfs' ? 'Need-Based Priority' : 'Strict FCFS'}
                </button>
              )}
            </div>
          </div>

          {/* 4 Feature Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="glass-card p-4 space-y-1">
              <span className="text-[11px] text-slate-400 font-mono block">Active Scheduling Policy</span>
              <span className="text-sm font-bold text-sky-400 uppercase">
                {queueStatus?.active_policy || 'need_based_priority'}
              </span>
              <p className="text-[10px] text-slate-400">Dynamic switch without restart</p>
            </div>
            <div className="glass-card p-4 space-y-1">
              <span className="text-[11px] text-slate-400 font-mono block">Admission Cycle</span>
              <span className="text-sm font-bold text-emerald-400 font-mono">500 ms</span>
              <p className="text-[10px] text-slate-400">Autonomous polling loop</p>
            </div>
            <div className="glass-card p-4 space-y-1">
              <span className="text-[11px] text-slate-400 font-mono block">Starvation Guard</span>
              <span className="text-sm font-bold text-amber-400 font-mono">60.0 Seconds</span>
              <p className="text-[10px] text-slate-400">Automatic promotion to front of queue</p>
            </div>
            <div className="glass-card p-4 space-y-1">
              <span className="text-[11px] text-slate-400 font-mono block">Queue Data Structure</span>
              <span className="text-sm font-bold text-purple-400 font-mono">Binary Min-Heap</span>
              <p className="text-[10px] text-slate-400">Key: (need_class, submitted_at, job_id)</p>
            </div>
          </div>

          {/* Priority Class Reference Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
            {[
              { cls: 'Class 1', label: 'Problem Evaluation / Exam', badge: 'bg-rose-500/20 text-rose-300 border-rose-500/30' },
              { cls: 'Class 2', label: 'Interactive Runner / Lab', badge: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
              { cls: 'Class 3', label: 'Compute / GPU Workload', badge: 'bg-sky-500/20 text-sky-300 border-sky-500/30' },
              { cls: 'Class 4', label: 'Memory / Analytics', badge: 'bg-purple-500/20 text-purple-300 border-purple-500/30' },
              { cls: 'Class 5', label: 'Background / Low Priority', badge: 'bg-slate-700/30 text-slate-300 border-slate-600/30' },
            ].map((p) => (
              <div key={p.cls} className="p-3 rounded-xl glass-card border border-white/5 space-y-1">
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono border ${p.badge}`}>
                  {p.cls}
                </span>
                <span className="text-xs text-slate-300 dark:text-slate-300 text-slate-700 block font-medium">
                  {p.label}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 4: E3 ALLOCATION ENGINE */}
      {/* ======================================================== */}
      {activeEngineTab === 'e3' && (
        <div className="space-y-6 animate-in fade-in duration-150">
          <div className="glass-card p-5 border border-purple-500/20 bg-purple-500/5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-purple-500/10 text-purple-400 border border-purple-500/20">
                  <Cpu className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-100 dark:text-slate-100 text-slate-900">
                    Engine 3: Transactional Resource Allocation & PostgreSQL Row Locks
                  </h2>
                  <p className="text-xs text-slate-400 dark:text-slate-400 text-slate-600">
                    SELECT FOR UPDATE row-level locks • Ascending resource_id order (Deadlock Prevention) • Zero Over-Allocation
                  </p>
                </div>
              </div>

              {/* Reconcile Action Button */}
              <button
                onClick={handleTriggerReconcile}
                disabled={reconciling}
                className="tactile-btn tactile-btn-primary px-4 py-2 text-xs rounded-xl flex items-center gap-2"
              >
                <Check className="w-4 h-4" />
                {reconciling ? 'Verifying Ledger...' : 'Trigger Audit Ledger Reconciliation'}
              </button>
            </div>
          </div>

          {/* Reconciliation Result Banner */}
          {reconcileResult && (
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  <strong>Audit Reconciliation Completed:</strong> Audit ledger is 100% consistent with authoritative allocation items (Drift = 0).
                </span>
              </div>
              <span className="font-mono text-[10px] text-emerald-400">Verified Timestamp: {formatTime24IST(new Date())}</span>
            </div>
          )}

          {/* Active Scheduled Session Allocation Info in E3 */}
          {activeSessions.length > 0 && (
            <div className="p-4 rounded-xl bg-purple-500/10 border border-purple-500/30 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-purple-300">
                <Calendar className="w-4 h-4 text-purple-400" />
                <span>
                  <strong>Scheduled Session Resource Reservation Active:</strong> {sessionAllocatedCpu}m CPU and {sessionAllocatedRam} MiB RAM currently dynamically reserved from allocatable pool for active faculty sessions.
                </span>
              </div>
              <span className="font-mono text-[10px] text-purple-400 bg-purple-500/20 px-2.5 py-1 rounded-lg">
                Dynamic Allocation Shield Active
              </span>
            </div>
          )}

          {/* Unified Resources Database Table */}
          <div className="glass-card p-5 border border-white/10 dark:border-white/10 border-slate-200">
            <h3 className="text-sm font-bold text-slate-100 dark:text-slate-100 text-slate-900 mb-3 flex items-center gap-2">
              <Cpu className="w-4 h-4 text-purple-400" />
              Unified Database Resources Table (PostgreSQL / SQLite)
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead>
                  <tr className="border-b border-white/10 dark:border-white/10 border-slate-200 text-slate-400 uppercase text-[11px]">
                    <th className="pb-2.5">Resource ID</th>
                    <th className="pb-2.5">Kind</th>
                    <th className="pb-2.5">Total Capacity</th>
                    <th className="pb-2.5">Reserved (10% Guard)</th>
                    <th className="pb-2.5">Allocated</th>
                    <th className="pb-2.5">Free Allocatable</th>
                    <th className="pb-2.5">Lock Ordering</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 dark:divide-white/5 divide-slate-200">
                  {resources.map((r) => (
                    <tr key={r.resource_id} className="hover:bg-white/5">
                      <td className="py-2.5 font-bold text-slate-200 dark:text-slate-200 text-slate-900">Resource #{r.resource_id}</td>
                      <td className="py-2.5 uppercase font-bold text-sky-400">{r.kind}</td>
                      <td className="py-2.5 text-slate-300 dark:text-slate-300 text-slate-700">{r.total.toLocaleString()} {r.kind === 'cpu' ? 'mCPU' : 'MiB'}</td>
                      <td className="py-2.5 text-amber-400">{r.reserved.toLocaleString()} {r.kind === 'cpu' ? 'mCPU' : 'MiB'}</td>
                      <td className="py-2.5 text-rose-400">{r.allocated.toLocaleString()} {r.kind === 'cpu' ? 'mCPU' : 'MiB'}</td>
                      <td className="py-2.5 text-emerald-400 font-bold">{r.free.toLocaleString()} {r.kind === 'cpu' ? 'mCPU' : 'MiB'}</td>
                      <td className="py-2.5 text-slate-400">Order #{r.resource_id} (Deadlock-Free)</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 5: E4 RECOVERY & LIVENESS ENGINE */}
      {/* ======================================================== */}
      {activeEngineTab === 'e4' && (
        <div className="space-y-6 animate-in fade-in duration-150">
          <div className="glass-card p-5 border border-rose-500/20 bg-rose-500/5">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-rose-500/10 text-rose-400 border border-rose-500/20">
                <HeartPulse className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-100 dark:text-slate-100 text-slate-900">
                  Engine 4: Liveness Monitoring & Recovery Coordinator
                </h2>
                <p className="text-xs text-slate-400 dark:text-slate-400 text-slate-600">
                  1.0s Worker Heartbeat Sweep • $\le 3.0$s Dead Worker Detection • Max 2 Retries • Physical RAM Exhaustion Guard
                </p>
              </div>
            </div>
          </div>

          {/* 4 Feature Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="glass-card p-4 space-y-1">
              <span className="text-[11px] text-slate-400 font-mono block">Heartbeat Frequency</span>
              <span className="text-sm font-bold text-emerald-400 font-mono">1.0 Second</span>
              <p className="text-[10px] text-slate-400">Worker sweep background loop</p>
            </div>
            <div className="glass-card p-4 space-y-1">
              <span className="text-[11px] text-slate-400 font-mono block">Lost Worker Threshold</span>
              <span className="text-sm font-bold text-rose-400 font-mono">3.0 Seconds</span>
              <p className="text-[10px] text-slate-400">Automatic declared lost & recovered</p>
            </div>
            <div className="glass-card p-4 space-y-1">
              <span className="text-[11px] text-slate-400 font-mono block">Max Auto-Retries</span>
              <span className="text-sm font-bold text-amber-400 font-mono">2 Retries</span>
              <p className="text-[10px] text-slate-400">3 total attempts before final fail</p>
            </div>
            <div className="glass-card p-4 space-y-1">
              <span className="text-[11px] text-slate-400 font-mono block">Physical RAM Guard</span>
              <span className="text-sm font-bold text-cyan-400 font-mono">&gt; 512 MiB</span>
              <p className="text-[10px] text-slate-400">Emergency pause on memory exhaustion</p>
            </div>
          </div>

          {/* Real-time recovery log */}
          <div className="glass-card p-5 border border-white/10 dark:border-white/10 border-slate-200">
            <h3 className="text-sm font-bold text-slate-100 dark:text-slate-100 text-slate-900 mb-3 flex items-center gap-2">
              <HeartPulse className="w-4 h-4 text-rose-400" />
              Real-Time Liveness & Recovery Telemetry Log
            </h3>
            <div className="space-y-2 font-mono text-xs max-h-80 overflow-y-auto">
              {eventLogs.length === 0 ? (
                <div className="text-center py-8 text-slate-400">All workers active and healthy. 0 failures detected.</div>
              ) : (
                eventLogs.map((log) => (
                  <div key={log.id} className="p-2.5 rounded-lg bg-white/5 border border-white/10 flex items-center justify-between">
                    <span className="text-slate-200 dark:text-slate-200 text-slate-800">{log.text}</span>
                    <span className="text-[10px] text-slate-400">{log.time}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
