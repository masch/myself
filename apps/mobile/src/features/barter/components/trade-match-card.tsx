import React from "react";
import { View, StyleSheet } from "react-native";
import { Card, ThemedText, AppButton, Badge } from "@/components";
import { colors, fontWeights, spacing, radius } from "@/theme";
import {
  EXCHANGE_UNIT,
  type Producer,
  type ProductPackage,
  type TradeLine,
  type TradeMatch,
  type TradeMatchStatus,
} from "@myself/shared";
import { getMatchActionAvailability, type TradeRole } from "../inbox-utils";

const STATUS_DISPLAY: Record<
  TradeMatchStatus,
  {
    label: string;
    variant: "primary" | "success" | "neutral" | "warning" | "destructive";
  }
> = {
  PENDING: { label: "Pendiente", variant: "warning" },
  ACCEPTED: { label: "Aceptado", variant: "success" },
  WAITING_DELIVERY: { label: "Entrega en curso", variant: "primary" },
  COMPLETED: { label: "Completado", variant: "success" },
  REJECTED: { label: "Rechazado", variant: "destructive" },
  EXPIRED: { label: "Expirado", variant: "neutral" },
  CANCELLED_INSUFFICIENT_STOCK: {
    label: "Cancelado (sin stock)",
    variant: "neutral",
  },
  CANCELLED_BY_PRODUCER: { label: "Cancelado", variant: "neutral" },
  CANCELLED_BY_REQUESTER: { label: "Retirado", variant: "neutral" },
};

interface TradeMatchCardProps {
  match: TradeMatch;
  role: TradeRole;
  otherProducer: Producer | undefined;
  /** Every package the carts may name, for title lookup. */
  packages: ProductPackage[];
  /** The target answers a request by building the offered cart. */
  onAccept: (match: TradeMatch) => void;
  onReject: (matchId: string) => void;
  /** The requester retracts its own unanswered proposal. */
  onWithdraw: (matchId: string) => void;
  onOpenTrade?: (matchId: string) => void;
}

