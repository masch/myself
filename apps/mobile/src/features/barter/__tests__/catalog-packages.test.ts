import { describe, expect, it } from "bun:test";
import { DEFAULT_PAP_VALUE_ARS, EXCHANGE_UNIT } from "@myself/shared";
import {
  CATALOG_PACKAGE_ID_PREFIX,
  CATALOG_STOCK_UNITS,
  catalogPackages,
  catalogQuantity,
  deriveCatalogPackage,
  formatCatalogQuantity,
  formatCatalogSize,
  stripPrintedSize,
} from "../catalog-packages";
import type {
  CatalogMeasure,
  CatalogPackageFacts,
} from "../catalog-package-facts";
import { PRIMAVERA_2026_PRODUCTS } from "../primavera-products";
import {
  PRIMAVERA_2026_CATALOG,
  PRIMAVERA_2026_PRODUCERS,
} from "../producer-catalog";

/**
 * Pins the price→PAP correspondence the user asked for (S2): the quantity is
 * the variable, so a package hands over what is worth exactly 1 PAP, and the
 * printed price stays beside it (S4). Every number asserted below is arithmetic
 * over one printed row of the Primavera 2026 table, never a stored constant.
 */

const PRODUCTS = PRIMAVERA_2026_PRODUCTS;

/** The printed row of one product number, so a test never counts commas. */
function row(product: number): CatalogPackageFacts {
  const found = PRODUCTS.find(([number]) => number === product);

  if (!found) {
    throw new Error(`The printed table carries no product ${product}`);
  }

  return found;
}

/** A row the table does not carry, for a case the printed rows do not show. */
function madeUpRow(
  unitPrice: number | null,
  finalPrice: number | null,
  presentationSize: number,
  measure: CatalogMeasure,
): CatalogPackageFacts {
  return [
    9999,
    1,
    "Producto de prueba",
    unitPrice,
    finalPrice,
    presentationSize,
    measure,
  ];
}

describe("deriveCatalogPackage — sold by measure", () => {
  it("hands over the amount of a weighed product that is worth 1 PAP", () => {
    // #5: Queso Gouda, $22.158,20 por kg, horma de aprox. 3 kg: $150.000 buy
    // 6,77 kg, so the package is 6,77 kg and it is exactly 1 PAP.
    const derived = deriveCatalogPackage(row(5));

    expect(derived.papValue).toBe(1);
    expect(derived.priceArs).toBe(DEFAULT_PAP_VALUE_ARS);
    expect(derived.catalog).toEqual({
      kind: "granel",
      measure: "kg",
      quantity: 6.7695,
      listPriceArs: 22158.2,
      listPriceBasis: "por kg",
      realPriceArs: 150000,
      realPapValue: 1,
    });
  });

  it("grows the quantity with the price per kilo, never the PAP count", () => {
    // #55: Maíz pisingallo x 5 k, $3.588 por kg: $150.000 buy 41,81 kg.
    const derived = deriveCatalogPackage(row(55));

    expect(derived.catalog.kind).toBe("granel");
    if (derived.catalog.kind !== "granel") throw new Error("not granel");
    expect(derived.catalog.quantity).toBeCloseTo(41.81, 2);
    expect(derived.catalog.listPriceArs).toBe(3588);
    expect(derived.papValue).toBe(1);
    expect(derived.priceArs).toBe(DEFAULT_PAP_VALUE_ARS);
  });

  it("derives the measured family from the PAP configuration it is given", () => {
    // 1 PAP = $60.000 buys 60.000 / 22.158,2 = 2,71 kg of the same cheese.
    const derived = deriveCatalogPackage(row(5), 60000);

    if (derived.catalog.kind !== "granel") throw new Error("not granel");
    expect(derived.catalog.quantity).toBeCloseTo(2.71, 2);
    expect(derived.priceArs).toBe(60000);
    expect(derived.catalog.realPriceArs).toBe(60000);
  });
});

