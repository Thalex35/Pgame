function lastMatchPublicationDate(year, month) {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  let latest = 0;
  for (let day = 1; day <= lastDay; day++) {
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    if ([2, 4, 6].includes(weekday)) latest = day;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(latest).padStart(2, "0")}`;
}

const cases = [
  [2026, 12, "2026-12-31"],
  [2027, 1, "2027-01-30"],
  [2028, 2, "2028-02-29"],
  [2026, 2, "2026-02-28"],
  [2027, 3, "2027-03-30"],
];

for (const [year, month, expected] of cases) {
  const actual = lastMatchPublicationDate(year, month);
  if (actual !== expected) {
    throw new Error(`Expected ${expected}, received ${actual} for ${year}-${month}`);
  }
}

function isCompletedMonth(targetYear, targetMonth, currentYear, currentMonth) {
  const targetStart = Date.UTC(targetYear, targetMonth - 1, 1);
  const currentStart = Date.UTC(currentYear, currentMonth - 1, 1);
  return targetStart < currentStart;
}

const eligibilityCases = [
  [2026, 11, 2026, 12, true],
  [2026, 12, 2026, 12, false],
  [2027, 1, 2026, 12, false],
];

for (const [targetYear, targetMonth, currentYear, currentMonth, expected] of eligibilityCases) {
  const actual = isCompletedMonth(targetYear, targetMonth, currentYear, currentMonth);
  if (actual !== expected) {
    throw new Error(`Monthly eligibility mismatch for ${targetYear}-${targetMonth}`);
  }
}

function parseMonthParameter(value, supplied = true) {
  if (!supplied) return null;
  if (typeof value !== "string" || value.length !== 7 || !/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  if (year < 1 || year > 9999) return false;
  return { year, month: Number(value.slice(5, 7)) };
}

const monthParameterCases = [
  ["2026-01", { year: 2026, month: 1 }],
  ["2026-12", { year: 2026, month: 12 }],
  ["2026-1", false],
  ["2026-01\n", false],
  ["2026-00", false],
  ["2026-13", false],
  ["26-12", false],
  [null, false],
  [202612, false],
  [undefined, null, false],
];

for (const [value, expected, supplied] of monthParameterCases) {
  const actual = parseMonthParameter(value, supplied);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Unexpected month parameter result for ${String(value)}`);
  }
}

console.log(`Monthly checks passed (${cases.length} scheduling, ${eligibilityCases.length} eligibility, ${monthParameterCases.length} month input cases).`);
