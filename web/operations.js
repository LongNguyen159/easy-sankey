const { operations } = require('../features/database/operations');

const reads = [
  'status', 'settings:list', 'history:list', 'tracking:metadata', 'state:export',
  'months:list', 'months:get', 'months:range', 'entries:search', 'entries:suggestNames',
  'entries:list', 'entries:get', 'envelopes:global', 'categories:list', 'categories:get',
  'fixedCosts:list', 'fixedCosts:get', 'tracking:list', 'tracking:get',
];
const writes = [
  'settings:set', 'history:append', 'history:cleanup', 'category:remove', 'state:restore',
  'state:reset', 'months:save', 'months:remove', 'entries:create', 'entries:update',
  'entries:delete', 'entries:reorder', 'envelopes:replace-global', 'categories:create',
  'categories:update', 'categories:delete', 'categories:reorder', 'categories:replace',
  'fixedCosts:create', 'fixedCosts:update', 'fixedCosts:delete', 'fixedCosts:reorder',
  'fixedCosts:replace', 'tracking:create', 'tracking:update', 'tracking:delete',
  'tracking:reorder', 'tracking:replace',
];

function flatten(tree) {
  return Object.values(tree).flatMap(value => value.run ? [value] : flatten(value));
}

const shared = new Map(flatten(operations).map(operation => [operation.channel.slice('database:'.length), operation]));
const webOperations = new Map([
  ...reads.map(name => [name, { operation: shared.get(name), write: false }]),
  ...writes.map(name => [name, { operation: shared.get(name), write: true }]),
]);
if ([...webOperations.values()].some(entry => !entry.operation)) throw new Error('Invalid web operation allowlist.');

module.exports = { webOperations };
