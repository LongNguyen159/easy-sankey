import { EntryType, isCashOutflow } from '../../models';
import type { SankeyLink, SingleMonthData, TreeNode } from '../../models';
import { roundToNearestHundreds } from '../../../utils/utils';

const groupLimits = { income: 2, spending: 3 };

export interface OverviewEntry {
  id: string;
  label: string;
  amount: number;
}

export interface OverviewGroup {
  id: string;
  label: string;
  amount: number;
  categoryId?: string;
  entries?: OverviewEntry[];
  groups?: OverviewGroup[];
  description?: string;
}

const byAmount = (a: OverviewGroup, b: OverviewGroup) =>
  b.amount - a.amount || a.id.localeCompare(b.id);
const sum = (items: readonly { amount: number }[]) =>
  items.reduce((total, item) => total + item.amount, 0);
const agrees = (a: number, b: number) =>
  roundToNearestHundreds(a) === roundToNearestHundreds(b);

function limitGroups(groups: OverviewGroup[], limit: number, id: string, label: string): OverviewGroup[] {
  const hidden = groups.slice(limit);
  return hidden.length
    ? [...groups.slice(0, limit), { id, label, amount: sum(hidden), groups: hidden }]
    : groups;
}

export function projectMobileSankey(
  month: SingleMonthData,
  categoryLabel: (id: string) => string | undefined,
) {
  const net = month.totalUsableIncome;
  const balance = net - month.totalExpenses;
  const expenses = new Map(month.rawInput.filter(entry => isCashOutflow(entry.type))
    .map(entry => [entry.target, entry]));
  const categories = new Map<string, OverviewGroup>();
  const investments: OverviewEntry[] = [];

  // The canonical tree uses actual spending, even when the displayed graph uses budget capacity.
  function visit(node: TreeNode, categoryId?: string): void {
    const entry = expenses.get(node.name);
    const label = categoryLabel(node.name);
    const category = !entry && label !== undefined ? node.name : categoryId;
    const amount = node.value - node.children.reduce((total, child) => total + child.value, 0);
    if (entry && amount !== 0) {
      const row = { id: entry.id, label: entry.target, amount };
      if (entry.type === EntryType.Investment) {
        investments.push(row);
      } else {
        const id = category === undefined ? 'uncategorised' : `category:${category}`;
        const group = categories.get(id) ?? {
          id, categoryId: category, label: (category && categoryLabel(category)) || 'Uncategorised',
          amount: 0, entries: [],
        };
        group.amount += amount;
        group.entries!.push(row);
        categories.set(id, group);
      }
    }
    node.children.forEach(child => visit(child, category));
  }
  month.treeMapData.slice(0, -1).forEach(node => visit(node));

  const spending = [...categories.values()].sort(byAmount);
  const positiveSpending = spending.filter(group => group.amount > 0);
  const spendingGroups = limitGroups(positiveSpending, groupLimits.spending, 'other-spending', 'Other spending');
  const investmentsGroup: OverviewGroup = {
    id: 'investments', label: 'Investments', amount: sum(investments), entries: investments,
  };
  const outflows = [...spendingGroups, ...(investmentsGroup.amount > 0 ? [investmentsGroup] : [])];
  const surplus: OverviewGroup = {
    id: 'cash-surplus', label: 'Cash surplus', amount: balance,
    description: 'Net income left after spending and investments.',
  };
  const destinations = balance > 0 ? [...outflows, surplus] : outflows;

  const incomeRows = month.rawInput.filter(entry => entry.type === EntryType.Income)
    .map(entry => ({ id: entry.id, label: entry.target, amount: entry.value }));
  const netSources = incomeRows.every(entry => Number.isFinite(entry.amount) && entry.amount >= 0)
    && agrees(sum(incomeRows), net);
  const incomeGroups = incomeRows.filter(entry => entry.amount > 0)
    .map(entry => ({ ...entry, id: `income:${entry.id}`, entries: [entry] })).sort(byAmount);
  const sources = netSources && incomeGroups.length > 1
    ? limitGroups(incomeGroups, groupLimits.income, 'other-income', 'Other income') : [];
  const netGroup: OverviewGroup = {
    id: 'net-income', label: 'Net income', amount: net,
    entries: netSources && !sources.length ? incomeRows : undefined,
    description: 'Income after taxes.',
  };
  const grossGroup: OverviewGroup[] = !netSources && incomeRows.length ? [{
    id: 'gross-income', label: 'Gross income', amount: month.totalGrossIncome, entries: incomeRows,
    description: 'Income sources before taxes.',
  }] : [];

  const gap = sum(outflows) - net;
  const shortfall: OverviewGroup = {
    id: 'shortfall', label: 'Funding shortfall', amount: gap,
    description: 'The gap between this month’s net income and outflows.',
  };
  const representable = Number.isFinite(net) && net >= 0 && destinations.length > 0
    && [...spending.flatMap(group => group.entries!), ...investments]
      .every(entry => Number.isFinite(entry.amount) && entry.amount >= 0)
    && agrees(sum(outflows), month.totalExpenses);
  const showShortfall = representable && balance < 0 && gap > 0;
  const combinedFunding: OverviewGroup = {
    id: 'funding', label: 'Total funding', amount: sum(outflows),
    description: 'Net income plus the funding shortfall.',
  };
  const showCombinedFunding = showShortfall && net > 0;
  const groups = [
    ...sources, ...(net !== 0 || incomeRows.length || month.totalTax ? [netGroup] : []),
    ...grossGroup, ...(showShortfall ? [shortfall] : []),
    ...(showCombinedFunding ? [combinedFunding] : []), ...spendingGroups,
    ...spending.filter(group => !(group.amount > 0)),
    ...(investments.length ? [investmentsGroup] : []), ...(balance > 0 ? [surplus] : []),
  ];

  const links: SankeyLink[] = [];
  if (representable) {
    for (const source of sources) {
      links.push({ source: source.id, target: netGroup.id, value: source.amount });
    }
    if (showCombinedFunding) {
      links.push(
        { source: netGroup.id, target: combinedFunding.id, value: net },
        { source: shortfall.id, target: combinedFunding.id, value: gap },
      );
    }
    const fundingId = showCombinedFunding ? combinedFunding.id : showShortfall ? shortfall.id : netGroup.id;
    for (const destination of destinations) {
      links.push({ source: fundingId, target: destination.id, value: destination.amount });
    }
  }

  return { balance, groups, links, sourceIds: sources.map(source => source.id) };
}
