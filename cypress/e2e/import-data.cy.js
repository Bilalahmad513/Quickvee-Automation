// Import Data (product CSV import) - storeUnderTest (Store B).
//
// Every run gets its own id (R) inside each product title and its own
// barcodes, so runs never collide. Imported products are kept (user, 22 Dec
// 2026: "store b pr bna do delete nae krna").
//
// Imports are queued server side, so each scenario file ends with a valid
// "marker" row: once the marker is listed the file has been processed, and
// the checks for rows that must NOT have been created can run.
//
// retries: 0 - a retried test would import its file a second time.
const importDataPage = require("../pages/ImportDataPage");
const lookup = require("../support/productLookup");
const { writeImportCsv, runId, barcode, HEADERS } = require("../support/importCsv");

const R = runId();
const SEED = Date.now() % 1000000;
const title = (word) => `AUDIONIC ${R} ${word}`;
const upc = (i) => barcode(SEED, i);
const code = (i) => `QC${SEED}${String(i).padStart(3, "0")}`;

let listCall;
const seed = {};

const byUpc = (rows, u) => rows.filter((r) => String(r.upc) === String(u));

// All of this run's products (title contains R).
const runProducts = () => lookup.search(listCall, R);

// Imports `rows` (+ a marker row) and waits until the marker is listed.
// Yields { readyCount, response, rows } - rows = this run's products after.
function importAndWait(fileName, rows, mode, markerIndex) {
  const marker = { ProductTitle: title(`Marker ${markerIndex}`), Price: "9", CostPrice: "4", Quantity: "1", UPC: upc(markerIndex) };
  const out = {};
  writeImportCsv(`${R}-${fileName}`, [...rows, marker]).then((path) => {
    importDataPage.importFile(path, mode).then((r) => Object.assign(out, r));
  });
  cy.then(() => {
    expect(out.response.status, `import_merchant accepted the file: ${JSON.stringify(out.response)}`).to.eq(true);
  });
  lookup.waitForTitle(listCall, R, marker.ProductTitle).then((after) => (out.rows = after));
  return cy.wrap(out);
}

function detailText(d) {
  return JSON.stringify(d);
}

