import { describe, expect, it } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import { PRODUCTION_TYPES, type ProductPackage } from "@myself/shared";
import { SEED_PACKAGES, SEED_PRODUCERS } from "../../barter-store";
import { FIXTURE_PACKAGES } from "../../__tests__/fixture-packages";
import { catalogPackages } from "../../catalog-packages";
import { PRIMAVERA_2026_PRODUCERS } from "../../producer-catalog";
import { ProductPackageCard } from "../product-package-card";
import {
  PackageOfferOption,
  resolveSelectedOffer,
} from "../trade-proposal-modal";
import { GondolaFilterBar, TYPE_OPTIONS } from "../gondola-filter-bar";

/**
 * The catalog copy the gondola and the proposal modal show is presentational, so
 * it is pinned through `renderToString` instead of a renderer this repo does not
 * ship. The `Modal` shell portals its children and renders nothing on the
 * server, which is why the offer row is its own exported component.
 */

/**
 * The rendered text of a card, without React's node-boundary comments.
 *
 * The marker is React's own literal (`<!-- -->`), not a general comment: this is
 * a test helper reading our own component output, never a sanitizer for
 * untrusted input, and stripping the exact sequence is what keeps the assertion
 * honest about the text the card renders.
 */
function textOf(html: string): string {
  return html.replaceAll("<!-- -->", "");
}

function catalogPackage(id: string): ProductPackage {
  const found = catalogPackages().find((pkg) => pkg.id === id);

  if (!found) {
    throw new Error(`The catalog carries no package ${id}`);
  }

  return found;
}

function renderCard(
  pkg: ProductPackage,
  overrides: {
    producerFilterId?: string;
    onToggleProducerFilter?: (producerId: string) => void;
  } = {},
): string {
  const producer = PRIMAVERA_2026_PRODUCERS.find(
    (entry) => entry.id === pkg.producerId,
  );

  if (!producer) {
    throw new Error(`The seeded producers carry no ${pkg.producerId}`);
  }

  return textOf(
    renderToString(
      <ProductPackageCard
        packageItem={{ ...pkg, producer, distanceKm: 12 }}
        onProposeTrade={() => {}}
        onToggleProducerFilter={overrides.onToggleProducerFilter ?? (() => {})}
        producerFilterId={overrides.producerFilterId}
      />,
    ),
  );
}

function renderFilterBar(producerFilterName?: string): string {
  return textOf(
    renderToString(
      <GondolaFilterBar
        selectedType="ALL"
        onSelectType={() => {}}
        onSelectMaxDistance={() => {}}
        producerFilterName={producerFilterName}
        onClearProducerFilter={() => {}}
      />,
    ),
  );
}

/**
 * The opening tag that carries one `testID`: its colours and its accessible name.
 *
 * The state of a chip lives on the element that also carries the `testID`, so that
 * tag is what a server render can be asked about — no renderer needed.
 */
function elementTag(html: string, testID: string): string {
  const marker = `data-testid="${testID}"`;
  const at = html.indexOf(marker);

  if (at === -1) throw new Error(`The markup carries no ${testID}`);

  return html.slice(html.lastIndexOf("<", at), html.indexOf(">", at) + 1);
}

