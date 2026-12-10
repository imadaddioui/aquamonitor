import type { AlertItem, Aquarium, Measurement, SystemRuntimeState, Threshold, TimeRange, User } from '../types';

const TOKEN_STORAGE_KEY = 'aquamonitor_token';

export function getStoredToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errData = (await res.json()) as { error?: string };
      if (errData?.error) message = errData.error;
    } catch {
      // Ignore parse errors
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export async function login(username: string, password: string): Promise<{ user: User; token: string }> {
  const data = await apiFetch<{ user: User; token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  setStoredToken(data.token);
  return data;
}

export async function logout(): Promise<void> {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } finally {
    setStoredToken(null);
  }
}

export async function fetchMe(): Promise<User | null> {
  try {
    const data = await apiFetch<{ user: User }>('/api/auth/me');
    return data.user;
  } catch {
    return null;
  }
}

export interface DashboardResponse {
  aquariums: Aquarium[];
  selectedAquarium: Aquarium;
  latestMeasurement: Measurement | null;
  thresholds: Threshold[];
  activeAlertsCount: number;
  series: Measurement[];
  recentAlerts: AlertItem[];
  runtime: SystemRuntimeState;
}

export function fetchDashboard(aquariumId: string, range: TimeRange): Promise<DashboardResponse> {
  return apiFetch<DashboardResponse>(
    `/api/dashboard?aquariumId=${encodeURIComponent(aquariumId)}&range=${encodeURIComponent(range)}`
  );
}

export function fetchAquariums(): Promise<{ aquariums: Aquarium[] }> {
  return apiFetch<{ aquariums: Aquarium[] }>('/api/aquariums');
}

export interface HistoryResponse {
  rows: Measurement[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export function fetchHistory(params: {
  aquariumId: string;
  sensor: string;
  from: string;
  to: string;
  search: string;
  page: number;
  limit?: number;
}): Promise<HistoryResponse> {
  const qs = new URLSearchParams({
    aquariumId: params.aquariumId,
    sensor: params.sensor,
    from: params.from,
    to: params.to,
    search: params.search,
    page: String(params.page),
    limit: String(params.limit || 15),
  });
  return apiFetch<HistoryResponse>(`/api/history?${qs.toString()}`);
}

export function buildHistoryExportUrl(params: {
  aquariumId: string;
  sensor: string;
  from: string;
  to: string;
}): string {
  const qs = new URLSearchParams({
    aquariumId: params.aquariumId,
    sensor: params.sensor,
    from: params.from,
    to: params.to,
  });
  const token = getStoredToken();
  if (token) qs.set('token', token);
  return `/api/history/export?${qs.toString()}`;
}

export interface AlertsResponse {
  alerts: AlertItem[];
  counts: {
    active_count: number | null;
    acknowledged_count: number | null;
    resolved_count: number | null;
    critical_count: number | null;
  };
}

export function fetchAlerts(params: { status: string; severity: string; aquariumId: string }): Promise<AlertsResponse> {
  const qs = new URLSearchParams(params);
  return apiFetch<AlertsResponse>(`/api/alerts?${qs.toString()}`);
}

export function acknowledgeAlert(alertId: number): Promise<{ alert: AlertItem }> {
  return apiFetch<{ alert: AlertItem }>(`/api/alerts/${alertId}/acknowledge`, {
    method: 'POST',
  });
}

export function fetchThresholds(aquariumId: string): Promise<{
  aquariumId: string;
  aquariums: Array<{ id: string; nom: string }>;
  thresholds: Threshold[];
}> {
  return apiFetch(`/api/thresholds?aquariumId=${encodeURIComponent(aquariumId)}`);
}

export function saveThresholds(
  aquariumId: string,
  thresholds: Array<{ parametre: string; valeur_min: number; valeur_max: number }>
): Promise<{ thresholds: Threshold[] }> {
  return apiFetch(`/api/thresholds/${encodeURIComponent(aquariumId)}`, {
    method: 'PUT',
    body: JSON.stringify({ thresholds }),
  });
}

export interface SystemStatusResponse {
  runtime: SystemRuntimeState;
  aquariums: Aquarium[];
  dbStats: { mesuresCount: number; alertesCount: number; usersCount: number };
  users: User[];
  serverTime: string;
}

export function fetchSystemStatus(): Promise<SystemStatusResponse> {
  return apiFetch<SystemStatusResponse>('/api/system/status');
}

export function updateSimulationControls(opts: {
  simulationMode?: boolean;
  a01PhProbeAttached?: boolean;
  a01Esp32ForcedOffline?: boolean;
}): Promise<{ runtime: SystemRuntimeState }> {
  return apiFetch('/api/simulation/controls', {
    method: 'POST',
    body: JSON.stringify(opts),
  });
}

export function injectAnomaly(
  aquariumId: string,
  kind: 'high_temp' | 'low_ph' | 'low_level' | 'restore'
): Promise<{ measurement: Measurement }> {
  return apiFetch('/api/simulation/anomaly', {
    method: 'POST',
    body: JSON.stringify({ aquariumId, kind }),
  });
}

export function ingestManualMqtt(payload: Record<string, unknown>): Promise<{ measurement: Measurement }> {
  return apiFetch('/api/mqtt/ingest', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
