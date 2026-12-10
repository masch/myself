import React, { useState } from "react";
import { View, StyleSheet, Modal, ScrollView } from "react-native";
import { Card, ThemedText, AppButton, Badge } from "@/components";
import {
  colors,
  fontWeights,
  layout,
  lineHeights,
  spacing,
  radius,
} from "@/theme";
import {
  EXCHANGE_UNIT,
  type ProductPackage,
  type TradeLine,
  type TradeMatch,
} from "@myself/shared";
import { catalogQuantity, formatCatalogQuantity } from "../catalog-packages";
import { packagingLabel } from "../product-card-copy";
import {
  addCartLine,
  cartTotal,
  offerBalanceError,
  removeCartLine,
  setCartLineUnits,
  type CartDraft,
} from "../cart-draft";

/**
 * The target's answer to a request: it accepts by building the offered cart.
 *
 * Single-round rule (S1, S2, S4): the requester names only what it wants, so the
 * offered side materializes here, at accept time, out of the requester's own
 * catalog and worth exactly the requested total. Nothing is negotiated back, so
 * this sheet is the whole answer besides rejecting.
 *
 * The file keeps its former name because the inbox imports it from this path;
 * the component it exports is no longer a counter-offer.
 */
interface OfferBuilderModalProps {
  visible: boolean;
  match: TradeMatch | null;
  /** The requester's display name: whose catalog this offer is built from. */
  requesterName?: string;
  /** The requester's stocked 1-PAP packages (`getOfferCandidates`). */
  candidates: ProductPackage[];
  /** Both producers' packages, for the titles of the requested cart. */
  allPackages: ProductPackage[];
  /**
   * Stock minus what the open proposals already reserve, excluding this match's
   * own reservation: nothing of the requester's is reserved while the proposal
   * is pending, so every candidate's whole availability is editable.
   */
  availableUnits: (packageId: string, excludeMatchId?: string) => number;
  /** The offer the target accepts with: its side of the finished trade. */
  onConfirm: (offeredLines: TradeLine[]) => void;
  onClose: () => void;
}

