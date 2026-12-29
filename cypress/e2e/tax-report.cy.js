const loginPage = require("../pages/LoginPage");
const storeDirectoryPage = require("../pages/StoreDirectoryPage");
const taxReportPage = require("../pages/TaxReportPage");
const salesSummaryPage = require("../pages/SalesSummaryPage");
const { buildHtml, injectLogStyles, logRow, formatLine, assertNoMismatches } = require("../reports/reconciliationReport");

// Tax report (user, 29 Dec 2026) - a stand-alone spec, not part of any suite
// (npm run test:tax-report). Only reads data. For every date range:
//
//   Reporting > Taxes (New)      Overall Sales Summary
//   Total Tax Collected       =  Total Tax Collected
//   Non-Taxable Sales         =  Non-Taxable Sales
//
// with the same outlets on both pages: all of them, then each one alone.
// Also: each page shows what its API sent, and all outlets = the single
// outlets added up.
//
// Both figures come from the same backend calculation, so this proves the two
// pages agree - not that the tax itself is right.
//
// Test server by default. Another server / store: taxSiteUrl, taxStore and
// taxMerchantId in cypress.env.json (or --env).
const SITE = (Cypress.env("taxSiteUrl") || "https://admin-panel-test.quickvee.us").replace(/\/$/, "");
const STORE = Cypress.env("taxStore") || "storeb";
const MERCHANT_ID = Cypress.env("taxMerchantId") || "BIL2215335CA";
Cypress.config("baseUrl", SITE);

const TAX_API = /\/api\/reports\/tax_report_fact/;
const SUMMARY_API = /\/api\/reports\/sales_report_api_fact/;

const FIGURES = [
  { key: "totalTaxCollected", label: "Total Tax Collected" },
  { key: "nonTaxableSales", label: "Non-Taxable Sales" },
];

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const daysAgo = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
};

// A page without a preset of that name gets the dates in its calendars.
function dateRanges() {
  const now = new Date();
  const range = (label, start, end) => ({ label, startDate: iso(start), endDate: iso(end) });
  return [
    range("Today", now, now),
    range("Yesterday", daysAgo(1), daysAgo(1)),
    range("Last 7 Days", daysAgo(6), now),
    range("Last 30 Days", daysAgo(29), now),
    range("Last month", new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 0)),
  ];
}

const num = (v) => Number(v || 0);
const cents = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? null : Math.round(Number(v) * 100));
const idsOf = (value) => String(value || "").split(",").map((s) => s.trim()).filter(Boolean).sort();

function parseFields(body) {
  const text = typeof body === "string" ? body : new TextDecoder().decode(body);
  const fields = {};
  for (const m of text.matchAll(/name="([^"]+)"\r?\n\r?\n([^\r\n]*)/g)) fields[m[1]] = m[2];
  return fields;
}

// Every answered call, collected as it comes in. The pages reload on each
// preset and outlet click and cancel the call before it, so the one that
// counts is found by its dates and outlets, not by its order.
let calls = [];
function collectCalls() {
  calls = [];
  [TAX_API, SUMMARY_API].forEach((api) =>
    cy.intercept({ method: "POST", url: api }, (req) => {
      const fields = parseFields(req.body);
      req.continue((res) => {
        calls.push({ api, fields, status: res.statusCode, body: typeof res.body === "string" ? JSON.parse(res.body) : res.body });
      });
    })
  );
}

// The latest answered `api` call for `range` that `isWanted(outletIds)`
// accepts, among those after `from`; waits up to a minute for it.
function waitForCall(api, range, isWanted, from, what, msLeft = 60000) {
  const call = calls
    .slice(from)
    .reverse()
    .find(
      (c) =>
        c.api === api && c.fields.start_date === range.startDate && c.fields.end_date === range.endDate && isWanted(idsOf(c.fields.outlet_ids))
    );
  if (call) return cy.wrap(call, { log: false });
  if (msLeft <= 0) throw new Error(`No ${what} answer for ${range.startDate} to ${range.endDate}.`);
  return cy.wait(500, { log: false }).then(() => waitForCall(api, range, isWanted, from, what, msLeft - 500));
}

