export type UserRole = 'operator' | 'technical_manager' | 'administrator';

export interface User {
  id: number;
  username: string;
  nom_complet: string;
  email: string;
  role: UserRole;
  actif?: number;
  last_login?: string | null;
}

export interface Aquarium {
  id: string;
  nom: string;
  volume_litres: number;
  espece_principale: string;
  emplacement: string;
  esp32_mac: string;
  wifi_ssid: string;
  wifi_rssi: number;
  statut_esp32: 'online' | 'offline' | 'warning';
  derniere_connexion: string | null;
  last_measurement_at?: string | null;
  latest_temperature?: number | null;
  latest_ph?: number | null;
  latest_niveau?: number | null;
  latest_salinity?: number | null;
  latest_timestamp?: string | null;
  latest_is_simulated?: number;
}

export interface Measurement {
  id: number;
  aquarium_id: string;
  aquarium_nom?: string;
  temperature: number | null;
  ph: number | null;
  niveau: number | null;
  salinity: number | null;
  is_simulated: number;
  timestamp: string;
  created_at?: string;
}

export interface Threshold {
  id: number;
  aquarium_id: string;
  parametre: 'temperature' | 'ph' | 'niveau' | 'salinity';
  valeur_min: number;
  valeur_max: number;
  updated_by: string | null;
  updated_at: string;
}

export interface AlertItem {
  id: number;
  aquarium_id: string;
  aquarium_nom?: string;
  parametre: string;
  type_alerte: string;
  severite: 'warning' | 'critical' | 'offline';
  valeur_mesuree: number | null;
  seuil_concerne: string | null;
  message: string;
  statut: 'active' | 'acknowledged' | 'resolved';
  acquittee_par: number | null;
  acquittee_nom: string | null;
  acquittee_at: string | null;
  is_simulated: number;
  created_at: string;
  updated_at: string;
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

export type TimeRange = '1h' | '24h' | '7d' | '30d';

export type PageKey = 'dashboard' | 'history' | 'alerts' | 'thresholds' | 'status';