describe("Import Data - product CSV import", { retries: 0 }, () => {
  before(() => {
    cy.enterDataStore();
    lookup.captureListCall().then((call) => (listCall = call));
  });

  beforeEach(() => {
    cy.enterDataStore();
  });

  it("TC-IMP-01 imports new products with all main fields (2 enabled, 2 disabled)", () => {
    seed.rows = [
      { ProductTitle: title("Bass One"), Price: "20", CostPrice: "10", Quantity: "5", UPC: upc(1), CustomCode1: code(1), Disable: "FALSE", ReorderPoint: "3", RestockAmount: "12" },
      { ProductTitle: title("Bass Two"), Price: "30", CostPrice: "15", Quantity: "6", UPC: upc(2), CustomCode1: code(2), Disable: "TRUE", ReorderPoint: "4", RestockAmount: "8" },
      { ProductTitle: title("Neo Three"), Price: "40", CostPrice: "22", Quantity: "7", UPC: upc(3), CustomCode1: code(3), Disable: "FALSE", FoodStampable: "FALSE" },
      { ProductTitle: title("Neo Four"), Price: "55.5", CostPrice: "31.25", Quantity: "8", UPC: upc(4), CustomCode1: code(4), CustomCode2: code(5), Disable: "TRUE" },
    ];
    const out = {};
    writeImportCsv(`${R}-tc01-new-products`, seed.rows).then((path) => importDataPage.importFile(path, "skip").then((r) => Object.assign(out, r)));
    cy.then(() => {
      expect(out.readyCount, "Review step count").to.eq(4);
      expect(out.response.status, JSON.stringify(out.response)).to.eq(true);
    });
    lookup.waitFor(listCall, R, (rows) => seed.rows.every((s) => rows.some((r) => r.title === s.ProductTitle))).then((rows) => {
      seed.rows.forEach((s) => {
        const listed = rows.filter((r) => r.title === s.ProductTitle);
        expect(listed, `exactly one product "${s.ProductTitle}"`).to.have.length(1);
        s.id = listed[0].id;
        lookup.detail(listCall, s.id).then((d) => {
          const p = d.productdata;
          const label = s.ProductTitle;
          expect(p.category_name, `${label} category`).to.eq("phone");
          expect(Number(p.price), `${label} price`).to.eq(Number(s.Price));
          expect(Number(p.costperItem), `${label} cost`).to.eq(Number(s.CostPrice));
          expect(Number(p.quantity), `${label} quantity`).to.eq(Number(s.Quantity));
          expect(p.upc, `${label} UPC`).to.eq(s.UPC);
          expect(p.sku, `${label} SKU`).to.eq(s.UPC);
          expect(p.disable, `${label} Disable=${s.Disable}`).to.eq(s.Disable === "TRUE" ? "1" : "0");
          expect(p.food_stampable, `${label} FoodStampable`).to.eq((s.FoodStampable || "TRUE") === "TRUE" ? "1" : "0");
          expect(Number(p.reorder_level), `${label} ReorderPoint`).to.eq(Number(s.ReorderPoint || 5));
          expect(Number(p.reorder_qty), `${label} RestockAmount`).to.eq(Number(s.RestockAmount || 10));
          [s.CustomCode1, s.CustomCode2].filter(Boolean).forEach((c) => {
            expect(detailText(d), `${label} keeps custom code ${c}`).to.include(c);
          });
          cy.task("log", `TC-IMP-01 ${label}: id=${s.id} disable=${p.disable} show_status=${p.show_status} custom_code=${p.custom_code}`);
        });
      });
    });
    // The list's search box also finds a product by its UPC.
    cy.then(() => lookup.search(listCall, upc(1))).then((rows) => {
      expect(byUpc(rows, upc(1)), "search by UPC finds the product").to.have.length(1);
    });
  });

  it("TC-IMP-02 same UPC twice in one file creates only one product", () => {
    importAndWait("tc02-dup-upc-in-file", [
      { ProductTitle: title("Echo A"), Price: "11", CostPrice: "5", Quantity: "2", UPC: upc(10) },
      { ProductTitle: title("Echo B"), Price: "12", CostPrice: "6", Quantity: "3", UPC: upc(10) },
    ], "skip", 11).then((out) => {
      cy.task("log", `TC-IMP-02 review count for 2 same-UPC rows + marker: ${out.readyCount}`);
      lookup.search(listCall, upc(10)).then((rows) => {
        const same = byUpc(rows, upc(10));
        expect(same.map((r) => `${r.id} ${r.title}`), `products with UPC ${upc(10)} (must be 1)`).to.have.length(1);
      });
    });
  });

  it("TC-IMP-03 existing UPC with Skip Duplicates keeps the existing product unchanged", () => {
    const s1 = seed.rows[0];
    importAndWait("tc03-existing-upc-skip", [
      { ProductTitle: title("Skip Copy"), Price: "99", CostPrice: "50", Quantity: "40", UPC: s1.UPC },
    ], "skip", 21).then(() => {
      lookup.search(listCall, s1.UPC).then((rows) => {
        expect(byUpc(rows, s1.UPC).map((r) => `${r.id} ${r.title}`), "still one product with this UPC").to.have.length(1);
      });
      lookup.detail(listCall, s1.id).then((d) => {
        expect(d.productdata.title, "existing title unchanged").to.eq(s1.ProductTitle);
        expect(Number(d.productdata.price), "existing price unchanged").to.eq(Number(s1.Price));
        expect(Number(d.productdata.quantity), "existing quantity unchanged").to.eq(Number(s1.Quantity));
      });
    });
  });

  it("TC-IMP-04 existing UPC with Overwrite items updates the existing product (no new one)", () => {
    const s3 = seed.rows[2];
    importAndWait("tc04-existing-upc-overwrite", [
      { ProductTitle: title("Neo Three Plus"), Price: "77", CostPrice: "33", Quantity: "9", UPC: s3.UPC },
    ], "overwrite", 31).then(() => {
      lookup.search(listCall, s3.UPC).then((rows) => {
        expect(byUpc(rows, s3.UPC).map((r) => `${r.id} ${r.title}`), "still one product with this UPC").to.have.length(1);
      });
      lookup.detail(listCall, s3.id).then((d) => {
        const p = d.productdata;
        cy.task("log", `TC-IMP-04 after overwrite: title=${p.title} price=${p.price} cost=${p.costperItem} qty=${p.quantity}`);
        expect(Number(p.price), "price overwritten").to.eq(77);
        expect(Number(p.costperItem), "cost overwritten").to.eq(33);
        expect(Number(p.quantity), "quantity overwritten").to.eq(9);
        expect(p.title, "title overwritten").to.eq(title("Neo Three Plus"));
      });
    });
  });

  it("TC-IMP-05 same custom code on two rows of one file is not given to both products", () => {
    const shared = code(50);
    importAndWait("tc05-dup-code-in-file", [
      { ProductTitle: title("Pulse A"), Price: "13", CostPrice: "6", Quantity: "2", UPC: upc(40), CustomCode1: shared },
      { ProductTitle: title("Pulse B"), Price: "14", CostPrice: "7", Quantity: "2", UPC: upc(41), CustomCode1: shared },
    ], "skip", 42).then((out) => {
      const made = out.rows.filter((r) => r.title === title("Pulse A") || r.title === title("Pulse B"));
      cy.task("log", `TC-IMP-05 created: ${made.map((r) => r.title).join(", ") || "none"}`);
      const holders = [];
      made.forEach((r) => lookup.detail(listCall, r.id).then((d) => detailText(d).includes(shared) && holders.push(r.title)));
      cy.then(() => expect(holders, `products holding custom code ${shared} (max 1)`).to.have.length.at.most(1));
    });
  });

  it("TC-IMP-06 custom code already used by another product is rejected", () => {
    const s1 = seed.rows[0];
    importAndWait("tc06-existing-code", [
      { ProductTitle: title("Pulse C"), Price: "15", CostPrice: "7", Quantity: "2", UPC: upc(50), CustomCode1: s1.CustomCode1 },
    ], "skip", 51).then((out) => {
      const made = out.rows.find((r) => r.title === title("Pulse C"));
      if (!made) return cy.task("log", "TC-IMP-06 row was rejected (expected)");
      lookup.detail(listCall, made.id).then((d) => {
        expect(detailText(d), `"Pulse C" must not get custom code ${s1.CustomCode1} of "${s1.ProductTitle}"`).not.to.include(s1.CustomCode1);
      });
    });
  });

  it("TC-IMP-07 custom code equal to another product's UPC is rejected", () => {
    const s2 = seed.rows[1];
    importAndWait("tc07-code-equals-upc", [
      { ProductTitle: title("Pulse D"), Price: "16", CostPrice: "8", Quantity: "2", UPC: upc(60), CustomCode1: s2.UPC },
    ], "skip", 61).then((out) => {
      const made = out.rows.find((r) => r.title === title("Pulse D"));
      if (!made) return cy.task("log", "TC-IMP-07 row was rejected (expected)");
      lookup.detail(listCall, made.id).then((d) => {
        expect(detailText(d), `"Pulse D" custom code must not reuse UPC ${s2.UPC} of "${s2.ProductTitle}"`).not.to.include(s2.UPC);
      });
    });
  });

  it("TC-IMP-08 new product whose UPC is another product's custom code is rejected", () => {
    const s2 = seed.rows[1];
    importAndWait("tc08-upc-equals-code", [
      { ProductTitle: title("Pulse E"), Price: "17", CostPrice: "8", Quantity: "2", UPC: s2.CustomCode1 },
    ], "skip", 71).then((out) => {
      const made = out.rows.filter((r) => r.title === title("Pulse E"));
      expect(made.map((r) => `${r.id} upc=${r.upc}`), `no product created with UPC ${s2.CustomCode1} (custom code of "${s2.ProductTitle}")`).to.have.length(0);
    });
  });

  it("TC-IMP-09 invalid rows (blank title / text price / negative price / blank SKU / blank category) are not imported", () => {
    const bad = [
      { case: "blank title", row: { ProductTitle: "", Price: "10", CostPrice: "5", Quantity: "1", UPC: upc(80) } },
      { case: "text price", row: { ProductTitle: title("Bad Price"), Price: "abc", CostPrice: "5", Quantity: "1", UPC: upc(81) } },
      { case: "negative price", row: { ProductTitle: title("Minus Price"), Price: "-5", CostPrice: "2", Quantity: "1", UPC: upc(82) } },
      { case: "blank SKU", row: { ProductTitle: title("No Sku"), Price: "10", CostPrice: "5", Quantity: "1", UPC: upc(83), SKU: "" } },
      { case: "blank category", row: { ProductTitle: title("No Category"), Price: "10", CostPrice: "5", Quantity: "1", UPC: upc(84), Category: "" } },
    ];
    importAndWait("tc09-invalid-rows", bad.map((b) => b.row), "skip", 89).then((out) => {
      cy.task("log", `TC-IMP-09 review count for 5 invalid rows + marker: ${out.readyCount}`);
      const created = [];
      bad.forEach((b) => {
        lookup.search(listCall, b.row.UPC).then((rows) => {
          byUpc(rows, b.row.UPC).forEach((r) => created.push(`${b.case}: id ${r.id} title "${r.title}" price ${r.price}`));
        });
      });
      cy.then(() => expect(created, "invalid rows that were imported anyway").to.have.length(0));
    });
  });

  it("TC-IMP-10 a non-CSV file is refused at the Configure step", () => {
    cy.writeFile("cypress/downloads/import-data/notes.txt", "hello").then(() => {
      importDataPage.visit();
      importDataPage.chooseFile("cypress/downloads/import-data/notes.txt");
      cy.wait(1500);
      importDataPage.nextButton().then(($next) => {
        if (!$next.is(":disabled")) cy.wrap($next).click();
      });
      cy.wait(2000);
      importDataPage.isOnMapFields().then((onMap) => expect(onMap, "a .txt file must not reach Map Fields").to.eq(false));
    });
  });

  it("TC-IMP-11 a file without the required SKU column cannot be imported", () => {
    const headers = HEADERS.filter((h) => h !== "SKU");
    writeImportCsv(`${R}-tc11-no-sku-column`, [{ ProductTitle: title("Lost Sku"), Price: "10", CostPrice: "5", Quantity: "1", UPC: upc(90) }], headers).then((path) => {
      importDataPage.visit();
      importDataPage.chooseFile(path);
      importDataPage.setDuplicateHandling("skip");
      importDataPage.next();
      importDataPage.assertOnMapFields();
      cy.contains("Required fields").should("be.visible");
      importDataPage.nextButton().should("be.disabled");
    });
  });

  it("TC-IMP-12 a header-only file (no rows) cannot be imported", () => {
    writeImportCsv(`${R}-tc12-header-only`, []).then((path) => {
      importDataPage.visit();
      importDataPage.chooseFile(path);
      importDataPage.setDuplicateHandling("skip");
      cy.wait(1500);
      importDataPage.nextButton().then(($n) => {
        if ($n.is(":disabled")) return cy.task("log", "TC-IMP-12 Next disabled at Configure for empty file (ok)");
        cy.wrap($n).click();
        importDataPage.isOnMapFields().then((onMap) => {
          if (!onMap) return;
          importDataPage.nextButton().then(($n2) => {
            if ($n2.is(":disabled")) return;
            cy.wrap($n2).click();
            cy.get("body").then(($b) => {
              const importBtn = $b.find("button").filter((_, el) => el.innerText.trim() === "Import");
              const zero = /\b0 items? ready/.test($b.text());
              expect(zero && importBtn.length && !importBtn.is(":disabled") ? "Import enabled for 0 items" : "ok", "empty file must not be importable").to.eq("ok");
            });
          });
        });
      });
    });
  });
});
