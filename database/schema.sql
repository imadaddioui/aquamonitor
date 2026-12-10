-- AquaMonitor — MySQL 8.0 Database Schema & Seed Script
-- Normalized relational model: aquarium, mesure, seuil, alerte, utilisateur

CREATE DATABASE IF NOT EXISTS aquamonitor_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE aquamonitor_db;

-- ---------------------------------------------------------------------------
-- 1. Table: aquarium
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS aquarium (
  id VARCHAR(16) NOT NULL,
  nom VARCHAR(120) NOT NULL,
  volume_litres INT NOT NULL DEFAULT 300,
  espece_principale VARCHAR(160) NOT NULL,
  emplacement VARCHAR(160) NOT NULL,
  esp32_mac VARCHAR(32) NOT NULL,
  wifi_ssid VARCHAR(64) NOT NULL DEFAULT 'AquaLab-IoT',
  wifi_rssi INT NOT NULL DEFAULT -55,
  statut_esp32 ENUM('online', 'offline', 'warning') NOT NULL DEFAULT 'offline',
  derniere_connexion DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_aquarium_mac (esp32_mac),
  KEY idx_aquarium_statut (statut_esp32)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
-- 2. Table: utilisateur
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS utilisateur (
  id INT NOT NULL AUTO_INCREMENT,
  username VARCHAR(64) NOT NULL,
  nom_complet VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('operator', 'technical_manager', 'administrator') NOT NULL DEFAULT 'operator',
  actif TINYINT(1) NOT NULL DEFAULT 1,
  last_login DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_utilisateur_username (username),
  UNIQUE KEY uq_utilisateur_email (email),
  KEY idx_utilisateur_role (role)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
-- 3. Table: mesure
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS mesure (
  id BIGINT NOT NULL AUTO_INCREMENT,
  aquarium_id VARCHAR(16) NOT NULL,
  temperature DECIMAL(5,2) NULL COMMENT 'Water temperature in Celsius',
  ph DECIMAL(4,2) NULL COMMENT 'Acidity / alkalinity level (0-14)',
  niveau DECIMAL(5,2) NULL COMMENT 'Water level percentage (0-100)',
  salinity DECIMAL(8,2) NULL COMMENT 'Water electrical conductivity in µS/cm',
  is_simulated TINYINT(1) NOT NULL DEFAULT 0,
  measured_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_mesure_aquarium FOREIGN KEY (aquarium_id)
    REFERENCES aquarium (id) ON DELETE CASCADE ON UPDATE CASCADE,
  KEY idx_mesure_aquarium_time (aquarium_id, measured_at DESC),
  KEY idx_mesure_time (measured_at DESC)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
-- 4. Table: seuil
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS seuil (
  id INT NOT NULL AUTO_INCREMENT,
  aquarium_id VARCHAR(16) NOT NULL,
  parametre ENUM('temperature', 'ph', 'niveau', 'salinity') NOT NULL,
  valeur_min DECIMAL(6,2) NOT NULL,
  valeur_max DECIMAL(6,2) NOT NULL,
  updated_by VARCHAR(64) NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_seuil_aquarium_param (aquarium_id, parametre),
  CONSTRAINT fk_seuil_aquarium FOREIGN KEY (aquarium_id)
    REFERENCES aquarium (id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
-- 5. Table: alerte
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS alerte (
  id BIGINT NOT NULL AUTO_INCREMENT,
  aquarium_id VARCHAR(16) NOT NULL,
  parametre VARCHAR(32) NOT NULL,
  type_alerte VARCHAR(48) NOT NULL,
  severite ENUM('warning', 'critical', 'offline') NOT NULL,
  valeur_mesuree DECIMAL(6,2) NULL,
  seuil_concerne VARCHAR(64) NULL,
  message TEXT NOT NULL,
  statut ENUM('active', 'acknowledged', 'resolved') NOT NULL DEFAULT 'active',
  acquittee_par INT NULL,
  acquittee_at DATETIME NULL,
  is_simulated TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_alerte_aquarium FOREIGN KEY (aquarium_id)
    REFERENCES aquarium (id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_alerte_utilisateur FOREIGN KEY (acquittee_par)
    REFERENCES utilisateur (id) ON DELETE SET NULL ON UPDATE CASCADE,
  KEY idx_alerte_statut_created (statut, created_at DESC),
  KEY idx_alerte_dedup (aquarium_id, parametre, type_alerte, statut)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------------
-- Initial Seed Data
-- ---------------------------------------------------------------------------
INSERT IGNORE INTO aquarium (id, nom, volume_litres, espece_principale, emplacement, esp32_mac, wifi_ssid, wifi_rssi, statut_esp32, derniere_connexion)
VALUES
  ('A01', 'Coral Reef Tank A01', 450, 'Acropora & Ocellaris Clownfish', 'Marine Lab · Bay 01', '84:CC:A8:1F:20:01', 'AquaLab-IoT-5G', -52, 'online', NOW()),
  ('A02', 'Amazonian Planted A02', 280, 'Symphysodon Discus & Cardinal Tetra', 'Freshwater Wing · Bay 02', '84:CC:A8:1F:20:02', 'AquaLab-IoT-5G', -61, 'online', NOW()),
  ('A03', 'Breeding & Quarantine A03', 160, 'Juvenile Seahorse Habitat', 'Isolation Suite · Bay 03', '84:CC:A8:1F:20:03', 'AquaLab-IoT-5G', -68, 'online', NOW());

INSERT IGNORE INTO seuil (aquarium_id, parametre, valeur_min, valeur_max, updated_by)
VALUES
  ('A01', 'temperature', 24.00, 27.00, 'admin'),
  ('A01', 'ph', 7.80, 8.40, 'admin'),
  ('A01', 'niveau', 75.00, 98.00, 'admin'),
  ('A01', 'salinity', 45000.00, 60000.00, 'admin'),
  ('A02', 'temperature', 26.00, 29.50, 'admin'),
  ('A02', 'ph', 6.20, 7.20, 'admin'),
  ('A02', 'niveau', 75.00, 98.00, 'admin'),
  ('A02', 'salinity', 500.00, 1500.00, 'admin'),
  ('A03', 'temperature', 24.50, 26.50, 'admin'),
  ('A03', 'ph', 7.90, 8.30, 'admin'),
  ('A03', 'niveau', 80.00, 98.00, 'admin'),
  ('A03', 'salinity', 45000.00, 60000.00, 'admin');

-- Sample telemetry readings
INSERT INTO mesure (aquarium_id, temperature, ph, niveau, salinity, is_simulated, measured_at)
VALUES
  ('A01', 25.30, 8.10, 86.00, 53000, 1, DATE_SUB(NOW(), INTERVAL 15 MINUTE)),
  ('A01', 25.40, 8.12, 85.50, 53100, 1, DATE_SUB(NOW(), INTERVAL 5 MINUTE)),
  ('A02', 27.60, 6.75, 91.00, 1200, 1, DATE_SUB(NOW(), INTERVAL 5 MINUTE)),
  ('A03', 25.50, 8.08, 87.00, 53000, 1, DATE_SUB(NOW(), INTERVAL 5 MINUTE));