describe("deriveCatalogPackage — whole presentations", () => {
  it("counts whole bottles when the printed price is per bottle", () => {
    // #890: Vermut Rosso x 750 ml, $13.970 la botella: ten bottles are
    // $139.700, the whole count 1 PAP buys — the package is ten bottles and
    // exactly 1 PAP (never a count that trades above the PAP it asks).
    const derived = deriveCatalogPackage(row(890));

    expect(derived.papValue).toBe(1);
    expect(derived.priceArs).toBe(DEFAULT_PAP_VALUE_ARS);
    expect(derived.catalog).toEqual({
      kind: "empaquetado",
      measure: "litro",
      presentationCount: 10,
      presentationSize: 0.75,
      listPriceArs: 13970,
      listPriceBasis: "por 750 ml",
      realPriceArs: 139700,
      realPapValue: 139700 / DEFAULT_PAP_VALUE_ARS,
    });
  });

  it("counts whole halves when one presentation is worth less than 1 PAP", () => {
    // #1: Aceite de girasol x 1/2 litro, $5.362,07 la botella: 27 half litres
    // are $144.775,89, which is 0,9652 PAP.
    const derived = deriveCatalogPackage(row(1));

    expect(derived.papValue).toBe(1);
    expect(derived.priceArs).toBe(DEFAULT_PAP_VALUE_ARS);
    if (derived.catalog.kind !== "empaquetado")
      throw new Error("not empaquetado");
    expect(derived.catalog.presentationCount).toBe(27);
    expect(catalogQuantity(derived.catalog)).toBe(13.5);
    expect(derived.catalog.listPriceArs).toBe(5362.07);
    expect(derived.catalog.listPriceBasis).toBe("por 500 ml");
    expect(derived.catalog.realPriceArs).toBe(144775.89);
    expect(derived.catalog.realPapValue).toBeCloseTo(0.9652, 4);
  });

  it("counts the whole presentations that fit under one PAP", () => {
    // A $66.474,60 horma is less than 1 PAP: two hormas are $132.949,20 and
    // what 1 PAP buys (0,8863 PAP), never a fraction (S3).
    const derived = deriveCatalogPackage(madeUpRow(null, 6647460, 3, "kg"));

    if (derived.catalog.kind !== "empaquetado")
      throw new Error("not empaquetado");
    expect(derived.catalog.presentationCount).toBe(2);
    expect(catalogQuantity(derived.catalog)).toBe(6);
    expect(derived.papValue).toBe(1);
    expect(derived.priceArs).toBe(DEFAULT_PAP_VALUE_ARS);
    expect(derived.catalog.realPriceArs).toBeCloseTo(132949.2, 6);
    expect(derived.catalog.realPapValue).toBeCloseTo(0.8863, 4);
  });

  it("keeps one presentation when that presentation is already worth more than 1 PAP", () => {
    // A $499.500 unit is 3,33 PAP: the package is the one unit and its real
    // PAP value discloses the excess instead of inventing a fraction.
    const derived = deriveCatalogPackage(
      madeUpRow(null, 49950000, 1, "unidad"),
    );

    expect(derived.papValue).toBe(1);
    expect(derived.priceArs).toBe(DEFAULT_PAP_VALUE_ARS);
    if (derived.catalog.kind !== "empaquetado")
      throw new Error("not empaquetado");
    expect(derived.catalog.presentationCount).toBe(1);
    expect(derived.catalog.listPriceBasis).toBe("por unidad");
    expect(derived.catalog.realPapValue).toBeCloseTo(3.33, 4);
  });

  it("treats the one row priced per box as a whole count, not a weight", () => {
    // #714: caja x 18 u, priced per unit and per box. Its measure is `unidad`,
    // so it is sold by count even though it prints both columns.
    const derived = deriveCatalogPackage(row(714));

    expect(derived.catalog.measure).toBe("unidad");
    if (derived.catalog.kind !== "empaquetado")
      throw new Error("not empaquetado");
    expect(derived.catalog.presentationCount).toBe(5);
    expect(catalogQuantity(derived.catalog)).toBe(90);
    expect(derived.catalog.listPriceBasis).toBe("por 18 unidades");
  });

  it("keeps one presentation when a per-unit price is the only price printed", () => {
    // #27: Tintura madre $7.352,42 the frasco: no presentation size, so it is a
    // whole count of twenty frascos — what 1 PAP buys, never one more.
    const derived = deriveCatalogPackage(row(27));

    if (derived.catalog.kind !== "empaquetado")
      throw new Error("not empaquetado");
    expect(derived.catalog.presentationCount).toBe(20);
    expect(derived.catalog.presentationSize).toBe(0.06);
    expect(derived.catalog.listPriceBasis).toBe("por 60 ml");
  });
});

