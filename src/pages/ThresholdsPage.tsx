import { Save, ShieldAlert } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { fetchThresholds, saveThresholds } from '../services/api';
import type { Aquarium, Threshold, User } from '../types';

interface ThresholdsPageProps {
  aquariums: Aquarium[];
  selectedAquariumId: string;
  onSelectAquarium: (id: string) => void;
  user: User;
  onSaved: () => void;
}

const PARAM_META: Record<
  string,
  { label: string; unit: string; step: string; description: string }
> = {
  temperature: {
    label: 'Water Temperature',
    unit: '°C',
    step: '0.1',
    description: 'DS18B20 waterproof thermal probe operating envelope',
  },
  ph: {
    label: 'pH Level',
    unit: 'pH',
    step: '0.05',
    description: 'Acidity / alkalinity safe range for aquatic species',
  },
  niveau: {
    label: 'Water Level',
    unit: '%',
    step: '1',
    description: 'Ultrasonic level sensor bounds against evaporation or overflow',
  },
  salinity: {
    label: 'Water Salinity',
    unit: 'µS/cm',
    step: '100',
    description: 'Electrical conductivity of the aquarium water',
  },
};

export function ThresholdsPage({
  aquariums,
  selectedAquariumId,
  onSelectAquarium,
  user,
  onSaved,
}: ThresholdsPageProps) {
  const [thresholds, setThresholds] = useState<Threshold[]>([]);
  const [draft, setDraft] = useState<Record<string, { min: string; max: string }>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const canEdit = user.role === 'technical_manager' || user.role === 'administrator';

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setSuccess(null);

    fetchThresholds(selectedAquariumId)
      .then((res) => {
        if (!active) return;
        setThresholds(res.thresholds);
        const nextDraft: Record<string, { min: string; max: string }> = {};
        for (const t of res.thresholds) {
          nextDraft[t.parametre] = {
            min: String(t.valeur_min),
            max: String(t.valeur_max),
          };
        }
        setDraft(nextDraft);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load thresholds.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedAquariumId]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setError(null);
    setSuccess(null);

    const payload: Array<{ parametre: string; valeur_min: number; valeur_max: number }> = [];
    for (const t of thresholds) {
      const entry = draft[t.parametre];
      const minNum = Number(entry?.min);
      const maxNum = Number(entry?.max);
      if (!Number.isFinite(minNum) || !Number.isFinite(maxNum)) {
        setError(`Enter valid numeric limits for ${PARAM_META[t.parametre]?.label || t.parametre}.`);
        return;
      }
      if (minNum >= maxNum) {
        setError(`Minimum must be strictly less than maximum for ${PARAM_META[t.parametre]?.label || t.parametre}.`);
        return;
      }
      payload.push({ parametre: t.parametre, valeur_min: minNum, valeur_max: maxNum });
    }

    setSaving(true);
    try {
      const res = await saveThresholds(selectedAquariumId, payload);
      setThresholds(res.thresholds);
      setSuccess(`Thresholds saved for ${selectedAquariumId} and re-evaluated against latest telemetry.`);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save thresholds.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            Parameter Threshold Configuration
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Alerts trigger automatically whenever incoming ESP32 readings breach these bounds.
          </p>
        </div>

        <select
          aria-label="Select aquarium for threshold configuration"
          value={selectedAquariumId}
          onChange={(e) => onSelectAquarium(e.target.value)}
          className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-800"
        >
          {aquariums.map((a) => (
            <option key={a.id} value={a.id}>
              {a.id} ― {a.nom}
            </option>
          ))}
        </select>
      </div>

      {!canEdit && (
        <div className="bg-slate-100 border border-slate-200 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs text-slate-700">
          <ShieldAlert className="w-4 h-4 text-slate-500 shrink-0" />
          <span>
            Signed in as <strong>Operator</strong>. Threshold editing is restricted to Technical Managers and Administrators.
          </span>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700" role="alert">
          {error}
        </div>
      )}

      {success && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          {success}
        </div>
      )}

      <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-16 bg-slate-100 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {thresholds.map((t) => {
              const meta = PARAM_META[t.parametre] || {
                label: t.parametre,
                unit: '',
                step: '0.1',
                description: '',
              };
              const vals = draft[t.parametre] || { min: '', max: '' };

              return (
                <div
                  key={t.id}
                  className="p-5 grid grid-cols-1 md:grid-cols-12 gap-4 items-center"
                >
                  <div className="md:col-span-5">
                    <p className="text-sm font-semibold text-slate-900">
                      {meta.label} {meta.unit ? `(${meta.unit})` : ''}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">{meta.description}</p>
                    <p className="text-xs text-slate-400 mt-1 tabular-nums">
                      Updated {new Date(t.updated_at).toLocaleString()}
                      {t.updated_by ? ` · by ${t.updated_by}` : ''}
                    </p>
                  </div>

                  <div className="md:col-span-7 grid grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor={`min-${t.parametre}`}
                        className="block text-xs font-medium text-slate-600 mb-1"
                      >
                        Minimum ({meta.unit})
                      </label>
                      <input
                        id={`min-${t.parametre}`}
                        type="number"
                        step={meta.step}
                        disabled={!canEdit}
                        value={vals.min}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            [t.parametre]: { ...prev[t.parametre], min: e.target.value },
                          }))
                        }
                        className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white disabled:bg-slate-50 font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`max-${t.parametre}`}
                        className="block text-xs font-medium text-slate-600 mb-1"
                      >
                        Maximum ({meta.unit})
                      </label>
                      <input
                        id={`max-${t.parametre}`}
                        type="number"
                        step={meta.step}
                        disabled={!canEdit}
                        value={vals.max}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            [t.parametre]: { ...prev[t.parametre], max: e.target.value },
                          }))
                        }
                        className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white disabled:bg-slate-50 font-mono tabular-nums text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="px-5 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3">
          <button
            type="submit"
            disabled={!canEdit || saving || loading}
            className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save Thresholds'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
