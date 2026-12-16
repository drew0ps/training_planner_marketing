#!/usr/bin/env node
/* Checks the arithmetic of landlordapp/de/nebenkosten.js against cases worked out by hand.
   Run: node scripts/test-nebenkosten.js   (any Node from 18 on; no dependencies)
   With --list it prints every case with the figure expected and the one the calculator gave.
   Amounts are in Rappen. */

"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const N = require(path.join(__dirname, "..", "landlordapp", "de", "nebenkosten.js"));

const rows = [];

/* Compares as text (BigInt and numbers alike) and remembers the figures for --list. */
function check(name, actual, expected) {
  assert.equal(String(actual), String(expected), name);
  rows.push([name, String(expected), String(actual)]);
}

const day = (text) => {
  const parsed = N.parseDay(text);
  assert.ok(parsed, `a day: ${text}`);
  return parsed;
};
const money = (text) => {
  const parsed = N.parseMoney(text);
  assert.equal(typeof parsed, "bigint", `an amount: ${text}`);
  return parsed;
};
const decimal = (text) => N.parseDecimal(text, 6);
const share = (part, whole, unit) => ({ part: decimal(part), whole: decimal(whole), unit });

function statement({ start, end, moveIn, moveOut, lines, fee, advances }) {
  return N.calculate({
    period: { start: day(start), end: day(end) },
    moveIn: moveIn ? day(moveIn) : null,
    moveOut: moveOut ? day(moveOut) : null,
    lines: lines.map((line) => ({
      label: line.label || "Position",
      total: money(line.total),
      share: line.share || null,
      split: line.split || "days",
      hotWater: !!line.hotWater,
    })),
    feePercent: fee ? N.parseDecimal(fee, 2) : null,
    advances: advances === undefined ? 0n : advances,
  });
}

/* The first line of a statement. */
const first = (input) => statement(input).lines[0];

const midyear = { start: "2025-07-01", end: "2026-06-30" };
const year2024 = { start: "2024-01-01", end: "2024-12-31" };
const heating = (extra) => ({ label: "Heizung", total: "10000.00", split: "table", ...extra });
const withHotWater = heating({ hotWater: true });
const plain = { total: "10000.00" };

// The month tables each add up to a year
check("table without hot water adds up to 1000", N.HEATING.reduce((a, b) => a + b, 0), 1000);
check("table with hot water adds up to 1000", N.HEATING_WITH_HOT_WATER.reduce((a, b) => a + b, 0), 1000);
for (const length of [28, 29, 30, 31]) {
  check(`the month unit divides by ${length}`, N.MONTH_UNIT % BigInt(length), 0);
}

// mietrechtspraxis' reading example: the statement runs to the end of June, the tenant leaves at
// the end of November and bears 24.5 % of the heating; the one moving in on 1 December bears
// 75.5 %. With hot water: July to November 3.7 + 3.6 + 3.7 + 9.5 + 10.7 = 31.2 %, and 68.8 % after.
{
  const leaving = { ...midyear, moveOut: "2025-11-30" };
  const arriving = { ...midyear, moveIn: "2025-12-01" };
  check("reading example, leaving end of November, no hot water: 24.5 % of 10'000.00",
        first({ ...leaving, lines: [heating()] }).tenant, 245000);
  check("reading example, leaving end of November, with hot water: 31.2 %",
        first({ ...leaving, lines: [withHotWater] }).tenant, 312000);
  check("reading example, moving in on 1 December, no hot water: 75.5 %",
        first({ ...arriving, lines: [heating()] }).tenant, 755000);
  check("reading example, moving in on 1 December, with hot water: 68.8 %",
        first({ ...arriving, lines: [withHotWater] }).tenant, 688000);
  const result = statement({ ...leaving, lines: [heating()] });
  const time = result.lines[0].time;
  check("reading example: the percentage as shown",
        N.formatPercent(time.numerator, time.denominator), "24.5");
  check("reading example: what stays with the landlord", result.uncovered, 755000);
}

