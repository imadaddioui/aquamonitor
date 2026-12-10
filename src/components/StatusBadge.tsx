import { AlertTriangle, CheckCircle2, WifiOff, XCircle } from 'lucide-react';

export type SemanticStatus = 'normal' | 'warning' | 'critical' | 'offline';

interface StatusIndicatorProps {
  status: SemanticStatus;
  label?: string;
}

const STYLES: Record<SemanticStatus, { wrapper: string; defaultLabel: string }> = {
  normal: {
    wrapper: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    defaultLabel: 'Normal',
  },
  warning: {
    wrapper: 'text-amber-700 bg-amber-50 border-amber-200',
    defaultLabel: 'Warning',
  },
  critical: {
    wrapper: 'text-red-700 bg-red-50 border-red-200',
    defaultLabel: 'Critical',
  },
  offline: {
    wrapper: 'text-slate-600 bg-slate-100 border-slate-200',
    defaultLabel: 'Offline',
  },
};

export function StatusIndicator({ status, label }: StatusIndicatorProps) {
  const cfg = STYLES[status];
  const text = label || cfg.defaultLabel;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium border whitespace-nowrap shrink-0 ${cfg.wrapper}`}
    >
      {status === 'normal' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
      {status === 'warning' && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
      {status === 'critical' && <XCircle className="w-3.5 h-3.5 shrink-0" />}
      {status === 'offline' && <WifiOff className="w-3.5 h-3.5 shrink-0" />}
      <span>{text}</span>
    </span>
  );
}

export function evaluateSensorStatus(
  value: number | null | undefined,
  min?: number,
  max?: number,
  isOffline?: boolean
): SemanticStatus {
  if (isOffline || value === null || value === undefined) return 'offline';
  if (min === undefined || max === undefined) return 'normal';
  if (value < min || value > max) return 'critical';
  const warnBuffer = Math.max(0.1, max - min) * 0.08;
  if (value <= min + warnBuffer || value >= max - warnBuffer) return 'warning';
  return 'normal';
}

export function formatRoleLabel(role: string): string {
  if (role === 'administrator') return 'Administrator';
  if (role === 'technical_manager') return 'Technical Manager';
  return 'Operator';
}
