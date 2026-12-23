import { Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import {
  formatDuration,
  parseTimeToSeconds,
} from "../lib/conversions";
import { t, type Language } from "../lib/i18n";

interface EditableDurationProps {
  seconds: number;
  displayValue?: string;
  isCustom?: boolean;
  label: string;
  language: Language;
  testId: string;
  allowZero?: boolean;
  minSeconds?: number;
  maxSeconds?: number;
  onChange: (seconds: number | undefined) => void;
}

export function EditableDuration({
  seconds,
  displayValue,
  isCustom = false,
  label,
  language,
  testId,
  allowZero = false,
  minSeconds,
  maxSeconds,
  onChange,
}: EditableDurationProps) {
  const shown = displayValue ?? formatDuration(seconds);
  const [draft, setDraft] = useState(shown);

  useEffect(() => {
    setDraft(shown);
  }, [shown]);

  const commit = () => {
    if (draft === shown) return;
    const parsed = parseTimeToSeconds(draft);
    if (parsed !== undefined && (allowZero ? parsed >= 0 : parsed > 0)
      && (minSeconds === undefined || parsed >= minSeconds)
      && (maxSeconds === undefined || parsed <= maxSeconds)) {
      onChange(parsed);
      setDraft(shown);
      return;
    }
    setDraft(shown);
  };

  return (
    <span className="inline-flex items-center gap-1.5">
      <input
        type="text"
        className={`editable-time-input ${isCustom ? "editable-time-input-custom" : ""}`}
        value={draft}
        aria-label={label}
        data-testid={testId}
        spellCheck={false}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") {
            setDraft(shown);
            event.currentTarget.blur();
          }
        }}
      />
      {isCustom && (
        <button
          type="button"
          className="editable-time-reset"
          aria-label={`${t(language, "resetCalculatedValue")}: ${label}`}
          title={t(language, "resetCalculatedValue")}
          onClick={() => onChange(undefined)}
        >
          <Undo2 size={13} aria-hidden="true" />
        </button>
      )}
    </span>
  );
}
