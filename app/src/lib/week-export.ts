// "Print or share the plan" and "Add to my calendar" (week-plan ideas,
// board 3). Pure builders first; the share/print/calendar actions at the end.

import * as Clipboard from 'expo-clipboard';
import { Platform, Share } from 'react-native';

import { notify } from '@/lib/confirm';
import { DEFAULT_MEAL_TIMES, parseHHMM, type MealTimes } from '@/lib/meal-times';
import { dayDate, type MealSlot } from '@/lib/plan';

export interface ExportMeal {
  day: number;
  slot: MealSlot;
  /** "Salmón al horno + Arroz" */
  title: string;
  /** Extra lines: who eats what, guests, leftovers, who cooks, note. */
  details: string[];
}

export interface ExportLabels {
  /** "Week of 14 – 20 Dec" */
  heading: string;
  days: readonly string[];
  slot: (slot: MealSlot) => string;
  goingOut: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Plain text of the week, one block per day with meals. */
export function weekPlanText(weekIso: string, meals: readonly ExportMeal[], out: ReadonlySet<string>, labels: ExportLabels): string {
  const blocks = [labels.heading];
  for (let day = 0; day < 7; day += 1) {
    const lines: string[] = [];
    for (const slot of ['lunch', 'dinner'] as const) {
      const meal = meals.find((m) => m.day === day && m.slot === slot);
      if (meal) {
        lines.push(`${labels.slot(slot)}: ${meal.title}`);
        for (const detail of meal.details) lines.push(`  ${detail}`);
      } else if (out.has(`${day}-${slot}`)) {
        lines.push(`${labels.slot(slot)}: ${labels.goingOut}`);
      }
    }
    if (lines.length === 0) continue;
    const date = dayDate(weekIso, day);
    blocks.push([`${labels.days[day]} ${date.getDate()}`, ...lines].join('\n'));
  }
  return blocks.join('\n\n');
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A printable page of the week (web print). */
export function weekPlanHtml(weekIso: string, meals: readonly ExportMeal[], out: ReadonlySet<string>, labels: ExportLabels): string {
  const rows: string[] = [];
  for (let day = 0; day < 7; day += 1) {
    const cells = (['lunch', 'dinner'] as const).map((slot) => {
      const meal = meals.find((m) => m.day === day && m.slot === slot);
      if (meal) {
        const details = meal.details.map((x) => `<div class="d">${escapeHtml(x)}</div>`).join('');
        return `<td><b>${escapeHtml(meal.title)}</b>${details}</td>`;
      }
      return `<td class="m">${out.has(`${day}-${slot}`) ? escapeHtml(labels.goingOut) : '—'}</td>`;
    });
    rows.push(`<tr><th scope="row">${escapeHtml(`${labels.days[day]} ${dayDate(weekIso, day).getDate()}`)}</th>${cells.join('')}</tr>`);
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(labels.heading)}</title>
<style>body{font:14px/1.4 -apple-system,system-ui,sans-serif;margin:24px;color:#121212}h1{font-size:20px}
table{width:100%;border-collapse:collapse}th,td{text-align:left;vertical-align:top;padding:8px;border-bottom:1px solid #ddd}
th{width:14%}td{width:43%}.d{color:#555;font-size:12px}.m{color:#888}thead th{font-size:11px;text-transform:uppercase;color:#666}</style>
</head><body><h1>${escapeHtml(labels.heading)}</h1><table><thead><tr><th scope="col"></th><th scope="col">${escapeHtml(
    labels.slot('lunch')
  )}</th><th scope="col">${escapeHtml(labels.slot('dinner'))}</th></tr></thead><tbody>${rows.join('')}</tbody></table></body></html>`;
}

const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Fold lines over 75 octets (RFC 5545), counting characters as a safe approximation. */
const fold = (line: string) => {
  const parts: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    parts.push(rest.slice(0, 74));
    rest = ` ${rest.slice(74)}`;
  }
  parts.push(rest);
  return parts.join('\r\n');
};

/**
 * An .ics file with one event per planned meal at the household's meal
 * times (local "floating" time, so it lands at that hour wherever you are).
 * UIDs are stable per week and slot, so importing again updates the events.
 */
export function weekIcs(weekIso: string, meals: readonly ExportMeal[], times: MealTimes, now: Date = new Date()): string {
  const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(
    now.getUTCMinutes()
  )}00Z`;
  const at = (date: Date, hhmm: string, fallback: string) => {
    const minutes = parseHHMM(hhmm) ?? parseHHMM(fallback)!;
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}T${pad(Math.floor(minutes / 60))}${pad(minutes % 60)}00`;
  };
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mealy//Week plan//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const meal of meals) {
    const date = dayDate(weekIso, meal.day);
    const window = times[meal.slot];
    const fallback = DEFAULT_MEAL_TIMES[meal.slot];
    lines.push(
      'BEGIN:VEVENT',
      `UID:mealy-${weekIso}-${meal.day}-${meal.slot}@app.rawdev.link`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${at(date, window.start, fallback.start)}`,
      `DTEND:${at(date, window.end, fallback.end)}`,
      fold(`SUMMARY:${icsText(meal.title)}`),
      ...(meal.details.length > 0 ? [fold(`DESCRIPTION:${icsText(meal.details.join('\n'))}`)] : []),
      'TRANSP:TRANSPARENT',
      'END:VEVENT'
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

// ---------- actions ----------

const isUserCancel = (err: unknown) => err instanceof Error && err.name === 'AbortError';

/** Share the week as text; on desktop web (no share sheet) copy it. */
export async function shareWeekText(text: string, title: string, copiedTitle: string): Promise<void> {
  try {
    await Share.share({ title, message: text }, { subject: title });
  } catch (err) {
    if (isUserCancel(err)) return;
    await Clipboard.setStringAsync(text);
    notify(copiedTitle);
  }
}

/** Web: open the printable page and the print dialog. Elsewhere: share the text (print from there). */
export async function printWeek(html: string, text: string, title: string, copiedTitle: string): Promise<void> {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const win = window.open('', '_blank');
    if (win) {
      win.document.write(html);
      win.document.close();
      win.focus();
      setTimeout(() => win.print(), 250);
      return;
    }
  }
  await shareWeekText(text, title, copiedTitle);
}

/** Hand the .ics to the calendar: a download on web, the share sheet (open in Calendar) on phones. */
export async function addWeekToCalendar(ics: string, fileName: string, failTitle: string): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    const { File, Paths } = await import('expo-file-system');
    const Sharing = await import('expo-sharing');
    const file = new File(Paths.cache, fileName);
    if (file.exists) file.delete();
    file.create();
    file.write(ics);
    await Sharing.shareAsync(file.uri, { mimeType: 'text/calendar', UTI: 'com.apple.ical.ics', dialogTitle: fileName });
  } catch {
    notify(failTitle);
  }
}