// The two figures as the API sent them. "No Data found." (status false) is
// $0.00; any other failure is an error, not a zero.
function apiTotals(call, what) {
  const { body } = call;
  const result = body.result || {};
  if (call.status !== 200 || (body.status !== true && !/no data/i.test(body.message || ""))) {
    throw new Error(`${what} API failed: HTTP ${call.status}, ${body.message || JSON.stringify(body).slice(0, 200)}`);
  }
  return {
    totalTaxCollected: (result.taxes || []).reduce((sum, t) => sum + num(t.total_collected_tax) - num(t.total_refunded_tax), 0),
    nonTaxableSales: num(result.non_taxable_total),
  };
}

// Reads the page until it shows what its API sent, for up to 15s - right
// after a reload it can still show the previous result. What it shows at the
// end is returned either way, so a page that never does is a mismatch.
function readSettled(read, api, triesLeft = 15) {
  return read().then((raw) => {
    const shown = { ...raw };
    if (raw.noData) FIGURES.forEach(({ key }) => (shown[key] = 0));
    // Taxes (New) leaves the row out when the total is zero.
    else if (raw.totalTaxCollected === null && raw.nonTaxableSales !== null && cents(api.totalTaxCollected) === 0) shown.totalTaxCollected = 0;
    if (triesLeft <= 1 || FIGURES.every(({ key }) => cents(shown[key]) === cents(api[key]))) return shown;
    return cy.wait(1000, { log: false }).then(() => readSettled(read, api, triesLeft - 1));
  });
}

const PAGES = {
  tax: {
    name: "Taxes (New)",
    api: TAX_API,
    page: taxReportPage,
    selectAll: () => taxReportPage.selectAllOutletsAndSearch(),
    selectOnly: (name) => taxReportPage.selectOnlyOutletAndSearch(name),
    read: () => taxReportPage.totals(),
  },
  summary: {
    name: "Sales Summary",
    api: SUMMARY_API,
    page: salesSummaryPage,
    selectAll: () => salesSummaryPage.selectAllStoresAndSearch(),
    selectOnly: (name) => salesSummaryPage.selectOnlyStoreAndSearch(name),
    read: () => salesSummaryPage.taxTotals(),
  },
};

function openWithDates(source, range) {
  source.page.visit();
  source.page.hasPreset(range.label).then((has) => {
    if (has) source.page.selectPreset(range.label);
    else source.page.selectDates(range);
  });
  source.page.shownDates().should("deep.equal", { startDate: range.startDate, endDate: range.endDate });
}

// Selects the outlets and yields { ids, shown, api, call }.
function readOutlets(source, range, select, isWanted, what) {
  let from;
  const out = {};
  cy.then(() => (from = calls.length));
  cy.then(() => select());
  cy.then(() => waitForCall(source.api, range, isWanted, from, `${source.name}, ${what}`)).then((call) => {
    out.call = call;
    out.ids = idsOf(call.fields.outlet_ids);
    out.api = apiTotals(call, source.name);
  });
  cy.then(() => readSettled(source.read, out.api)).then((shown) => (out.shown = shown));
  return cy.then(() => out);
}

// A report row: `pairs` ([label, value]) must all be equal, in cents.
function makeRow(store, range, label, pairs, format = "money") {
  const values = pairs.map(([l, v]) => ({ label: l, raw: v, amount: cents(v) === null ? null : cents(v) / 100 + 0 }));
  const match = values.every((v) => v.amount !== null && v.amount === values[0].amount);
  if (!match) values.forEach((v, i) => (v.differs = v.amount === null || (i > 0 && v.amount !== values[0].amount)));
  const row = { kind: "group", store, range, label, format, values, match };
  row.line = `[${store}] ${formatLine(row)}`;
  return row;
}

