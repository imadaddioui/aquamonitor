import type { AlertItem } from '../types';

const PARAMETER_LABELS: Record<string, string> = {
  temperature: 'Temperature',
  ph: 'pH',
  niveau: 'Water level',
  salinity: 'Salinity',
  esp32: 'ESP32',
};

const ALERT_TYPE_LABELS: Record<string, string> = {
  LOW_THRESHOLD: 'Below minimum',
  HIGH_THRESHOLD: 'Above maximum',
  WARNING_NEAR_LIMIT: 'Near threshold',
  SENSOR_UNAVAILABLE: 'Sensor unavailable',
  CONNECTION_LOST: 'Connection lost',
  DATA_OUTDATED: 'Data outdated',
};

export function formatAlertType(alert: Pick<AlertItem, 'parametre' | 'type_alerte'>): string {
  const parameter = PARAMETER_LABELS[alert.parametre] || alert.parametre;
  const type = ALERT_TYPE_LABELS[alert.type_alerte] || alert.type_alerte.replaceAll('_', ' ').toLowerCase();
  return `${parameter} · ${type}`;
}
