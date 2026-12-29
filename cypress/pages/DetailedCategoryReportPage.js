const { storesFilterTrigger, selectAllInStoresFilter } = require("./reportStorePickers");

// Reporting > Sales > Category Sales (Detailed). Opens with only the current
// store selected in its "Stores" picker - the same Stores filter as Sales by
// Category (confirmed live, 2 Dec 2026: the page's old "Outlet" dropdown was
// replaced by it).
class DetailedCategoryReportPage {
  visit() {
    cy.visit("/merchants/store-reporting/new-sale-report/detailed-category-report");
    return storesFilterTrigger().should("be.visible");
  }

  selectAllStoresAndSearch() {
    return selectAllInStoresFilter();
  }
}

module.exports = new DetailedCategoryReportPage();
