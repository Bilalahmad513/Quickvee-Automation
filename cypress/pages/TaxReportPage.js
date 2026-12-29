const { toNumber } = require("../support/csv");
const { pickDateRange } = require("./datePicker");
const { outletDropDownTrigger, selectAllInOutletDropDown, selectOnlyInOutletDropDown, outletNamesInDropDown } = require("./reportStorePickers");

const PATH = "/merchants/store-reporting/tax-report-new";

// Reporting > Taxes (New). Opens on Today with only the current store ticked
// in its "Outlet" dropdown. A preset or an outlet tick reloads the report by
// itself; dates picked in the calendars wait for Search.
class TaxReportPage {
  visit() {
    cy.visit(PATH);
    cy.location("pathname").should("eq", PATH);
    return outletDropDownTrigger().should("be.visible");
  }

  hasPreset(label) {
    return cy.get("body").then(($body) => $body.find("button").toArray().some((b) => b.textContent.trim() === label));
  }

  // "Today", "Yesterday", "Last 7 Days", "Last 30 Days".
  selectPreset(label) {
    return cy.contains("button", new RegExp(`^${label}$`), { timeout: 15000 }).click();
  }

  // `range`: { startDate, endDate } ("YYYY-MM-DD"), in the calendars.
  selectDates(range) {
    return pickDateRange("reactDatepicker", range);
  }

  selectAllOutletsAndSearch() {
    return selectAllInOutletDropDown();
  }

  selectOnlyOutletAndSearch(name) {
    return selectOnlyInOutletDropDown(name);
  }

  // The outlets listed in the "Outlet" dropdown (without "All").
  outletNames() {
    return outletNamesInDropDown();
  }

  // The Start / End Date fields as { startDate, endDate } ("YYYY-MM-DD").
  shownDates() {
    const iso = (shown) => {
      const [month, day, year] = String(shown).trim().split("/");
      return `${year}-${month}-${day}`;
    };
    return cy.get('input[id$="-start"]').invoke("val").then((start) =>
      cy.get('input[id$="-end"]').invoke("val").then((end) => ({ startDate: iso(start), endDate: iso(end) }))
    );
  }

  // The two figures under the tax table as they are right now:
  // { noData, totalTaxCollected, nonTaxableSales }. A figure that isn't on
  // the page is null - the page leaves out the "Total Tax Collected" row when
  // the total isn't above zero, and shows "No Data Found" instead of the
  // table when nothing was sold.
  totals() {
    return cy.get("body", { log: false }).then(($body) => {
      const $table = $body.find(".TaxesTable").closest("table");
      const valueOf = (label) => {
        const cell = $table.find("td").toArray().find((td) => td.textContent.trim() === label);
        return cell && cell.nextElementSibling ? toNumber(cell.nextElementSibling.textContent) : null;
      };
      return {
        noData: !$table.length && /No Data Found/i.test($body.text()),
        totalTaxCollected: valueOf("Total Tax Collected"),
        nonTaxableSales: valueOf("Non-Taxable Sales"),
      };
    });
  }
}

module.exports = new TaxReportPage();
