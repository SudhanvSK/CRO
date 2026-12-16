import React, { useState, useEffect } from 'react';
import { User } from './types';
import { api } from './services/api';
import { wsService } from './services/websocket';
import { Navbar } from './components/layout/Navbar';
import { LoginPage } from './pages/auth/LoginPage';
import { StudentDashboard } from './pages/student/StudentDashboard';
import { LiveMonitorPage } from './pages/monitoring/LiveMonitorPage';
import { FacultyDashboard } from './pages/faculty/FacultyDashboard';
import { AdminDashboard } from './pages/admin/AdminDashboard';
import { RecoveryLogPage } from './pages/monitoring/RecoveryLogPage';
import { EvaluationsPage } from './pages/student/EvaluationsPage';
import { CodeArenaPage } from './pages/playground/CodeArenaPage';
import { LiveTicker } from './components/common/LiveTicker';
import { ProfileSettingsModal } from './components/common/ProfileSettingsModal';

export const App: React.FC = () => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<string>('jobs');
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [initializing, setInitializing] = useState(true);

  const getDefaultTab = (role: string) => {
    if (role === 'student') return 'arena';
    if (role === 'faculty') return 'faculty';
    return 'admin';
  };

  useEffect(() => {
    const savedTheme = localStorage.getItem('cro_theme');
    if (savedTheme === 'dark') {
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
    } else {
      document.documentElement.classList.add('light');
      document.documentElement.classList.remove('dark');
    }

    // Check existing stored session
    const token = localStorage.getItem('cro_token');
    if (token) {
      api.setToken(token);
      api.getMe()
        .then((user) => {
          setCurrentUser(user);
          setActiveTab(getDefaultTab(user.role));
          wsService.connect();
        })
        .catch(() => {
          api.setToken(null);
          setCurrentUser(null);
        })
        .finally(() => {
          setInitializing(false);
        });
    } else {
      setInitializing(false);
    }
  }, []);

  const handleLoginSuccess = (user: User, token: string) => {
    api.setToken(token);
    setCurrentUser(user);
    setActiveTab(getDefaultTab(user.role));
    wsService.connect();
  };

  const handleLogout = () => {
    api.logout();
    wsService.disconnect();
    setCurrentUser(null);
  };

  if (initializing) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0B0F19] text-slate-600 dark:text-slate-400 font-mono text-sm">
        Initializing Computing Resource Orchestration System...
      </div>
    );
  }

  if (!currentUser) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] dark:bg-[#0B0F19] text-slate-900 dark:text-slate-100 transition-colors">
      {/* Navigation Header */}
      <Navbar
        user={currentUser}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenSettings={() => setShowSettingsModal(true)}
        onLogout={handleLogout}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-3 sm:p-6 md:p-8">
        {activeTab === 'arena' && <CodeArenaPage />}
        {activeTab === 'evaluations' && <EvaluationsPage user={currentUser} />}
        {activeTab === 'jobs' && <StudentDashboard user={currentUser} onOpenEvaluations={() => setActiveTab('evaluations')} />}
        {activeTab === 'monitor' && <LiveMonitorPage />}
        {activeTab === 'faculty' && <FacultyDashboard user={currentUser} />}
        {activeTab === 'admin' && <AdminDashboard />}
        {activeTab === 'recovery' && <RecoveryLogPage />}
      </main>

      {showSettingsModal && (
        <ProfileSettingsModal
          user={currentUser}
          onClose={() => setShowSettingsModal(false)}
          onUpdated={(u) => setCurrentUser(u)}
        />
      )}

      {/* Real-time Sub-2s Event Feed Ticker */}
      <LiveTicker />
    </div>
  );
};
