import type { BudgetEnvelope } from '../components/models';

export function recurringLimit(envelope: BudgetEnvelope, month: string): number {
  let limit = envelope.budget;
  let effectiveMonth = '';
  for (const [startsIn, amount] of Object.entries(envelope.limitChanges ?? {})) {
    if (startsIn <= month && startsIn > effectiveMonth) {
      effectiveMonth = startsIn;
      limit = amount;
    }
  }
  return limit;
}

export function monthlyLimit(envelope: BudgetEnvelope, month: string): number {
  return envelope.monthlyOverrides?.[month] ?? recurringLimit(envelope, month);
}

export function changeRecurringLimit(envelope: BudgetEnvelope, month: string, budget: number): BudgetEnvelope {
  const startsIn = envelope.startsIn && envelope.startsIn > month ? envelope.startsIn : month;
  return {
    ...envelope,
    limitChanges: {...envelope.limitChanges, [startsIn]: budget},
  };
}
