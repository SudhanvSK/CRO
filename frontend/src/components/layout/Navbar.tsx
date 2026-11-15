import React, { useEffect, useState } from 'react';
import { User } from '../../types';
import { wsService } from '../../services/websocket';
import {
  Layers,
  Activity,
  PlusCircle,
  FileCode,
  Shield,
  LifeBuoy,
  LogOut,
  Wifi,
  WifiOff
} from 'lucide-react';

interface NavbarProps {
  user: User;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onLogout: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  user,
  activeTab,
  setActiveTab,
  onLogout
}) => {
  const [wsConnected, setWsConnected] = useState(false);

  useEffect(() => {
    const unsub = wsService.onStatusChange((connected) => {
      setWsConnected(connected);
    });
    return unsub;
  }, []);

  const navItems = [
    { id: 'jobs', label: 'My Jobs', icon: <Layers className="w-4 h-4" />, roles: ['student', 'faculty', 'admin'] },
    { id: 'submit', label: 'Submit Workload', icon: <PlusCircle className="w-4 h-4" />, roles: ['student', 'faculty', 'admin'] },
    { id: 'monitor', label: 'Live Monitor', icon: <Activity className="w-4 h-4" />, roles: ['student', 'faculty', 'admin'] },
    { id: 'faculty', label: 'Faculty Labs', icon: <FileCode className="w-4 h-4" />, roles: ['faculty', 'admin'] },
    { id: 'admin', label: 'Admin Console', icon: <Shield className="w-4 h-4" />, roles: ['admin'] },
    { id: 'recovery', label: 'Recovery Log', icon: <LifeBuoy className="w-4 h-4" />, roles: ['admin', 'faculty'] },
  ];

  const visibleNav = navItems.filter((item) => item.roles.includes(user.role));

  return (
    <header className="sticky top-0 z-50 backdrop-blur-xl bg-slate-950/70 border-b border-white/10 px-6 py-3.5 transition-all">
      <div className="max-w-7xl mx-auto flex items-center justify-between">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-gradient-to-tr from-cyan-500 via-sky-600 to-indigo-600 flex items-center justify-center shadow-lg shadow-cyan-500/20 border border-white/20">
            <Layers className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold tracking-tight text-slate-100 text-sm">CRO System</span>
              <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">Team 10</span>
            </div>
            <p className="text-[11px] text-slate-400 font-mono">Resource Orchestrator</p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="flex items-center gap-1 bg-slate-900/60 p-1 rounded-xl border border-white/5">
          {visibleNav.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
                  isActive
                    ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30 shadow-sm'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/5'
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* User Pill & Telemetry Status */}
        <div className="flex items-center gap-3">
          {/* WebSocket Pulse Indicator */}
          <div
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono border ${
              wsConnected
                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20'
                : 'bg-rose-500/10 text-rose-300 border-rose-500/20'
            }`}
            title={wsConnected ? 'Connected to WebSocket telemetry feed' : 'Connecting to WebSocket...'}
          >
            {wsConnected ? <Wifi className="w-3.5 h-3.5 text-emerald-400" /> : <WifiOff className="w-3.5 h-3.5 text-rose-400 animate-pulse" />}
            <span className="hidden sm:inline">{wsConnected ? 'LIVE' : 'SYNCING'}</span>
          </div>

          {/* User Profile */}
          <div className="flex items-center gap-2.5 pl-2 border-l border-white/10">
            <div className="text-right hidden md:block">
              <span className="block text-xs font-semibold text-slate-200">{user.full_name}</span>
              <span className="block text-[10px] font-mono text-slate-400">{user.user_id}</span>
            </div>
            <span
              className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border ${
                user.role === 'admin'
                  ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                  : user.role === 'faculty'
                  ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                  : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
              }`}
            >
              {user.role}
            </span>

            <button
              onClick={onLogout}
              className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors border border-transparent hover:border-rose-500/20"
              title="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
