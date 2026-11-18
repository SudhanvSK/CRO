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
import { CodeArenaPage } from './pages/playground/CodeArenaPage';
import { SubmitWorkloadModal } from './components/common/SubmitWorkloadModal';
import { LiveTicker } from './components/common/LiveTicker';

export const App: React.FC = () => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<string>('jobs');
  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [initializing, setInitializing] = useState(true);

  const getDefaultTab = (role: string) => {
    if (role === 'student') return 'arena';
    if (role === 'faculty') return 'faculty';
    return 'admin';
  };

  useEffect(() => {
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
      <div className="min-h-screen flex items-center justify-center bg-[#0B0F19] dark:bg-[#0B0F19] bg-[#F8FAFC] text-slate-400 font-mono text-sm">
        Initializing Computing Resource Orchestration System...
      </div>
    );
  }

  if (!currentUser) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#0B0F19] dark:bg-[#0B0F19] bg-[#F8FAFC] text-slate-100 dark:text-slate-100 text-slate-800 transition-colors">
      {/* Navigation Header */}
      <Navbar
        user={currentUser}
        activeTab={activeTab === 'submit' ? 'jobs' : activeTab}
        setActiveTab={(tab) => {
          if (tab === 'submit') {
            setShowSubmitModal(true);
          } else {
            setActiveTab(tab);
          }
        }}
        onLogout={handleLogout}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-6 md:p-8">
        {activeTab === 'arena' && <CodeArenaPage />}
        {activeTab === 'jobs' && <StudentDashboard user={currentUser} />}
        {activeTab === 'monitor' && <LiveMonitorPage />}
        {activeTab === 'faculty' && <FacultyDashboard />}
        {activeTab === 'admin' && <AdminDashboard />}
        {activeTab === 'recovery' && <RecoveryLogPage />}
      </main>

      {/* Floating Workload Submit Modal */}
      {showSubmitModal && (
        <SubmitWorkloadModal
          onClose={() => setShowSubmitModal(false)}
          onSuccess={() => {
            setShowSubmitModal(false);
            setActiveTab('jobs');
          }}
        />
      )}

      {/* Real-time Sub-2s Event Feed Ticker */}
      <LiveTicker />
    </div>
  );
};
