export const formatShiftHours = (minutes) => {
  const num = Number(minutes);
  if (!Number.isFinite(num) || num <= 0) return '0h';
  return `${(num / 60).toFixed(1).replace(/\.0$/, '')}h`;
};

const ceilWithEpsilon = (val) => {
  const abs = Math.abs(val);
  if (abs < 1e-9) return 0;
  return Math.ceil(abs - 1e-9);
};

/**
 * Day-by-day (per-record) OT & short-time valuation.
 * Each attendance entry is valued using its own locked rule snapshot's `fullDayMinutes`
 * (falling back to `fallbackFullDayMinutes` only if the entry has no snapshot value).
 */
export function calculateDayByDayOTShort({
  entries = [],
  perDayRate = 0,
  fallbackFullDayMinutes = 480,
}) {
  const safePerDay = Number.isFinite(Number(perDayRate)) && Number(perDayRate) > 0 ? Number(perDayRate) : 0;
  const safeFallback = Number.isFinite(Number(fallbackFullDayMinutes)) && Number(fallbackFullDayMinutes) > 0
    ? Number(fallbackFullDayMinutes)
    : 480;

  let totalOtMinutes = 0;
  let totalShortMinutes = 0;
  let totalOtAmount = 0;
  let totalShortAmount = 0;

  const bucketMap = new Map();

  for (const entry of entries) {
    const otMin = Number(entry?.otMinutes || 0);
    const shortMin = Number(entry?.shortMinutes || 0);
    if (otMin <= 0 && shortMin <= 0) continue;

    const rawFd = Number(entry?.fullDayMinutes);
    const entryFullDay = Number.isFinite(rawFd) && rawFd > 0 ? rawFd : safeFallback;
    const perMinRate = entryFullDay > 0 ? safePerDay / entryFullDay : 0;

    const otAmt = otMin > 0 ? otMin * perMinRate : 0;
    const shortAmt = shortMin > 0 ? shortMin * perMinRate : 0;

    totalOtMinutes += otMin;
    totalShortMinutes += shortMin;
    totalOtAmount += otAmt;
    totalShortAmount += shortAmt;

    const ts = entry?.date ? new Date(entry.date).getTime() : 0;
    const existing = bucketMap.get(entryFullDay) || {
      fullDayMinutes: entryFullDay,
      otMin: 0,
      shortMin: 0,
      otAmount: 0,
      shortAmount: 0,
      perMinRate,
      perHourRate: perMinRate * 60,
      firstTs: ts,
    };
    existing.otMin += otMin;
    existing.shortMin += shortMin;
    existing.otAmount += otAmt;
    existing.shortAmount += shortAmt;
    if (ts < existing.firstTs) existing.firstTs = ts;
    bucketMap.set(entryFullDay, existing);
  }

  const buckets = Array.from(bucketMap.values())
    .sort((a, b) => a.firstTs - b.firstTs)
    .map(({ firstTs, ...rest }) => rest);

  const netMins = totalOtMinutes - totalShortMinutes;
  const netAmount = totalOtAmount - totalShortAmount;
  const roundedAbs = ceilWithEpsilon(netAmount);
  const netRounded = roundedAbs === 0 ? 0 : (netAmount >= 0 ? roundedAbs : -roundedAbs);

  const isMixedValuation = buckets.length > 1;
  const activeFullDayMinutes = buckets.length === 1 ? buckets[0].fullDayMinutes : safeFallback;
  const activePerMinRate = activeFullDayMinutes > 0 ? safePerDay / activeFullDayMinutes : 0;

  return {
    totalOtMinutes,
    totalShortMinutes,
    netMins,
    totalOtAmount,
    totalShortAmount,
    netAmount,
    netRounded,
    buckets,
    isMixedValuation,
    perMinRate: activePerMinRate,
    perHourRate: activePerMinRate * 60,
    fullDayMinutes: activeFullDayMinutes,
  };
}

export function formatDayByDayExtraInfo(buckets = [], kind = 'ot') {
  const field = kind === 'ot' ? 'otMin' : 'shortMin';
  const relevant = (Array.isArray(buckets) ? buckets : []).filter((b) => (b?.[field] || 0) > 0);
  if (relevant.length === 0) return '';

  if (relevant.length === 1) {
    const b = relevant[0];
    return `${b[field]} Min @ ₹${Number(b.perMinRate || 0).toFixed(2)}/min (${formatShiftHours(b.fullDayMinutes)}/day)`;
  }

  return relevant
    .map((b) => `${b[field]}m @ ₹${Number(b.perMinRate || 0).toFixed(2)}/min (${formatShiftHours(b.fullDayMinutes)})`)
    .join(' + ');
}