export function TradeMatchCard({
  match,
  role,
  otherProducer,
  packages,
  onAccept,
  onReject,
  onWithdraw,
  onOpenTrade,
}: TradeMatchCardProps) {
  // One row per package: a multi-package cart read as one wrapped sentence hid
  // where one product ended and the next began.
  const titleOf = (line: TradeLine) =>
    packages.find((pkg) => pkg.id === line.packageId)?.title ?? line.packageId;
  const actions = getMatchActionAvailability(match.status, role);
  const statusDisplay = STATUS_DISPLAY[match.status];
  const hasActions =
    actions.canAccept || actions.canReject || actions.canWithdraw;

  // A live proposal carries one side only: what the requester asked for. The
  // offered cart exists from the accept on (S1, S9), so the two-sided summary
  // appears exactly when there is a second cart to show.
  const hasOfferedSide = match.offeredLines.length > 0;

  const isActiveProposal = match.status === "PENDING";
  const expiresLabel = isActiveProposal
    ? `Vence ${new Date(match.expiresAt).toLocaleString("es-AR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })}`
    : null;

  return (
    <Card variant="subdued" style={styles.card}>
      {/* Header: counterpart, the trade's total and its status. The CHAMPA total
          is the headline number of the row, not a footnote under the carts. */}
      <View style={styles.headerRow}>
        <ThemedText variant="headline" style={styles.counterpart}>
          {role === "target" ? "De: " : "Para: "}
          {otherProducer?.name ?? "Productor desconocido"}
        </ThemedText>
        <View style={styles.headerBadges}>
          <Badge
            label={`${match.totalPap} ${EXCHANGE_UNIT}`}
            variant="outline"
            size="sm"
          />
          <Badge
            label={statusDisplay.label}
            variant={statusDisplay.variant}
            size="sm"
          />
        </View>
      </View>

      {/* Exchange summary */}
      <View style={styles.exchangeRow}>
        {hasOfferedSide ? (
          <View style={styles.exchangeSide}>
            <ThemedText variant="caption1" style={styles.exchangeLabel}>
              {role === "target" ? "TE OFRECEN" : "OFRECÉS"}
            </ThemedText>
            <CartLineList lines={match.offeredLines} titleOf={titleOf} />
          </View>
        ) : null}
        {hasOfferedSide ? (
          <ThemedText variant="title2" style={styles.exchangeArrow}>
            ⇄
          </ThemedText>
        ) : null}
        <View style={styles.exchangeSide}>
          <ThemedText variant="caption1" style={styles.exchangeLabel}>
            {role === "target" ? "PIDEN DE VOS" : "PEDÍS"}
          </ThemedText>
          <CartLineList lines={match.targetLines} titleOf={titleOf} />
        </View>
      </View>

      {expiresLabel ? (
        <ThemedText variant="caption1" style={styles.expiry}>
          {expiresLabel}
        </ThemedText>
      ) : null}

      {/* Delivery state (handshake detail lives in the trade screen) */}
      {match.status === "WAITING_DELIVERY" ? (
        <ThemedText variant="caption1" style={styles.deliveryNote}>
          📦 Entrega en curso — confirmada por:{" "}
          {[
            match.deliveryConfirmation.confirmedByRequester
              ? "solicitante"
              : null,
            match.deliveryConfirmation.confirmedByTarget ? "receptor" : null,
          ]
            .filter(Boolean)
            .join(" y ") || "nadie todavía"}
          .
        </ThemedText>
      ) : null}

      {/* Who owes the answer: the side that cannot act sees who it waits on. */}
      {actions.awaitingResponseFrom ? (
        <ThemedText variant="caption1" style={styles.waitingNote}>
          ⏳ Esperando respuesta de {otherProducer?.name ?? "la otra parte"}.
        </ThemedText>
      ) : null}

      {/* Delivery entry point */}
      {match.status === "WAITING_DELIVERY" && onOpenTrade ? (
        <View style={styles.actionsRow}>
          <AppButton
            title="Coordinar entrega"
            variant="primary"
            onPress={() => onOpenTrade(match.id)}
            style={styles.actionBtn}
          />
        </View>
      ) : null}

      {/* Actions */}
      {hasActions ? (
        <View style={styles.actionsRow}>
          {actions.canReject ? (
            <AppButton
              title="Rechazar"
              variant="secondary"
              onPress={() => onReject(match.id)}
              style={styles.actionBtn}
            />
          ) : null}
          {actions.canWithdraw ? (
            <AppButton
              title="Retirar propuesta"
              variant="secondary"
              onPress={() => onWithdraw(match.id)}
              style={styles.actionBtn}
            />
          ) : null}
          {actions.canAccept ? (
            <AppButton
              // The target no longer answers with a single tap: it opens the
              // builder and composes the cart it gives back, so the label
              // names the review, not a decision it has not made yet.
              title="Revisar propuesta"
              variant="primary"
              onPress={() => onAccept(match)}
              style={styles.actionBtn}
            />
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

/**
 * One cart as a list of rows.
 *
 * The card shows both sides of an accepted trade side by side, so a cart
 * rendered as a single wrapped sentence became unreadable the moment it held
 * more than one package.
 */
function CartLineList({
  lines,
  titleOf,
}: {
  lines: TradeLine[];
  titleOf: (line: TradeLine) => string;
}) {
  return (
    <View style={styles.exchangeLines}>
      {lines.map((line, index) => (
        <ThemedText
          // A peer payload may repeat a package; the index keeps the key unique.
          key={`${line.packageId}-${index}`}
          variant="callout"
          style={styles.exchangeLine}
        >
          {titleOf(line)} ×{line.units}
        </ThemedText>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.secondarySystemBackground,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
    gap: spacing.xs,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: spacing.sm,
  },
  counterpart: {
    color: colors.label,
    flex: 1,
  },
  exchangeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  exchangeSide: {
    flex: 1,
  },
  exchangeLabel: {
    color: colors.secondaryLabel,
    fontWeight: fontWeights.bold,
  },
  exchangeLines: {
    marginTop: spacing.xxs,
    gap: spacing.xxs,
  },
  exchangeLine: {
    color: colors.label,
  },
  exchangeArrow: {
    color: colors.secondaryLabel,
  },
  headerBadges: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  expiry: {
    color: colors.secondaryLabel,
  },
  deliveryNote: {
    color: colors.secondaryLabel,
  },
  waitingNote: {
    color: colors.secondaryLabel,
  },
  actionsRow: {
    flexDirection: "row",
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  actionBtn: {
    flex: 1,
  },
});