export function OfferBuilderModal({
  visible,
  match,
  requesterName,
  candidates,
  allPackages,
  availableUnits,
  onConfirm,
  onClose,
}: OfferBuilderModalProps) {
  // The offer starts empty: the target composes it, so nothing is preselected.
  const [draft, setDraft] = useState<CartDraft>({ lines: [] });

  if (!match) return null;

  const availabilityOf = (packageId: string) =>
    availableUnits(packageId, match.id);
  const unitsOf = (packageId: string) =>
    draft.lines.find((line) => line.packageId === packageId)?.units ?? 0;
  const offeredTotal = cartTotal(draft);
  const balanceError = offerBalanceError(draft, match.totalPap);
  const canSubmit = balanceError === null;

  // A draft line can outlive its candidacy: another accepted trade may consume
  // the requester's last units while this sheet is open, which drops the
  // package from the menu. The row stays so the target can take the units out
  // — a line you cannot see is a line you cannot remove, and the cart would
  // keep blocking the gate.
  const candidateIds = new Set(candidates.map((pkg) => pkg.id));
  const offerRows = [
    ...candidates,
    ...draft.lines
      .filter((line) => !candidateIds.has(line.packageId))
      .flatMap((line) => {
        const pkg = allPackages.find((entry) => entry.id === line.packageId);
        return pkg ? [pkg] : [];
      }),
  ];

  /** Moves one line in or out of the cart; 0 removes it. */
  const setUnits = (pkg: ProductPackage, units: number) => {
    const available = availabilityOf(pkg.id);
    setDraft((current) => {
      if (units <= 0) return removeCartLine(current, pkg.id);
      const withLine = current.lines.some((l) => l.packageId === pkg.id)
        ? current
        : addCartLine(current, pkg);
      return setCartLineUnits(withLine, pkg.id, units, available);
    });
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.sheetContainer}>
          <View style={styles.header}>
            <ThemedText variant="title2" style={styles.title}>
              Aceptar propuesta
            </ThemedText>
            <ThemedText variant="callout" style={styles.subtitle}>
              {requesterName ?? "El solicitante"} te pide {match.totalPap}{" "}
              {EXCHANGE_UNIT}. Armá tu oferta con productos suyos por el mismo
              total.
            </ThemedText>
          </View>

          <ScrollView
            style={styles.sheetBody}
            contentContainerStyle={styles.sheetBodyContent}
          >
            {/* What the requester asked for: the side that never changes. One
                  row per package, like the offer list below, so a multi-package
                  request reads as a list instead of a wrapped sentence. It lives
                  inside the scroll body because a long request must be able to
                  scroll, or it would push the balance and the buttons off the
                  sheet. */}
            <Card variant="subdued" style={styles.requestCard}>
              <ThemedText variant="caption1" style={styles.cardHeader}>
                TE PIDEN:
              </ThemedText>
              {match.targetLines.map((line) => {
                const pkg = allPackages.find((p) => p.id === line.packageId);
                return (
                  <View
                    key={line.packageId}
                    style={styles.requestRow}
                    testID={`requested-${line.packageId}`}
                  >
                    <View style={styles.requestRowText}>
                      <ThemedText
                        variant="headline"
                        style={styles.requestTitle}
                      >
                        {pkg?.title ?? line.packageId}
                      </ThemedText>
                      {pkg ? <CatalogDisclosure pkg={pkg} /> : null}
                    </View>
                    <ThemedText variant="body" style={styles.requestUnits}>
                      ×{line.units}
                    </ThemedText>
                  </View>
                );
              })}
              <View style={styles.requestMeta}>
                <Badge
                  label={`${match.totalPap} ${EXCHANGE_UNIT}`}
                  variant="primary"
                  size="sm"
                />
              </View>
            </Card>
            <ThemedText variant="headline" style={styles.sectionTitle}>
              Elegí qué querés de {requesterName ?? "el solicitante"} (1{" "}
              {EXCHANGE_UNIT} por paquete):
            </ThemedText>

            {candidates.length === 0 ? (
              <ThemedText variant="body" style={styles.emptyText}>
                {requesterName ?? "El solicitante"} no tiene productos con stock
                para armar la oferta.
              </ThemedText>
            ) : (
              offerRows.map((pkg) => {
                const units = unitsOf(pkg.id);
                const available = availabilityOf(pkg.id);
                const atCap = units >= available;
                return (
                  <View
                    key={pkg.id}
                    style={styles.candidateRow}
                    testID={`offer-candidate-${pkg.id}`}
                  >
                    <View style={styles.candidateText}>
                      <ThemedText variant="body" style={styles.candidateTitle}>
                        {pkg.title}
                      </ThemedText>
                      <ThemedText
                        variant="caption1"
                        style={styles.candidateStock}
                      >
                        {available > 0
                          ? `${available} disponible${available > 1 ? "s" : ""}`
                          : "Sin stock disponible"}
                      </ThemedText>
                      {pkg.catalog ? (
                        <View style={styles.candidateCatalog}>
                          <CatalogDisclosure pkg={pkg} />
                        </View>
                      ) : null}
                      {atCap && units > 0 ? (
                        <ThemedText
                          variant="caption2"
                          style={styles.candidateCap}
                        >
                          Sin más stock de este paquete
                        </ThemedText>
                      ) : null}
                    </View>

                    <View style={styles.stepper}>
                      <AppButton
                        title="−"
                        variant="secondary"
                        disabled={units <= 0}
                        onPress={() => setUnits(pkg, units - 1)}
                        style={styles.stepperBtn}
                        accessibilityLabel={`Quitar una unidad de ${pkg.title} de la oferta`}
                      />
                      <ThemedText variant="body" style={styles.stepperValue}>
                        {units}
                      </ThemedText>
                      <AppButton
                        title="+"
                        variant="secondary"
                        disabled={available <= 0 || atCap}
                        onPress={() => setUnits(pkg, units + 1)}
                        style={styles.stepperBtn}
                        accessibilityLabel={`Agregar una unidad de ${pkg.title} a la oferta`}
                      />
                    </View>
                  </View>
                );
              })
            )}
          </ScrollView>

          {/* Live total against the requested amount, pinned above the buttons:
              the gate and its reason stay on screen while the cart changes, and
              the reason is the message the store enforces at accept. */}
          <View
            style={[
              styles.balanceBanner,
              balanceError ? styles.balanceBannerError : null,
            ]}
          >
            <ThemedText
              variant="caption1"
              style={[
                styles.balanceText,
                balanceError ? styles.balanceTextError : null,
              ]}
            >
              {`⚖️ Σ ${offeredTotal} ${EXCHANGE_UNIT} ↔ ${match.totalPap} ${EXCHANGE_UNIT}`}
              {balanceError ? ` — ${balanceError}` : "."}
            </ThemedText>
          </View>

          <View style={styles.actionsRow}>
            <AppButton
              title="Cancelar"
              variant="secondary"
              onPress={onClose}
              style={styles.cancelBtn}
            />
            <AppButton
              title="Aceptar intercambio"
              variant="primary"
              disabled={!canSubmit}
              accessibilityLabel={
                canSubmit
                  ? "Aceptar intercambio"
                  : `Aceptar intercambio no disponible: ${balanceError}`
              }
              onPress={() => onConfirm(draft.lines)}
              style={styles.submitBtn}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** What a package really hands over, in the words the gondola cards use. */
function CatalogDisclosure({ pkg }: { pkg: ProductPackage }) {
  const catalog = pkg.catalog;

  if (!catalog) return null;

  const packaging = packagingLabel(catalog);
  const quantity = formatCatalogQuantity(
    catalogQuantity(catalog),
    catalog.measure,
  );

  return (
    <ThemedText variant="caption2" style={styles.catalogQuantity}>
      {packaging ? `${quantity} · ${packaging}` : quantity}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: colors.scrim,
    justifyContent: "flex-end",
  },
  sheetContainer: {
    backgroundColor: colors.systemBackground,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.lg,
    maxHeight: "85%",
  },
  header: {
    marginBottom: spacing.md,
  },
  title: {
    color: colors.label,
    fontWeight: fontWeights.heavy,
  },
  subtitle: {
    color: colors.secondaryLabel,
    marginTop: spacing.xxs,
  },
  requestCard: {
    backgroundColor: colors.secondarySystemBackground,
    borderRadius: radius.md,
    padding: spacing.sm,
    marginBottom: spacing.md,
  },
  cardHeader: {
    color: colors.secondaryLabel,
    fontWeight: fontWeights.bold,
  },
  requestTitle: {
    color: colors.label,
    marginTop: spacing.xxs,
  },
  requestRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  requestRowText: {
    flex: 1,
  },
  requestUnits: {
    color: colors.secondaryLabel,
    fontWeight: fontWeights.semibold,
  },
  requestMeta: {
    flexDirection: "row",
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  sectionTitle: {
    color: colors.label,
    marginBottom: spacing.xs,
  },
  sheetBody: {
    flexGrow: 0,
  },
  sheetBodyContent: {
    paddingBottom: spacing.sm,
  },
  candidateRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    borderWidth: 1.5,
    borderColor: colors.separator,
    borderRadius: radius.md,
    padding: spacing.sm,
    marginBottom: spacing.xs,
    backgroundColor: colors.systemBackground,
  },
  candidateText: {
    flex: 1,
  },
  candidateTitle: {
    fontWeight: fontWeights.semibold,
    color: colors.label,
  },
  candidateStock: {
    color: colors.secondaryLabel,
  },
  candidateCatalog: {
    marginTop: spacing.xxs,
  },
  candidateCap: {
    color: colors.secondaryLabel,
  },
  catalogQuantity: {
    color: colors.secondaryLabel,
  },
  emptyText: {
    color: colors.secondaryLabel,
    paddingVertical: spacing.md,
    textAlign: "center",
  },
  balanceBanner: {
    backgroundColor: colors.systemGreen12,
    borderRadius: radius.md,
    padding: spacing.sm,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
  },
  balanceBannerError: {
    backgroundColor: colors.destructiveSubdued,
  },
  balanceText: {
    color: colors.systemGreen,
    fontWeight: fontWeights.semibold,
    lineHeight: lineHeights.xs,
  },
  balanceTextError: {
    color: colors.systemRed,
  },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  stepperBtn: {
    minWidth: layout.iconSize.xl,
  },
  stepperValue: {
    minWidth: spacing.lg,
    textAlign: "center",
    fontWeight: fontWeights.semibold,
  },
  actionsRow: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  cancelBtn: {
    flex: 1,
  },
  submitBtn: {
    flex: 2,
  },
});