/** The fill of one chip, so two states can be compared without naming a token. */
function backgroundColorOf(tag: string): string {
  const found = tag.match(/background-color:[^;"]+/);

  if (!found) throw new Error(`The chip tag carries no background: ${tag}`);

  return found[0];
}

function renderOffer(pkg: ProductPackage): string {
  return textOf(
    renderToString(
      <PackageOfferOption
        ownPackage={pkg}
        isSelected={false}
        onSelect={() => {}}
      />,
    ),
  );
}

describe("Barter Gondola Component Logic", () => {
  it("formats CHAMPA conversion badge correctly", () => {
    const papConfigArs = 50000;
    const formatted = `1 CHAMPA = $${papConfigArs.toLocaleString("es-AR")} ARS`;
    expect(formatted).toContain("50.000");
  });

  it("calculates balance equivalence for proposed barter packages", () => {
    const vermut = SEED_PACKAGES[0];
    const queso = SEED_PACKAGES[2];

    expect(vermut.papValue).toBe(1);
    expect(queso.papValue).toBe(1);
    expect(vermut.papValue === queso.papValue).toBe(true);
  });

  it("identifies out-of-stock products for barter", () => {
    const inStock = { ...SEED_PACKAGES[0], stockUnits: 3 };
    const outOfStock = { ...SEED_PACKAGES[0], stockUnits: 0 };

    expect(inStock.stockUnits > 0).toBe(true);
    expect(outOfStock.stockUnits > 0).toBe(false);
  });

  it("filters gondola items by production type", () => {
    const packages = SEED_PACKAGES;
    const organicOnly = packages.filter((p) => p.productionType === "ORGANIC");
    const agroOnly = packages.filter(
      (p) => p.productionType === "AGROECOLOGICAL",
    );

    expect(organicOnly.length).toBeGreaterThan(0);
    expect(organicOnly.every((p) => p.productionType === "ORGANIC")).toBe(true);
    expect(agroOnly.every((p) => p.productionType === "AGROECOLOGICAL")).toBe(
      true,
    );
  });

  it("excludes packages from the active producer in gondola", () => {
    const activeProducerId = SEED_PRODUCERS[0].id;
    const gondola = SEED_PACKAGES.filter(
      (p) => p.producerId !== activeProducerId,
    );

    expect(gondola.every((p) => p.producerId !== activeProducerId)).toBe(true);
  });

  it("offers a gondola filter option for every production type", () => {
    const offered = TYPE_OPTIONS.map((option) => option.value);

    for (const productionType of PRODUCTION_TYPES) {
      expect(offered).toContain(productionType);
    }
  });
});

describe("ProductPackageCard leads with what one CHAMPA buys", () => {
  it("puts the quantity and the product name on one line at the same size", () => {
    // #24: ten half-kilo bags are 5 kg, worth $146.375,60 — one CHAMPA buys ten.
    // The card drops the `1 CHAMPA =` anchor and reads the quantity and the
    // product name together, at the same size, on one line.
    const html = renderCard(catalogPackage("cat-24"));

    expect(html).not.toContain("1 CHAMPA =");
    expect(html).toContain("5 kg");
    const quantity = elementTag(html, "package-quantity-cat-24");
    const title = elementTag(html, "package-title-cat-24");
    expect(quantity).toContain("font-size:24px");
    expect(title).toContain("font-size:24px");
    expect(title).toContain("r-whiteSpace-");
    expect(title).toContain("r-textOverflow-");
    expect(html).toContain("Son 10 envases de 500 g.");
    expect(html).toContain("El catálogo los cobra a $14.637,56 por 500 g.");
    // Sealed presentations cannot land on 1 CHAMPA: the card states the facts and
    // stays silent about the rounding instead of billing an unavoidable gap.
    expect(html).not.toContain("abajo de 1 CHAMPA");
    expect(html).not.toContain("Ajuste a 1 CHAMPA");
    // The hero layout is the only one left: nothing renders the retired
    // label/value sheet's rows on the same package.
    expect(html).not.toContain("Te llevás por");
    expect(html).not.toContain("Cómo viene");
  });

  it("says a weighed package coincides exactly instead of naming a fraction", () => {
    // #5: Gouda at $22.158,20 por kg — the package derives 6,7695 kg, exactly
    // 1 CHAMPA, and the card displays the whole unit. Every package now lands on
    // 1 CHAMPA by construction, so no card states an adjustment at all: the
    // quantity and the printed price carry the story.
    const html = renderCard(catalogPackage("cat-5"));

    expect(html).toContain("7 kg");
    expect(html).toContain("El catálogo lo cobra a $22.158,20 por kg.");
    expect(html).not.toContain("Coincide exacto");
    expect(html).not.toContain("Ajuste a 1 CHAMPA");
    expect(html).not.toContain("envases de");
  });

  it("never repeats the ARS value of one CHAMPA inside a card", () => {
    // The anchor is one fact for the whole gondola and it already renders once, in
    // the list header. Repeating it per card is what the user asked to remove: a
    // constant the eye learns to skip, in the row where the variable number lives.
    expect(renderCard(catalogPackage("cat-24"))).not.toContain("150.000");
  });

  it("renders a package that carries no catalog block", () => {
    // A state a build injects or a producer already stored can still carry a
    // package that predates the catalog block, so the card keeps its copy.
    const html = renderCard(FIXTURE_PACKAGES[0]);

    expect(html).not.toContain("1 CHAMPA =");
    expect(html).not.toContain("El catálogo");
    expect(html).not.toContain("Coincide exacto");
    expect(html).toContain(FIXTURE_PACKAGES[0].title);
    expect(
      elementTag(html, `package-title-${FIXTURE_PACKAGES[0].id}`),
    ).toContain("font-size:15px");
    expect(html).toContain("ENTREGÁS");
    expect(html).toContain("1 CHAMPA");
    expect(html).toContain("Proponer intercambio");
  });
});

/**
 * The producer, the distance and the place decide whether a trade is even
 * practical — nobody drives to Tilcara for one CHAMPA — yet they sat in a grey
 * caption under the printed price. The user asked for them highlighted
 * **on every card** (`por card`), not once in the list header: the producer
 * changes between the packages of one list, so a header cannot name it.
 */
describe("ProductPackageCard highlights who sells it and where it comes from", () => {
  it("opens every card with the producer, the distance and the place", () => {
    const html = renderCard(catalogPackage("cat-24"));

    // The block is a card part, not two loose lines: its own test id is what
    // proves the three facts travel together.
    expect(elementTag(html, "card-origin-cat-24")).toContain("data-testid");
    expect(html).toContain("Naturaleza Viva");
    expect(html).toContain("a 12 km");
    expect(html).toContain("Guadalupe Norte, Santa Fe");
  });

  it("retires the two grey lines the highlighted block replaces", () => {
    const html = renderCard(catalogPackage("cat-24"));

    // `de {producer}` under the product name and the pinned location line were
    // the old, lowest hierarchy: the same facts now open the card. The pin is
    // gone outright, and the producer is named three times for one card — the
    // block, then the chip's title and its accessible name, which say what
    // pressing it does. A fourth mention is the line this test retired.
    expect(html).not.toContain("📍");
    expect(html.split("Naturaleza Viva").length - 1).toBe(3);
  });

  it("still states the origin on a package that carries no catalog block", () => {
    // A package can predate the catalog block and still be on offer, so the
    // origin block never depends on the equivalence being printable.
    const html = renderCard(FIXTURE_PACKAGES[0]);

    expect(elementTag(html, `card-origin-${FIXTURE_PACKAGES[0].id}`)).toContain(
      "data-testid",
    );
    expect(html).toContain("a 12 km");
  });
});

/**
 * The producer filter is one chip on every card ("en todas las cards va el chip"),
 * and the chip is the only control the card adds: the filter state itself is
 * declared once, on the list header, never per card.
 */
describe("ProductPackageCard offers the producer filter on every card", () => {
  const oil = catalogPackage("cat-2");
  const chipId = "card-producer-filter-naturaleza-viva";

  it("renders one idle chip under the producer", () => {
    const html = renderCard(oil);
    const tag = elementTag(html, chipId);

    expect(html).toContain("Ver solo de Naturaleza Viva");
    expect(tag).toContain(
      'aria-label="Ver solo los productos de Naturaleza Viva"',
    );
    expect(tag).toContain('aria-selected="false"');

    // One chip per card, and never inside the footer action: a toggle nested in
    // the button that starts a trade would be a pressable inside a pressable.
    expect(html.split('data-testid="card-producer-filter-').length - 1).toBe(1);
    expect(html.indexOf(`data-testid="${chipId}"`)).toBeLessThan(
      html.indexOf("ENTREGÁS"),
    );
  });

  it("turns that chip into the applied state while its producer is filtered", () => {
    const idle = renderCard(oil);
    const active = renderCard(oil, { producerFilterId: "naturaleza-viva" });
    const tag = elementTag(active, chipId);

    expect(active).toContain("Solo Naturaleza Viva");
    expect(active).not.toContain("Ver solo de Naturaleza Viva");
    expect(tag).toContain(
      'aria-label="Quitar el filtro de productor Naturaleza Viva"',
    );
    expect(tag).toContain('aria-selected="true"');

    // Colour never carries the state alone: the two states differ in fill and the
    // copy says which state it is in.
    expect(backgroundColorOf(tag)).not.toBe(
      backgroundColorOf(elementTag(idle, chipId)),
    );
  });

  it("leaves the chip idle when another producer is the filtered one", () => {
    const html = renderCard(oil, { producerFilterId: "sabado" });
    const tag = elementTag(html, chipId);

    expect(html).toContain("Ver solo de Naturaleza Viva");
    expect(tag).toContain('aria-selected="false"');
  });
});

/**
 * The active filter is declared once, on the list header, so a card never has to be
 * found and read to know what the gondola is filtered by — the same rule S3 already
 * set for the CHAMPA anchor.
 */
describe("GondolaFilterBar declares the applied producer filter once", () => {
  it("renders the filter at the top of the bar with a chip that clears it", () => {
    const html = renderFilterBar("Naturaleza Viva");
    const tag = elementTag(html, "gondola-producer-filter-active");

    expect(html).toContain("Filtrando por");
    expect(html).toContain("Naturaleza Viva");
    expect(tag).toContain(
      'aria-label="Quitar el filtro de productor Naturaleza Viva"',
    );

    // One row, above the filters it narrows.
    expect(
      html.split('data-testid="gondola-producer-filter-row"').length - 1,
    ).toBe(1);
    expect(
      html.indexOf('data-testid="gondola-producer-filter-row"'),
    ).toBeLessThan(html.indexOf('data-testid="gondola-filter-row"'));
  });

  it("draws the applied chip in the fill the selected filters already use", () => {
    const html = renderFilterBar("Naturaleza Viva");
    const applied = backgroundColorOf(
      elementTag(html, "gondola-producer-filter-active"),
    );

    // The oracle the retired card-layout chip used to provide: "applied" is not a private
    // colour, it is the one a selected filter draws — and an idle chip draws neither.
    expect(applied).toBe(
      backgroundColorOf(elementTag(html, "gondola-filter-ALL")),
    );
    expect(applied).not.toBe(
      backgroundColorOf(elementTag(html, "gondola-filter-ORGANIC")),
    );
  });

  it("shows no applied row while the gondola is unfiltered", () => {
    const html = renderFilterBar();

    expect(html).not.toContain('data-testid="gondola-producer-filter-row"');
    expect(html).not.toContain("Filtrando por");
    expect(html).not.toContain('data-testid="gondola-producer-filter-active"');

    // The two filter rows the bar already had are untouched.
    for (const row of ["gondola-filter-row", "gondola-distance-row"]) {
      expect(html).toContain(`data-testid="${row}"`);
    }

    // The card-layout selector is gone: no title, no row, no chip.
    expect(html).not.toContain("Ver card:");
    expect(html).not.toContain('data-testid="gondola-card-variant-row"');
    expect(html).not.toContain('data-testid="card-variant-');
  });
});

describe("PackageOfferOption tells the producer what it hands over", () => {
  it("shows the quantity on offer and stays silent on a sealed package's rounding", () => {
    // #24: ten half-kilo bags, sold by the sealed presentation — the modal
    // used to print the rounding as a peso difference, which no sealed card
    // states anymore: one trade, one language.
    const html = renderOffer(catalogPackage("cat-24"));

    expect(html).toContain("5 kg · 10 envases de 500 g");
    expect(html).not.toContain("de 1 CHAMPA");
    expect(html).not.toContain("real ");
  });

  it("keeps the badge-only copy for a package without a catalog block", () => {
    const html = renderOffer(FIXTURE_PACKAGES[0]);

    expect(html).toContain("1 CHAMPA");
    expect(html).not.toContain("envases de");
    expect(html).not.toContain("Queda");
    expect(html).not.toContain("real");
  });
});

describe("resolveSelectedOffer", () => {
  const offers = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it("keeps the offer the operator picked while it still matches", () => {
    expect(resolveSelectedOffer(offers, "b")).toBe("b");
  });

  it("moves to the first offer still visible when the pick left the list", () => {
    expect(resolveSelectedOffer([{ id: "c" }], "b")).toBe("c");
  });

  it("selects nothing when the query matches nothing", () => {
    expect(resolveSelectedOffer([], "b")).toBe("");
  });
});
