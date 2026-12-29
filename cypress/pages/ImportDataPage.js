// Import Data (Inventory > Import Data, /merchants/import-data): a 3-step
// wizard - Configure (file, duplicate handling, encoding, delimiter) ->
// Map Fields (CSV column per system field, auto-mapped by header name) ->
// Review and Upload ("N item(s) ready to be imported" + Import button).
//
// Confirmed live (22 Dec 2026): clicking Import only queues the file
// (import_merchant answers "Your product import has started. You will be
// notified once it is complete.") - the products show up in the Products
// list some seconds later, so callers must poll for them. The page also
// saves the chosen duplicate handling as the store's import preference
// (update_merchant_import_prefs), so always choose it explicitly.
const IMPORT_API = "https://api-node.quickvee.us/ci/Import_data_api/import_merchant";

class ImportDataPage {
  visit() {
    cy.visit("/merchants/import-data");
    return cy.contains("Configure Import Settings", { timeout: 30000 }).should("be.visible");
  }

  // The real <input type=file accept=".csv"> is hidden behind "Choose File".
  chooseFile(filePath) {
    return cy.get('input[type="file"]', { timeout: 15000 }).selectFile(filePath, { force: true });
  }

  // mode: "skip" (Skip Duplicates) or "overwrite" (Overwrite items).
  setDuplicateHandling(mode) {
    return cy.get(`input[type="radio"][value="${mode}"]`).check({ force: true }).should("be.checked");
  }

  nextButton() {
    return cy.contains("button", /^Next/, { timeout: 15000 });
  }

  next() {
    return this.nextButton().should("not.be.disabled").click();
  }

  isOnMapFields() {
    return cy.get("body").then(($b) => $b.text().includes("Map the columns in your file"));
  }

  assertOnMapFields() {
    return cy.contains("Map the columns in your file", { timeout: 20000 }).should("be.visible");
  }

  assertOnReview() {
    return cy.contains("Review and Upload", { timeout: 20000 }).should("be.visible");
  }

  // "1 item ready to be imported" / "5 items ready to be imported" -> number.
  readyCount() {
    return cy
      .contains(/\d+ items? ready to be imported/, { timeout: 20000 })
      .invoke("text")
      .then((t) => Number(t.match(/(\d+) items? ready/)[1]));
  }

  // Clicks Import and yields import_merchant's response body.
  clickImport() {
    cy.intercept("POST", IMPORT_API).as("importMerchant");
    cy.contains("button", /^Import$/).should("not.be.disabled").click();
    return cy.wait("@importMerchant", { timeout: 60000 }).then(({ response }) => {
      const body = typeof response.body === "string" ? JSON.parse(response.body) : response.body;
      return body;
    });
  }

  // Whole happy flow: file -> duplicate handling -> Map Fields -> Review ->
  // Import. Yields { readyCount, response }.
  importFile(filePath, mode = "skip") {
    const result = {};
    this.visit();
    this.chooseFile(filePath);
    this.setDuplicateHandling(mode);
    this.next();
    this.assertOnMapFields();
    this.next();
    this.assertOnReview();
    this.readyCount().then((n) => (result.readyCount = n));
    this.clickImport().then((body) => (result.response = body));
    return cy.wrap(result);
  }
}

module.exports = new ImportDataPage();