// A move in the middle of a month: out on 15 October.
// No hot water: September 1.0 + October 10.0 × 15/31 = 1810/31 per mille of 10'000.00
//   = 1'810'000 / 31 Rappen = 58'387.096… → 583.87
// With hot water: 3.7 + 3.6 + 3.7 + 9.5 × 15/31 = 4835/31 per mille
//   = 4'835'000 / 31 Rappen = 155'967.74… → 1'559.68
// By days: 31 + 31 + 30 + 15 = 107 of 365 days → 1'000'000 × 107 / 365 = 293'150.68… → 2'931.51
{
  const midOctober = { ...midyear, moveOut: "2025-10-15" };
  check("mid-month move, no hot water", first({ ...midOctober, lines: [heating()] }).tenant, 58387);
  check("mid-month move, with hot water", first({ ...midOctober, lines: [withHotWater] }).tenant, 155968);
  const result = statement({ ...midOctober, lines: [plain] });
  check("mid-month move, by days: 107 of 365", result.lines[0].tenant, 293151);
  check("mid-month move: the tenancy's days", result.tenancyDays, 107);
  check("mid-month move: the period's days", result.periodDays, 365);
}

// A leap year's February: in on 15 February 2024, the calendar year as the period.
// Heating: February 14.5 × 15/29 = 7.5, March to December 68.0 → 75.5 % → 7'550.00
// By days: 366 − 31 − 14 = 321 of 366 → 1'000'000 × 321 / 366 = 877'049.18… → 8'770.49
{
  const midFebruary = { ...year2024, moveIn: "2024-02-15" };
  check("leap February, heating", first({ ...midFebruary, lines: [heating()] }).tenant, 755000);
  check("leap February, by days", first({ ...midFebruary, lines: [plain] }).tenant, 877049);
}

// A summer period weighs nothing in the table without hot water: by days instead.
// June 30 + July 15 = 45 of 92 days → 100'000 × 45 / 92 = 48'913.04… → 489.13
{
  const line = first({ start: "2026-06-01", end: "2026-08-31", moveOut: "2026-07-15",
                       lines: [{ total: "1000.00", split: "table" }] });
  check("a period without heating months falls back to days", line.tenant, 48913);
  check("…and says so", line.time.kind, "daysFallback");
}

// The whole period: the split makes no difference
{
  const result = statement({ ...midyear, lines: [heating(), { total: "1234.55" }] });
  check("whole period, heating line", result.lines[0].tenant, 1000000);
  check("whole period, other line", result.lines[1].tenant, 123455);
  check("whole period: nothing stays with the landlord", result.uncovered, 0);
  check("whole period: named as such", result.lines[0].time.kind, "whole");
}

// A tenancy that began before the period and ends after it is the whole period
check("a tenancy around the period is the whole period",
      first({ ...midyear, moveIn: "2020-01-01", moveOut: "2030-12-31", lines: [{ total: "500.00" }] }).tenant,
      50000);

// Keys and rounding half up
{
  const flat = (total, key) => first({ ...midyear, lines: [{ total, share: key }] }).flat;
  check("1 of 3 flats of 1'000.00 → 333.33", flat("1000.00", share("1", "3", "wohnungen")), 33333);
  check("1 of 3 flats of 1'000.01 → 333.34 (33'333.67 Rappen)",
        flat("1000.01", share("1", "3", "wohnungen")), 33334);
  check("half a Rappen rounds up: 1 of 2 of 0.05 → 0.03", flat("0.05", share("1", "2", "wohnungen")), 3);
  check("half a Rappen rounds up: 1 of 2 of 0.03 → 0.02", flat("0.03", share("1", "2", "wohnungen")), 2);
  // 500'000 × 7850 / 41225 = 95'209.21… → 952.09
  check("a key with decimals: 78.5 of 412.25 m² of 5'000.00",
        flat("5000.00", share("78.5", "412.25", "m2")), 95209);
}

