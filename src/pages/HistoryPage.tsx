import { ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { buildHistoryExportUrl, fetchHistory, type HistoryResponse } from '../services/api';
import type { Aquarium } from '../types';

interface HistoryPageProps {
  aquariums: Aquarium[];
  defaultAquariumId: string;
}

export function HistoryPage({ aquariums, defaultAquariumId }: HistoryPageProps) {
  const [aquariumId, setAquariumId] = useState<string>(defaultAquariumId || 'all');
  const [from, setFrom] = useState<string>('');
  const [to, setTo] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    fetchHistory({ aquariumId, sensor: 'all', from, to, search: '', page, limit: 15 })
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load history.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [aquariumId, from, to, page]);

  const handleResetFilters = () => {
    setAquariumId('all');
    setFrom('');
    setTo('');
    setPage(1);
  };

  const exportUrl = buildHistoryExportUrl({ aquariumId, sensor: 'all', from, to });

  return (
    <div className="space-y-5">
      {/* Filter Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">Historical Measurements</h2>
            <p className="text-xs text-slate-500">Query persisted telemetry records by tank or date range</p>
          </div>
          <a
            href={exportUrl}
            download
            className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold inline-flex items-center gap-2 self-start sm:self-auto whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </a>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label htmlFor="hist-tank" className="block text-xs font-medium text-slate-600 mb-1">
              Aquarium
            </label>
            <select
              id="hist-tank"
              value={aquariumId}
              onChange={(e) => {
                setAquariumId(e.target.value);
                setPage(1);
              }}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-800"
            >
              <option value="all">All Aquariums</option>
              {aquariums.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.id} ― {a.nom}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="hist-from" className="block text-xs font-medium text-slate-600 mb-1">
              From Date
            </label>
            <input
              id="hist-from"
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setPage(1);
              }}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-800"
            />
          </div>

          <div>
            <label htmlFor="hist-to" className="block text-xs font-medium text-slate-600 mb-1">
              To Date
            </label>
            <input
              id="hist-to"
              type="date"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setPage(1);
              }}
              className="w-full h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-800"
            />
          </div>

        </div>
      </section>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>
      )}

      {/* Measurements Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <th className="py-3 px-5">Timestamp</th>
                <th className="py-3 px-4">Aquarium</th>
                <th className="py-3 px-4 text-right">Temp (°C)</th>
                <th className="py-3 px-4 text-right">pH</th>
                <th className="py-3 px-4 text-right">Level (%)</th>
                <th className="py-3 px-4 text-right">Salinity (µS/cm)</th>
                <th className="py-3 px-5 text-right">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading && !data ? (
                [1, 2, 3, 4, 5].map((i) => (
                  <tr key={i}>
                    <td colSpan={7} className="py-3.5 px-5">
                      <div className="h-4 bg-slate-100 rounded animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : !data || data.rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center">
                    <p className="text-sm font-medium text-slate-700">No measurements match your filters.</p>
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="mt-2 text-xs font-semibold text-sky-700 hover:underline"
                    >
                      Reset filters
                    </button>
                  </td>
                </tr>
              ) : (
                data.rows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-5 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                      {new Date(row.timestamp).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="font-mono text-xs font-semibold text-sky-800">{row.aquarium_id} ― {row.aquarium_nom}</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                      {row.temperature !== null ? row.temperature.toFixed(2) : 'N/A'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                      {row.ph !== null ? row.ph.toFixed(2) : 'N/A'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                      {row.niveau !== null ? row.niveau.toFixed(1) : 'N/A'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                      {row.salinity !== null ? row.salinity.toFixed(0) : 'N/A'}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      <span
                        className={`text-xs font-medium ${
                          row.is_simulated ? 'text-amber-700' : 'text-teal-700'
                        }`}
                      >
                        {row.is_simulated ? 'DEMO' : 'MQTT'}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {data && (
          <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
            <span className="tabular-nums">
              Showing page <strong className="text-slate-900">{data.pagination.page}</strong> of{' '}
              <strong className="text-slate-900">{data.pagination.totalPages}</strong> ·{' '}
              <strong className="text-slate-900">{data.pagination.total}</strong> total records
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1 font-medium cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={page >= data.pagination.totalPages}
                onClick={() => setPage((p) => Math.min(data.pagination.totalPages, p + 1))}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 inline-flex items-center gap-1 font-medium cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}