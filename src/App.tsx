import { useCallback, useEffect, useState } from 'react';
import { Layout } from './components/Layout';
import { AlertsPage } from './pages/AlertsPage';
import { DashboardPage } from './pages/DashboardPage';
import { HistoryPage } from './pages/HistoryPage';
import { LoginPage } from './pages/LoginPage';
import { SystemStatusPage } from './pages/SystemStatusPage';
import { ThresholdsPage } from './pages/ThresholdsPage';
import { fetchDashboard, fetchMe, logout, type DashboardResponse } from './services/api';
import type { PageKey, TimeRange, User } from './types';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [currentPage, setCurrentPage] = useState<PageKey>('dashboard');
  const [selectedAquariumId, setSelectedAquariumId] = useState<string>('A01');
  const [timeRange, setTimeRange] = useState<TimeRange>('24h');

  const [dashboardData, setDashboardData] = useState<DashboardResponse | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [sseConnected, setSseConnected] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);

  useEffect(() => {
    fetchMe()
      .then((u) => setUser(u))
      .finally(() => setAuthChecked(true));
  }, []);

  const loadDashboard = useCallback(async () => {
    if (!user) return;
    setDashboardLoading(true);
    try {
      const res = await fetchDashboard(selectedAquariumId, timeRange);
      setDashboardData(res);
    } catch (err) {
      console.error('Dashboard fetch failed:', err);
    } finally {
      setDashboardLoading(false);
    }
  }, [user, selectedAquariumId, timeRange]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard, refreshSignal]);

  // Real-time Server-Sent Events (SSE) subscription
  useEffect(() => {
    if (!user) return;

    const es = new EventSource('/api/stream');

    es.addEventListener('connected', () => {
      setSseConnected(true);
    });

    es.addEventListener('measurement', () => {
      setRefreshSignal((s) => s + 1);
    });

    es.addEventListener('alerts_updated', () => {
      setRefreshSignal((s) => s + 1);
    });

    es.addEventListener('system_status', () => {
      setRefreshSignal((s) => s + 1);
    });

    es.onerror = () => {
      setSseConnected(false);
    };

    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [user]);

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setDashboardData(null);
    setCurrentPage('dashboard');
  };

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <p className="text-sm font-medium text-slate-500">Loading AquaMonitor...</p>
      </div>
    );
  }

  if (!user) {
    return <LoginPage onSuccess={(loggedInUser) => setUser(loggedInUser)} />;
  }

  const aquariums = dashboardData?.aquariums || [];

  return (
    <Layout
      user={user}
      currentPage={currentPage}
      onNavigate={setCurrentPage}
      onLogout={handleLogout}
      aquariums={aquariums}
      selectedAquariumId={selectedAquariumId}
      onSelectAquarium={setSelectedAquariumId}
      activeAlertsCount={dashboardData?.activeAlertsCount || 0}
      simulationMode={dashboardData?.runtime.simulationMode ?? true}
      sseConnected={sseConnected}
    >
      {currentPage === 'dashboard' && (
        <DashboardPage
          data={dashboardData}
          loading={dashboardLoading}
          range={timeRange}
          onChangeRange={setTimeRange}
          onNavigate={setCurrentPage}
        />
      )}

      {currentPage === 'history' && (
        <HistoryPage aquariums={aquariums} defaultAquariumId={selectedAquariumId} />
      )}

      {currentPage === 'alerts' && (
        <AlertsPage
          aquariums={aquariums}
          user={user}
          refreshSignal={refreshSignal}
          onAlertChanged={() => setRefreshSignal((s) => s + 1)}
        />
      )}

      {currentPage === 'thresholds' && (
        <ThresholdsPage
          aquariums={aquariums}
          selectedAquariumId={selectedAquariumId}
          onSelectAquarium={setSelectedAquariumId}
          user={user}
          onSaved={() => setRefreshSignal((s) => s + 1)}
        />
      )}

      {currentPage === 'status' && user.role !== 'operator' && <SystemStatusPage refreshSignal={refreshSignal} />}
    </Layout>
  );
}
