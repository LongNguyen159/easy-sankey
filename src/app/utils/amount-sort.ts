export const amountSortOptions = ['manual', 'highest', 'lowest'] as const;
export type AmountSort = typeof amountSortOptions[number];

export const amountSortLabels: Record<AmountSort, string> = {
  manual: 'Manual',
  highest: 'Highest first',
  lowest: 'Lowest first',
};

export function isAmountSort(value: unknown): value is AmountSort {
  return value === 'manual' || value === 'highest' || value === 'lowest';
}

export function resolveAmountSort(value: unknown): AmountSort {
  return isAmountSort(value) ? value : 'manual';
}

export function sortByAmount<T>(items: T[], order: AmountSort, amount: (item: T) => number): T[] {
  if (order === 'manual') return items;

  const direction = order === 'highest' ? -1 : 1;
  return [...items].sort((a, b) => direction * (amount(a) - amount(b)));
}
