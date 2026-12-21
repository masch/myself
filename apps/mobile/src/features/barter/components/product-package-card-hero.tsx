import React from "react";
import { StyleSheet, View } from "react-native";
import { Card, ThemedText } from "@/components";
import { colors, fontWeights, spacing } from "@/theme";
import { catalogQuantity, formatCatalogQuantity } from "../catalog-packages";
import { formatPrintedPrice, packagingLabel } from "../product-card-copy";
import {
  PackageHandOver,
  PackageOrigin,
  PackageProducerFilter,
  PackageStatePills,
  packageCardStyles,
  type PackageCardLayoutProps,
} from "./product-card-parts";

/**
 * Layout A — the quantity is the card's headline.
 *
 * The defect this layout answers, in the user's words: the printed product name
 * was larger than "the proportional part that is 1 CHAMPA". Somebody standing in
 * the gondola is not comparing packaging, they are comparing **how much they get
 * for one CHAMPA**, so that is what the eye lands on first and the printed name
 * becomes identity underneath it.
 *
 * The packaging line exists to resolve the contradiction the old card created: it
 * announced `x 1/2 litro` at the top and `4,5 litros` in a caption, and nothing
 * said both were true (`9 envases de 500 ml` is how they are).
 *
 * Since the producer and its origin were highlighted, the card opens with that
 * block and the headline follows as one row — `32 kg Lenteja` — so the quantity
 * and the product name share a larger size and line instead of stacking the
 * retired `1 CHAMPA =` anchor above the name. The quantity goes first because
 * the gondola compares what one CHAMPA buys before it names the product.
 */
export function ProductPackageCardHero({
  packageItem,
  onProposeTrade,
  hasPendingProposal = false,
  producerFilterId,
  onToggleProducerFilter,
}: PackageCardLayoutProps) {
  const catalog = packageItem.catalog;
  const packaging = catalog ? packagingLabel(catalog) : null;

  return (
    <Card variant="elevated" style={packageCardStyles.card}>
      <PackageOrigin packageItem={packageItem} />

      {/* A package that predates the catalog block (a POC pack, an injected
          state) has no quantity to state: it still renders, led by its name. */}
      {catalog ? (
        <View style={styles.headlineRow}>
          <ThemedText
            variant="title1"
            style={styles.quantity}
            testID={`package-quantity-${packageItem.id}`}
          >
            {formatCatalogQuantity(catalogQuantity(catalog), catalog.measure)}
          </ThemedText>
          <ThemedText
            variant="title1"
            style={styles.title}
            numberOfLines={1}
            testID={`package-title-${packageItem.id}`}
          >
            {packageItem.title}
          </ThemedText>
        </View>
      ) : (
        <View style={styles.identity}>
          <ThemedText
            variant="headline"
            style={styles.title}
            testID={`package-title-${packageItem.id}`}
          >
            {packageItem.title}
          </ThemedText>
        </View>
      )}

      <PackageProducerFilter
        packageItem={packageItem}
        producerFilterId={producerFilterId}
        onToggleProducerFilter={onToggleProducerFilter}
      />

      {catalog ? (
        <View style={styles.truth}>
          {packaging ? (
            <ThemedText variant="callout" style={styles.packaging}>
              {`Son ${packaging}.`}
            </ThemedText>
          ) : null}
          <ThemedText variant="caption1" style={styles.listPrice}>
            {`El catálogo ${packaging ? "los" : "lo"} cobra a ${formatPrintedPrice(
              catalog.listPriceArs,
            )} ${catalog.listPriceBasis}.`}
          </ThemedText>
        </View>
      ) : null}

      <PackageStatePills packageItem={packageItem} />

      <PackageHandOver
        packageItem={packageItem}
        onProposeTrade={onProposeTrade}
        hasPendingProposal={hasPendingProposal}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  headlineRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  quantity: {
    color: colors.label,
    fontWeight: fontWeights.bold,
    flexShrink: 0,
  },
  identity: {
    marginBottom: spacing.sm,
  },
  title: {
    color: colors.label,
    flexShrink: 1,
  },
  truth: {
    marginBottom: spacing.sm,
  },
  packaging: {
    color: colors.label,
  },
  listPrice: {
    color: colors.secondaryLabel,
    marginTop: spacing.xxs,
  },
});
