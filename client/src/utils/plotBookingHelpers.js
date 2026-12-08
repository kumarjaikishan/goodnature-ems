/**
 * Format all plot numbers for a single-plot or multi-plot booking.
 */
export function getBookingPlotNumbers(booking, fallback = 'N/A') {
  if (!booking) return fallback;
  if (Array.isArray(booking.plotIds) && booking.plotIds.length > 0) {
    const nums = booking.plotIds.map((p) => p?.plotNumber).filter(Boolean);
    if (nums.length > 0) return nums.join(', ');
  }
  return booking.plotId?.plotNumber || booking.plotNumber || fallback;
}

/**
 * Calculate total plot area (Sq Ft) across all plots in a booking.
 */
export function getBookingPlotArea(booking) {
  if (!booking) return 0;
  if (Array.isArray(booking.plotIds) && booking.plotIds.length > 0) {
    const total = booking.plotIds.reduce(
      (sum, p) => sum + Number(p?.plotSize || p?.area || p?.areaSqFt || 0),
      0
    );
    if (total > 0) return total;
  }
  return Number(booking.plotId?.plotSize || booking.plotId?.area || booking.plotId?.areaSqFt || 0);
}
