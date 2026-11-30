// gvpDate.ts
// Shared helpers for GVPEruptions1960Adapter and GVPHoloceneAdapter.

const DAYS_PER_400_YEARS = 146_097; // exact Gregorian leap cycle
const MS_PER_DAY = 86_400_000;

/**
 * Combines GVP's Year/Month/Day into epoch ms. Month/day are 1-based when
 * known, 0 (or null) when unknown — both fall back to Jan 1 of the year.
 *
 * Works around a JS Date quirk: Date.UTC adds 1900 to any year in [0, 99],
 * which would silently corrupt entries in that exact range (e.g. Vesuvius,
 * 79 CE, is a real row in GVP's historical layer). 400 Gregorian years is
 * exactly 146097 days, so shifting by 400 years and subtracting that many
 * days back out gives the exact ms value, not an approximation.
 */
export function combineGvpDate(
  year: number,
  month: number | null | undefined,
  day: number | null | undefined,
): number {
  const m = Math.max((month ?? 0) - 1, 0);
  const d = Math.max(day ?? 0, 1);
  if (year >= 0 && year < 100) {
    return Date.UTC(year + 400, m, d) - DAYS_PER_400_YEARS * MS_PER_DAY;
  }
  return Date.UTC(year, m, d);
}

/** VEI (0-8) to our coarse severity bucket. No VEI assessment => Low. */
export function veiToSeverity(
  vei: number | null | undefined,
): "Low" | "Medium" | "High" {
  if (vei === null || vei === undefined || vei <= 1) return "Low";
  if (vei <= 3) return "Medium";
  return "High";
}