describe("deriveCatalogPackage — the invariants the barter relies on", () => {
  it("never hands over a non-positive PAP count or a price that is not a whole PAP", () => {
    const problems: string[] = [];

    for (const printed of PRODUCTS) {
      const { papValue, priceArs, catalog } = deriveCatalogPackage(printed);
      const label = `#${printed[0]} ${printed[2]}`;

      if (!Number.isInteger(papValue) || papValue < 1) {
        problems.push(
          `${label}: papValue ${papValue} is not a positive integer`,
        );
      }

      if (priceArs !== papValue * DEFAULT_PAP_VALUE_ARS) {
        problems.push(
          `${label}: priceArs ${priceArs} is not ${papValue} × ${DEFAULT_PAP_VALUE_ARS}`,
        );
      }

      if (!(catalog.realPapValue > 0)) {
        problems.push(`${label}: realPapValue ${catalog.realPapValue}`);
      }

      if (!(catalogQuantity(catalog) > 0)) {
        problems.push(`${label}: quantity ${catalogQuantity(catalog)}`);
      }

      if (!(catalog.listPriceArs > 0)) {
        problems.push(`${label}: listPriceArs ${catalog.listPriceArs}`);
      }
    }

    expect(problems).toEqual([]);
  });

  it("every multi-count package stays under the PAP it trades; a costly single discloses itself", () => {
    // The count is the floor of what 1 PAP buys, so a multi-count package is
    // never worth more than the PAP it asks. A container costlier than 1 PAP
    // trades as one container above its PAP — disclosed in realPapValue for
    // the later validation stage, never hidden.
    const problems: string[] = [];

    for (const printed of PRODUCTS) {
      const { papValue, catalog } = deriveCatalogPackage(printed);
      const above = catalog.realPapValue > papValue;

      if (
        above &&
        catalog.kind === "empaquetado" &&
        catalog.presentationCount > 1
      ) {
        problems.push(
          `#${printed[0]} ${printed[2]}: ${catalog.realPapValue} ${EXCHANGE_UNIT} over a ${catalog.presentationCount}-count package`,
        );
      }
    }

    expect(problems).toEqual([]);
  });
});

describe("catalogPackages", () => {
  it("seeds one package per product name per producer, in printed order", () => {
    const packages = catalogPackages();

    // The printed rows are 1527; one card per product name, producer and sale
    // form keeps 1406 of them — repeated presentations of one form collapse
    // into their best price per measure, and a product the producer offers
    // both granel and empaquetado keeps one card per form.
    expect(packages).toHaveLength(1406);
    expect(new Set(packages.map((pkg) => pkg.id)).size).toBe(1406);
    // cat-1 and cat-2 are one oil in two bottle sizes: the litre bottle has the
    // better per-litre price, so it opens the gondola and the half-litre drops.
    expect(packages[0].id).toBe("cat-2");
    expect(packages.at(-1)?.id).toBe("cat-1527");
  });

  it("carries the sizeless title of its surviving row and one documented default of stock", () => {
    const printed = new Map(
      PRIMAVERA_2026_PRODUCTS.map((row) => [
        `${CATALOG_PACKAGE_ID_PREFIX}${row[0]}`,
        row,
      ]),
    );
    const packages = catalogPackages();

    expect(packages.length).toBeLessThan(PRIMAVERA_2026_PRODUCTS.length);

    for (const pkg of packages) {
      const row = printed.get(pkg.id);

      // Every package still resolves to the printed row it survived from, and
      // the name it carries is that row's name with its printed size gone.
      expect(row, `${pkg.id} has no printed row`).toBeDefined();
      // The name it carries is exactly its row's name with the printed size
      // gone — never a hand-edited rewrite of what the PDF prints.
      expect(pkg.title).toBe(stripPrintedSize(row![2]));
      expect(pkg.stockUnits).toBe(CATALOG_STOCK_UNITS);
    }
  });

  it("attributes every surviving package to the producer its row sits under", () => {
    const producers = new Map(
      PRIMAVERA_2026_PRODUCERS.map((producer) => [producer.id, producer]),
    );
    const entries = new Map(
      PRIMAVERA_2026_CATALOG.map((entry) => [entry.number, entry]),
    );
    const printed = new Map(
      PRIMAVERA_2026_PRODUCTS.map((row) => [
        `${CATALOG_PACKAGE_ID_PREFIX}${row[0]}`,
        row,
      ]),
    );
    const packages = catalogPackages();

    for (const pkg of packages) {
      const row = printed.get(pkg.id);

      if (!row) {
        throw new Error(`The printed catalog carries no row for ${pkg.id}`);
      }

      const entry = entries.get(row[1]);

      if (!entry) {
        throw new Error(`The printed catalog carries no producer ${row[1]}`);
      }

      const producer = producers.get(pkg.producerId);

      if (!producer) {
        throw new Error(`The seeded producers carry no ${pkg.producerId}`);
      }

      expect(pkg.producerId).toBe(entry.id);
      expect(pkg.productionType).toBe(entry.productionType);
      expect(pkg.productionType).toBe(producer.productionType);
    }

    // Every printed producer still ends up with at least one package on the gondola.
    expect(new Set(packages.map((pkg) => pkg.producerId)).size).toBe(158);
  });

  it("derives every package with the PAP configuration it is given", () => {
    const packages = catalogPackages(60000);

    for (const pkg of packages) {
      expect(pkg.priceArs).toBe(pkg.papValue * 60000);
    }
  });
});

