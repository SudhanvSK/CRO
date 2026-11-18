import React, { useEffect, useState } from 'react';
import { User } from '../../types';
import { wsService } from '../../services/websocket';
import { api } from '../../services/api';
import {
  Layers,
  Activity,
  PlusCircle,
  FileCode,
  Shield,
  LifeBuoy,
  LogOut,
  Wifi,
  WifiOff,
  Sun,
  Moon,
  Server,
  Code2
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
  const [isDark, setIsDark] = useState<boolean>(() => {
    const saved = localStorage.getItem('cro_theme');
    if (saved) return saved === 'dark';
    return true; // Default dark
  });
  const [serverHost, setServerHost] = useState<string>('LAPTOP-PBEEMB5G');
  const [serverIp, setServerIp] = useState<string>('192.168.29.184');

  useEffect(() => {
    const unsub = wsService.onStatusChange((connected) => {
      setWsConnected(connected);
    });

    // Apply initial theme
    if (isDark) {
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
    } else {
      document.documentElement.classList.add('light');
      document.documentElement.classList.remove('dark');
    }

    // Fetch system info
    api.getSystemInfo()
      .then((info) => {
        if (info.hostname) setServerHost(info.hostname);
        if (info.lan_ip) setServerIp(info.lan_ip);
      })
      .catch(() => {});

    return unsub;
  }, [isDark]);

  const toggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    localStorage.setItem('cro_theme', nextDark ? 'dark' : 'light');
    if (nextDark) {
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
    } else {
      document.documentElement.classList.add('light');
      document.documentElement.classList.remove('dark');
    }
  };

  const navItems = [
    { id: 'arena', label: 'Code Arena', icon: <Code2 className="w-4 h-4 text-cyan-400" />, roles: ['student', 'faculty', 'admin'] },
    { id: 'jobs', label: user.role === 'student' ? 'My Submissions' : 'All Submissions', icon: <Layers className="w-4 h-4" />, roles: ['student', 'faculty', 'admin'] },
    { id: 'submit', label: 'Submit Workload', icon: <PlusCircle className="w-4 h-4" />, roles: ['student', 'faculty', 'admin'] },
    { id: 'faculty', label: 'Faculty Labs', icon: <FileCode className="w-4 h-4" />, roles: ['faculty', 'admin'] },
    { id: 'admin', label: 'Admin Console', icon: <Shield className="w-4 h-4" />, roles: ['admin'] },
    { id: 'monitor', label: 'Live Monitor', icon: <Activity className="w-4 h-4" />, roles: ['faculty', 'admin'] },
    { id: 'recovery', label: 'Recovery Log', icon: <LifeBuoy className="w-4 h-4" />, roles: ['admin'] },
  ];

  const visibleNav = navItems.filter((item) => item.roles.includes(user.role));

  return (
    <header className="sticky top-0 z-50 backdrop-blur-xl bg-slate-950/75 dark:bg-slate-950/75 bg-white/80 border-b border-white/10 dark:border-white/10 border-slate-200/80 px-6 py-3.5 transition-all shadow-sm">
      <div className="max-w-7xl mx-auto flex items-center justify-between">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-xl bg-gradient-to-tr from-cyan-500 via-sky-600 to-indigo-600 flex items-center justify-center shadow-lg shadow-cyan-500/20 border border-white/20">
            <Layers className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold tracking-tight text-slate-100 dark:text-slate-100 text-slate-800 text-sm">CRO System</span>
              <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-400 dark:text-cyan-400 text-cyan-700 border border-cyan-500/20">Team 10</span>
            </div>
            <p className="text-[11px] text-slate-400 dark:text-slate-400 text-slate-500 font-mono flex items-center gap-1.5">
              <Server className="w-3 h-3 text-sky-400" />
              <span>{serverHost}</span>
              <span className="text-[10px] text-slate-500">({serverIp})</span>
            </p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="flex items-center gap-1 bg-slate-900/60 dark:bg-slate-900/60 bg-slate-100 p-1 rounded-xl border border-white/5 dark:border-white/5 border-slate-200">
          {visibleNav.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all ${
                  isActive
                    ? 'bg-sky-500/15 text-sky-300 dark:text-sky-300 text-sky-700 border border-sky-500/30 shadow-sm'
                    : 'text-slate-400 dark:text-slate-400 text-slate-600 hover:text-slate-200 dark:hover:text-slate-200 hover:text-slate-900 hover:bg-white/5'
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* User Pill, Theme Toggle & Telemetry Status */}
        <div className="flex items-center gap-3">
          {/* Light / Dark Mode Switch */}
          <button
            onClick={toggleTheme}
            className="p-1.5 rounded-lg text-slate-400 dark:text-slate-400 text-slate-600 hover:text-amber-400 dark:hover:text-amber-300 hover:bg-white/5 transition-colors border border-white/5 dark:border-white/5 border-slate-200"
            title={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-700" />}
          </button>

          {/* WebSocket Pulse Indicator */}
          <div
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono border ${
              wsConnected
                ? 'bg-emerald-500/10 text-emerald-300 dark:text-emerald-300 text-emerald-700 border-emerald-500/20'
                : 'bg-rose-500/10 text-rose-300 dark:text-rose-300 text-rose-700 border-rose-500/20'
            }`}
            title={wsConnected ? 'Connected to WebSocket telemetry feed' : 'Connecting to WebSocket...'}
          >
            {wsConnected ? <Wifi className="w-3.5 h-3.5 text-emerald-400" /> : <WifiOff className="w-3.5 h-3.5 text-rose-400 animate-pulse" />}
            <span className="hidden sm:inline">{wsConnected ? 'LIVE' : 'SYNCING'}</span>
          </div>

          {/* User Profile */}
          <div className="flex items-center gap-2.5 pl-2 border-l border-white/10 dark:border-white/10 border-slate-200">
            <div className="text-right hidden md:block">
              <span className="block text-xs font-semibold text-slate-200 dark:text-slate-200 text-slate-800">{user.full_name}</span>
              <span className="block text-[10px] font-mono text-slate-400 dark:text-slate-400 text-slate-500">{user.user_id}</span>
            </div>
            <span
              className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border ${
                user.role === 'admin'
                  ? 'bg-rose-500/15 text-rose-300 dark:text-rose-300 text-rose-700 border-rose-500/30'
                  : user.role === 'faculty'
                  ? 'bg-indigo-500/15 text-indigo-300 dark:text-indigo-300 text-indigo-700 border-indigo-500/30'
                  : 'bg-cyan-500/15 text-cyan-300 dark:text-cyan-300 text-cyan-700 border-cyan-500/30'
              }`}
            >
              {user.role}
            </span>

            <button
              onClick={onLogout}
              className="p-1.5 text-slate-400 dark:text-slate-400 text-slate-600 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors border border-transparent hover:border-rose-500/20"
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
