import type { Response } from 'express';
import mqtt, { type MqttClient } from 'mqtt';
import { db } from './db.ts';

export interface MqttMeasurementPayload {
  aquarium_id: string;
  temperature: number | null;
  ph: number | null;
  niveau: number | null;
  salinity: number | null;
  timestamp?: string;
}

export interface MqttLogEntry {
  id: string;
  topic: string;
  payload: string;
  status: 'accepted' | 'rejected' | 'status_update';
  note: string;
  is_simulated: boolean;
  received_at: string;
}

export interface SystemRuntimeState {
  mqttConnected: boolean;
  mqttBrokerUrl: string;
  simulationMode: boolean;
  simulationIntervalMs: number;
  a01PhProbeAttached: boolean;
  a01Esp32ForcedOffline: boolean;
  lastBrokerAttemptAt: string | null;
  lastError: string | null;
  recentLogs: MqttLogEntry[];
}

const sseClients = new Set<Response>();

const runtimeState: SystemRuntimeState = {
  mqttConnected: false,
  mqttBrokerUrl: process.env.MQTT_BROKER_URL || 'mqtt://mosquitto:1883',
  simulationMode: true,
  simulationIntervalMs: 5000,
  a01PhProbeAttached: true,
  a01Esp32ForcedOffline: false,
  lastBrokerAttemptAt: null,
  lastError: null,
  recentLogs: [],
};

// Track ongoing simulated walk state per aquarium
const simWalkState: Record<string, { temp: number; ph: number; niveau: number; salinity: number }> = {
  A01: { temp: 25.3, ph: 8.1, niveau: 86.0, salinity: 53000 },
};

let mqttClient: MqttClient | null = null;
let simTimer: NodeJS.Timeout | null = null;
let watchdogTimer: NodeJS.Timeout | null = null;

export function addSseClient(res: Response): void {
  sseClients.add(res);
  res.on('close', () => {
    sseClients.delete(res);
  });
}

export function broadcastSse(event: string, data: unknown): void {
  const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(frame);
    } catch {
      sseClients.delete(client);
    }
  }
}

function pushMqttLog(entry: Omit<MqttLogEntry, 'id' | 'received_at'>): void {
  const log: MqttLogEntry = {
    ...entry,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    received_at: new Date().toISOString(),
  };
  runtimeState.recentLogs = [log, ...runtimeState.recentLogs].slice(0, 30);
  broadcastSse('mqtt_log', log);
}

function isValidFiniteOrNull(val: unknown, min: number, max: number): boolean {
  if (val === null || val === undefined) return true;
  if (typeof val !== 'number' || !Number.isFinite(val)) return false;
  return val >= min && val <= max;
}

export function validateMeasurementPayload(raw: unknown): {
  valid: boolean;
  error?: string;
  data?: MqttMeasurementPayload;
} {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Payload must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  const aquariumId = typeof obj.aquarium_id === 'string' ? obj.aquarium_id.trim() : '';
  if (!aquariumId) {
    return { valid: false, error: 'Missing or invalid aquarium_id.' };
  }

  const aqExists = db.prepare('SELECT id FROM aquarium WHERE id = ?').get(aquariumId);
  if (!aqExists) {
    return { valid: false, error: `Unknown aquarium_id "${aquariumId}".` };
  }

  const temp = obj.temperature === undefined ? null : obj.temperature;
  const ph = obj.ph === undefined ? null : obj.ph;
  const niveau = obj.niveau === undefined ? null : obj.niveau;
  const salinity = obj.salinity === undefined ? null : obj.salinity;

  if (!isValidFiniteOrNull(temp, -5, 60)) {
    return { valid: false, error: 'Invalid temperature (expected null or -5..60 °C).' };
  }
  if (!isValidFiniteOrNull(ph, 0, 14)) {
    return { valid: false, error: 'Invalid pH (expected null or 0..14).' };
  }
  if (!isValidFiniteOrNull(niveau, 0, 100)) {
    return { valid: false, error: 'Invalid water level (expected null or 0..100 %).' };
  }
  if (!isValidFiniteOrNull(salinity, 0, 100000)) {
    return { valid: false, error: 'Invalid salinity (expected null or 0..100000 µS/cm).' };
  }

  if (temp === null && ph === null && niveau === null && salinity === null) {
    return { valid: false, error: 'At least one sensor reading must be non-null.' };
  }

  let ts = new Date().toISOString();
  if (typeof obj.timestamp === 'string' && obj.timestamp.trim().length > 0) {
    const parsedDate = new Date(obj.timestamp);
    if (Number.isNaN(parsedDate.getTime())) {
      return { valid: false, error: 'Invalid ISO timestamp.' };
    }
    ts = parsedDate.toISOString();
  }

  return {
    valid: true,
    data: {
      aquarium_id: aquariumId,
      temperature: temp as number | null,
      ph: ph as number | null,
      niveau: niveau as number | null,
      salinity: salinity as number | null,
      timestamp: ts,
    },
  };
}

