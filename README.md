# AquaMonitor — Intelligent Aquarium Monitoring System

> **Projet de groupe / Group project** — built by a team of 6 students at FSA Agadir (see [Team / Équipe](#team--équipe) below). This repository is published as a portfolio project; it is not the work of a single author.

AquaMonitor is a full-stack IoT aquarium telemetry and water-quality management system built for continuous ESP32 monitoring over MQTT, threshold alerting, historical analytics, and role-based access control.

## Features

- **Main Dashboard**: Real-time KPI summary (Total Aquariums, Water Temperature °C, pH Level, Water Level %, Salinity µS/cm, Active Alerts, ESP32 status, MQTT status, Last Data Update) with interactive Chart.js evolution graphs (`Last hour`, `24 hours`, `7 days`, `30 days`).
- **Live Monitoring**: Automatic updates via Server-Sent Events (`/api/stream`), outdated/stale telemetry detection, incoming MQTT payload stream inspector, and interactive fault/anomaly simulation controls.
- **History & CSV Export**: Multi-criteria filtering by aquarium, sensor type, date range, and search with pagination and one-click CSV download.
- **Alerts Management**: Severity indicators (`Normal`, `Warning`, `Critical`, `Offline`), deduplication for ongoing anomalies, automatic resolution when readings return within bounds, and RBAC-protected acknowledgement.
- **Threshold Configuration**: Persistent per-aquarium min/max thresholds for Temperature, pH, Water Level, and Salinity.
- **System Status**: Health diagnostics for ESP32 controllers, Wi-Fi links, Mosquitto MQTT Broker, Backend API, Database persistence, and individual probes.
- **Authentication & RBAC**:
  - `operator` / `operator123` — Read-only telemetry, history, CSV export, and alerts.
  - `manager` / `manager123` — Configure thresholds, acknowledge alerts, and manage simulation.
  - `admin` / `admin123` — Full system access.

## MQTT Topic & Payload Specification

- **Telemetry Topic**: `aquarium/A01/mesures`
- **Status Topic**: `aquarium/A01/statut`

```json
{
  "aquarium_id": "A01",
  "temperature": 25.3,
  "ph": 7.1,
  "niveau": 82,
  "salinity": 53000,
  "timestamp": "2026-10-13T10:00:00Z"
}
```

Salinity is electrical conductivity, measured in µS/cm.

## Running Locally — Node.js stack (React + Express + SQLite)

```bash
npm install --legacy-peer-deps
MQTT_BROKER_URL=mqtt://localhost:1883 npm run dev
```

The live full-stack application runs on `http://localhost:3000` with SQLite persistence (`data/aquamonitor.db`, created automatically on first run), Server-Sent Events (`/api/stream`), optional MQTT broker connection (`MQTT_BROKER_URL`), and automatic Demo Simulation Mode when no physical ESP32/broker is attached.

Notes:

- The code's default MQTT host is the Docker hostname `mosquitto`; when running outside Docker, set `MQTT_BROKER_URL=mqtt://localhost:1883` (a local Mosquitto broker on port 1883).
- `npm install` needs `--legacy-peer-deps` (React 19 / peer-dependency conflicts).
- Only one aquarium exists after startup: **A01 — "Agadir Dolphin World"**.

## Running the Flask + MySQL + Mosquitto Docker stack

The complete Python Flask, MySQL 8.0, and Eclipse Mosquitto architecture is provided in `backend/`, `database/schema.sql`, `frontend/`, `mosquitto/`, and `docker-compose.yml`:

```bash
docker compose up --build
```

- **Flask Backend**: `http://localhost:5000`
- **MySQL 8.0**: `localhost:3306` (auto-initialized from `database/schema.sql`)
- **Mosquitto MQTT Broker**: `localhost:1883`

> ⚠️ The Docker stack currently does **not** build as-is: `docker-compose.yml` references `backend/Dockerfile`, which does not exist in this repository yet (see [Notes](#notes)). The Node.js stack above is the working one.

## Demo accounts

| Username   | Password      | Role     | Access                                                        |
| ---------- | ------------- | -------- | ------------------------------------------------------------- |
| `operator` | `operator123` | Operator | Read-only telemetry, history, CSV export, alerts              |
| `manager`  | `manager123`  | Manager  | Configure thresholds, acknowledge alerts, manage simulation   |
| `admin`    | `admin123`    | Admin    | Full system access                                            |

These are **demo-only credentials** for a local student project. Change them before any real deployment.

## Team / Équipe

**Projet de groupe — Group project**, Faculté des Sciences Agadir (FSA), Université Ibn Zohr.

**Authors / Réalisé par :**

- Imad Addioui
- Mahmoud Charabara
- Ghizlane Amzil
- Mustapha Chouiar
- Nabila El Azrak
- Oualid Dersaoui

**Supervisors / Encadrants :**

- Amine Rghioui
- Abdelillah Et-Taleby

Presented on **9 December 2026**.

## Notes

- **No ESP32 firmware in this repository.** The ESP32 sensor code (`.ino` sketch publishing to `aquarium/A01/mesures`) was not part of the project archive; the system was tested with a real Mosquitto broker and the built-in simulation mode.
- **Missing `backend/Dockerfile`.** `docker-compose.yml` builds the Flask backend from `backend/Dockerfile`, but that file does not exist, so `docker compose up --build` fails for the backend service until it is added.
- **Two parallel stacks.** The repository contains two implementations side by side: the Node.js/Express + SQLite stack (`server.ts`, `server/`, `src/`) and the Python Flask + MySQL stack (`backend/`, `frontend/`, `database/`). They are alternatives, not layers of one stack.
- **Mosquitto is configured with `allow_anonymous true`** (`mosquitto/config/mosquitto.conf`) — fine for a local demo, not for production.
- **Verified live on 8 December 2026** with a real Mosquitto broker on `localhost:1883`: MQTT ingest, threshold alerts, and simulation fallback all worked.
