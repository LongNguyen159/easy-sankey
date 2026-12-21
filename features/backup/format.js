const { createHash } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const defaults = require('../database/default-categories.json');

const deviceKeys = ['themeSettings', 'entryView', 'fixCostSort'];

function digest(data) {
  const syncable = { ...data };
  // History retention can run on a read-only launch.
  for (const key of [...deviceKeys, 'logs', 'appVersion', 'firstTime']) delete syncable[key];
  return createHash('sha256').update(JSON.stringify(syncable)).digest('hex');
}

function hasUserData(data) {
  return Object.keys(data.monthlyData).length > 0 || data.fixCosts.length > 0 ||
    !!data.globalEnvelopes?.length || !!data.essentialCategories.length ||
    !!data.trackedCategories.targetSurplus || !!data.trackedCategories.avgIncome ||
    !!data.trackedCategories.trackingCategories.length ||
    (!!data.expenseCategories.length && !isDeepStrictEqual(data.expenseCategories, defaults));
}

function backupText(data) {
  const backup = { ...data };
  delete backup.appVersion;
  delete backup.firstTime;
  return JSON.stringify({ app: 'easy-sankey', version: 2, type: 'full', data: backup }, null, 2);
}

module.exports = { deviceKeys, digest, hasUserData, backupText };
