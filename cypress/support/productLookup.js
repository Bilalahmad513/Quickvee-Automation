// Reads products straight from the Products page's own APIs, using the
// login fields of a Products_list call the page made (captured once).
// Imports are queued, so `waitFor` polls until a condition holds.
const reportsApi = require("../reports/ReportsApi");
const productsPage = require("../pages/ProductsPage");

const LIST_URL = "https://elasticsearch.quickvee.us/Product_api_react/Products_list";
const DETAIL_URL = "https://api-node.quickvee.us/ci/Product_api_react/get_productdata_ById";

const parse = (b) => (typeof b === "string" ? JSON.parse(b) : b);

// Opens the Products list and keeps its Products_list call (auth + fields).
function captureListCall() {
  return reportsApi.callAfter(LIST_URL, () => productsPage.visit(), () => true, "Products_list");
}

// Products whose name/UPC search matches `text` (the list's own search).
function search(call, text) {
  return reportsApi
    .resend(LIST_URL, call, { name: text, limit: "100", offset: "0", show_status: "all" })
    .then((b) => {
      const rows = parse(b);
      return Array.isArray(rows) ? rows : [];
    });
}

function detail(call, id) {
  return reportsApi.resend(DETAIL_URL, call, { id: String(id) }).then((b) => parse(b).data);
}

// Polls search(text) every 5s until isDone(rows) or timeout; yields rows.
function waitFor(call, text, isDone, timeoutMs = 180000, started = Date.now()) {
  return search(call, text).then((rows) => {
    if (isDone(rows)) return rows;
    if (Date.now() - started > timeoutMs) {
      throw new Error(`Timed out after ${timeoutMs / 1000}s waiting for imported products matching "${text}".`);
    }
    cy.wait(5000, { log: false });
    return waitFor(call, text, isDone, timeoutMs, started);
  });
}

// Waits until a product titled `title` is listed (the file was processed up
// to that row), then a little more for the rest of the queue to finish.
function waitForTitle(call, searchText, title, timeoutMs) {
  return waitFor(call, searchText, (rows) => rows.some((r) => r.title === title), timeoutMs).then(() => {
    cy.wait(8000, { log: false });
    return search(call, searchText);
  });
}

module.exports = { captureListCall, search, detail, waitFor, waitForTitle };