interface ThresholdRow {
  parametre: 'temperature' | 'ph' | 'niveau' | 'salinity';
  valeur_min: number;
  valeur_max: number;
}

const PARAM_LABELS: Record<string, { label: string; unit: string }> = {
  temperature: { label: 'Water Temperature', unit: '°C' },
  ph: { label: 'pH Level', unit: '' },
  niveau: { label: 'Water Level', unit: '%' },
  salinity: { label: 'Water Salinity', unit: 'µS/cm' },
};

function upsertDeduplicatedAlert(params: {
  aquariumId: string;
  parametre: string;
  typeAlerte: string;
  severite: 'warning' | 'critical' | 'offline';
  valeurMesuree: number | null;
  seuilConcerne: string;
  message: string;
  isSimulated: boolean;
}): { changed: boolean; alert: unknown } {
  const nowIso = new Date().toISOString();
  const existing = db
    .prepare(
      `SELECT * FROM alerte
       WHERE aquarium_id = ? AND parametre = ? AND type_alerte = ? AND statut IN ('active', 'acknowledged')
       ORDER BY id DESC LIMIT 1`
    )
    .get(params.aquariumId, params.parametre, params.typeAlerte) as
    | { id: number; statut: string; severite: string; valeur_mesuree: number | null }
    | undefined;

  if (existing) {
    // Avoid creating duplicate alert for the same ongoing anomaly; update measured value & timestamp
    db.prepare(
      `UPDATE alerte
       SET valeur_mesuree = ?, seuil_concerne = ?, severite = ?, message = ?, updated_at = ?
       WHERE id = ?`
    ).run(params.valeurMesuree, params.seuilConcerne, params.severite, params.message, nowIso, existing.id);

    const updated = db.prepare('SELECT * FROM alerte WHERE id = ?').get(existing.id);
    return { changed: true, alert: updated };
  }

  const info = db
    .prepare(
      `INSERT INTO alerte (aquarium_id, parametre, type_alerte, severite, valeur_mesuree, seuil_concerne, message, statut, is_simulated, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`
    )
    .run(
      params.aquariumId,
      params.parametre,
      params.typeAlerte,
      params.severite,
      params.valeurMesuree,
      params.seuilConcerne,
      params.message,
      params.isSimulated ? 1 : 0,
      nowIso,
      nowIso
    );

  const created = db.prepare('SELECT * FROM alerte WHERE id = ?').get(info.lastInsertRowid);
  return { changed: true, alert: created };
}

function resolveOngoingAlerts(aquariumId: string, parametre: string, typesToResolve: string[]): boolean {
  const nowIso = new Date().toISOString();
  const placeholders = typesToResolve.map(() => '?').join(', ');
  const res = db
    .prepare(
      `UPDATE alerte
       SET statut = 'resolved', updated_at = ?
       WHERE aquarium_id = ? AND parametre = ? AND type_alerte IN (${placeholders}) AND statut IN ('active', 'acknowledged')`
    )
    .run(nowIso, aquariumId, parametre, ...typesToResolve);
  return res.changes > 0;
}

