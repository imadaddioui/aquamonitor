import { Cpu, Database, RefreshCw, Server, Wifi } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { formatRoleLabel, StatusIndicator } from '../components/StatusBadge';
import { fetchSystemStatus, type SystemStatusResponse } from '../services/api';

interface SystemStatusPageProps {
  refreshSignal: number;
}

export function SystemStatusPage({ refreshSignal }: SystemStatusPageProps) {
  const [statusData, setStatusData] = useState<SystemStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchSystemStatus();
      setStatusData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load system diagnostics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  if (loading && !statusData) {
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !statusData) {
    return (
      <div className="p-5 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
        {error || 'Failed to fetch system status.'}
      </div>
    );
  }

  const { runtime, aquariums, dbStats, users, serverTime } = statusData;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">Infrastructure & Sensor Diagnostics</h2>
          <p className="text-xs text-slate-500 tabular-nums">
            Server time: {new Date(serverTime).toLocaleString()}
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 self-start cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh Diagnostics</span>
        </button>
      </div>

      {/* Core Services Grid */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
              <Wifi className="w-4 h-4 text-sky-700" />
              <span>MQTT Mosquitto Broker</span>
            </span>
            <StatusIndicator
              status={runtime.mqttConnected ? 'normal' : runtime.simulationMode ? 'warning' : 'offline'}
              label={runtime.mqttConnected ? 'Connected' : runtime.simulationMode ? 'DEMO Simulator' : 'Offline'}
            />
          </div>
          <p className="font-mono text-xs text-slate-700 break-all">{runtime.mqttBrokerUrl}</p>
          <p className="text-xs text-slate-500">
            Topics: <span className="font-mono">aquarium/+/mesures</span>, <span className="font-mono">aquarium/+/statut</span>
          </p>
          {runtime.lastError && <p className="text-xs text-amber-800">{runtime.lastError}</p>}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
              <Server className="w-4 h-4 text-teal-700" />
              <span>Backend API & SSE Stream</span>
            </span>
            <StatusIndicator status="normal" label="Healthy" />
          </div>
          <p className="text-sm font-semibold text-slate-900">REST API + Real-Time Event Stream</p>
          <p className="text-xs text-slate-500 tabular-nums">
            Simulation Interval: <span className="font-mono">{runtime.simulationIntervalMs / 1000}s</span> · Flask/Docker code in{' '}
            <span className="font-mono">/backend</span>
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
              <Database className="w-4 h-4 text-cyan-700" />
              <span>Database Persistence</span>
            </span>
            <StatusIndicator status="normal" label="Connected" />
          </div>
          <p className="text-sm font-semibold text-slate-900">Normalized Relational Store</p>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            {dbStats.mesuresCount} mesures · {dbStats.alertesCount} alertes · {dbStats.usersCount} users
          </p>
        </div>
      </section>

      {/* ESP32 Nodes & Individual Sensors Matrix */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Cpu className="w-4 h-4 text-sky-700" />
            <span>ESP32 Nodes, Wi-Fi Links & Individual Sensors</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Live probe status derived from incoming telemetry payloads
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <th className="py-3 px-5">Node</th>
                <th className="py-3 px-4">ESP32 Link</th>
                <th className="py-3 px-4">Wi-Fi SSID / RSSI</th>
                <th className="py-3 px-4">Temp Probe</th>
                <th className="py-3 px-4">pH Probe</th>
                <th className="py-3 px-4">Level Sensor</th>
                <th className="py-3 px-4">Salinity Sensor (µS/cm)</th>
                <th className="py-3 px-5 text-right">Last Seen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {aquariums.map((aq) => {
                const espOffline = aq.statut_esp32 === 'offline';
                return (
                  <tr key={aq.id} className="hover:bg-slate-50/80">
                    <td className="py-3.5 px-5 whitespace-nowrap">
                      <p className="font-semibold text-slate-900">{aq.id} ― {aq.nom}</p>
                      <p className="font-mono text-xs text-slate-500">{aq.esp32_mac}</p>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <StatusIndicator
                        status={aq.statut_esp32 === 'online' ? 'normal' : aq.statut_esp32 === 'warning' ? 'warning' : 'offline'}
                        label={aq.statut_esp32 === 'online' ? 'Online' : aq.statut_esp32 === 'warning' ? 'Alert' : 'Offline'}
                      />
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap text-xs font-mono text-slate-700 tabular-nums">
                      {espOffline ? 'Disconnected' : `${aq.wifi_ssid} (${aq.wifi_rssi} dBm)`}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <StatusIndicator
                        status={!espOffline && aq.latest_temperature !== null ? 'normal' : 'offline'}
                        label={!espOffline && aq.latest_temperature !== null ? 'OK' : 'Offline'}
                      />
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <StatusIndicator
                        status={!espOffline && aq.latest_ph !== null ? 'normal' : 'offline'}
                        label={!espOffline && aq.latest_ph !== null ? 'OK' : 'N/A'}
                      />
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <StatusIndicator
                        status={!espOffline && aq.latest_niveau !== null ? 'normal' : 'offline'}
                        label={!espOffline && aq.latest_niveau !== null ? 'OK' : 'Offline'}
                      />
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <StatusIndicator
                        status={!espOffline && aq.latest_salinity !== null ? 'normal' : 'offline'}
                        label={!espOffline && aq.latest_salinity !== null ? 'OK' : 'N/A'}
                      />
                    </td>
                    <td className="py-3.5 px-5 text-right font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                      {aq.derniere_connexion ? new Date(aq.derniere_connexion).toLocaleTimeString() : 'Never'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* RBAC Accounts Overview */}
      {users.length > 0 && (
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="text-sm font-semibold text-slate-900">Registered System Accounts & Role Permissions</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Passwords stored using salted cryptographic hashing
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <th className="py-2.5 px-5">User</th>
                <th className="py-2.5 px-4">Username</th>
                <th className="py-2.5 px-4">Role</th>
                <th className="py-2.5 px-4">Permissions</th>
                <th className="py-2.5 px-5 text-right">Last Login</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-3 px-5 font-medium text-slate-900 whitespace-nowrap">{u.nom_complet}</td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">{u.username}</td>
                  <td className="py-3 px-4 whitespace-nowrap text-xs font-semibold text-sky-800">
                    {formatRoleLabel(u.role)}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-600">
                    {u.role === 'administrator'
                      ? 'Full system access, thresholds, alert acknowledgement, simulation'
                      : u.role === 'technical_manager'
                        ? 'Configure thresholds, acknowledge alerts, manage simulation'
                        : 'Read-only telemetry, history, CSV export & alert monitoring'}
                  </td>
                  <td className="py-3 px-5 text-right font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                    {u.last_login ? new Date(u.last_login).toLocaleString() : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      )}
    </div>
  );
}