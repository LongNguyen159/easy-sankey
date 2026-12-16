import { EntryType } from '../../models';
import type { BudgetEnvelope, UserDefinedLink } from '../../models';
import { calculateMonth } from '../../../utils/month-calculation';
import { projectMobileSankey } from './mobile-sankey-data';

describe('projectMobileSankey', () => {
  const income = (id: string, value: number): UserDefinedLink =>
    ({ id, target: id, type: EntryType.Income, value });
  const expense = (id: string, value: number, source?: string): UserDefinedLink =>
    ({ id, target: id, type: EntryType.Expense, value, source });
  const labels: Record<string, string> = { food: 'Food', home: 'Home', travel: 'Travel', health: 'Health' };
  const makeMonth = (entries: UserDefinedLink[], envelopes: BudgetEnvelope[] = []) =>
    calculateMonth(entries, '2026-12', '-', id => Object.hasOwn(labels, id), envelopes);
  const project = (entries: UserDefinedLink[]) => projectMobileSankey(makeMonth(entries), id => labels[id]);

  it('uses the actual tree for budgeted and nested expenses and keeps every collapsed category', () => {
    const month = makeMonth([
      income('salary', 1000),
      { ...expense('groceries', 100, 'food'), envelopeId: 'budget' },
      expense('fruit', 40, 'groceries'),
      expense('apples', 15, 'fruit'),
      expense('rent', 80, 'home'),
      expense('train', 30, 'travel'),
      expense('doctor', 20, 'health'),
      expense('coffee', 5),
      { id: 'fund', target: 'Fund', type: EntryType.Investment, value: 100 },
    ], [{ id: 'budget', name: 'Budget', budget: 500 }]);
    const model = projectMobileSankey(month, id => labels[id]);
    const group = (id: string) => model.groups.find(item => item.id === id);
    expect(month.sankeyData.categoryView).toBeDefined();
    expect(group('category:food')?.entries?.map(entry => [entry.id, entry.amount]))
      .toEqual([['groceries', 60], ['fruit', 25], ['apples', 15]]);
    expect(group('other-spending')?.groups?.map(item => [item.id, item.amount]))
      .toEqual([['category:health', 20], ['uncategorised', 5]]);
    expect(model.links.filter(link => link.source === 'net-income').map(link => link.value))
      .toEqual([100, 80, 30, 25, 100, 665]);
    expect(model.balance).toBe(665);
    expect(month.savings).toEqual({ investments: 100, totalSavings: 765, savingsRate: 76.5 });
  });

  it('groups reconciled income sources and ties by ID', () => {
    const model = project([income('wages', 100), income('contract', 100), income('interest', 10), income('bonus', 1)]);
    expect(model.sourceIds).toEqual(['income:contract', 'income:wages', 'other-income']);
    expect(model.groups.find(group => group.id === 'other-income')?.groups?.map(group => group.id))
      .toEqual(['income:interest', 'income:bonus']);
    expect(model.links.find(link => link.source === 'other-income')?.value).toBe(11);
  });

  it('shows gross sources in the breakdown without routing them into net income after tax', () => {
    const model = project([
      income('salary', 500), income('interest', 100),
      { id: 'tax', target: 'Tax', type: EntryType.Tax, value: 200 }, expense('rent', 300),
    ]);
    expect(model.sourceIds).toEqual([]);
    expect(model.groups.find(group => group.id === 'net-income')?.amount).toBe(400);
    expect(model.groups.find(group => group.id === 'gross-income')?.amount).toBe(600);
    expect(model.links.map(link => link.value)).toEqual([300, 100]);
  });

  it('balances deficits without allocating the shortfall to specific expenses', () => {
    const model = project([income('salary', 100), expense('rent', 150, 'home')]);
    expect(model.balance).toBe(-50);
    expect(model.links).toEqual([
      { source: 'net-income', target: 'funding', value: 100 },
      { source: 'shortfall', target: 'funding', value: 50 },
      { source: 'funding', target: 'category:home', value: 150 },
    ]);
    expect(project([expense('rent', 150, 'home')]).links)
      .toEqual([{ source: 'shortfall', target: 'category:home', value: 150 }]);
  });

  it('keeps the summary and signed breakdown when no coherent flow can be drawn', () => {
    const offsets = project([income('salary', 100), expense('rent', 150), expense('refund', -20)]);
    expect(offsets.links).toEqual([]);
    expect(offsets.balance).toBe(-30);
    expect(offsets.groups.find(group => group.id === 'uncategorised')?.entries?.map(entry => entry.amount))
      .toEqual([150, -20]);
    expect(project([income('negative', -20), expense('rent', 40)]).links).toEqual([]);
    expect(project([]).groups).toEqual([]);
    expect(project([income('salary', 100)]).links)
      .toEqual([{ source: 'net-income', target: 'cash-surplus', value: 100 }]);
  });
});