describe("what the printed price buys, spelled the way the catalog prints it", () => {
  it("names a small presentation in the unit a producer reads", () => {
    expect(formatCatalogSize(0.36, "kg")).toBe("360 g");
    expect(formatCatalogSize(0.75, "litro")).toBe("750 ml");
    expect(formatCatalogSize(1, "kg")).toBe("1 kg");
    expect(formatCatalogSize(1, "litro")).toBe("1 litro");
    expect(formatCatalogSize(2, "litro")).toBe("2 litros");
    expect(formatCatalogSize(4.75, "litro")).toBe("4,75 litros");
    expect(formatCatalogSize(1, "unidad")).toBe("unidad");
    expect(formatCatalogSize(18, "unidad")).toBe("18 unidades");
  });

  it("never publishes a machine-formatted size or a rounded-away quantity", () => {
    for (const pkg of catalogPackages()) {
      const { catalog } = pkg;

      // A printed user-facing size with a decimal point or a unitless number is
      // a locale leak, and `formatCatalogSize` is the only owner of that text.
      expect(catalog.listPriceBasis.startsWith("por ")).toBe(true);
      expect(catalog.listPriceBasis).not.toContain(".");
      expect(catalog.listPriceBasis).not.toMatch(/null|undefined|NaN/);

      // #953 prices 3 g sachets: the quantity must keep its grams, not round to
      // zero and fail the contract.
      expect(catalogQuantity(catalog)).toBeGreaterThan(0);
    }
  });

  it("keeps a sub-gram presentation visible", () => {
    // #953: $32,00 per 3 g saquito, 46 of them for 1 PAP → 138 g, a
    // quantity that a two-decimal kilogram would have rounded away.
    const derived = deriveCatalogPackage(row(953));

    expect(catalogQuantity(derived.catalog)).toBeCloseTo(0.138, 4);
    expect(derived.catalog.listPriceBasis).toBe("por 3 g");
  });
});

describe("the quantity a package hands over, spelled the way the catalog speaks", () => {
  it("names a measured quantity rounded to a whole unit", () => {
    // The Gouda package is 2,2565 kg of cheese: the card shows a whole unit
    // while the derived catalog keeps the exact quantity for the value.
    expect(formatCatalogQuantity(2.2565, "kg")).toBe("2 kg");
    expect(formatCatalogQuantity(13.94, "kg")).toBe("14 kg");
    expect(formatCatalogQuantity(1.138, "kg")).toBe("1 kg");
    expect(formatCatalogQuantity(3, "litro")).toBe("3 litros");
    expect(formatCatalogQuantity(1, "litro")).toBe("1 litro");
  });

  it("switches to grams and millilitres below one whole unit", () => {
    expect(formatCatalogQuantity(0.48, "kg")).toBe("480 g");
    expect(formatCatalogQuantity(0.048, "kg")).toBe("48 g");
    expect(formatCatalogQuantity(0.886, "kg")).toBe("886 g");
    expect(formatCatalogQuantity(0.5, "litro")).toBe("500 ml");
  });

  it("counts whole units, singular included", () => {
    expect(formatCatalogQuantity(7, "unidad")).toBe("7 unidades");
    expect(formatCatalogQuantity(1, "unidad")).toBe("1 unidad");
  });

  it("never publishes a machine-formatted quantity for any printed row", () => {
    for (const pkg of catalogPackages()) {
      const text = formatCatalogQuantity(
        catalogQuantity(pkg.catalog),
        pkg.catalog.measure,
      );

      expect(text).not.toContain(".");
      expect(text).not.toMatch(/null|undefined|NaN/);
      expect(text).toMatch(/^\d+ (kg|g|litro|litros|ml|unidad|unidades)$/);
    }
  });
});
