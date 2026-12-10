import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'aquamonitor.db');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, hashHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(hashHex, 'hex');
  if (derived.length !== storedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS aquarium (
      id TEXT PRIMARY KEY,
      nom TEXT NOT NULL,
      volume_litres INTEGER NOT NULL DEFAULT 300,
      espece_principale TEXT NOT NULL,
      emplacement TEXT NOT NULL,
      esp32_mac TEXT NOT NULL,
      wifi_ssid TEXT NOT NULL DEFAULT 'AquaLab-IoT',
      wifi_rssi INTEGER NOT NULL DEFAULT -54,
      statut_esp32 TEXT NOT NULL DEFAULT 'offline' CHECK(statut_esp32 IN ('online', 'offline', 'warning')),
      derniere_connexion TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mesure (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      aquarium_id TEXT NOT NULL REFERENCES aquarium(id) ON DELETE CASCADE,
      temperature REAL,
      ph REAL,
      niveau REAL,
      salinity REAL,
      is_simulated INTEGER NOT NULL DEFAULT 0,
      timestamp TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_mesure_aquarium_ts ON mesure(aquarium_id, timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_mesure_ts ON mesure(timestamp DESC);

    CREATE TABLE IF NOT EXISTS seuil (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      aquarium_id TEXT NOT NULL REFERENCES aquarium(id) ON DELETE CASCADE,
      parametre TEXT NOT NULL CHECK(parametre IN ('temperature', 'ph', 'niveau', 'salinity')),
      valeur_min REAL NOT NULL,
      valeur_max REAL NOT NULL,
      updated_by TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE(aquarium_id, parametre)
    );

    CREATE TABLE IF NOT EXISTS utilisateur (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      nom_complet TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('operator', 'technical_manager', 'administrator')),
      actif INTEGER NOT NULL DEFAULT 1,
      last_login TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS alerte (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      aquarium_id TEXT NOT NULL REFERENCES aquarium(id) ON DELETE CASCADE,
      parametre TEXT NOT NULL,
      type_alerte TEXT NOT NULL,
      severite TEXT NOT NULL CHECK(severite IN ('warning', 'critical', 'offline')),
      valeur_mesuree REAL,
      seuil_concerne TEXT,
      message TEXT NOT NULL,
      statut TEXT NOT NULL DEFAULT 'active' CHECK(statut IN ('active', 'acknowledged', 'resolved')),
      acquittee_par INTEGER REFERENCES utilisateur(id) ON DELETE SET NULL,
      acquittee_nom TEXT,
      acquittee_at TEXT,
      is_simulated INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_alerte_statut ON alerte(statut, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_alerte_dedup ON alerte(aquarium_id, parametre, type_alerte, statut);
  `);

  const measurementColumns = db.prepare(`PRAGMA table_info(mesure)`).all() as Array<{ name: string }>;
  if (!measurementColumns.some((column) => column.name === 'salinity')) {
    db.exec(`ALTER TABLE mesure ADD COLUMN salinity REAL`);
  }

  const thresholdSchema = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'seuil'`)
    .get() as { sql: string } | undefined;
  if (thresholdSchema?.sql && !thresholdSchema.sql.includes("'salinity'")) {
    db.exec(`
      ALTER TABLE seuil RENAME TO seuil_legacy;
      CREATE TABLE seuil (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        aquarium_id TEXT NOT NULL REFERENCES aquarium(id) ON DELETE CASCADE,
        parametre TEXT NOT NULL CHECK(parametre IN ('temperature', 'ph', 'niveau', 'salinity')),
        valeur_min REAL NOT NULL,
        valeur_max REAL NOT NULL,
        updated_by TEXT,
        updated_at TEXT NOT NULL,
        UNIQUE(aquarium_id, parametre)
      );
      INSERT INTO seuil (id, aquarium_id, parametre, valeur_min, valeur_max, updated_by, updated_at)
      SELECT id, aquarium_id,
             CASE WHEN parametre = 'turbidity' THEN 'salinity' ELSE parametre END,
             CASE WHEN parametre = 'turbidity' THEN 45000 ELSE valeur_min END,
             CASE WHEN parametre = 'turbidity' THEN 60000 ELSE valeur_max END,
             updated_by, updated_at
      FROM seuil_legacy
      WHERE parametre IN ('temperature', 'ph', 'niveau', 'turbidity', 'salinity');
      DROP TABLE seuil_legacy;
    `);
  }

  // Keep demo identities and aquarium choices synchronized for existing databases.
  db.prepare(
    `UPDATE utilisateur SET nom_complet = ?, email = ? WHERE username = ?`
  ).run('Mustapha', 'admin@aquamonitor.example', 'admin');
  db.prepare(
    `UPDATE utilisateur SET nom_complet = ?, email = ? WHERE username = ?`
  ).run('Nabila', 'manager@aquamonitor.example', 'manager');
  db.prepare(
    `UPDATE utilisateur SET nom_complet = ?, email = ? WHERE username = ?`
  ).run('Imad', 'operator@aquamonitor.example', 'operator');
  db.prepare(`UPDATE aquarium SET nom = 'Agadir Dolphin World' WHERE id = 'A01'`).run();
  db.prepare(`DELETE FROM aquarium WHERE id = 'A02'`).run();
  db.prepare(`DELETE FROM aquarium WHERE id = 'A03'`).run();
  db.prepare(`DELETE FROM mesure WHERE is_simulated = 1`).run();
  db.prepare(`DELETE FROM alerte WHERE is_simulated = 1`).run();
  db.prepare(`
    UPDATE aquarium
    SET statut_esp32 = 'offline', derniere_connexion = NULL
    WHERE NOT EXISTS (
      SELECT 1 FROM mesure
      WHERE mesure.aquarium_id = aquarium.id AND mesure.is_simulated = 0
    )
  `).run();

  const insertSalinityThreshold = db.prepare(`
    INSERT OR IGNORE INTO seuil (aquarium_id, parametre, valeur_min, valeur_max, updated_by, updated_at)
    VALUES (?, 'salinity', 45000, 60000, 'admin', ?)
  `);
  const aquariums = db.prepare(`SELECT id FROM aquarium ORDER BY id`).all() as Array<{ id: string }>;
  for (const aquarium of aquariums) {
    insertSalinityThreshold.run(aquarium.id, new Date().toISOString());
  }

  const aquariumCount = (db.prepare('SELECT COUNT(*) as cnt FROM aquarium').get() as { cnt: number }).cnt;
  if (aquariumCount === 0) {
    seedInitialData();
  }
}

function seedInitialData(): void {
  const now = new Date();
  const nowIso = now.toISOString();

  const insertAquarium = db.prepare(`
    INSERT INTO aquarium (id, nom, volume_litres, espece_principale, emplacement, esp32_mac, wifi_ssid, wifi_rssi, statut_esp32, derniere_connexion, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertThreshold = db.prepare(`
    INSERT INTO seuil (aquarium_id, parametre, valeur_min, valeur_max, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const insertUser = db.prepare(`
    INSERT INTO utilisateur (username, nom_complet, email, password_hash, role, actif, created_at)
    VALUES (?, ?, ?, ?, ?, 1, ?)
  `);

  const tx = db.transaction(() => {
    // 1. Seed Users
    insertUser.run('operator', 'Imad', 'operator@aquamonitor.example', hashPassword('operator123'), 'operator', nowIso);
    insertUser.run('manager', 'Nabila', 'manager@aquamonitor.example', hashPassword('manager123'), 'technical_manager', nowIso);
    insertUser.run('admin', 'Mustapha', 'admin@aquamonitor.example', hashPassword('admin123'), 'administrator', nowIso);

    // 2. Seed Aquariums
    insertAquarium.run('A01', 'Agadir Dolphin World', 450, 'Acropora & Ocellaris Clownfish', 'Marine Lab · Bay 01', '84:CC:A8:1F:20:01', 'AquaLab-IoT-5G', -52, 'offline', null, nowIso);

    // 3. Seed Thresholds
    // A01 Marine Reef
    insertThreshold.run('A01', 'temperature', 24.0, 27.0, 'admin', nowIso);
    insertThreshold.run('A01', 'ph', 7.8, 8.4, 'admin', nowIso);
    insertThreshold.run('A01', 'niveau', 75.0, 98.0, 'admin', nowIso);
    insertThreshold.run('A01', 'salinity', 45000, 60000, 'admin', nowIso);

  });

  tx();
}
