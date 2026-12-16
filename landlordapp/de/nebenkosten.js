/* The Nebenkosten calculator of trainingplanner.pro/landlordapp/de/: a year's heating and service
   charges for one flat and one tenancy, worked out in the browser. Nothing is stored and nothing is
   sent anywhere. The rules are LandlordApp's own, so a statement made here and one made in the app
   agree to the Rappen:

   - Money is whole Rappen, in exact integers (BigInt), rounded half up to the Rappen. No rounding to
     five Rappen.
   - The accounting period runs from its first to its last day, both included.
   - A line's amount for the flat is the whole amount, or total × part / whole by its key.
   - The tenancy's part of the period is by days, or for heating by the month table of
     mietrechtspraxis/mp ("Verteilung der Heizkosten bei Mieterwechsel im Laufe der
     Abrechnungsperiode"), a month covered in part counting by its days. A period whose months weigh
     nothing in the table falls back to days.
   - What the tenancy doesn't cover stays with the landlord.
   - The administration fee is a percentage of the tenancy's lines; the balance is the total minus
     the advances: above zero a Nachzahlung, below zero a Guthaben.

   scripts/test-nebenkosten.js checks the arithmetic against cases worked out by hand. */

"use strict";

const Nebenkosten = (() => {
  /* Each month's share of a year's heating in per mille, January to December, for an installation
     without and with hot water (mietrechtspraxis/mp). Both add up to 1000. */
  const HEATING = [175, 145, 135, 95, 35, 0, 0, 0, 10, 100, 135, 170];
  const HEATING_WITH_HOT_WATER = [136, 121, 115, 93, 56, 37, 37, 36, 37, 95, 107, 130];

  /* The smallest number every month length (28, 29, 30, 31) divides, so that a day of any month is a
     whole number of units and no fraction appears before the last division. */
  const MONTH_UNIT = 377580n;

  const DAY_MS = 86400000;

  function isLeapYear(year) {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  }

  /* month: 1 to 12 */
  function daysInMonth(year, month) {
    if (month === 2) return isLeapYear(year) ? 29 : 28;
    return [4, 6, 9, 11].includes(month) ? 30 : 31;
  }

  /* A day as a count of days, so that two days subtract. */
  function dayNumber(year, month, day) {
    return Math.round(Date.UTC(year, month - 1, day) / DAY_MS);
  }

  /* "2026-06-30" as { year, month, day, number }; null when it isn't a day of the calendar. */
  function parseDay(text) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || "").trim());
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (year < 1900 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
    return { year, month, day, number: dayNumber(year, month, day) };
  }

  function isoDay(year, month, day) {
    const two = (number) => String(number).padStart(2, "0");
    return String(year).padStart(4, "0") + "-" + two(month) + "-" + two(day);
  }

  /* A typed number as { n, s }, meaning n / 10^s, exactly. Spaces and apostrophes group, a point or
     a comma is the decimal separator. Returns { error } for anything else: "empty", "notANumber",
     "tooManyDecimals", "negative". */
  function parseDecimal(text, maxDecimals) {
    const cleaned = String(text == null ? "" : text).replace(/[\s'’`]/g, "").replace(",", ".");
    if (cleaned === "") return { error: "empty" };
    if (/^[-−]/.test(cleaned)) return { error: "negative" };
    if (!/^\d*(\.\d*)?$/.test(cleaned) || cleaned === ".") return { error: "notANumber" };
    const [whole, fractionTyped = ""] = cleaned.split(".");
    const fraction = fractionTyped.replace(/0+$/, "");
    if (fraction.length > maxDecimals) return { error: "tooManyDecimals" };
    return { n: BigInt((whole || "0") + fraction), s: fraction.length };
  }

  /* A typed amount in Rappen (BigInt), or { error }. */
  function parseMoney(text) {
    const decimal = parseDecimal(text, 2);
    if (decimal.error) return decimal;
    return decimal.n * 10n ** BigInt(2 - decimal.s);
  }

  /* numerator / denominator rounded half up; both zero or above, the denominator above zero. */
  function divRound(numerator, denominator) {
    return (2n * numerator + denominator) / (2n * denominator);
  }

  /* Rappen as "1’234.50", the way amounts are written in Switzerland; a minus in front below zero. */
  function formatMoney(rappen) {
    const negative = rappen < 0n;
    const magnitude = negative ? -rappen : rappen;
    const francs = (magnitude / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, "’");
    const cents = (magnitude % 100n).toString().padStart(2, "0");
    return (negative ? "−" : "") + francs + "." + cents;
  }

  /* numerator / denominator as a percentage with up to two decimals: "24.5", "31.2", "75.07". */
  function formatPercent(numerator, denominator) {
    if (denominator === 0n) return "0";
    const hundredths = divRound(numerator * 10000n, denominator);
    const text = (hundredths / 100n).toString() + "." + (hundredths % 100n).toString().padStart(2, "0");
    return text.replace(/\.?0+$/, "");
  }

  /* { n, s } as it was typed, without trailing zeros: "78.5". */
  function formatDecimal(decimal) {
    const digits = decimal.n.toString().padStart(decimal.s + 1, "0");
    if (decimal.s === 0) return digits;
    return digits.slice(0, -decimal.s) + "." + digits.slice(-decimal.s);
  }

  /* The days two spans share, both given by their first and last day number, ends included. */
  function overlapDays(firstA, lastA, firstB, lastB) {
    return Math.max(0, Math.min(lastA, lastB) - Math.max(firstA, firstB) + 1);
  }

  /* The tenancy's time inside the period: { first, last, days }, days 0 when they don't meet. A
     missing move-in or move-out day means the period's own. */
  function tenancyInPeriod(period, moveIn, moveOut) {
    const first = Math.max(period.start.number, moveIn ? moveIn.number : period.start.number);
    const last = Math.min(period.end.number, moveOut ? moveOut.number : period.end.number);
    return { first, last, days: Math.max(0, last - first + 1) };
  }

  /* The calendar months a span of days touches, each with its year, month and length. */
  function monthsTouched(firstNumber, lastNumber) {
    const months = [];
    if (lastNumber < firstNumber) return months;
    const first = new Date(firstNumber * DAY_MS);
    const last = new Date(lastNumber * DAY_MS);
    let year = first.getUTCFullYear();
    let month = first.getUTCMonth() + 1;
    const endYear = last.getUTCFullYear();
    const endMonth = last.getUTCMonth() + 1;
    while (year < endYear || (year === endYear && month <= endMonth)) {
      const length = daysInMonth(year, month);
      months.push({ year, month, length, first: dayNumber(year, month, 1),
                    last: dayNumber(year, month, length) });
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }
    return months;
  }

  /* The tenancy's part of the period for one line, as a fraction of whole numbers.
     split: "days" or "table"; hotWater picks the table with hot water.
     Returns { numerator, denominator, kind }, kind being "whole" (the tenancy covers the period),
     "days", "table" or "daysFallback" (the table was asked for, but the period's months weigh
     nothing in it). */
  function timeShare(period, tenancy, split, hotWater) {
    const periodDays = period.end.number - period.start.number + 1;
    const byDays = { numerator: BigInt(tenancy.days), denominator: BigInt(periodDays) };
    if (tenancy.days === periodDays) return { ...byDays, kind: "whole" };
    if (split !== "table") return { ...byDays, kind: "days" };

    const weights = hotWater ? HEATING_WITH_HOT_WATER : HEATING;
    let periodWeight = 0n;
    let tenancyWeight = 0n;
    const first = period.start.number;
    const last = period.end.number;
    for (const month of monthsTouched(first, last)) {
      const unit = BigInt(weights[month.month - 1]) * (MONTH_UNIT / BigInt(month.length));
      periodWeight += unit * BigInt(overlapDays(first, last, month.first, month.last));
      if (tenancy.days > 0) {
        tenancyWeight += unit * BigInt(overlapDays(tenancy.first, tenancy.last, month.first, month.last));
      }
    }
    if (periodWeight === 0n) return { ...byDays, kind: "daysFallback" };
    return { numerator: tenancyWeight, denominator: periodWeight, kind: "table" };
  }

  /* The whole statement.
     input: {
       period: { start, end }            days from parseDay
       moveIn, moveOut                   days from parseDay, or null for the period's own
       lines: [{ label, total,           total in Rappen (BigInt)
                 share,                  null for the whole amount, or { part, whole, unit } with
                                         part and whole from parseDecimal
                 split, hotWater }]      "days" or "table"; hot water for the table
       feePercent                        from parseDecimal, or null
       advances                          in Rappen (BigInt)
     }
     Every amount returned is in Rappen (BigInt). */
  function calculate(input) {
    const period = input.period;
    const periodDays = period.end.number - period.start.number + 1;
    const tenancy = tenancyInPeriod(period, input.moveIn, input.moveOut);

    let subtotal = 0n;
    let uncovered = 0n;
    const lines = input.lines.map((line) => {
      const flat = line.share
        ? divRound(line.total * line.share.part.n * 10n ** BigInt(line.share.whole.s),
                   line.share.whole.n * 10n ** BigInt(line.share.part.s))
        : line.total;
      const time = timeShare(period, tenancy, line.split, line.hotWater);
      const tenant = divRound(flat * time.numerator, time.denominator);
      subtotal += tenant;
      uncovered += flat - tenant;
      return { label: line.label, total: line.total, share: line.share, flat, time,
               hotWater: !!line.hotWater, tenant, landlord: flat - tenant };
    });

    const fee = input.feePercent
      ? divRound(subtotal * input.feePercent.n, 100n * 10n ** BigInt(input.feePercent.s))
      : 0n;
    const total = subtotal + fee;
    const advances = input.advances || 0n;
    return { periodDays, tenancyDays: tenancy.days, tenancy, lines, subtotal, uncovered, fee, total, advances,
             balance: total - advances };
  }

  /* The advances when they are a monthly amount times the months paid (months from parseDecimal). */
  function monthlyAdvances(monthly, months) {
    return divRound(monthly * months.n, 10n ** BigInt(months.s));
  }

  /* The last accounting period that is over on a day: "midyear" for 1 July to 30 June, "calendar"
     for the calendar year. today: { year, month, day }. */
  function lastPeriod(kind, today) {
    if (kind === "calendar") {
      return { start: isoDay(today.year - 1, 1, 1), end: isoDay(today.year - 1, 12, 31) };
    }
    const endYear = today.month >= 7 ? today.year : today.year - 1;
    return { start: isoDay(endYear - 1, 7, 1), end: isoDay(endYear, 6, 30) };
  }

  return {
    HEATING, HEATING_WITH_HOT_WATER, MONTH_UNIT,
    daysInMonth, parseDay, parseDecimal, parseMoney, divRound, formatMoney, formatPercent, formatDecimal,
    tenancyInPeriod, monthsTouched, timeShare, calculate, monthlyAdvances, lastPeriod,
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = Nebenkosten;
}

/* The page: reads the form, shows the statement, and offers it for printing. */

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => {
    const form = document.getElementById("nk-form");
    if (!form) return;

    const N = Nebenkosten;
    const $ = (id) => document.getElementById(id);
    const linesBox = $("nk-lines");
    const template = $("nk-line-template");
    let lineCount = 0;
    /* The months field follows the tenancy until someone types in it. */
    let monthsTouchedByUser = false;

    const messages = {
      empty: "Bitte einen Betrag eingeben.",
      notANumber: "Das ist keine Zahl.",
      tooManyDecimals: "Höchstens zwei Stellen nach dem Punkt.",
      negative: "Bitte einen Betrag ab null eingeben.",
    };

    const unitTexts = {
      m2: (part, whole) => `${part} von ${whole}\u00a0m²`,
      zimmer: (part, whole) => `${part} von ${whole} Zimmern`,
      wohnungen: (part, whole) => `${part} von ${whole} Wohnungen`,
      personen: (part, whole) => `${part} von ${whole} Personen`,
      wertquote: (part, whole) => `Wertquote ${part} von ${whole}`,
      verbrauch: (part, whole) => `Verbrauch ${part} von ${whole}`,
    };

    function longDay(day) {
      const months = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September",
                      "Oktober", "November", "Dezember"];
      return `${day.day}. ${months[day.month - 1]} ${day.year}`;
    }

    function dayFromNumber(number) {
      const date = new Date(number * 86400000);
      return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), number };
    }

    function setError(field, text) {
      const box = field.closest(".field") || field.parentElement;
      let note = box.querySelector(".error");
      field.setAttribute("aria-invalid", text ? "true" : "false");
      if (!text) {
        if (note) note.remove();
        return;
      }
      if (!note) {
        note = document.createElement("p");
        note.className = "error";
        box.appendChild(note);
      }
      note.textContent = text;
    }

    /* A heating line starts on the month table, with hot water when its name says so; any other
       line by days. Only until the split is chosen by hand. */
    function applySplitDefault(row) {
      if (row.dataset.splitChosen === "yes") return;
      const label = row.querySelector(".nk-label").value.toLowerCase();
      const heating = label.includes("heiz");
      row.querySelector(".nk-split").value = heating ? "table" : "days";
      row.querySelector(".nk-hotwater").checked = heating && label.includes("warmwasser");
    }

    function syncRow(row) {
      const shared = row.querySelector(".nk-share-kind").value === "part";
      row.querySelector(".nk-share-fields").hidden = !shared;
      const table = row.querySelector(".nk-split").value === "table";
      row.querySelector(".nk-hotwater-field").hidden = !table;
    }

    function addLine(values) {
      lineCount += 1;
      const row = template.content.firstElementChild.cloneNode(true);
      /* Every label points at its own field */
      row.querySelectorAll("[data-id]").forEach((element) => {
        element.id = `nk-line-${lineCount}-${element.dataset.id}`;
      });
      row.querySelectorAll("[data-for]").forEach((element) => {
        element.htmlFor = `nk-line-${lineCount}-${element.dataset.for}`;
      });
      const set = (selector, value) => {
        if (value !== undefined) row.querySelector(selector).value = value;
      };
      const given = values || {};
      set(".nk-label", given.label);
      set(".nk-total", given.total);
      set(".nk-share-kind", given.part !== undefined ? "part" : "whole");
      set(".nk-part", given.part);
      set(".nk-whole", given.whole);
      set(".nk-unit", given.unit);
      applySplitDefault(row);
      if (given.split) {
        row.querySelector(".nk-split").value = given.split;
        row.querySelector(".nk-hotwater").checked = !!given.hotWater;
        row.dataset.splitChosen = "yes";
      }
      syncRow(row);
      linesBox.appendChild(row);
      return row;
    }

    function clearLines() {
      linesBox.replaceChildren();
    }

    function setPeriod(kind) {
      const now = new Date();
      const today = { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
      const period = N.lastPeriod(kind, today);
      $("nk-start").value = period.start;
      $("nk-end").value = period.end;
    }

    function loadExample() {
      $("nk-start").value = "2025-07-01";
      $("nk-end").value = "2026-06-30";
      $("nk-movein").value = "";
      $("nk-moveout").value = "2026-03-31";
      clearLines();
      addLine({ label: "Heizung", total: "9840.00", part: "78", whole: "412", unit: "m2" });
      addLine({ label: "Wasser und Abwasser", total: "2150.40", part: "2", whole: "9", unit: "personen" });
      addLine({ label: "Hauswartung", total: "3600.00", part: "1", whole: "6", unit: "wohnungen" });
      addLine({ label: "Allgemeinstrom", total: "612.35", part: "1", whole: "6", unit: "wohnungen" });
      $("nk-fee").value = "3";
      $("nk-advance-mode-monthly").checked = true;
      $("nk-monthly").value = "250";
      monthsTouchedByUser = false;
      $("nk-party-landlord").value = "Anna Keller";
      $("nk-party-tenant").value = "Ben Roth";
      $("nk-party-object").value = "Seestrasse 12, 8002 Zürich, 3.5 Zimmer, 2. OG";
      update();
    }

    /* label: the column's name, which a phone shows in front of the value */
    function cell(text, className, label) {
      const element = document.createElement("td");
      element.textContent = text;
      if (className) element.className = className;
      if (label) element.dataset.label = label;
      return element;
    }

    function totalRow(label, amount, className) {
      const row = document.createElement("tr");
      if (className) row.className = className;
      const head = document.createElement("th");
      head.scope = "row";
      head.colSpan = 5;
      head.textContent = label;
      row.append(head, cell(amount, "num"));
      return row;
    }

    function timeText(line, result) {
      const time = line.time;
      const percent = N.formatPercent(time.numerator, time.denominator) + "\u00a0%";
      const days = `${result.tenancyDays} von ${result.periodDays} Tagen`;
      switch (time.kind) {
        case "whole": return "ganze Periode";
        case "table": return `${percent} nach Heiztabelle ${line.hotWater ? "mit" : "ohne"} Warmwasser`;
        case "daysFallback":
          return `${percent} (${days}); die Heiztabelle hat für diese Periode kein Gewicht`;
        default: return `${percent} (${days})`;
      }
    }

    function update() {
      const start = N.parseDay($("nk-start").value);
      const end = N.parseDay($("nk-end").value);
      const moveInText = $("nk-movein").value;
      const moveOutText = $("nk-moveout").value;
      const moveIn = moveInText ? N.parseDay(moveInText) : null;
      const moveOut = moveOutText ? N.parseDay(moveOutText) : null;
      let valid = true;

      setError($("nk-end"), "");
      setError($("nk-moveout"), "");
      if (!start || !end) {
        setError($("nk-end"), "Bitte Beginn und Ende der Abrechnungsperiode angeben.");
        valid = false;
      } else if (end.number < start.number) {
        setError($("nk-end"), "Das Ende liegt vor dem Beginn.");
        valid = false;
      }
      let tenancy = null;
      if (valid) {
        tenancy = N.tenancyInPeriod({ start, end }, moveIn, moveOut);
        if (moveIn && moveOut && moveOut.number < moveIn.number) {
          setError($("nk-moveout"), "Der Auszug liegt vor dem Einzug.");
          valid = false;
        } else if (tenancy.days === 0) {
          setError($("nk-moveout"), "Die Mietdauer liegt ausserhalb der Abrechnungsperiode.");
          valid = false;
        }
      }

      /* The months paid follow the tenancy until typed */
      if (valid && !monthsTouchedByUser) {
        $("nk-months").value = String(N.monthsTouched(tenancy.first, tenancy.last).length);
      }

      const lines = [];
      linesBox.querySelectorAll(".nk-line").forEach((row) => {
        syncRow(row);
        const totalField = row.querySelector(".nk-total");
        const partField = row.querySelector(".nk-part");
        const wholeField = row.querySelector(".nk-whole");
        setError(totalField, "");
        setError(wholeField, "");
        if (totalField.value.trim() === "") return;
        const total = N.parseMoney(totalField.value);
        if (typeof total !== "bigint") {
          setError(totalField, messages[total.error]);
          valid = false;
          return;
        }
        let share = null;
        if (row.querySelector(".nk-share-kind").value === "part") {
          const part = N.parseDecimal(partField.value, 6);
          const whole = N.parseDecimal(wholeField.value, 6);
          if (part.error || whole.error) {
            setError(wholeField, "Bitte den Anteil der Wohnung und das Ganze als Zahlen eingeben.");
            valid = false;
            return;
          }
          if (whole.n === 0n) {
            setError(wholeField, "Das Ganze muss grösser als null sein.");
            valid = false;
            return;
          }
          /* part / whole above 1 */
          if (part.n * 10n ** BigInt(whole.s) > whole.n * 10n ** BigInt(part.s)) {
            setError(wholeField, "Der Anteil der Wohnung ist grösser als das Ganze.");
            valid = false;
            return;
          }
          share = { part, whole, unit: row.querySelector(".nk-unit").value };
        }
        lines.push({
          label: row.querySelector(".nk-label").value.trim() || "Position",
          total, share,
          split: row.querySelector(".nk-split").value,
          hotWater: row.querySelector(".nk-hotwater").checked,
        });
      });

      setError($("nk-fee"), "");
      let feePercent = null;
      if ($("nk-fee").value.trim() !== "") {
        feePercent = N.parseDecimal($("nk-fee").value, 2);
        if (feePercent.error || feePercent.n > 100n * 10n ** BigInt(feePercent.s)) {
          setError($("nk-fee"), "Bitte einen Prozentsatz zwischen 0 und 100 eingeben.");
          valid = false;
          feePercent = null;
        }
      }

      const monthlyMode = $("nk-advance-mode-monthly").checked;
      $("nk-advance-monthly-fields").hidden = !monthlyMode;
      $("nk-advance-total-fields").hidden = monthlyMode;
      setError($("nk-monthly"), "");
      setError($("nk-months"), "");
      setError($("nk-advance-total"), "");
      let advances = 0n;
      if (monthlyMode) {
        if ($("nk-monthly").value.trim() !== "") {
          const monthly = N.parseMoney($("nk-monthly").value);
          const months = N.parseDecimal($("nk-months").value, 2);
          if (typeof monthly !== "bigint") {
            setError($("nk-monthly"), messages[monthly.error]);
            valid = false;
          } else if (months.error) {
            setError($("nk-months"), "Bitte die Anzahl bezahlter Monate eingeben.");
            valid = false;
          } else {
            advances = N.monthlyAdvances(monthly, months);
          }
        }
      } else if ($("nk-advance-total").value.trim() !== "") {
        const typed = N.parseMoney($("nk-advance-total").value);
        if (typeof typed !== "bigint") {
          setError($("nk-advance-total"), messages[typed.error]);
          valid = false;
        } else {
          advances = typed;
        }
      }

      const sheet = $("nk-sheet");
      const waiting = $("nk-waiting");
      if (!valid || lines.length === 0) {
        sheet.hidden = true;
        waiting.hidden = false;
        waiting.textContent = valid
          ? "Geben Sie bei mindestens einer Kostenposition einen Betrag ein, " +
            "dann erscheint hier die Abrechnung."
          : "Bitte prüfen Sie die markierten Felder, dann erscheint hier die Abrechnung.";
        return;
      }

      const result = N.calculate({ period: { start, end }, moveIn, moveOut, lines, feePercent, advances });

      /* Who and what */
      const parties = [
        ["nk-out-landlord", $("nk-party-landlord").value.trim()],
        ["nk-out-tenant", $("nk-party-tenant").value.trim()],
        ["nk-out-object", $("nk-party-object").value.trim()],
      ];
      for (const [id, text] of parties) {
        $(id).textContent = text;
        $(id).closest("div").hidden = text === "";
      }
      $("nk-out-period").textContent = `${longDay(start)} bis ${longDay(end)} (${result.periodDays} Tage)`;
      const wholePeriod = result.tenancyDays === result.periodDays;
      $("nk-out-tenancy").textContent = wholePeriod
        ? "ganze Abrechnungsperiode"
        : `${longDay(dayFromNumber(result.tenancy.first))} bis ` +
          `${longDay(dayFromNumber(result.tenancy.last))} ` +
          `(${result.tenancyDays} von ${result.periodDays} Tagen)`;

      /* The lines */
      const body = $("nk-out-lines");
      body.replaceChildren();
      for (const line of result.lines) {
        const row = document.createElement("tr");
        const head = document.createElement("th");
        head.scope = "row";
        head.textContent = line.label;
        const key = line.share
          ? unitTexts[line.share.unit](N.formatDecimal(line.share.part), N.formatDecimal(line.share.whole))
          : "ganzer Betrag";
        row.append(head, cell(N.formatMoney(line.total), "num", "Gesamtkosten"), cell(key, "", "Schlüssel"),
                   cell(N.formatMoney(line.flat), "num", "Anteil Wohnung"),
                   cell(timeText(line, result), "", "Mietdauer"),
                   cell(N.formatMoney(line.tenant), "num", "Anteil Mieterschaft"));
        body.appendChild(row);
      }

      /* The sums */
      const foot = $("nk-out-totals");
      foot.replaceChildren();
      foot.appendChild(totalRow("Zwischentotal Mieterschaft", N.formatMoney(result.subtotal)));
      if (result.fee > 0n || feePercent && feePercent.n > 0n) {
        foot.appendChild(totalRow(`Verwaltungshonorar ${N.formatDecimal(feePercent)}\u00a0%`,
                                  N.formatMoney(result.fee)));
      }
      foot.appendChild(totalRow("Total Heiz- und Nebenkosten", N.formatMoney(result.total), "strong"));
      foot.appendChild(totalRow("Geleistete Akontozahlungen", N.formatMoney(-result.advances)));
      const balanceLabel = result.balance > 0n ? "Nachzahlung der Mieterschaft"
        : result.balance < 0n ? "Guthaben der Mieterschaft" : "Saldo";
      const magnitude = result.balance < 0n ? -result.balance : result.balance;
      foot.appendChild(totalRow(balanceLabel, N.formatMoney(magnitude), "balance-row"));

      /* The result in a line */
      const kind = result.balance > 0n ? "Nachzahlung" : result.balance < 0n ? "Guthaben" : "Ausgeglichen";
      $("nk-out-kind").textContent = kind;
      $("nk-out-balance").textContent = "CHF " + N.formatMoney(magnitude);
      $("nk-out-explained").textContent = result.balance > 0n
        ? "Die Kosten liegen über den Akontozahlungen: Die Mieterschaft zahlt den Betrag nach."
        : result.balance < 0n
          ? "Die Akontozahlungen liegen über den Kosten: Die Mieterschaft erhält den Betrag zurück."
          : "Kosten und Akontozahlungen gleichen sich aus.";

      const uncovered = $("nk-out-uncovered");
      uncovered.hidden = result.uncovered === 0n;
      uncovered.textContent = "Nicht von dieser Mieterschaft gedeckt und bei der Vermieterin oder dem " +
        `Vermieter (Leerstand oder andere Mietparteien): CHF ${N.formatMoney(result.uncovered)}.`;
      $("nk-out-due").hidden = result.balance <= 0n;

      waiting.hidden = true;
      sheet.hidden = false;
    }

    /* Events */
    form.addEventListener("submit", (event) => event.preventDefault());
    form.addEventListener("input", (event) => {
      const target = event.target;
      const row = target.closest(".nk-line");
      if (row && target.classList.contains("nk-label")) applySplitDefault(row);
      if (row && (target.classList.contains("nk-split") || target.classList.contains("nk-hotwater"))) {
        row.dataset.splitChosen = "yes";
      }
      if (target.id === "nk-months") monthsTouchedByUser = true;
      update();
    });
    form.addEventListener("change", update);
    form.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button) return;
      if (button.classList.contains("nk-remove")) {
        button.closest(".nk-line").remove();
        update();
      } else if (button.id === "nk-add") {
        const row = addLine();
        update();
        row.querySelector(".nk-label").focus();
      } else if (button.dataset.period) {
        setPeriod(button.dataset.period);
        update();
      } else if (button.id === "nk-whole-period") {
        $("nk-movein").value = "";
        $("nk-moveout").value = "";
        update();
      } else if (button.id === "nk-example") {
        loadExample();
      }
    });
    $("nk-print").addEventListener("click", () => window.print());

    /* The start: last year's July to June, three usual lines, or the example when the address asks */
    setPeriod("midyear");
    addLine({ label: "Heizung" });
    addLine({ label: "Wasser und Abwasser" });
    addLine({ label: "Hauswartung" });
    if (new URLSearchParams(window.location.search).has("beispiel")) {
      loadExample();
    } else {
      update();
    }
  });

  /* The beta's sign-up: the public TestFlight link is the body's data-testflight. While it is empty
     the button stays hidden and the line beside it says the beta starts soon. */
  document.addEventListener("DOMContentLoaded", () => {
    const link = (document.body.dataset.testflight || "").trim();
    if (!link) return;
    document.querySelectorAll("[data-beta-button]").forEach((row) => {
      row.querySelector("a").href = link;
      row.hidden = false;
    });
    document.querySelectorAll("[data-beta-soon]").forEach((line) => {
      line.hidden = true;
    });
  });
}