// The page's example, line by line (the tenant leaves on 31 March 2026: 274 of 365 days;
// heating July to March 0 + 0 + 1 + 10 + 13.5 + 17 + 17.5 + 14.5 + 13.5 = 87 %)
const exampleLines = [
  { label: "Heizung", total: "9840.00", share: share("78", "412", "m2"), split: "table" },
  { label: "Wasser und Abwasser", total: "2150.40", share: share("2", "9", "personen") },
  { label: "Hauswartung", total: "3600.00", share: share("1", "6", "wohnungen") },
  { label: "Allgemeinstrom", total: "612.35", share: share("1", "6", "wohnungen") },
];
{
  const result = statement({
    ...midyear, moveOut: "2026-03-31", fee: "3", lines: exampleLines,
    advances: N.monthlyAdvances(money("250"), N.parseDecimal("9", 2)),
  });
  check("example: the tenancy's days", result.tenancyDays, 274);
  // 984'000 × 78 / 412 = 186'291.26…
  check("example: heating, the flat's amount", result.lines[0].flat, 186291);
  // 186'291 × 0.87 = 162'073.17
  check("example: heating, the tenant's amount (87 %)", result.lines[0].tenant, 162073);
  // 215'040 × 2 / 9 = 47'786.67 → 47'787; × 274 / 365 = 35'872.98… → 35'873
  check("example: water, the flat's amount", result.lines[1].flat, 47787);
  check("example: water, the tenant's amount", result.lines[1].tenant, 35873);
  // 60'000 × 274 / 365 = 45'041.09…
  check("example: caretaking, the tenant's amount", result.lines[2].tenant, 45041);
  // 61'235 / 6 = 10'205.83 → 10'206; × 274 / 365 = 7'661.49…
  check("example: common electricity, the flat's amount", result.lines[3].flat, 10206);
  check("example: common electricity, the tenant's amount", result.lines[3].tenant, 7661);
  check("example: the tenant's lines", result.subtotal, 250648);
  // 3 % of 250'648 = 7'519.44
  check("example: administration fee 3 %", result.fee, 7519);
  check("example: total", result.total, 258167);
  check("example: advances 9 × 250.00", result.advances, 225000);
  check("example: Nachzahlung 331.67", result.balance, 33167);
  check("example: what stays with the landlord", result.uncovered, 53636);
}

// Advances above the costs: a Guthaben (the same lines, 2'700.00 paid)
check("Guthaben: 2'581.67 − 2'700.00 = −118.33",
      statement({ ...midyear, moveOut: "2026-03-31", fee: "3", lines: exampleLines, advances: money("2700") })
        .balance, -11833);

// Advances
check("4.5 months of 150.00", N.monthlyAdvances(money("150"), N.parseDecimal("4.5", 2)), 67500);
check("12 months of 185.50", N.monthlyAdvances(money("185.50"), N.parseDecimal("12", 2)), 222600);

// The fee as a fraction of a percent: 3.5 % of 1'000.00 = 35.00
check("fee 3.5 %", statement({ ...midyear, fee: "3.5", lines: [{ total: "1000.00" }] }).fee, 3500);

// Typed amounts
check("1'234.50", N.parseMoney("1'234.50"), 123450);
check("1 234,5", N.parseMoney("1 234,5"), 123450);
check("1’000", N.parseMoney("1’000"), 100000);
check(".5", N.parseMoney(".5"), 50);
check("12.345 has too many decimals", N.parseMoney("12.345").error, "tooManyDecimals");
check("abc is no number", N.parseMoney("abc").error, "notANumber");
check("1,234.50 is refused as ambiguous", N.parseMoney("1,234.50").error, "notANumber");
check("-5 is refused", N.parseMoney("-5").error, "negative");
check("nothing typed", N.parseMoney("  ").error, "empty");

// Days
check("30 February is no day", N.parseDay("2026-02-30"), null);
check("29 February 2024 is a day", N.parseDay("2024-02-29").day, 29);
check("29 February 2026 is no day", N.parseDay("2026-02-29"), null);

// Shown
check("grouping", N.formatMoney(123456789n), "1’234’567.89");
check("below a franc", N.formatMoney(5n), "0.05");
check("below zero", N.formatMoney(-11833n), "−118.33");
check("a percentage with two decimals", N.formatPercent(107n, 365n), "29.32");
check("a whole percentage", N.formatPercent(87n, 100n), "87");

// The period offered at the start
{
  const december = { year: 2026, month: 12, day: 16 };
  check("mid-December 2026: July 2025", N.lastPeriod("midyear", december).start, "2025-07-01");
  check("mid-December 2026: to June 2026", N.lastPeriod("midyear", december).end, "2026-06-30");
  const march = { year: 2026, month: 3, day: 1 };
  check("March 2026: to June 2025", N.lastPeriod("midyear", march).end, "2025-06-30");
  check("the calendar year before", N.lastPeriod("calendar", december).start, "2025-01-01");
  const touched = N.monthsTouched(day("2025-07-01").number, day("2026-03-31").number);
  check("the months a tenancy touches", touched.length, 9);
}

if (process.argv.includes("--list")) {
  for (const [name, expected, actual] of rows) {
    console.log(`${name}\n    expected ${expected}, got ${actual}`);
  }
}
console.log(`${rows.length} checks passed`);
