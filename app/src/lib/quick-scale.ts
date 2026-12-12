/**
 * Quick scale (Phase 1): show a recipe's amounts for more or fewer people
 * without changing the saved recipe. Display only.
 */

export const SCALE_STEPS = [0.5, 1, 2, 3] as const as readonly number[];

/** "½", "1.5", "2", "0.33" — the factor as shown on the switch and banner. */
export function formatFactor(factor: number): string {
  if (Math.abs(factor - 0.5) < 1e-9) return '½';
  const rounded = Math.round(factor * 100) / 100;
  return String(rounded);
}

/**
 * The factor to show at, from the user's pick and the plan: a pick wins;
 * otherwise the planned meal's factor (eaters + guests); otherwise none.
 * A pick of ×1 means "as saved" and also beats the plan.
 */
export function effectiveFactor(picked: number | null, planFactor: number | null): number | null {
  if (picked !== null) return picked === 1 ? null : picked;
  return planFactor;
}

/** Household counts offered in the "Other" sheet, deduped and sorted. */
export function scalePresets(counts: number[]): number[] {
  return [...new Set(counts.filter((n) => Number.isInteger(n) && n > 0 && n < 100))].sort((a, b) => a - b).slice(0, 4);
}
