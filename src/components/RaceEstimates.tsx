import { formatPace } from '../lib/conversions';
import { raceMethodLabel, raceLabel, t, type Language } from '../lib/i18n';
import type { AppAnalysis, PaceUnit } from '../types/lactate';
import { EditableDuration } from './EditableDuration';

interface RaceEstimatesProps {
  analysis: AppAnalysis;
  paceUnit: PaceUnit;
  language: Language;
  onTimeChange: (distanceMeters: number, seconds: number | undefined) => void;
}

export function RaceEstimates({
  analysis,
  paceUnit,
  language,
  onTimeChange,
}: RaceEstimatesProps) {
  const raceSource = analysis.raceEstimates[0]?.source;
  const hasBlendedEstimates = analysis.raceEstimates.some(
    (estimate) => estimate.source === 'blended',
  );
  return (
    <section className="section-card">
      <div className="section-heading">
        <div>
          <p className="eyebrow">{t(language, 'race')}</p>
          <h2>{t(language, 'raceEstimates')}</h2>
        </div>
      </div>
      <p className="text-sm leading-6 text-slate-600">
        {hasBlendedEstimates
          ? t(language, 'raceBlendNote')
          : raceSource === 'raceTime'
            ? t(language, 'raceRiegelNote')
            : t(language, 'raceEstimateNote')}
      </p>
      {analysis.raceEstimates.length === 0 ? (
        <p className="empty-state">{language === 'nl' ? 'Voer een wedstrijdtijd of een volledige lactaattest in.' : 'Enter a race result or a complete lactate test.'}</p>
      ) : (
        <>
          <div className="mt-4 space-y-3 md:hidden">
            {analysis.raceEstimates.map((estimate) => (
              <article key={raceLabel(estimate, language)} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-base font-semibold text-slate-950">{raceLabel(estimate, language)}</p>
                    <p className="mt-1 text-xs font-medium text-sky-800">{raceMethodLabel(estimate, language)}</p>
                    <p className="mt-1 text-sm text-slate-600">{formatPace(estimate.estimatedPaceSecondsPerKm, paceUnit)}</p>
                  </div>
                  <EditableDuration
                    seconds={estimate.estimatedTimeSeconds}
                    isCustom={estimate.timeOverridden}
                    label={`${raceLabel(estimate, language)} ${t(language, 'estimatedTime')}`}
                    language={language}
                    testId={`race-time-mobile-${estimate.distanceMeters}`}
                    onChange={(seconds) =>
                      onTimeChange(estimate.distanceMeters, seconds)
                    }
                  />
                </div>
              </article>
            ))}
          </div>

          <div className="mt-4 hidden overflow-x-auto rounded-xl border border-slate-200 md:block">
            <table className="data-table min-w-[480px] border-0">
              <thead>
                <tr>
                  <th>{t(language, 'distance')}</th>
                  <th>{t(language, 'estimatedTime')}</th>
                  <th>{t(language, 'estimatedPace')}</th>
                  <th>{t(language, 'method')}</th>
                </tr>
              </thead>
              <tbody>
                {analysis.raceEstimates.map((estimate) => (
                  <tr key={raceLabel(estimate, language)}>
                    <td className="font-semibold text-slate-950">{raceLabel(estimate, language)}</td>
                    <td>
                      <EditableDuration
                        seconds={estimate.estimatedTimeSeconds}
                        isCustom={estimate.timeOverridden}
                        label={`${raceLabel(estimate, language)} ${t(language, 'estimatedTime')}`}
                        language={language}
                        testId={`race-time-desktop-${estimate.distanceMeters}`}
                        onChange={(seconds) =>
                          onTimeChange(estimate.distanceMeters, seconds)
                        }
                      />
                    </td>
                    <td>{formatPace(estimate.estimatedPaceSecondsPerKm, paceUnit)}</td>
                    <td className="text-xs font-medium">{raceMethodLabel(estimate, language)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
