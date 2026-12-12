/**
 * Step timers (Phase 1, Paprika parity): find the durations written in a
 * step ("10 min", "1 h 30", "pendant 5 minutes", "30 seg", "3-4 minutes")
 * so the recipe page and cook mode can turn them into tappable timer chips.
 *
 * Pure and language-agnostic across the app's four locales (en/es/fr/it):
 * the unit words of all four are recognised whatever the recipe's language.
 */

export interface StepDuration {
  /** Seconds to count down. Ranges ("3-4 min") use the upper bound. */
  seconds: number;
  /** The exact text matched, e.g. "3-4 min". */
  text: string;
  /** Index of the match in the step text. */
  start: number;
  end: number;
}

export type StepSegment = { kind: 'text'; text: string } | { kind: 'timer'; text: string; seconds: number };

const NUM = String.raw`(\d+(?:[.,]\d+)?|½|¼|¾)`;
const HOURS = 'hours|hour|hrs|hr|heures|heure|horas|hora|ore|ora|h';
const MINUTES = 'minutes|minute|minutos|minuto|minuti|mins|min|mn';
const SECONDS = 'seconds|second|secondes|seconde|segundos|segundo|secondi|secondo|secs|sec|seg';
const RANGE_SEP = String.raw`\s*(?:-|–|—|à|a|to|o)\s*`;
// A unit must not run into more letters ("min" in "mince", "h" in "huile").
const END = '(?![A-Za-zÀ-ÖØ-öø-ÿ])';

const PATTERN = new RegExp(
  NUM + `(?:${RANGE_SEP}${NUM})?` + String.raw`\s*` + `(${HOURS}|${MINUTES}|${SECONDS})` + END,
  'gi'
);
// After an hour: "1 h 30", "1h30", "1 hour 30 minutes", "1 h et 30 min".
const HOUR_TAIL = new RegExp(String.raw`^\s*(?:(?:et|and|y|e)\s+)?(\d{1,2})(?:\s*(?:${MINUTES})${END})?`, 'i');

function toNumber(raw: string): number {
  if (raw === '½') return 0.5;
  if (raw === '¼') return 0.25;
  if (raw === '¾') return 0.75;
  return parseFloat(raw.replace(',', '.'));
}

function unitSeconds(unit: string): number {
  const u = unit.toLowerCase();
  if (new RegExp(`^(?:${HOURS})$`).test(u)) return 3600;
  if (new RegExp(`^(?:${MINUTES})$`).test(u)) return 60;
  return 1;
}

const MAX_SECONDS = 24 * 3600;

/** Every duration in `step`, in reading order. */
export function findDurations(step: string): StepDuration[] {
  const out: StepDuration[] = [];
  const re = new RegExp(PATTERN.source, PATTERN.flags);
  let m: RegExpExecArray | null;
  while ((m = re.exec(step)) !== null) {
    const [whole, a, b, unit] = m;
    const per = unitSeconds(unit);
    let end = m.index + whole.length;
    let seconds = toNumber(b ?? a) * per;
    if (per === 3600) {
      const tail = HOUR_TAIL.exec(step.slice(end));
      if (tail && parseInt(tail[1], 10) < 60) {
        seconds += parseInt(tail[1], 10) * 60;
        end += tail[0].length;
        re.lastIndex = end;
      }
    }
    seconds = Math.round(seconds);
    if (seconds > 0 && seconds <= MAX_SECONDS) {
      out.push({ seconds, text: step.slice(m.index, end), start: m.index, end });
    }
  }
  return out;
}

/** The step split into plain text and timer chips, for inline rendering. */
export function splitStepTimers(step: string): StepSegment[] {
  const found = findDurations(step);
  if (found.length === 0) return [{ kind: 'text', text: step }];
  const out: StepSegment[] = [];
  let at = 0;
  for (const dur of found) {
    if (dur.start > at) out.push({ kind: 'text', text: step.slice(at, dur.start) });
    out.push({ kind: 'timer', text: step.slice(dur.start, dur.end), seconds: dur.seconds });
    at = dur.end;
  }
  if (at < step.length) out.push({ kind: 'text', text: step.slice(at) });
  return out;
}

/** "9:05", "1:02:00" — the countdown shown on a running timer. */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}
