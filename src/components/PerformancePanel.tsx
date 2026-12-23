import { Gauge } from 'lucide-react';
import type { Language } from '../lib/i18n';
import type { AthleteInfo, PerformanceInputs, SpeedProfile } from '../types/lactate';

interface Props {
  athlete: AthleteInfo;
  onChange: (value: AthleteInfo) => void;
  language: Language;
  profile: SpeedProfile;
}

export function PerformancePanel({ athlete, onChange, language, profile }: Props) {
  const nl = language === 'nl';
  const field = (key: keyof PerformanceInputs, label: string, detail: string) => (
    <div>
      <label className="field-label">
        {label}
        <input className="text-field" type="number" step="any"
          min={key === 'reservePercent' ? 0 : 0.01} max={key === 'reservePercent' ? 100 : undefined}
          value={athlete[key] ?? ''} placeholder={key === 'reservePercent' ? '25' : nl ? 'Optioneel' : 'Optional'}
          onChange={event => onChange({ ...athlete, [key]: event.target.value === '' ? undefined : Number(event.target.value) })} />
      </label>
      <p className="mt-1.5 text-xs leading-5 text-slate-600">{detail}</p>
    </div>
  );

  return (
    <section className="section-card">
      <div className="section-heading">
        <div>
          <p className="eyebrow">{nl ? 'Optionele metingen' : 'Optional measurements'}</p>
          <h2>{nl ? 'Maximale snelheid en snelheidsreserve' : 'Maximum speed and speed reserve'}</h2>
        </div>
        <Gauge className="hidden text-sky-700 sm:block" aria-hidden="true" />
      </div>
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {field('aerobicSpeedKmh', nl ? 'Gemeten MAS (km/h)' : 'Measured MAS (km/h)',
          nl ? 'Maximale aerobe snelheid. Deze meting heeft voorrang op de ramptest.' : 'Maximal aerobic speed. This measurement takes priority over the ramp estimate.')}
        {field('rampPeakKmh', nl ? 'Pieksnelheid ramptest (km/h)' : 'Ramp peak (km/h)',
          nl ? 'Alleen van een aparte loopbandtest tot uitputting met elke minuut 1 km/h extra.' : 'Only from a separate treadmill test to exhaustion with a 1 km/h increase each minute.')}
        {field('sprintSpeedKmh', nl ? 'Topsnelheid sprint (km/h)' : 'Peak sprint speed (km/h)',
          nl ? 'Gemeten met radar of over een vliegend sprintsegment.' : 'Measured by radar or over a flying sprint segment.')}
        {field('reservePercent', nl ? 'Deel van de reserve (%)' : 'Share of reserve (%)',
          nl ? 'Voor 15 s lopen en 15 s herstel. Standaard de MAS plus 25% van de reserve.' : 'For 15 s on, 15 s off. Defaults to 25% of the reserve above MAS.')}
      </div>
      <SpeedResults profile={profile} language={language} />
    </section>
  );
}

export function SpeedResults({ profile, language }: Pick<Props, 'profile' | 'language'>) {
  const nl = language === 'nl';
  if (!profile.aerobicSpeedKmh && !profile.sprintSpeedKmh) return null;
  return (
    <div className="mt-4 rounded-xl border border-sky-100 bg-sky-50 px-4 py-3 text-sm text-sky-950" aria-live="polite">
      <div className="flex flex-wrap gap-x-6 gap-y-2 tabular-nums">
        {profile.aerobicSpeedKmh && <span>MAS · {profile.aerobicSource === 'ramp' ? (nl ? 'ramptest' : 'ramp') : (nl ? 'gemeten' : 'measured')} <b>{profile.aerobicSpeedKmh} km/h</b></span>}
        {profile.sprintSpeedKmh && <span>{nl ? 'Sprintpiek' : 'Sprint peak'} <b>{profile.sprintSpeedKmh} km/h</b></span>}
        {profile.reserveKmh !== undefined && <span>{nl ? 'Anaerobe reserve' : 'Anaerobic reserve'} <b>{profile.reserveKmh} km/h</b></span>}
        {profile.intervalSpeedKmh !== undefined && (
          <span>15 s / 15 s · {profile.reservePercent}% <b>{profile.intervalSpeedKmh} km/h · {profile.intervalDistanceMeters} m</b></span>
        )}
      </div>
      {profile.conflict && <p className="mt-2 text-amber-900">{nl ? 'De sprintsnelheid moet hoger zijn dan de MAS.' : 'Sprint speed must exceed MAS.'}</p>}
      {profile.reserveKmh !== undefined && !profile.intervalSpeedKmh && <p>{nl ? 'Kies een percentage van 0 tot 100.' : 'Choose a percentage from 0 to 100.'}</p>}
    </div>
  );
}
