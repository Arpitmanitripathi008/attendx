/**
 * Calculates attendance percentage and 75% eligibility metrics.
 *
 * Rules:
 * - Attendance Percentage = (attended / conducted) * 100
 * - If conducted === 0, percentage is null (displayed as "N/A")
 * - Required Classes to reach 75% = max(0, ceil((0.75 * C - A) / 0.25))
 *   Computed with exact integers: 3 * C - 4 * A (avoids floating-point inaccuracy)
 * - Safe-to-miss classes when >= 75%: floor((4 * A - 3 * C) / 3)
 */
function calculateAttendanceMetrics(attended, conducted) {
  const A = Number(attended) || 0;
  const C = Number(conducted) || 0;

  if (C === 0) {
    return {
      attended: 0,
      conducted: 0,
      percentage: null,
      percentageText: 'N/A',
      status: 'NO_CLASSES',
      statusLabel: 'No Classes Yet',
      requiredClasses: 0,
      canMissClasses: 0,
      explanation: 'No finalized sessions have been conducted for this subject yet.',
    };
  }

  const percentage = Number(((A / C) * 100).toFixed(2));
  const requiredClasses = Math.max(0, 3 * C - 4 * A);
  const canMissClasses = requiredClasses === 0 ? Math.max(0, Math.floor((4 * A - 3 * C) / 3)) : 0;

  let status = 'ELIGIBLE';
  let statusLabel = 'On Track (>= 75%)';
  let explanation = '';

  if (percentage < 75) {
    status = percentage < 60 ? 'CRITICAL' : 'WARNING';
    statusLabel = percentage < 60 ? 'Critical (< 60%)' : 'Below 75%';
    const projectedAttended = A + requiredClasses;
    const projectedConducted = C + requiredClasses;
    const projectedPct = ((projectedAttended / projectedConducted) * 100).toFixed(1);
    explanation = `You have attended ${A} of ${C} classes (${percentage}%). Attend ${requiredClasses} consecutive future ${requiredClasses === 1 ? 'class' : 'classes'} (${projectedAttended}/${projectedConducted} = ${projectedPct}%) to reach 75%.`;
  } else {
    if (canMissClasses === 0) {
      explanation = `You have attended ${A} of ${C} classes (${percentage}%). You meet the 75% requirement, but missing the very next class would drop you below 75%.`;
    } else {
      const afterMissPct = ((A / (C + canMissClasses)) * 100).toFixed(1);
      explanation = `You have attended ${A} of ${C} classes (${percentage}%). You can safely miss up to ${canMissClasses} consecutive ${canMissClasses === 1 ? 'class' : 'classes'} (${A}/${C + canMissClasses} = ${afterMissPct}%) and remain at or above 75%.`;
    }
  }

  return {
    attended: A,
    conducted: C,
    percentage,
    percentageText: `${percentage}%`,
    status,
    statusLabel,
    requiredClasses,
    canMissClasses,
    explanation,
  };
}

module.exports = {
  calculateAttendanceMetrics,
};
