import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  clearSessionCookie,
  createSessionToken,
  getUserFromRequest,
  requireAuth,
  requireRole,
  setSessionCookie,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { db, initDatabase, verifyPassword } from './server/db.ts';
import {
  addSseClient,
  getSystemRuntimeState,
  ingestMeasurement,
  injectSimulatedAnomaly,
  reevaluateLatestMeasurements,
  setSimulationControls,
  startTelemetryEngine,
  validateMeasurementPayload,
} from './server/mqttService.ts';

const PORT = 3000;

async function bootstrap() {
  initDatabase();
  startTelemetryEngine();

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // =========================================================================
  // AUTHENTICATION & SESSION ROUTES
  // =========================================================================
  app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body ?? {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
      res.status(400).json({ error: 'Username and password are required.' });
      return;
    }

    const user = db
      .prepare('SELECT id, username, nom_complet, email, password_hash, role, actif FROM utilisateur WHERE username = ?')
      .get(username.trim()) as
      | {
          id: number;
          username: string;
          nom_complet: string;
          email: string;
          password_hash: string;
          role: 'operator' | 'technical_manager' | 'administrator';
          actif: number;
        }
      | undefined;

    if (!user || user.actif !== 1 || !verifyPassword(password, user.password_hash)) {
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }

    db.prepare('UPDATE utilisateur SET last_login = ? WHERE id = ?').run(new Date().toISOString(), user.id);

    const sessionUser = {
      id: user.id,
      username: user.username,
      nom_complet: user.nom_complet,
      email: user.email,
      role: user.role,
    };

    const token = createSessionToken(sessionUser);
    setSessionCookie(res, token);
    res.json({ user: sessionUser, token });
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    const user = getUserFromRequest(req);
    if (!user) {
      res.status(401).json({ user: null });
      return;
    }
    res.json({ user });
  });

  // =========================================================================
  // REAL-TIME SSE STREAM
  // =========================================================================
  app.get('/api/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`event: connected\ndata: ${JSON.stringify({ timestamp: new Date().toISOString() })}\n\n`);
    addSseClient(res);

    const heartbeat = setInterval(() => {
      try {
        res.write(`event: heartbeat\ndata: ${JSON.stringify({ timestamp: new Date().toISOString() })}\n\n`);
      } catch {
        clearInterval(heartbeat);
      }
    }, 15000);

    req.on('close', () => {
      clearInterval(heartbeat);
    });
  });

  // =========================================================================
  // DASHBOARD & AQUARIUMS
  // =========================================================================
  app.get('/api/dashboard', requireAuth, (req, res) => {
    const aquariumId = typeof req.query.aquariumId === 'string' && req.query.aquariumId ? req.query.aquariumId : 'A01';
    const range = typeof req.query.range === 'string' ? req.query.range : '24h';

    const aquariums = db.prepare('SELECT * FROM aquarium ORDER BY id ASC').all() as Array<Record<string, unknown>>;
    const selectedAquarium = aquariums.find((a) => a.id === aquariumId) || aquariums[0];
    const targetId = (selectedAquarium?.id as string) || 'A01';

    const latestMeasurement = db
      .prepare(
        'SELECT id, aquarium_id, temperature, ph, niveau, salinity, is_simulated, timestamp, created_at FROM mesure WHERE aquarium_id = ? ORDER BY timestamp DESC LIMIT 1'
      )
      .get(targetId);

    const thresholds = db.prepare('SELECT * FROM seuil WHERE aquarium_id = ? ORDER BY parametre ASC').all(targetId);

    const activeAlertsCount = (
      db.prepare(`SELECT COUNT(*) as cnt FROM alerte WHERE statut = 'active'`).get() as { cnt: number }
    ).cnt;

    const rangeMinutes: Record<string, number> = {
      '1h': 60,
      '24h': 60 * 24,
      '7d': 60 * 24 * 7,
      '30d': 60 * 24 * 30,
    };
    const mins = rangeMinutes[range] || 60 * 24;
    const sinceIso = new Date(Date.now() - mins * 60 * 1000).toISOString();

    const series = db
      .prepare(
        `SELECT id, aquarium_id, temperature, ph, niveau, salinity, is_simulated, timestamp
         FROM mesure
         WHERE aquarium_id = ? AND timestamp >= ?
         ORDER BY timestamp ASC`
      )
      .all(targetId, sinceIso);

    const recentAlerts = db
      .prepare(
        `SELECT alerte.*, aquarium.nom as aquarium_nom
         FROM alerte
         JOIN aquarium ON aquarium.id = alerte.aquarium_id
         ORDER BY CASE WHEN alerte.statut = 'active' THEN 0 WHEN alerte.statut = 'acknowledged' THEN 1 ELSE 2 END, alerte.created_at DESC
         LIMIT 6`
      )
      .all();

    res.json({
      aquariums,
      selectedAquarium,
      latestMeasurement,
      thresholds,
      activeAlertsCount,
      series,
      recentAlerts,
      runtime: getSystemRuntimeState(),
    });
  });

  app.get('/api/aquariums', requireAuth, (_req, res) => {
    const aquariums = db
      .prepare(
        `SELECT a.*,
           (SELECT temperature FROM mesure m WHERE m.aquarium_id = a.id ORDER BY m.timestamp DESC LIMIT 1) as latest_temperature,
           (SELECT ph FROM mesure m WHERE m.aquarium_id = a.id ORDER BY m.timestamp DESC LIMIT 1) as latest_ph,
           (SELECT niveau FROM mesure m WHERE m.aquarium_id = a.id ORDER BY m.timestamp DESC LIMIT 1) as latest_niveau,
           (SELECT salinity FROM mesure m WHERE m.aquarium_id = a.id ORDER BY m.timestamp DESC LIMIT 1) as latest_salinity,
           (SELECT timestamp FROM mesure m WHERE m.aquarium_id = a.id ORDER BY m.timestamp DESC LIMIT 1) as latest_timestamp,
           (SELECT is_simulated FROM mesure m WHERE m.aquarium_id = a.id ORDER BY m.timestamp DESC LIMIT 1) as latest_is_simulated
         FROM aquarium a ORDER BY a.id ASC`
      )
      .all();
    res.json({ aquariums });
  });

  // =========================================================================
  // HISTORY & CSV EXPORT
  // =========================================================================
  app.get('/api/history', requireAuth, (req, res) => {
    const aquariumId = typeof req.query.aquariumId === 'string' ? req.query.aquariumId.trim() : '';
    const sensor = typeof req.query.sensor === 'string' ? req.query.sensor.trim() : 'all';
    const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
    const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(10, Number(req.query.limit) || 20));
    const offset = (page - 1) * limit;

    const where: string[] = [];
    const params: unknown[] = [];

    if (aquariumId && aquariumId !== 'all') {
      where.push('m.aquarium_id = ?');
      params.push(aquariumId);
    }
    if (from) {
      where.push('m.timestamp >= ?');
      params.push(new Date(from).toISOString());
    }
    if (to) {
      const toDate = new Date(to);
      if (to.length === 10) {
        toDate.setHours(23, 59, 59, 999);
      }
      where.push('m.timestamp <= ?');
      params.push(toDate.toISOString());
    }
    if (sensor === 'temperature') where.push('m.temperature IS NOT NULL');
    if (sensor === 'ph') where.push('m.ph IS NOT NULL');
    if (sensor === 'niveau') where.push('m.niveau IS NOT NULL');
    if (sensor === 'salinity') where.push('m.salinity IS NOT NULL');

    if (search) {
      where.push('(LOWER(m.aquarium_id) LIKE ? OR LOWER(a.nom) LIKE ? OR LOWER(m.timestamp) LIKE ?)');
      const like = `%${search}%`;
      params.push(like, like, like);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

    const total = (
      db
        .prepare(`SELECT COUNT(*) as cnt FROM mesure m JOIN aquarium a ON a.id = m.aquarium_id ${whereSql}`)
        .get(...params) as { cnt: number }
    ).cnt;

    const rows = db
      .prepare(
        `SELECT m.id, m.aquarium_id, m.temperature, m.ph, m.niveau, m.salinity, m.is_simulated, m.timestamp, m.created_at, a.nom as aquarium_nom
         FROM mesure m
         JOIN aquarium a ON a.id = m.aquarium_id
         ${whereSql}
         ORDER BY m.timestamp DESC
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset);

    res.json({
      rows,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  });

  app.get('/api/history/export', requireAuth, (req, res) => {
    const aquariumId = typeof req.query.aquariumId === 'string' ? req.query.aquariumId.trim() : '';
    const sensor = typeof req.query.sensor === 'string' ? req.query.sensor.trim() : 'all';
    const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
    const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';

    const where: string[] = [];
    const params: unknown[] = [];

    if (aquariumId && aquariumId !== 'all') {
      where.push('m.aquarium_id = ?');
      params.push(aquariumId);
    }
    if (from) {
      where.push('m.timestamp >= ?');
      params.push(new Date(from).toISOString());
    }
    if (to) {
      const toDate = new Date(to);
      if (to.length === 10) toDate.setHours(23, 59, 59, 999);
      where.push('m.timestamp <= ?');
      params.push(toDate.toISOString());
    }
    if (sensor === 'temperature') where.push('m.temperature IS NOT NULL');
    if (sensor === 'ph') where.push('m.ph IS NOT NULL');
    if (sensor === 'niveau') where.push('m.niveau IS NOT NULL');
    if (sensor === 'salinity') where.push('m.salinity IS NOT NULL');

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT m.id, m.aquarium_id, a.nom as aquarium_nom, m.temperature, m.ph, m.niveau, m.salinity, m.is_simulated, m.timestamp
         FROM mesure m
         JOIN aquarium a ON a.id = m.aquarium_id
         ${whereSql}
         ORDER BY m.timestamp DESC
         LIMIT 5000`
      )
      .all(...params) as Array<{
      id: number;
      aquarium_id: string;
      aquarium_nom: string;
      temperature: number | null;
      ph: number | null;
      niveau: number | null;
      salinity: number | null;
      is_simulated: number;
      timestamp: string;
    }>;

    const mqttConnected = getSystemRuntimeState().mqttConnected;
    const header = 'ID,Aquarium_ID,Aquarium_Name,Temperature_C,pH,Water_Level_Pct,Salinity_µS/cm,Source,MQTT_Status,Timestamp\n';
    const csvRows = rows
      .map((r) =>
        [
          r.id,
          r.aquarium_id,
          `"${r.aquarium_nom.replace(/"/g, '""')}"`,
          r.temperature ?? 'N/A',
          r.ph ?? 'N/A',
          r.niveau ?? 'N/A',
          r.salinity ?? 'N/A',
          r.is_simulated ? 'DEMO' : 'MQTT',
          mqttConnected ? 'Connected' : 'Not connected',
          r.timestamp,
        ].join(',')
      )
      .join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="aquamonitor_history_${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(header + csvRows);
  });

  // =========================================================================
  // ALERTS MANAGEMENT
  // =========================================================================
  app.get('/api/alerts', requireAuth, (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    const severity = typeof req.query.severity === 'string' ? req.query.severity : 'all';
    const aquariumId = typeof req.query.aquariumId === 'string' ? req.query.aquariumId : 'all';

    const where: string[] = [];
    const params: unknown[] = [];

    if (status !== 'all') {
      where.push('al.statut = ?');
      params.push(status);
    }
    if (severity !== 'all') {
      where.push('al.severite = ?');
      params.push(severity);
    }
    if (aquariumId !== 'all') {
      where.push('al.aquarium_id = ?');
      params.push(aquariumId);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const alerts = db
      .prepare(
        `SELECT al.*, a.nom as aquarium_nom
         FROM alerte al
         JOIN aquarium a ON a.id = al.aquarium_id
         ${whereSql}
         ORDER BY CASE WHEN al.statut = 'active' THEN 0 WHEN al.statut = 'acknowledged' THEN 1 ELSE 2 END, al.created_at DESC
         LIMIT 200`
      )
      .all(...params);

    const counts = db
      .prepare(
        `SELECT
           SUM(CASE WHEN statut = 'active' THEN 1 ELSE 0 END) as active_count,
           SUM(CASE WHEN statut = 'acknowledged' THEN 1 ELSE 0 END) as acknowledged_count,
           SUM(CASE WHEN statut = 'resolved' THEN 1 ELSE 0 END) as resolved_count,
           SUM(CASE WHEN statut = 'active' AND severite = 'critical' THEN 1 ELSE 0 END) as critical_count
         FROM alerte`
      )
      .get();

    res.json({ alerts, counts });
  });

  app.post(
    '/api/alerts/:id/acknowledge',
    requireAuth,
    requireRole(['technical_manager', 'administrator']),
    (req: AuthenticatedRequest, res) => {
      const alertId = Number(req.params.id);
      if (!Number.isInteger(alertId)) {
        res.status(400).json({ error: 'Invalid alert ID.' });
        return;
      }

      const existing = db.prepare('SELECT * FROM alerte WHERE id = ?').get(alertId) as { statut: string } | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Alert not found.' });
        return;
      }

      const nowIso = new Date().toISOString();
      db.prepare(
        `UPDATE alerte
         SET statut = 'acknowledged', acquittee_par = ?, acquittee_nom = ?, acquittee_at = ?, updated_at = ?
         WHERE id = ?`
      ).run(req.user!.id, req.user!.nom_complet, nowIso, nowIso, alertId);

      const updated = db
        .prepare(
          `SELECT al.*, a.nom as aquarium_nom
           FROM alerte al JOIN aquarium a ON a.id = al.aquarium_id
           WHERE al.id = ?`
        )
        .get(alertId);

      res.json({ alert: updated });
    }
  );

  // =========================================================================
  // THRESHOLD CONFIGURATION
  // =========================================================================
  app.get('/api/thresholds', requireAuth, (req, res) => {
    const aquariumId = typeof req.query.aquariumId === 'string' && req.query.aquariumId ? req.query.aquariumId : 'A01';
    const thresholds = db.prepare('SELECT * FROM seuil WHERE aquarium_id = ? ORDER BY parametre ASC').all(aquariumId);
    const aquariums = db.prepare('SELECT id, nom FROM aquarium ORDER BY id ASC').all();
    res.json({ aquariumId, aquariums, thresholds });
  });

  app.put(
    '/api/thresholds/:aquariumId',
    requireAuth,
    requireRole(['technical_manager', 'administrator']),
    (req: AuthenticatedRequest, res) => {
      const { aquariumId } = req.params;
      const updates = req.body?.thresholds as
        | Array<{ parametre: string; valeur_min: number; valeur_max: number }>
        | undefined;

      if (!Array.isArray(updates) || updates.length === 0) {
        res.status(400).json({ error: 'Thresholds array is required.' });
        return;
      }

      const aq = db.prepare('SELECT id FROM aquarium WHERE id = ?').get(aquariumId);
      if (!aq) {
        res.status(404).json({ error: 'Aquarium not found.' });
        return;
      }

      const validParams = new Set(['temperature', 'ph', 'niveau', 'salinity']);
      for (const item of updates) {
        if (!validParams.has(item.parametre)) {
          res.status(400).json({ error: `Invalid parameter: ${item.parametre}` });
          return;
        }
        if (
          typeof item.valeur_min !== 'number' ||
          typeof item.valeur_max !== 'number' ||
          !Number.isFinite(item.valeur_min) ||
          !Number.isFinite(item.valeur_max) ||
          item.valeur_min >= item.valeur_max
        ) {
          res.status(400).json({ error: `Minimum must be strictly less than maximum for ${item.parametre}.` });
          return;
        }
      }

      const nowIso = new Date().toISOString();
      const stmt = db.prepare(
        `UPDATE seuil SET valeur_min = ?, valeur_max = ?, updated_by = ?, updated_at = ?
         WHERE aquarium_id = ? AND parametre = ?`
      );

      const tx = db.transaction(() => {
        for (const item of updates) {
          stmt.run(item.valeur_min, item.valeur_max, req.user!.username, nowIso, aquariumId, item.parametre);
        }
      });
      tx();

      reevaluateLatestMeasurements(aquariumId);
      const saved = db.prepare('SELECT * FROM seuil WHERE aquarium_id = ? ORDER BY parametre ASC').all(aquariumId);
      res.json({ thresholds: saved });
    }
  );

  // =========================================================================
  // SYSTEM STATUS, MQTT INGESTION & SIMULATION CONTROLS
  // =========================================================================
  app.get('/api/system/status', requireAuth, requireRole(['technical_manager', 'administrator']), (req: AuthenticatedRequest, res) => {
    const aquariums = db
      .prepare(
        `SELECT a.*,
           (SELECT timestamp FROM mesure m WHERE m.aquarium_id = a.id ORDER BY m.timestamp DESC LIMIT 1) as last_measurement_at,
           (SELECT temperature FROM mesure m WHERE m.aquarium_id = a.id ORDER BY m.timestamp DESC LIMIT 1) as latest_temperature,
           (SELECT ph FROM mesure m WHERE m.aquarium_id = a.id ORDER BY m.timestamp DESC LIMIT 1) as latest_ph,
           (SELECT niveau FROM mesure m WHERE m.aquarium_id = a.id ORDER BY m.timestamp DESC LIMIT 1) as latest_niveau,
           (SELECT salinity FROM mesure m WHERE m.aquarium_id = a.id ORDER BY m.timestamp DESC LIMIT 1) as latest_salinity
         FROM aquarium a ORDER BY a.id ASC`
      )
      .all();

    const dbStats = {
      mesuresCount: (db.prepare('SELECT COUNT(*) as cnt FROM mesure').get() as { cnt: number }).cnt,
      alertesCount: (db.prepare('SELECT COUNT(*) as cnt FROM alerte').get() as { cnt: number }).cnt,
      usersCount: (db.prepare('SELECT COUNT(*) as cnt FROM utilisateur').get() as { cnt: number }).cnt,
    };

    const users =
      req.user?.role === 'administrator'
        ? db
            .prepare('SELECT id, username, nom_complet, email, role, actif, last_login FROM utilisateur ORDER BY id ASC')
            .all()
        : [];

    res.json({
      runtime: getSystemRuntimeState(),
      aquariums,
      dbStats,
      users,
      serverTime: new Date().toISOString(),
    });
  });

  // Direct MQTT JSON ingestion endpoint (simulates receiving an MQTT message on aquarium/<id>/mesures)
    app.post('/api/mqtt/ingest', requireAuth, requireRole(['technical_manager', 'administrator']), (req, res) => {
    const check = validateMeasurementPayload(req.body);
    if (!check.valid || !check.data) {
      res.status(400).json({ error: check.error });
      return;
    }
    const inserted = ingestMeasurement(check.data, false);
    res.status(201).json({ measurement: inserted });
  });

  app.post(
    '/api/simulation/controls',
    requireAuth,
    requireRole(['technical_manager', 'administrator']),
    (req, res) => {
      const { simulationMode, a01PhProbeAttached, a01Esp32ForcedOffline } = req.body ?? {};
      const updated = setSimulationControls({
        simulationMode,
        a01PhProbeAttached,
        a01Esp32ForcedOffline,
      });
      res.json({ runtime: updated });
    }
  );

  app.post(
    '/api/simulation/anomaly',
    requireAuth,
    requireRole(['technical_manager', 'administrator']),
    (req, res) => {
      const aquariumId = typeof req.body?.aquariumId === 'string' ? req.body.aquariumId : 'A01';
      const kind = req.body?.kind;
      if (!['high_temp', 'low_ph', 'low_level', 'restore'].includes(kind)) {
        res.status(400).json({ error: 'Invalid anomaly kind.' });
        return;
      }
      const measurement = injectSimulatedAnomaly(aquariumId, kind);
      res.json({ measurement });
    }
  );

  // =========================================================================
  // VITE / STATIC SPA SERVING
  // =========================================================================
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AquaMonitor server listening on http://localhost:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start AquaMonitor server:', err);
  process.exit(1);
});