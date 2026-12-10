import {
  Bell,
  Clock,
  LayoutDashboard,
  LogOut,
  Menu,
  Server,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Aquarium, PageKey, User } from '../types';
import { formatRoleLabel } from './StatusBadge';

interface LayoutProps {
  user: User;
  currentPage: PageKey;
  onNavigate: (page: PageKey) => void;
  onLogout: () => void;
  aquariums: Aquarium[];
  selectedAquariumId: string;
  onSelectAquarium: (id: string) => void;
  activeAlertsCount: number;
  simulationMode: boolean;
  sseConnected: boolean;
  children: ReactNode;
}

const NAV_ITEMS: Array<{ key: PageKey; label: string; icon: typeof LayoutDashboard }> = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'history', label: 'History', icon: Clock },
  { key: 'alerts', label: 'Alerts', icon: Bell },
  { key: 'thresholds', label: 'Thresholds', icon: SlidersHorizontal },
  { key: 'status', label: 'System Status', icon: Server },
];

const PAGE_TITLES: Record<PageKey, string> = {
  dashboard: 'Dashboard',
  history: 'Measurement History',
  alerts: 'Alerts Management',
  thresholds: 'Threshold Configuration',
  status: 'System Status',
};

export function Layout({
  user,
  currentPage,
  onNavigate,
  onLogout,
  aquariums,
  selectedAquariumId,
  onSelectAquarium,
  activeAlertsCount,
  simulationMode,
  sseConnected,
  children,
}: LayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNav = (key: PageKey) => {
    onNavigate(key);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Mobile backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-white border-r border-slate-200 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={() => handleNav('dashboard')}
            className="flex items-center gap-2.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 rounded-md"
          >
            <img src="/logo.png" alt="Logo AquaMonitor" className="w-9 h-9 object-contain shrink-0" />
            <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
              AquaMonitor
            </span>
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100"
            aria-label="Close navigation menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto" aria-label="Primary Navigation">
          {NAV_ITEMS.filter((item) => item.key !== 'status' || user.role !== 'operator').map((item) => {
            const Icon = item.icon;
            const isActive = currentPage === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleNav(item.key)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-sky-50 text-sky-800 border border-sky-200'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-sky-700' : 'text-slate-400'}`} />
                  <span>{item.label}</span>
                </span>
                {item.key === 'alerts' && activeAlertsCount > 0 && (
                  <span className="font-mono tabular-nums text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded px-1.5 py-0.5">
                    {activeAlertsCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 bg-slate-50/70 space-y-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 truncate">{user.nom_complet}</p>
            <p className="text-xs text-slate-500 truncate">
              {formatRoleLabel(user.role)} Â· @{user.username}
            </p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline">AquaMonitor</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-display font-semibold text-slate-900 truncate">{PAGE_TITLES[currentPage]}</h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {simulationMode && (
              <span
                title="Simulation mode active because no physical ESP32/Mosquitto broker is connected"
                className="inline-flex items-center rounded px-2 py-1 text-xs font-semibold border border-amber-300 bg-amber-50 text-amber-800 whitespace-nowrap shrink-0"
              >
                DEMO
              </span>
            )}

            <span
              className={`hidden md:inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                sseConnected ? 'text-teal-700' : 'text-slate-500'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${sseConnected ? 'bg-teal-600' : 'bg-slate-400'}`}
                aria-hidden="true"
              />
              <span>{sseConnected ? 'Live Stream' : 'Reconnecting'}</span>
            </span>

            {aquariums.length > 0 && (
              <select
                aria-label="Select aquarium"
                value={selectedAquariumId}
                onChange={(e) => onSelectAquarium(e.target.value)}
                className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-600 max-w-[190px] sm:max-w-[240px]"
              >
                {aquariums.map((aq) => (
                  <option key={aq.id} value={aq.id}>
                    {aq.id} ― {aq.nom}
                  </option>
                ))}
              </select>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}

