const { isDeepStrictEqual } = require('node:util');
const { digest } = require('../backup/format');
const { parseBackup } = require('../backup/validation');
const { recurringLimit } = require('../budgets/limits');
const defaultCategories = require('../database/default-categories.json');

const categorySuffix = '@__system/category__';
const assignment = (ID, Name, context) => ({ ID, Name, ...(context ? { context } : {}) });

function comparisonCopy(text) {
  const {
    monthlyData, expenseCategories, globalEnvelopes, fixCosts, selectedCurrency, trackedCategories, essentialCategories,
  } = parseBackup(text, true);
  const categories = new Map();
  for (const [label, items] of Map.groupBy(expenseCategories ?? defaultCategories, item => item.label)) {
    items.forEach((item, index) => {
      categories.set(item.value, assignment(item.value, label, items.length > 1 ? `Category ${index + 1}` : undefined));
    });
  }
  const categoryName = id => categories.get(id)?.Name ?? (id.endsWith(categorySuffix) ? 'Unknown category' : id);
  const months = Object.entries(monthlyData ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const result = { Entries: [], Budgets: [], Categories: [], 'Other changes': [] };

  function add(group, scope, label, items, identify, project) {
    items.forEach(item => {
      const [name, fields] = project(item);
      result[group].push({ key: JSON.stringify([scope, identify(item)]), name, month: label, fields });
    });
  }

  function entryFields(entry, budgets) {
    const { target, type, value, source, envelopeId, isFixCost, demo } = entry;
    const category = source && (categories.has(source) || source.endsWith(categorySuffix));
    return {
      Name: target, Type: type, Amount: value,
      Category: category ? categories.get(source) ?? assignment(source, categoryName(source)) : undefined,
      'Linked entry': source && !category ? source : undefined,
      Budget: envelopeId ? budgets.get(envelopeId) ?? assignment(envelopeId, 'Unknown budget') : undefined,
      Recurring: !!isFixCost, Demo: demo,
    };
  }

  const budgetFields = ({ id, name, budget, isGlobal, ...rest }) => [name, { Name: name, Limit: budget, ...rest }];
  const globals = globalEnvelopes ?? [];
  const globalNames = new Map(globals.map(({ id, name }) => [id, assignment(id, name, 'Recurring')]));
  add('Budgets', 'global', undefined, globals, item => item.id, budgetFields);
  add('Categories', 'category', undefined, expenseCategories ?? [], item => item.value,
    ({ value, label, icon, colorLight, colorDark, ...rest }) =>
      [label, { Name: label, Icon: icon, 'Light colour': colorLight, 'Dark colour': colorDark, ...rest }]);
  add('Entries', 'recurring', undefined, fixCosts ?? [], item => item.id,
    item => [item.target, { ...entryFields(item, globalNames), Recurring: true }]);

  for (const [month, data] of months) {
    const budgets = data.envelopes ?? [];
    const budgetNames = new Map([...globalNames, ...budgets.map(({ id, name }) => [id, assignment(id, name, 'This month')])]);
    add('Entries', month, month, data.rawInput, item => item.id,
      item => [item.target, entryFields(item, budgetNames)]);
    add('Budgets', month, month, budgets, item => item.id, budgetFields);
    if (!data.rawInput.length && !budgets.length) {
      result['Other changes'].push({ key: month, name: 'Empty month', month, fields: {} });
    }
  }

  const targets = trackedCategories?.trackingCategories ?? [];
  add('Other changes', 'tracking', undefined, targets, item => item.name,
    item => [categoryName(item.name), { 'Spending target': item.targetSpending }]);
  result['Other changes'].push({
    key: 'settings', name: 'Settings and tracking',
    fields: {
      Currency: selectedCurrency,
      'Target surplus': trackedCategories?.targetSurplus,
      'Average income': trackedCategories?.avgIncome,
    },
    essential: (essentialCategories ?? []).map(id => assignment(id, categoryName(id))),
    trackingOrder: targets.map(item => assignment(item.name, categoryName(item.name))),
  });
  return result;
}

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function changedFields(local, drive, parent = '') {
  return [...new Set([...Object.keys(local ?? {}), ...Object.keys(drive ?? {})])].flatMap(key => {
    const left = local?.[key];
    const right = drive?.[key];
    if (isDeepStrictEqual(left, right)) return [];
    const label = parent ? `${parent} · ${key}` : key;
    if (object(left) && object(right)) {
      // Assignments carry stable IDs for comparison and readable names for display.
      if ('ID' in left && 'ID' in right) {
        if (left.ID === right.ID) return [];
        if (left.Name !== right.Name) return [{ label, local: left.Name, drive: right.Name }];
        if (left.context !== right.context && left.context && right.context) {
          return [{ label, local: `${left.Name} (${left.context})`, drive: `${right.Name} (${right.context})` }];
        }
        return [{ label: `${label} (same name, different item)`, local: left.Name, drive: right.Name, highlightWhole: true }];
      }
      return changedFields(left, right, label);
    }
    return [{ label, local: left, drive: right }];
  });
}

function changedBudgetFields(local = {}, drive = {}) {
  const { startsIn: localStart, limitChanges: localLimits, monthlyOverrides: localOverrides, ...localFields } = local;
  const { startsIn: driveStart, limitChanges: driveLimits, monthlyOverrides: driveOverrides, ...driveFields } = drive;
  const fields = changedFields(localFields, driveFields);
  if (localStart !== driveStart) {
    fields.push({ kind: 'month', label: 'Starts in', local: localStart, drive: driveStart });
  }
  const recurringFallback = (budget, month) => {
    if (budget.Limit === undefined || (budget.startsIn && budget.startsIn > month)) return undefined;
    return `Uses recurring limit (${recurringLimit({ budget: budget.Limit, limitChanges: budget.limitChanges }, month)})`;
  };
  for (const [label, left, right, fallback] of [
    ['Limit from', localLimits, driveLimits],
    ['One-time limit for', localOverrides, driveOverrides, recurringFallback],
  ]) {
    const months = [...new Set([...Object.keys(left ?? {}), ...Object.keys(right ?? {})])].sort();
    for (const month of months) {
      if (left?.[month] !== right?.[month]) {
        fields.push({
          label, month,
          local: left?.[month] ?? fallback?.(local, month),
          drive: right?.[month] ?? fallback?.(drive, month),
        });
      }
    }
  }
  return fields;
}

function addOrderChange(fields, label, local, drive) {
  if (!isDeepStrictEqual(local.map(item => item.ID), drive.map(item => item.ID))) {
    fields.push({ kind: 'order', label, local, drive });
  }
}

function changedSettingsFields(local, drive) {
  const fields = changedFields(local?.fields, drive?.fields);
  addOrderChange(fields, 'Essential categories', local?.essential ?? [], drive?.essential ?? []);
  const leftOrder = local?.trackingOrder ?? [];
  const rightOrder = drive?.trackingOrder ?? [];
  const leftIDs = new Set(leftOrder.map(item => item.ID));
  const rightIDs = new Set(rightOrder.map(item => item.ID));
  addOrderChange(fields, 'Tracking target order',
    leftOrder.filter(item => rightIDs.has(item.ID)), rightOrder.filter(item => leftIDs.has(item.ID)));
  return fields;
}

function rowDigest(row) {
  return digest({ fields: row.fields, essential: row.essential, trackingOrder: row.trackingOrder });
}

function comparisonKeys(copy) {
  return Object.fromEntries(Object.entries(copy).map(([group, rows]) =>
    [group, rows.map(row => [row.key, rowDigest(row)])]));
}

function compareCopies(local, drive, baseline) {
  const groups = Object.entries(local).flatMap(([name, records]) => {
    const left = new Map(records.map(row => [row.key, row]));
    const right = new Map(drive[name].map(row => [row.key, row]));
    // Previous installations stored IDs without fingerprints.
    const previous = baseline?.[name] && new Map(baseline[name].map(item =>
      typeof item === 'string' ? [item, undefined] : item));
    const rows = [...new Set([...left.keys(), ...right.keys()])].flatMap(key => {
      const l = left.get(key);
      const r = right.get(key);
      const row = l ?? r;
      let fields;
      if (name === 'Budgets') fields = changedBudgetFields(l?.fields, r?.fields);
      else if (name === 'Other changes' && key === 'settings') fields = changedSettingsFields(l, r);
      else fields = changedFields(l?.fields, r?.fields);
      if (l && r && !fields.length) return [];
      let difference;
      if ((!l || !r) && previous) {
        difference = previous.has(key)
          ? { kind: 'deleted', side: l ? 'drive' : 'local' }
          : { kind: 'added', side: l ? 'local' : 'drive' };
      }
      const original = previous?.get(key);
      const editedSides = original && {
        local: !!l && rowDigest(l) !== original,
        drive: !!r && rowDigest(r) !== original,
      };
      return [{ key, name: row.name, month: row.month, local: !!l, drive: !!r, fields,
        ...(difference && { difference }), ...(editedSides && { editedSides }) }];
    });
    if (name !== 'Other changes') {
      const leftByMonth = Map.groupBy([...left.keys()].filter(key => right.has(key)), key => left.get(key).month);
      const rightByMonth = Map.groupBy([...right.keys()].filter(key => left.has(key)), key => right.get(key).month);
      for (const [month, leftOrder] of leftByMonth) {
        const rightOrder = rightByMonth.get(month);
        if (isDeepStrictEqual(leftOrder, rightOrder)) continue;
        const members = new Set(leftOrder);
        const original = previous && [...previous.keys()].filter(key => members.has(key));
        const editedSides = original?.length === leftOrder.length ? {
          local: !isDeepStrictEqual(leftOrder, original),
          drive: !isDeepStrictEqual(rightOrder, original),
        } : undefined;
        rows.push({ ...(editedSides && { editedSides }), key: month ? `order:${month}` : 'order', name: 'Display order', month, local: true, drive: true, fields: [{
          kind: 'order',
          label: 'Order',
          local: leftOrder.map(key => ({ ID: key, Name: left.get(key).name })),
          drive: rightOrder.map(key => ({ ID: key, Name: right.get(key).name })),
        }] });
      }
    }
    rows.sort((a, b) => (a.month ?? '').localeCompare(b.month ?? '') || a.name.localeCompare(b.name));
    return rows.length ? [{ name, rows }] : [];
  });
  const months = groups.flatMap(group => group.rows.flatMap(row =>
    [row.month, ...row.fields.map(field => field.month)].filter(Boolean))).sort();
  const monthNumber = value => Number(value.slice(0, 4)) * 12 + Number(value.slice(5));
  return { groups, showYear: months.length > 1 && monthNumber(months.at(-1)) - monthNumber(months[0]) >= 12 };
}

module.exports = { comparisonCopy, comparisonKeys, compareCopies };