export function ingestMeasurement(payload: MqttMeasurementPayload, isSimulated: boolean) {
  const nowIso = new Date().toISOString();
  const ts = payload.timestamp || nowIso;

  const insertRes = db
    .prepare(
      `INSERT INTO mesure (aquarium_id, temperature, ph, niveau, salinity, is_simulated, timestamp, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      payload.aquarium_id,
      payload.temperature,
      payload.ph,
      payload.niveau,
      payload.salinity,
      isSimulated ? 1 : 0,
      ts,
      nowIso
    );

  // Update aquarium ESP32 status to online
  db.prepare(
    `UPDATE aquarium SET statut_esp32 = 'online', derniere_connexion = ? WHERE id = ?`
  ).run(ts, payload.aquarium_id);

  // Resolve any active ESP32 offline alerts for this tank
  const resolvedOffline = resolveOngoingAlerts(payload.aquarium_id, 'esp32', ['CONNECTION_LOST', 'DATA_OUTDATED']);

  // Evaluate thresholds
  const thresholds = db
    .prepare('SELECT parametre, valeur_min, valeur_max FROM seuil WHERE aquarium_id = ?')
    .all(payload.aquarium_id) as ThresholdRow[];

  let alertsMutated = resolvedOffline;
  let hasWarningOrCritical = false;

  for (const t of thresholds) {
    const val =
      t.parametre === 'temperature'
        ? payload.temperature
        : t.parametre === 'ph'
          ? payload.ph
          : t.parametre === 'niveau'
            ? payload.niveau
            : payload.salinity;

    const meta = PARAM_LABELS[t.parametre] || { label: t.parametre, unit: '' };
    const rangeStr = `${t.valeur_min}–${t.valeur_max}${meta.unit ? ` ${meta.unit}` : ''}`;

    if (val === null || val === undefined) {
      hasWarningOrCritical = true;
      upsertDeduplicatedAlert({
        aquariumId: payload.aquarium_id,
        parametre: t.parametre,
        typeAlerte: 'SENSOR_UNAVAILABLE',
        severite: 'warning',
        valeurMesuree: null,
        seuilConcerne: rangeStr,
        message: `${meta.label} sensor returned null (N/A) on ${payload.aquarium_id}. Check probe wiring or calibration.`,
        isSimulated,
      });
      alertsMutated = true;
      continue;
    }

    // Sensor has a valid reading, resolve SENSOR_UNAVAILABLE if any
    if (resolveOngoingAlerts(payload.aquarium_id, t.parametre, ['SENSOR_UNAVAILABLE'])) {
      alertsMutated = true;
    }

    const span = Math.max(0.1, t.valeur_max - t.valeur_min);
    const warnBuffer = span * 0.08;

    if (val < t.valeur_min) {
      hasWarningOrCritical = true;
      upsertDeduplicatedAlert({
        aquariumId: payload.aquarium_id,
        parametre: t.parametre,
        typeAlerte: 'LOW_THRESHOLD',
        severite: 'critical',
        valeurMesuree: val,
        seuilConcerne: `Min ${t.valeur_min}${meta.unit ? ` ${meta.unit}` : ''}`,
        message: `${meta.label} dropped below minimum threshold (${val}${meta.unit} < ${t.valeur_min}${meta.unit}) in ${payload.aquarium_id}.`,
        isSimulated,
      });
      resolveOngoingAlerts(payload.aquarium_id, t.parametre, ['HIGH_THRESHOLD', 'WARNING_NEAR_LIMIT']);
      alertsMutated = true;
    } else if (val > t.valeur_max) {
      hasWarningOrCritical = true;
      upsertDeduplicatedAlert({
        aquariumId: payload.aquarium_id,
        parametre: t.parametre,
        typeAlerte: 'HIGH_THRESHOLD',
        severite: 'critical',
        valeurMesuree: val,
        seuilConcerne: `Max ${t.valeur_max}${meta.unit ? ` ${meta.unit}` : ''}`,
        message: `${meta.label} exceeded maximum threshold (${val}${meta.unit} > ${t.valeur_max}${meta.unit}) in ${payload.aquarium_id}.`,
        isSimulated,
      });
      resolveOngoingAlerts(payload.aquarium_id, t.parametre, ['LOW_THRESHOLD', 'WARNING_NEAR_LIMIT']);
      alertsMutated = true;
    } else if (val <= t.valeur_min + warnBuffer || val >= t.valeur_max - warnBuffer) {
      hasWarningOrCritical = true;
      upsertDeduplicatedAlert({
        aquariumId: payload.aquarium_id,
        parametre: t.parametre,
        typeAlerte: 'WARNING_NEAR_LIMIT',
        severite: 'warning',
        valeurMesuree: val,
        seuilConcerne: rangeStr,
        message: `${meta.label} is approaching configured boundary (${val}${meta.unit}, allowed ${rangeStr}) in ${payload.aquarium_id}.`,
        isSimulated,
      });
      resolveOngoingAlerts(payload.aquarium_id, t.parametre, ['LOW_THRESHOLD', 'HIGH_THRESHOLD']);
      alertsMutated = true;
    } else {
      const resolved = resolveOngoingAlerts(payload.aquarium_id, t.parametre, [
        'LOW_THRESHOLD',
        'HIGH_THRESHOLD',
        'WARNING_NEAR_LIMIT',
      ]);
      if (resolved) alertsMutated = true;
    }
  }

  if (hasWarningOrCritical) {
    db.prepare(`UPDATE aquarium SET statut_esp32 = 'warning' WHERE id = ? AND statut_esp32 = 'online'`).run(
      payload.aquarium_id
    );
  }

  const inserted = db.prepare('SELECT id, aquarium_id, temperature, ph, niveau, salinity, is_simulated, timestamp, created_at FROM mesure WHERE id = ?').get(insertRes.lastInsertRowid);

  pushMqttLog({
    topic: `aquarium/${payload.aquarium_id}/mesures`,
    payload: JSON.stringify(payload),
    status: 'accepted',
    note: isSimulated ? 'Simulated telemetry stored' : 'MQTT telemetry stored',
    is_simulated: isSimulated,
  });

  broadcastSse('measurement', inserted);
  if (alertsMutated) {
    broadcastSse('alerts_updated', { aquarium_id: payload.aquarium_id, timestamp: nowIso });
  }

  return inserted;
}

export function reevaluateLatestMeasurements(aquariumId: string): void {
  const latest = db
    .prepare(
      'SELECT aquarium_id, temperature, ph, niveau, salinity, is_simulated, timestamp FROM mesure WHERE aquarium_id = ? ORDER BY timestamp DESC LIMIT 1'
    )
    .get(aquariumId) as
    | {
        aquarium_id: string;
        temperature: number | null;
        ph: number | null;
        niveau: number | null;
        salinity: number | null;
        is_simulated: number;
        timestamp: string;
      }
    | undefined;
  if (!latest) return;

  const thresholds = db
    .prepare('SELECT parametre, valeur_min, valeur_max FROM seuil WHERE aquarium_id = ?')
    .all(aquariumId) as ThresholdRow[];
  let hasWarningOrCritical = false;

  for (const t of thresholds) {
    const val =
      t.parametre === 'temperature'
        ? latest.temperature
        : t.parametre === 'ph'
          ? latest.ph
          : t.parametre === 'niveau'
            ? latest.niveau
            : latest.salinity;
    const meta = PARAM_LABELS[t.parametre] || { label: t.parametre, unit: '' };
    const rangeStr = `${t.valeur_min}–${t.valeur_max}${meta.unit ? ` ${meta.unit}` : ''}`;

    if (val === null || val === undefined) {
      hasWarningOrCritical = true;
      continue;
    }
    const span = Math.max(0.1, t.valeur_max - t.valeur_min);
    const warnBuffer = span * 0.08;

    if (val < t.valeur_min) {
      hasWarningOrCritical = true;
      upsertDeduplicatedAlert({
        aquariumId,
        parametre: t.parametre,
        typeAlerte: 'LOW_THRESHOLD',
        severite: 'critical',
        valeurMesuree: val,
        seuilConcerne: `Min ${t.valeur_min}${meta.unit ? ` ${meta.unit}` : ''}`,
        message: `${meta.label} below updated minimum threshold (${val}${meta.unit} < ${t.valeur_min}${meta.unit}) in ${aquariumId}.`,
        isSimulated: latest.is_simulated === 1,
      });
      resolveOngoingAlerts(aquariumId, t.parametre, ['HIGH_THRESHOLD', 'WARNING_NEAR_LIMIT']);
    } else if (val > t.valeur_max) {
      hasWarningOrCritical = true;
      upsertDeduplicatedAlert({
        aquariumId,
        parametre: t.parametre,
        typeAlerte: 'HIGH_THRESHOLD',
        severite: 'critical',
        valeurMesuree: val,
        seuilConcerne: `Max ${t.valeur_max}${meta.unit ? ` ${meta.unit}` : ''}`,
        message: `${meta.label} exceeds updated maximum threshold (${val}${meta.unit} > ${t.valeur_max}${meta.unit}) in ${aquariumId}.`,
        isSimulated: latest.is_simulated === 1,
      });
      resolveOngoingAlerts(aquariumId, t.parametre, ['LOW_THRESHOLD', 'WARNING_NEAR_LIMIT']);
    } else if (val <= t.valeur_min + warnBuffer || val >= t.valeur_max - warnBuffer) {
      hasWarningOrCritical = true;
      upsertDeduplicatedAlert({
        aquariumId,
        parametre: t.parametre,
        typeAlerte: 'WARNING_NEAR_LIMIT',
        severite: 'warning',
        valeurMesuree: val,
        seuilConcerne: rangeStr,
        message: `${meta.label} is approaching updated boundary (${val}${meta.unit}) in ${aquariumId}.`,
        isSimulated: latest.is_simulated === 1,
      });
      resolveOngoingAlerts(aquariumId, t.parametre, ['LOW_THRESHOLD', 'HIGH_THRESHOLD']);
    } else {
      resolveOngoingAlerts(aquariumId, t.parametre, ['LOW_THRESHOLD', 'HIGH_THRESHOLD', 'WARNING_NEAR_LIMIT']);
    }
  }
  const aquarium = db.prepare('SELECT statut_esp32 FROM aquarium WHERE id = ?').get(aquariumId) as
    | { statut_esp32: string }
    | undefined;
  if (aquarium && aquarium.statut_esp32 !== 'offline') {
    db.prepare('UPDATE aquarium SET statut_esp32 = ? WHERE id = ?').run(
      hasWarningOrCritical ? 'warning' : 'online',
      aquariumId
    );
  }
  broadcastSse('alerts_updated', { aquarium_id: aquariumId, timestamp: new Date().toISOString() });
}

function generateSimulatedTick(): void {
  if (!runtimeState.simulationMode) return;

  const aquariums = db.prepare('SELECT id FROM aquarium').all() as Array<{ id: string }>;
  for (const aq of aquariums) {
    if (aq.id === 'A01' && runtimeState.a01Esp32ForcedOffline) {
      continue;
    }

    const walk = simWalkState[aq.id] || { temp: 25.5, ph: 7.5, niveau: 85.0, salinity: 53000 };

    // Mean-reverting random walk so values feel realistic & organic
    const targetTemp = aq.id === 'A02' ? 27.6 : 25.4;
    const targetPh = aq.id === 'A02' ? 6.75 : 8.1;
    const targetLvl = aq.id === 'A02' ? 90.0 : 86.5;

    walk.temp = Number((walk.temp + (targetTemp - walk.temp) * 0.15 + (Math.random() - 0.5) * 0.25).toFixed(2));
    walk.ph = Number((walk.ph + (targetPh - walk.ph) * 0.15 + (Math.random() - 0.5) * 0.05).toFixed(2));
    walk.niveau = Number(
      Math.min(99, Math.max(60, walk.niveau + (targetLvl - walk.niveau) * 0.15 + (Math.random() - 0.5) * 0.8)).toFixed(1)
    );
    walk.salinity = Number((walk.salinity + (53000 - walk.salinity) * 0.15 + (Math.random() - 0.5) * 100).toFixed(0));

    // Occasional simulated anomaly (~4% chance per tick on A03 or A02)
    if (Math.random() < 0.03 && aq.id !== 'A01') {
      walk.temp = Number((walk.temp + 1.8).toFixed(2));
    }

    simWalkState[aq.id] = walk;

    const phVal = aq.id === 'A01' && !runtimeState.a01PhProbeAttached ? null : walk.ph;

    ingestMeasurement(
      {
        aquarium_id: aq.id,
        temperature: walk.temp,
        ph: phVal,
        niveau: walk.niveau,
        salinity: walk.salinity,
        timestamp: new Date().toISOString(),
      },
      true
    );
  }
}

function runWatchdogCheck(): void {
  const aquariums = db
    .prepare('SELECT id, nom, statut_esp32, derniere_connexion FROM aquarium')
    .all() as Array<{ id: string; nom: string; statut_esp32: string; derniere_connexion: string | null }>;

  const nowMs = Date.now();
  let mutated = false;

  for (const aq of aquariums) {
    const lastMs = aq.derniere_connexion ? new Date(aq.derniere_connexion).getTime() : 0;
    const staleSeconds = (nowMs - lastMs) / 1000;
    const isForcedOffline = aq.id === 'A01' && runtimeState.a01Esp32ForcedOffline;

    if (isForcedOffline || staleSeconds > 25) {
      if (aq.statut_esp32 !== 'offline') {
        db.prepare(`UPDATE aquarium SET statut_esp32 = 'offline' WHERE id = ?`).run(aq.id);
        mutated = true;
      }
      upsertDeduplicatedAlert({
        aquariumId: aq.id,
        parametre: 'esp32',
        typeAlerte: 'CONNECTION_LOST',
        severite: 'offline',
        valeurMesuree: null,
        seuilConcerne: 'Heartbeat < 25s',
        message: `ESP32 controller for ${aq.nom} (${aq.id}) is offline or not transmitting telemetry.`,
        isSimulated: runtimeState.simulationMode,
      });
      mutated = true;
    }
  }

  if (mutated) {
    broadcastSse('system_status', getSystemRuntimeState());
    broadcastSse('alerts_updated', { timestamp: new Date().toISOString() });
  }
}

export function startTelemetryEngine(): void {
  const configuredBroker = process.env.MQTT_BROKER_URL?.trim();

  if (configuredBroker) {
    runtimeState.mqttBrokerUrl = configuredBroker;
    runtimeState.lastBrokerAttemptAt = new Date().toISOString();

    mqttClient = mqtt.connect(configuredBroker, {
      username: process.env.MQTT_USERNAME || undefined,
      password: process.env.MQTT_PASSWORD || undefined,
      reconnectPeriod: 5000,
      connectTimeout: 4000,
    });

    mqttClient.on('connect', () => {
      runtimeState.mqttConnected = true;
      runtimeState.lastError = null;
      runtimeState.simulationMode = process.env.SIMULATION_MODE === 'true';
      mqttClient?.subscribe(['aquarium/+/mesures', 'aquarium/+/statut']);
      broadcastSse('system_status', getSystemRuntimeState());
    });

    mqttClient.on('error', (err) => {
      runtimeState.mqttConnected = false;
      runtimeState.lastError = err.message;
      runtimeState.simulationMode = true;
    });

    mqttClient.on('offline', () => {
      runtimeState.mqttConnected = false;
      runtimeState.simulationMode = true;
      broadcastSse('system_status', getSystemRuntimeState());
    });

    mqttClient.on('message', (topic, buffer) => {
      const rawText = buffer.toString('utf8');
      try {
        const parsed = JSON.parse(rawText);
        if (topic.endsWith('/mesures')) {
          const check = validateMeasurementPayload(parsed);
          if (!check.valid || !check.data) {
            pushMqttLog({
              topic,
              payload: rawText,
              status: 'rejected',
              note: check.error || 'Validation failed',
              is_simulated: false,
            });
            return;
          }
          ingestMeasurement(check.data, false);
        } else if (topic.endsWith('/statut')) {
          const parts = topic.split('/');
          const aqId = parsed.aquarium_id || parts[1];
          const status = parsed.status === 'offline' ? 'offline' : 'online';
          db.prepare('UPDATE aquarium SET statut_esp32 = ?, derniere_connexion = ? WHERE id = ?').run(
            status,
            new Date().toISOString(),
            aqId
          );
          pushMqttLog({
            topic,
            payload: rawText,
            status: 'status_update',
            note: `ESP32 ${aqId} status -> ${status}`,
            is_simulated: false,
          });
          broadcastSse('system_status', getSystemRuntimeState());
        }
      } catch {
        pushMqttLog({
          topic,
          payload: rawText,
          status: 'rejected',
          note: 'Malformed JSON payload',
          is_simulated: false,
        });
      }
    });
  } else {
    runtimeState.mqttConnected = false;
    runtimeState.simulationMode = true;
    runtimeState.lastError = 'No external MQTT_BROKER_URL configured — running in Demo Simulation Mode.';
  }

  if (!simTimer) {
    simTimer = setInterval(generateSimulatedTick, runtimeState.simulationIntervalMs);
  }
  if (!watchdogTimer) {
    watchdogTimer = setInterval(runWatchdogCheck, 8000);
  }
}

export function getSystemRuntimeState(): SystemRuntimeState {
  return { ...runtimeState };
}

export function setSimulationControls(opts: {
  simulationMode?: boolean;
  a01PhProbeAttached?: boolean;
  a01Esp32ForcedOffline?: boolean;
}): SystemRuntimeState {
  if (typeof opts.simulationMode === 'boolean') {
    runtimeState.simulationMode = opts.simulationMode;
  }
  if (typeof opts.a01PhProbeAttached === 'boolean') {
    runtimeState.a01PhProbeAttached = opts.a01PhProbeAttached;
  }
  if (typeof opts.a01Esp32ForcedOffline === 'boolean') {
    runtimeState.a01Esp32ForcedOffline = opts.a01Esp32ForcedOffline;
    if (opts.a01Esp32ForcedOffline) {
      db.prepare(`UPDATE aquarium SET statut_esp32 = 'offline' WHERE id = 'A01'`).run();
      upsertDeduplicatedAlert({
        aquariumId: 'A01',
        parametre: 'esp32',
        typeAlerte: 'CONNECTION_LOST',
        severite: 'offline',
        valeurMesuree: null,
        seuilConcerne: 'Heartbeat < 25s',
        message: 'ESP32 controller for Coral Reef Tank A01 disconnected (simulated link loss).',
        isSimulated: true,
      });
      pushMqttLog({
        topic: 'aquarium/A01/statut',
        payload: JSON.stringify({ aquarium_id: 'A01', status: 'offline', reason: 'simulated_disconnect' }),
        status: 'status_update',
        note: 'ESP32 A01 forced offline',
        is_simulated: true,
      });
    } else {
      db.prepare(`UPDATE aquarium SET statut_esp32 = 'online', derniere_connexion = ? WHERE id = 'A01'`).run(
        new Date().toISOString()
      );
      resolveOngoingAlerts('A01', 'esp32', ['CONNECTION_LOST', 'DATA_OUTDATED']);
      pushMqttLog({
        topic: 'aquarium/A01/statut',
        payload: JSON.stringify({ aquarium_id: 'A01', status: 'online' }),
        status: 'status_update',
        note: 'ESP32 A01 reconnected',
        is_simulated: true,
      });
    }
    broadcastSse('alerts_updated', { aquarium_id: 'A01', timestamp: new Date().toISOString() });
  }
  broadcastSse('system_status', getSystemRuntimeState());
  return getSystemRuntimeState();
}

export function injectSimulatedAnomaly(aquariumId: string, kind: 'high_temp' | 'low_ph' | 'low_level' | 'restore') {
  const walk = simWalkState[aquariumId] || { temp: 25.3, ph: 8.1, niveau: 86.0, salinity: 53000 };
  if (kind === 'high_temp') {
    walk.temp = 29.8;
  } else if (kind === 'low_ph') {
    walk.ph = 6.5;
  } else if (kind === 'low_level') {
    walk.niveau = 61.5;
  } else if (kind === 'restore') {
    walk.temp = aquariumId === 'A02' ? 27.5 : 25.4;
    walk.ph = aquariumId === 'A02' ? 6.75 : 8.1;
    walk.niveau = 88.0;
    walk.salinity = 53000;
  }
  simWalkState[aquariumId] = walk;

  const phVal = aquariumId === 'A01' && !runtimeState.a01PhProbeAttached ? null : walk.ph;
  return ingestMeasurement(
    {
      aquarium_id: aquariumId,
      temperature: walk.temp,
      ph: phVal,
      niveau: walk.niveau,
      salinity: walk.salinity,
      timestamp: new Date().toISOString(),
    },
    true
  );
}
