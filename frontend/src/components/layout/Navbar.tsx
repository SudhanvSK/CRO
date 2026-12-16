import React, { useEffect, useState } from 'react';
import { User } from '../../types';
import { wsService } from '../../services/websocket';
import { api } from '../../services/api';
import {
  Layers,
  Activity,
  ClipboardCheck,
  FileCode,
  Shield,
  LifeBuoy,
  LogOut,
  Wifi,
  WifiOff,
  Sun,
  Moon,
  Server,
  Code2,
  Settings
} from 'lucide-react';

interface NavbarProps {
  user: User;
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onOpenSettings: () => void;
  onLogout: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  user,
  activeTab,
  setActiveTab,
  onOpenSettings,
  onLogout
}) => {
  const [wsConnected, setWsConnected] = useState(false);
  const [isDark, setIsDark] = useState<boolean>(() => {
    const saved = localStorage.getItem('cro_theme');
    return saved === 'dark';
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
    { id: 'evaluations', label: 'Evaluations', icon: <ClipboardCheck className="w-4 h-4 text-emerald-400" />, roles: ['student'] },
    { id: 'jobs', label: user.role === 'student' ? 'My Submissions' : 'All Submissions', icon: <Layers className="w-4 h-4" />, roles: ['student', 'faculty', 'admin'] },
    { id: 'faculty', label: 'Faculty Labs', icon: <FileCode className="w-4 h-4" />, roles: ['faculty', 'admin'] },
    { id: 'admin', label: 'Admin Console', icon: <Shield className="w-4 h-4" />, roles: ['admin'] },
    { id: 'monitor', label: 'Live Monitor', icon: <Activity className="w-4 h-4" />, roles: ['faculty', 'admin'] },
    { id: 'recovery', label: 'Recovery Log', icon: <LifeBuoy className="w-4 h-4" />, roles: ['admin'] },
  ];

  const visibleNav = navItems.filter((item) => item.roles.includes(user.role));

  return (
    <header className="sticky top-0 z-50 backdrop-blur-xl bg-white/90 dark:bg-slate-950/85 border-b border-slate-200/80 dark:border-white/10 px-3 sm:px-6 py-2.5 sm:py-3.5 transition-all shadow-sm">
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2.5">
        {/* Brand */}
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl bg-gradient-to-tr from-cyan-500 via-sky-600 to-indigo-600 flex items-center justify-center shadow-lg shadow-cyan-500/20 border border-white/20 shrink-0">
            <Layers className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-bold tracking-tight text-slate-900 dark:text-slate-100 text-xs sm:text-sm">CRO System</span>
              <span className="text-[9px] sm:text-[10px] uppercase font-mono px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-700 dark:text-cyan-400 border border-cyan-500/20">Team 10</span>
            </div>
            <p className="text-[10px] sm:text-[11px] text-slate-600 dark:text-slate-400 font-mono flex items-center gap-1 truncate max-w-[190px] sm:max-w-none">
              <Server className="w-3 h-3 text-sky-500 shrink-0" />
              <span className="truncate">{serverHost}</span>
              <span className="hidden sm:inline text-[10px] text-slate-500">({serverIp})</span>
            </p>
          </div>
        </div>

        {/* User Pill, Theme Toggle, Profile Settings & Telemetry Status */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 md:order-3">
          {/* Light / Dark Mode Switch */}
          <button
            onClick={toggleTheme}
            className="p-1.5 rounded-lg text-slate-700 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-300 hover:bg-slate-100 dark:hover:bg-white/10 transition-colors border border-slate-200 dark:border-white/10"
            title={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-700" />}
          </button>

          {/* WebSocket Pulse Indicator */}
          <div
            className={`flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-mono border ${
              wsConnected
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20'
                : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/20'
            }`}
            title={wsConnected ? 'Connected to WebSocket telemetry feed' : 'Connecting to WebSocket...'}
          >
            {wsConnected ? <Wifi className="w-3 h-3 text-emerald-500" /> : <WifiOff className="w-3 h-3 text-rose-500 animate-pulse" />}
            <span className="hidden sm:inline">{wsConnected ? 'LIVE' : 'SYNCING'}</span>
          </div>

          {/* Profile Settings Button (Faculty & Student) */}
          <div className="flex items-center gap-2 pl-1.5 sm:pl-2 border-l border-slate-200 dark:border-white/10">
            <button
              type="button"
              onClick={onOpenSettings}
              className="flex items-center gap-1.5 px-2 py-1 rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 transition-colors text-left"
              title="Profile Settings"
            >
              <div className="hidden md:block text-right">
                <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200 leading-tight">{user.full_name}</span>
                <span className="block text-[10px] font-mono text-slate-500 dark:text-slate-400">{user.user_id}</span>
              </div>
              <Settings className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
            </button>

            <span
              className={`hidden sm:inline text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border ${
                user.role === 'admin'
                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                  : user.role === 'faculty'
                  ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30'
                  : 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30'
              }`}
            >
              {user.role}
            </span>

            <button
              onClick={onLogout}
              className="p-1.5 text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors border border-transparent hover:border-rose-500/20"
              title="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs (wraps cleanly into horizontal scroll bar on mobile) */}
        <nav className="w-full md:w-auto md:order-2 flex items-center gap-1 bg-slate-100 dark:bg-slate-900/70 p-1 rounded-xl border border-slate-200 dark:border-white/10 overflow-x-auto no-scrollbar">
          {visibleNav.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-all shrink-0 ${
                  isActive
                    ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30 shadow-sm font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-white/10'
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
};
