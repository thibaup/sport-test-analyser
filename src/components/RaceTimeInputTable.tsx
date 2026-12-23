import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { formatDuration, parseTimeToSeconds } from '../lib/conversions';
import { t, type Language } from '../lib/i18n';
import type { RaceTime } from '../types/lactate';

interface RaceTimeInputTableProps {
  raceTimes: RaceTime[];
  onChange: (raceTimes: RaceTime[]) => void;
  language: Language;
  weeklyKm?: number;
  onWeeklyKmChange: (value?: number) => void;
}

export function RaceTimeInputTable({ raceTimes, onChange, language, weeklyKm, onWeeklyKmChange }: RaceTimeInputTableProps) {
  const nl = language === 'nl';
  const distances = [
    [5000, '5 km'], [10000, '10 km'], [21097.5, nl ? 'Halve marathon' : 'Half marathon'], [42195, 'Marathon'],
  ] as const;
  const addRaceTime = (distanceMeters?: number) => {
    onChange([...raceTimes, {
      id: `race-${Date.now()}`,
      distanceMeters: distanceMeters ?? raceTimes.at(-1)?.distanceMeters ?? 5000,
    }]);
  };
  const updateRaceTime = (id: string, patch: Partial<RaceTime>) => {
    onChange(raceTimes.map(race => race.id === id ? { ...race, ...patch } : race));
  };

  return (
    <section className="section-card">
      <div className="section-heading">
        <div>
          <p className="eyebrow">{t(language, 'raceTimesEyebrow')}</p>
          <h2>{t(language, 'raceTimesTitle')}</h2>
        </div>
        <button className="primary-button" onClick={() => addRaceTime()}>
          <Plus size={16} aria-hidden="true" />{t(language, 'addRaceTime')}
        </button>
      </div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="zone-label mb-2">{nl ? 'Afstand toevoegen' : 'Add a distance'}</p>
          <div className="flex flex-wrap gap-2">
            {distances.map(([distance, label]) => (
              <button key={distance} className="secondary-button" onClick={() => addRaceTime(distance)}>
                <Plus size={14} aria-hidden="true" />{label}
              </button>
            ))}
          </div>
        </div>
        <label className="field-label w-full sm:w-72">
          {nl ? 'Gemiddeld per week (km)' : 'Typical weekly distance (km)'}
          <input type="number" step="any" min="0" className="text-field" placeholder={t(language, 'optional')}
            value={weeklyKm ?? ''} onChange={(event) => onWeeklyKmChange(
              event.target.value === '' ? undefined : Number(event.target.value))} />
        </label>
      </div>
      <p className="mb-4 text-sm leading-5 text-slate-600">
        {nl ? 'Gebruik recente wedstrijden op een gemiddeld parcours. Voor de marathon tellen 5 km, 10 km, 5 of 10 mijl en de halve marathon. Met je weekvolume gebruiken we één of twee wedstrijden.'
          : 'Use recent races on an average course. The marathon estimate accepts 5 km, 10 km, 5 or 10 miles and half marathons. Weekly distance enables the one- or two-race model.'}
      </p>
      {raceTimes.length === 0 && <p className="empty-state">{t(language, 'emptyRaceTimes')}</p>}
      <div className="space-y-3">
        {raceTimes.map(race => (
          <div key={race.id} className="grid grid-cols-2 items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 md:grid-cols-[1fr_1fr_2fr_auto]">
            <div className="min-w-0">
              <label className="field-label">
                {t(language, 'raceDistanceMeters')}
                <input className="table-input" type="number" min="1" step="any"
                  value={race.distanceMeters ?? ''}
                  onChange={event => updateRaceTime(race.id, {
                    distanceMeters: event.target.value === '' ? undefined : Number(event.target.value),
                  })} />
              </label>
              {(race.distanceMeters === 21097 || race.distanceMeters === 21098) && (
                <button className="mt-1 text-left text-xs font-semibold text-sky-700 underline"
                  onClick={() => updateRaceTime(race.id, { distanceMeters: 21097.5 })}>
                  {nl ? 'Gebruik halve marathon (21.097,5 m)' : 'Use half marathon (21,097.5 m)'}
                </button>
              )}
            </div>
            <label className="field-label">
              {t(language, 'raceTime')}
              <RaceTimeField seconds={race.timeSeconds} onCommit={timeSeconds => updateRaceTime(race.id, { timeSeconds })} />
            </label>
            <label className="field-label">
              {t(language, 'noteCol')}
              <input className="table-input" value={race.note ?? ''} placeholder={t(language, 'optional')}
                onChange={event => updateRaceTime(race.id, { note: event.target.value })} />
            </label>
            <button className="icon-button mt-5 justify-self-end text-rose-600 hover:bg-rose-50"
              onClick={() => onChange(raceTimes.filter(other => other.id !== race.id))}
              aria-label={t(language, 'clear')}>
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

function RaceTimeField({ seconds, onCommit }: { seconds?: number; onCommit: (seconds?: number) => void }) {
  const [draft, setDraft] = useState<string>();
  const shown = seconds ? formatDuration(seconds) : '';
  return <input className="table-input" placeholder="MM:SS" value={draft ?? shown}
    onChange={event => setDraft(event.target.value)}
    onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
    onBlur={() => {
      if (draft !== undefined && draft !== shown) onCommit(parseTimeToSeconds(draft));
      setDraft(undefined);
    }} />;
}
