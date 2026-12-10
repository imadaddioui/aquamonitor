import { Check, ShieldAlert } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { StatusIndicator } from '../components/StatusBadge';
import { acknowledgeAlert, fetchAlerts, type AlertsResponse } from '../services/api';
import { formatAlertType } from '../utils/alerts';
import type { Aquarium, User } from '../types';

interface AlertsPageProps {
  aquariums: Aquarium[];
  user: User;
  refreshSignal: number;
  onAlertChanged: () => void;
}

export function AlertsPage({ aquariums, user, refreshSignal, onAlertChanged }: AlertsPageProps) {
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [aquariumFilter, setAquariumFilter] = useState<string>('all');
  const [data, setData] = useState<AlertsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [acknowledgingId, setAcknowledgingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canAcknowledge = user.role === 'technical_manager' || user.role === 'administrator';

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAlerts({
        status: statusFilter,
        severity: severityFilter,
        aquariumId: aquariumFilter,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load alerts.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, severityFilter, aquariumFilter]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  const handleAcknowledge = async (id: number) => {
    if (!canAcknowledge) return;
    setAcknowledgingId(id);
    setError(null);
    try {
      await acknowledgeAlert(id);
      await load();
      onAlertChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to acknowledge alert.');
    } finally {
      setAcknowledgingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Active Alerts</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-red-700 mt-1">
            {data?.counts?.active_count ?? 0}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Critical Active</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1">
            {data?.counts?.critical_count ?? 0}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Acknowledged</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-amber-700 mt-1">
            {data?.counts?.acknowledged_count ?? 0}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Auto-Resolved</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-emerald-700 mt-1">
            {data?.counts?.resolved_count ?? 0}
          </p>
        </div>
      </section>

      {!canAcknowledge && (
        <div className="bg-slate-100 border border-slate-200 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs text-slate-700">
          <ShieldAlert className="w-4 h-4 text-slate-500 shrink-0" />
          <span>
            Signed in as <strong>Operator</strong>. You have read-only access to alerts; Technical Manager or Administrator authorization is required to acknowledge anomalies.
          </span>
        </div>
      )}

      {/* Filter Toolbar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {[
            { key: 'all', label: 'All' },
            { key: 'active', label: 'Active' },
            { key: 'acknowledged', label: 'Acknowledged' },
            { key: 'resolved', label: 'Resolved' },
          ].map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setStatusFilter(s.key)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                statusFilter === s.key ? 'bg-white text-sky-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Filter by severity"
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-800"
          >
            <option value="all">All Severities</option>
            <option value="critical">Critical</option>
            <option value="warning">Warning</option>
            <option value="offline">Offline</option>
          </select>

          <select
            aria-label="Filter by aquarium"
            value={aquariumFilter}
            onChange={(e) => setAquariumFilter(e.target.value)}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-800"
          >
            <option value="all">All Aquariums</option>
            {aquariums.map((a) => (
              <option key={a.id} value={a.id}>
                {a.id} ― {a.nom}
              </option>
            ))}
          </select>
        </div>
      </section>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>
      )}

      {/* Alerts Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <th className="py-3 px-5">Severity</th>
                <th className="py-3 px-4">Aquarium</th>
                <th className="py-3 px-4">Alert Type</th>
                <th className="py-3 px-4 text-right">Measured</th>
                <th className="py-3 px-4">Message</th>
                <th className="py-3 px-4">State</th>
                <th className="py-3 px-4">Updated</th>
                <th className="py-3 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading && !data ? (
                [1, 2, 3].map((i) => (
                  <tr key={i}>
                    <td colSpan={8} className="py-4 px-5">
                      <div className="h-4 bg-slate-100 rounded animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : !data || data.alerts.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                    No alerts found matching the selected criteria.
                  </td>
                </tr>
              ) : (
                data.alerts.map((al) => (
                  <tr key={al.id} className="hover:bg-slate-50/80">
                    <td className="py-3.5 px-5 whitespace-nowrap">
                      <StatusIndicator
                        status={al.severite}
                        label={al.severite === 'critical' ? 'Critical' : al.severite === 'warning' ? 'Warning' : 'Offline'}
                      />
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap font-medium text-slate-900">
                      {al.aquarium_id}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className="text-xs text-slate-700">{formatAlertType(al)}</span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {al.valeur_mesuree !== null ? al.valeur_mesuree : 'N/A'}
                    </td>
                    <td className="py-3.5 px-4 text-slate-700 max-w-md">
                      <p className="text-xs sm:text-sm">{al.message}</p>
                      {al.seuil_concerne && (
                        <p className="text-xs text-slate-500 mt-0.5 tabular-nums">Limit: {al.seuil_concerne}</p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap text-xs">
                      {al.statut === 'active' && <span className="font-semibold text-red-700">Active</span>}
                      {al.statut === 'acknowledged' && (
                        <div>
                          <span className="font-semibold text-amber-700">Acknowledged</span>
                          {al.acquittee_nom && <p className="text-slate-500">by {al.acquittee_nom}</p>}
                        </div>
                      )}
                      {al.statut === 'resolved' && <span className="font-semibold text-emerald-700">Resolved</span>}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                      {new Date(al.updated_at).toLocaleString()}
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      {al.statut === 'active' ? (
                        <button
                          type="button"
                          disabled={!canAcknowledge || acknowledgingId === al.id}
                          onClick={() => handleAcknowledge(al.id)}
                          className="px-3 py-1.5 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 disabled:opacity-45 text-sky-800 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{acknowledgingId === al.id ? 'Saving...' : 'Acknowledge'}</span>
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
