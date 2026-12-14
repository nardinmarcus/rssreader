const { naturalMonthKeys, seedFrozenDaily } = require('./periodical-rollup');

function seedEmptyFrozenDailyMonths(db, monthKeys, { startVolume = 1 } = {}) {
  let volumeNo = startVolume;
  for (const monthKey of monthKeys) {
    for (const periodKey of naturalMonthKeys(monthKey)) {
      seedFrozenDaily(db, {
        periodKey,
        volumeNo,
        sourceInputHash: `fixture-source:${periodKey}`,
        inputHash: `fixture-input:${periodKey}`,
      });
      volumeNo += 1;
    }
  }
}

module.exports = { seedEmptyFrozenDailyMonths };
