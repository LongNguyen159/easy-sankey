const { sourceData } = require("./import-export");

function parseBackup(text, drive = false) {
  const payload = JSON.parse(text);
  if (payload?.app !== "easy-sankey" || ![1, 2].includes(payload.version) || payload.type !== "full")
    throw new Error("Invalid backup.");
  if (drive && payload.version === 2) {
    // Sync only publishes complete v2 exports. Refuse a truncated, sparse document
    // before import defaults can turn it into an apparently valid empty dataset.
    const data = payload.data;
    if (!Array.isArray(data?.expenseCategories) || !Array.isArray(data?.fixCosts) ||
        !data.monthlyData || !data.logs || !Array.isArray(data.trackedCategories?.trackingCategories) ||
        !Array.isArray(data.essentialCategories)) throw new Error("Incomplete Drive backup.");
  }
  return sourceData(payload.data);
}

module.exports = { parseBackup };
