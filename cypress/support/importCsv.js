// Builds product-import CSV files in the exact column layout of the Import
// Data page's product file (same 45 headers as a real merchant file).
const HEADERS = [
  "ProductTitle", "ProductDescription", "Category", "Price", "ComparePrice", "CostPrice",
  ...Array.from({ length: 15 }, (_, i) => `CustomCode${i + 1}`),
  "ReorderPoint", "RestockAmount", "checkId", "Disable", "FoodStampable", "Tags", "Brand", "Vendor",
  "Variant1Name", "Variant1Value", "Variant2Name", "Variant2Value", "Variant3Name", "Variant3Value",
  "Quantity", "TrackQuantity", "ContinueSelling", "OnlinePickup", "OnlineDelivery", "DefaultTax",
  "SKU", "UPC", "FinalOutputUPC", "ImageStatus",
];

const DEFAULTS = {
  ProductDescription: "",
  Category: "phone",
  ComparePrice: "",
  ReorderPoint: "5",
  RestockAmount: "10",
  checkId: "FALSE",
  Disable: "FALSE",
  FoodStampable: "TRUE",
  TrackQuantity: "TRUE",
  ContinueSelling: "TRUE",
  OnlinePickup: "TRUE",
  OnlineDelivery: "TRUE",
  DefaultTax: "TRUE",
};

const FOLDER = "cypress/downloads/import-data";

function cell(value) {
  const s = value === undefined || value === null ? "" : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// One row object -> one CSV line. SKU and FinalOutputUPC default to the UPC,
// like the merchant's own file.
function line(row, headers = HEADERS) {
  const full = { ...DEFAULTS, SKU: row.UPC, FinalOutputUPC: row.UPC, ...row };
  return headers.map((h) => cell(full[h])).join(",");
}

// Writes the file and yields its path (relative to the project).
function writeImportCsv(name, rows, headers = HEADERS) {
  const filePath = `${FOLDER}/${name}.csv`;
  const text = [headers.join(","), ...rows.map((r) => line(r, headers))].join("\r\n") + "\r\n";
  return cy.writeFile(filePath, text).then(() => filePath);
}

// A short id for this run, put in every product title so a run's products
// are easy to find and never collide with an earlier run's.
function runId() {
  return Date.now().toString(36).slice(-5).toUpperCase();
}

// 12-digit numeric barcode, unique per run + index.
function barcode(seed, index) {
  return `7${String(seed).padStart(6, "0").slice(-6)}${String(index).padStart(5, "0")}`;
}

module.exports = { HEADERS, writeImportCsv, runId, barcode, FOLDER };
