/**
 * @param {{ budget: number, limitChanges?: Record<string, number> }} budget
 * @param {string} month
 */
function recurringLimit(budget, month) {
  let limit = budget.budget;
  let effectiveMonth = '';
  for (const [startsIn, amount] of Object.entries(budget.limitChanges ?? {})) {
    if (startsIn <= month && startsIn > effectiveMonth) {
      effectiveMonth = startsIn;
      limit = amount;
    }
  }
  return limit;
}

module.exports = { recurringLimit };
