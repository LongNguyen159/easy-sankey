import { recurringLimit } from '../../../features/budgets/limits';
import type { BudgetEnvelope } from '../components/models';

export { recurringLimit };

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