describe("Tax report", () => {
  const rowsByTest = {};

  before(() => injectLogStyles());

  beforeEach(function () {
    rowsByTest[this.currentTest.title] = [];
    // Keyed on the site too, so a session from another server is never reused.
    cy.session(["taxReport", SITE, STORE, MERCHANT_ID], () => {
      loginPage.login(Cypress.env("storeName"), Cypress.env("username"), Cypress.env("password"), { site: SITE });
      storeDirectoryPage.enterStore(STORE).then((merchantId) => {
        expect(merchantId, `merchant id of the "${STORE}" store that was opened`).to.equal(MERCHANT_ID);
      });
    });
    collectCalls();
  });

  after(() => {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const stamp = `${iso(now)}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
    const rows = Object.values(rowsByTest).flat();
    const file = `cypress/reports-output/tax-report-${stamp}.html`;
    cy.writeFile(file, buildHtml(rows, now.toLocaleString(), `Tax report (${SITE})`));
    cy.writeFile(
      `cypress/reports-output/tax-report-${stamp}-mismatches.txt`,
      rows.filter((r) => !r.match).map((r) => r.line).join("\n") || "No mismatches."
    );
    cy.task("log", `HTML report written to ${file} (${rows.length} checks, ${rows.filter((r) => !r.match).length} mismatched)`);
  });

  dateRanges().forEach((range) => {
    it(`Taxes (New) = Overall Sales Summary (${range.label}, all outlets and each outlet)`, function () {
      const { title } = this.test;
      const record = (store, label, pairs, format) => {
        const row = makeRow(store, range, label, pairs, format);
        logRow(row);
        cy.task("log", row.line, { log: false });
        rowsByTest[title].push(row);
      };

      // read[page].all and read[page][merchant id]
      const read = { tax: {}, summary: {} };
      let outlets;

      openWithDates(PAGES.tax, range);
      readOutlets(PAGES.tax, range, PAGES.tax.selectAll, (ids) => ids.length > 1, "all outlets").then((r) => {
        read.tax.all = r;
      });
      cy.then(() => taxReportPage.outletNames()).then((names) => {
        outlets = names.map((name) => ({ name }));
        expect(outlets.length, "outlets in the Outlet dropdown").to.equal(read.tax.all.ids.length);
      });
      cy.then(() => {
        const taken = [];
        outlets.forEach((outlet) => {
          readOutlets(
            PAGES.tax,
            range,
            () => PAGES.tax.selectOnly(outlet.name),
            (ids) => ids.length === 1 && !taken.includes(ids[0]),
            outlet.name
          ).then((r) => {
            [outlet.id] = r.ids;
            taken.push(outlet.id);
            read.tax[outlet.id] = r;
          });
        });
      });

      cy.then(() => {
        openWithDates(PAGES.summary, range);
        readOutlets(PAGES.summary, range, PAGES.summary.selectAll, (ids) => ids.length > 1, "all outlets").then((r) => (read.summary.all = r));
        outlets.forEach((outlet) => {
          readOutlets(
            PAGES.summary,
            range,
            () => PAGES.summary.selectOnly(outlet.name),
            (ids) => ids.length === 1 && ids[0] === outlet.id,
            outlet.name
          ).then((r) => (read.summary[outlet.id] = r));
        });
      });

      cy.then(() => {
        const everyOutlet = `All outlets (${outlets.map((o) => o.name).join(" + ")})`;
        const shared = read.tax.all.ids.filter((id) => read.summary.all.ids.includes(id));
        record(everyOutlet, "Same outlets on both pages", [
          ["Taxes (New)", read.tax.all.ids.length],
          ["Sales Summary", read.summary.all.ids.length],
          ["On both", shared.length],
        ], "count");

        [{ id: "all", name: everyOutlet }, ...outlets].forEach(({ id, name }) => {
          FIGURES.forEach(({ key, label }) => {
            record(name, label, [
              ["Taxes (New)", read.tax[id].shown[key]],
              ["Sales Summary", read.summary[id].shown[key]],
            ]);
          });
          Object.entries(PAGES).forEach(([which, { name: pageName }]) =>
            FIGURES.forEach(({ key, label }) => {
              record(name, `${pageName} page shows its API · ${label}`, [
                ["API", read[which][id].api[key]],
                ["Page", read[which][id].shown[key]],
              ]);
            })
          );
        });

        Object.entries(PAGES).forEach(([which, { name: pageName }]) =>
          FIGURES.forEach(({ key, label }) => {
            record(everyOutlet, `${pageName} · ${label}: all outlets = each outlet added up`, [
              ["Outlets added up", outlets.reduce((sum, o) => sum + num(read[which][o.id].shown[key]), 0)],
              ["All outlets", read[which].all.shown[key]],
            ]);
          })
        );
      });

      cy.then(() => assertNoMismatches(rowsByTest[title].filter((r) => !r.match)));
    });
  });
});
