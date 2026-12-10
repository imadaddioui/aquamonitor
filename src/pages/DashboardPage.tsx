import { ArrowRight, Droplets, Gauge, Thermometer } from 'lucide-react';
import { SensorChart } from '../components/SensorChart';
import { evaluateSensorStatus, StatusIndicator } from '../components/StatusBadge';
import type { DashboardResponse } from '../services/api';
import { formatAlertType } from '../utils/alerts';
import type { PageKey, TimeRange } from '../types';

interface DashboardPageProps {
  data: DashboardResponse | null;
  loading: boolean;
  range: TimeRange;
  onChangeRange: (r: TimeRange) => void;
  onNavigate: (p: PageKey) => void;
}

const TIME_FILTERS: Array<{ key: TimeRange; label: string }> = [
  { key: '1h', label: 'Last hour' },
  { key: '24h', label: '24 hours' },
  { key: '7d', label: '7 days' },
  { key: '30d', label: '30 days' },
];

export function DashboardPage({ data, loading, range, onChangeRange, onNavigate }: DashboardPageProps) {
  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-32 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-72 rounded-xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
        <p className="text-sm text-slate-600">Unable to load dashboard telemetry.</p>
      </div>
    );
  }

  const { aquariums, selectedAquarium, latestMeasurement, thresholds, activeAlertsCount, series, recentAlerts, runtime } =
    data;

  const isTankOffline = selectedAquarium?.statut_esp32 === 'offline';
  const findThreshold = (param: string) => thresholds.find((t) => t.parametre === param);

  const tempThreshold = findThreshold('temperature');
  const phThreshold = findThreshold('ph');
  const levelThreshold = findThreshold('niveau');
  const salinityThreshold = findThreshold('salinity');

  const tempStatus = evaluateSensorStatus(
    latestMeasurement?.temperature,
    tempThreshold?.valeur_min,
    tempThreshold?.valeur_max,
    isTankOffline
  );
  const phStatus = evaluateSensorStatus(
    latestMeasurement?.ph,
    phThreshold?.valeur_min,
    phThreshold?.valeur_max,
    isTankOffline || latestMeasurement?.ph === null
  );
  const levelStatus = evaluateSensorStatus(
    latestMeasurement?.niveau,
    levelThreshold?.valeur_min,
    levelThreshold?.valeur_max,
    isTankOffline
  );
  const salinityStatus = evaluateSensorStatus(
    latestMeasurement?.salinity,
    salinityThreshold?.valeur_min,
    salinityThreshold?.valeur_max,
    isTankOffline
  );

  const esp32Status =
    selectedAquarium?.statut_esp32 === 'online'
      ? 'normal'
      : selectedAquarium?.statut_esp32 === 'warning'
        ? 'warning'
        : 'offline';

  const esp32Label =
    selectedAquarium?.statut_esp32 === 'online'
      ? 'Connected'
      : selectedAquarium?.statut_esp32 === 'warning'
        ? 'Alert Active'
        : 'Offline';

  const lastUpdatedLabel = latestMeasurement?.timestamp
    ? new Date(latestMeasurement.timestamp).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : 'No Data';

  return (
    <div className="space-y-6">
      {/* Infrastructure Overview Strip */}
      <section className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="grid grid-cols-2 md:grid-cols-5 gap-5 divide-y md:divide-y-0 md:divide-x divide-slate-100">
          <div className="pt-2 md:pt-0">
            <p className="text-xs font-medium text-slate-500">Total Aquariums</p>
            <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1">{aquariums.length}</p>
            <p className="text-xs text-slate-500 mt-0.5 truncate">{selectedAquarium.emplacement}</p>
          </div>

          <div className="pt-2 md:pt-0 md:pl-5">
            <p className="text-xs font-medium text-slate-500">Active Alerts</p>
            <div className="flex items-center gap-2.5 mt-1">
              <span className="font-mono tabular-nums text-2xl font-bold text-slate-900">{activeAlertsCount}</span>
              <StatusIndicator
                status={activeAlertsCount > 0 ? 'warning' : 'normal'}
                label={activeAlertsCount > 0 ? 'Attention' : 'All Clear'}
              />
            </div>
            <button
              type="button"
              onClick={() => onNavigate('alerts')}
              className="text-xs font-medium text-sky-700 hover:underline mt-0.5 inline-flex items-center gap-1"
            >
              <span>Manage alerts</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="pt-2 md:pt-0 md:pl-5">
            <p className="text-xs font-medium text-slate-500">ESP32 Node ({selectedAquarium.id})</p>
            <div className="mt-1.5">
              <StatusIndicator status={esp32Status} label={esp32Label} />
            </div>
            <p className="text-xs font-mono text-slate-500 mt-1.5 truncate">{selectedAquarium.esp32_mac}</p>
          </div>

          <div className="pt-2 md:pt-0 md:pl-5">
            <p className="text-xs font-medium text-slate-500">MQTT Broker</p>
            <div className="mt-1.5">
              <StatusIndicator
                status={runtime.mqttConnected ? 'normal' : runtime.simulationMode ? 'warning' : 'offline'}
                label={runtime.mqttConnected ? 'Mosquitto Online' : runtime.simulationMode ? 'DEMO Simulator' : 'Disconnected'}
              />
            </div>
            <p className="text-xs font-mono text-slate-500 mt-1.5 truncate">aquarium/{selectedAquarium.id}/mesures</p>
          </div>

          <div className="pt-2 md:pt-0 md:pl-5 col-span-2 md:col-span-1">
            <p className="text-xs font-medium text-slate-500">Last Data Update</p>
            <p className="font-mono tabular-nums text-lg font-semibold text-slate-900 mt-1">{lastUpdatedLabel}</p>
            <p className="text-xs text-slate-500 mt-0.5">
              {latestMeasurement?.is_simulated ? 'DEMO simulated packet' : 'Live MQTT packet'}
            </p>
          </div>
        </div>
      </section>

      {/* Primary Sensor KPI Cards */}
      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Temperature */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
              <Thermometer className="w-4 h-4 text-sky-700" />
              <span>Water Temperature</span>
            </span>
            <StatusIndicator status={tempStatus} />
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="font-mono tabular-nums text-3xl font-bold text-slate-900">
              {latestMeasurement?.temperature !== null && latestMeasurement?.temperature !== undefined
                ? latestMeasurement.temperature.toFixed(1)
                : 'N/A'}
            </span>
            <span className="text-sm font-medium text-slate-500">°C</span>
          </div>
          <p className="text-xs text-slate-500 mt-2 tabular-nums">
            Threshold {tempThreshold ? `${tempThreshold.valeur_min}–${tempThreshold.valeur_max} °C` : 'Not set'}
          </p>
        </div>

        {/* pH Level */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
              <Droplets className="w-4 h-4 text-cyan-700" />
              <span>pH Level</span>
            </span>
            <StatusIndicator
              status={phStatus}
              label={latestMeasurement?.ph === null ? 'No Data' : undefined}
            />
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="font-mono tabular-nums text-3xl font-bold text-slate-900">
              {latestMeasurement?.ph !== null && latestMeasurement?.ph !== undefined
                ? latestMeasurement.ph.toFixed(2)
                : 'N/A'}
            </span>
            {latestMeasurement?.ph !== null && latestMeasurement?.ph !== undefined && (
              <span className="text-sm font-medium text-slate-500">pH</span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-2 tabular-nums">
            Threshold {phThreshold ? `${phThreshold.valeur_min}–${phThreshold.valeur_max}` : 'Not set'}
          </p>
        </div>

        {/* Water Level */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
              <Gauge className="w-4 h-4 text-teal-700" />
              <span>Water Level</span>
            </span>
            <StatusIndicator status={levelStatus} />
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="font-mono tabular-nums text-3xl font-bold text-slate-900">
              {latestMeasurement?.niveau !== null && latestMeasurement?.niveau !== undefined
                ? latestMeasurement.niveau.toFixed(1)
                : 'N/A'}
            </span>
            <span className="text-sm font-medium text-slate-500">%</span>
          </div>
          <p className="text-xs text-slate-500 mt-2 tabular-nums">
            Threshold {levelThreshold ? `${levelThreshold.valeur_min}–${levelThreshold.valeur_max} %` : 'Not set'}
          </p>
        </div>

        {/* Salinity */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
              <Droplets className="w-4 h-4 text-violet-700" />
              <span>Salinity</span>
            </span>
            <StatusIndicator
              status={salinityStatus}
              label={latestMeasurement?.salinity == null ? 'N/A' : undefined}
            />
          </div>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span className="font-mono tabular-nums text-3xl font-bold text-slate-900">
              {latestMeasurement?.salinity != null ? latestMeasurement.salinity.toFixed(0) : 'N/A'}
            </span>
            {latestMeasurement?.salinity != null && (
              <span className="text-sm font-medium text-slate-500">µS/cm</span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-2 tabular-nums">
            Threshold {salinityThreshold ? `${salinityThreshold.valeur_min}–${salinityThreshold.valeur_max} µS/cm` : 'Not set'}
          </p>
        </div>
      </section>

      {/* Time Filter Toolbar */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            {selectedAquarium.id} ― {selectedAquarium.nom} Telemetry Evolution
          </h2>
          <p className="text-xs text-slate-500">
            {selectedAquarium.volume_litres} L · {selectedAquarium.espece_principale}
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start sm:self-auto">
          {TIME_FILTERS.map((tf) => (
            <button
              key={tf.key}
              type="button"
              onClick={() => onChangeRange(tf.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                range === tf.key
                  ? 'bg-white text-sky-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tf.label}
            </button>
          ))}
        </div>
      </section>

      {/* Interactive Chart.js Graphs */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <SensorChart
          title="Temperature Evolution"
          unit="°C"
          series={series}
          field="temperature"
          colorHex="#0369a1"
          fillHex="rgba(3, 105, 161, 0.10)"
          minThreshold={tempThreshold?.valeur_min}
          maxThreshold={tempThreshold?.valeur_max}
          range={range}
        />
        <SensorChart
          title="pH Evolution"
          unit=""
          series={series}
          field="ph"
          colorHex="#0891b2"
          fillHex="rgba(8, 145, 178, 0.10)"
          minThreshold={phThreshold?.valeur_min}
          maxThreshold={phThreshold?.valeur_max}
          range={range}
        />
        <div className="lg:col-span-2">
          <SensorChart
            title="Water Level Evolution"
            unit="%"
            series={series}
            field="niveau"
            colorHex="#0d9488"
            fillHex="rgba(13, 148, 136, 0.10)"
            minThreshold={levelThreshold?.valeur_min}
            maxThreshold={levelThreshold?.valeur_max}
            range={range}
          />
        </div>
        <div className="lg:col-span-2">
          <SensorChart
            title="Salinity Evolution"
            unit="µS/cm"
            series={series}
            field="salinity"
            colorHex="#7c3aed"
            fillHex="rgba(124, 58, 237, 0.10)"
            minThreshold={salinityThreshold?.valeur_min}
            maxThreshold={salinityThreshold?.valeur_max}
            range={range}
          />
        </div>
      </section>

      {/* Recent Alerts Overview */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Recent Alerts & Anomalies</h3>
            <p className="text-xs text-slate-500">Deduplicated threshold violations and node connectivity events</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('alerts')}
            className="text-xs font-semibold text-sky-700 hover:text-sky-800 whitespace-nowrap"
          >
            View all alerts
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                <th className="py-2.5 px-5">Severity</th>
                <th className="py-2.5 px-4">Aquarium</th>
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4">Message</th>
                <th className="py-2.5 px-4 text-right">Measured</th>
                <th className="py-2.5 px-5 text-right">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {recentAlerts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500 text-sm">
                    No alerts recorded yet.
                  </td>
                </tr>
              ) : (
                recentAlerts.map((al) => (
                  <tr key={al.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-5 whitespace-nowrap">
                      <StatusIndicator
                        status={al.statut === 'resolved' ? 'normal' : al.severite}
                        label={al.statut === 'resolved' ? 'Resolved' : al.severite === 'critical' ? 'Critical' : al.severite === 'warning' ? 'Warning' : 'Offline'}
                      />
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">{al.aquarium_id}</td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">{formatAlertType(al)}</td>
                    <td className="py-3 px-4 text-slate-700 max-w-md truncate">{al.message}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {al.valeur_mesuree !== null ? al.valeur_mesuree : 'N/A'}
                    </td>
                    <td className="py-3 px-5 text-right font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                      {new Date(al.updated_at).toLocaleString()}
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
