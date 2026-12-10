import React, { useEffect, useState } from "react";
import { View, StyleSheet } from "react-native";
import { router } from "expo-router";
import {
  ScreenContainer,
  EmptyState,
  ThemedText,
  useToast,
} from "@/components";
import { colors, spacing } from "@/theme";
import {
  useBarter,
  ProducerHeaderSwitcher,
  TradeMatchCard,
  OfferBuilderModal,
  getOfferCandidates,
} from "@/features/barter";
import type { TradeLine, TradeMatch } from "@myself/shared";

/**
 * The trade inbox, as a tab.
 *
 * It was a pushed screen reached from a row inside the gondola's header, which made the one
 * thing a producer owes an answer on something it had to go looking for. As a tab it is one
 * press from anywhere, and it opens on what is unanswered: `Recibidos` first, `Enviados`
 * after it.
 *
 * The route name did not change with the move — it is still `barter-inbox`, still a row of
 * `SCREEN_ACCESS`, and still the address the trade specs open (`/barter-inbox?producerId=…`).
 * What changed is where the file lives, and with it the one prop this screen no longer needs:
 * as a pushed screen it had to name the safe-area edges it owned, and as a tab it keeps the
 * container's default edges, the same geometry the other tabs scroll in.
 */
export default function BarterInboxScreen() {
  const toast = useToast();
  const {
    activeProducer,
    producers,
    packages,
    availableUnits,
    papConfigArs,
    incomingMatches,
    outgoingMatches,
    matches,
    setActiveProducer,
    acceptTradeMatch,
    rejectTradeMatch,
    withdrawTradeProposal,
    checkExpiredMatches,
    resetToSeed,
  } = useBarter();

  // The proposal being answered: the target builds the offered cart here.
  const [offerMatch, setOfferMatch] = useState<TradeMatch | null>(null);

  // Evaluate TTL on mount so stale proposals surface as EXPIRED.
  useEffect(() => {
    checkExpiredMatches();
  }, [checkExpiredMatches]);

  const findProducer = (id: string) => producers.find((p) => p.id === id);

  // Accepting is answering with a cart, so the button opens the builder
  // instead of calling the store: nothing of the requester's is reserved while
  // the proposal is pending (S5).
  const handleAccept = (match: TradeMatch) => {
    setOfferMatch(match);
  };

  const handleConfirmOffer = (offeredLines: TradeLine[]) => {
    if (!offerMatch || !activeProducer) return;

    try {
      acceptTradeMatch({
        matchId: offerMatch.id,
        producerId: activeProducer.id,
        offeredLines,
      });
      toast.success("Trueque aceptado. El stock quedó reservado.");
      setOfferMatch(null);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "No se pudo aceptar el trueque",
      );
    }
  };

  const handleReject = (matchId: string) => {
    if (!activeProducer) return;

    try {
      rejectTradeMatch(matchId, activeProducer.id);
      toast.success("Propuesta rechazada.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "No se pudo rechazar la propuesta",
      );
    }
  };

  // Withdrawal releases the target's reserved stock now instead of at the TTL.
  const handleWithdraw = (matchId: string) => {
    if (!activeProducer) return;

    try {
      withdrawTradeProposal(matchId, activeProducer.id);
      toast.success("Propuesta retirada. El stock volvió a estar disponible.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "No se pudo retirar la propuesta",
      );
    }
  };

  const sortByUpdatedDesc = (a: TradeMatch, b: TradeMatch) =>
    new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();

  const handleOpenTrade = (matchId: string) => {
    router.push(`/barter-trade/${matchId}`);
  };

  const sortedIncoming = [...incomingMatches].sort(sortByUpdatedDesc);
  const sortedOutgoing = [...outgoingMatches].sort(sortByUpdatedDesc);

  return (
    <ScreenContainer.Scroll style={styles.container}>
      <ProducerHeaderSwitcher
        activeProducer={activeProducer}
        producers={producers}
        papConfigArs={papConfigArs}
        matches={matches}
        onSelectProducer={setActiveProducer}
        onResetSeed={resetToSeed}
      />

      {/* Received proposals */}
      <ThemedText variant="title2" style={styles.sectionTitle}>
        Recibidos
      </ThemedText>
      {sortedIncoming.length === 0 ? (
        <EmptyState
          icon="tray"
          title="Sin propuestas recibidas"
          description="Cuando otro productor te proponga un trueque, va a aparecer acá."
        />
      ) : (
        <View style={styles.sectionBody}>
          {sortedIncoming.map((match) => (
            <TradeMatchCard
              key={match.id}
              match={match}
              role="target"
              otherProducer={findProducer(match.requesterId)}
              packages={packages}
              onAccept={handleAccept}
              onReject={handleReject}
              onWithdraw={handleWithdraw}
              onOpenTrade={handleOpenTrade}
            />
          ))}
        </View>
      )}

      {/* Sent proposals */}
      <ThemedText variant="title2" style={styles.sectionTitle}>
        Enviados
      </ThemedText>
      {sortedOutgoing.length === 0 ? (
        <EmptyState
          icon="paperplane"
          title="Sin propuestas enviadas"
          description="Proponé un trueque desde la góndola para verlo acá."
        />
      ) : (
        <View style={styles.sectionBody}>
          {sortedOutgoing.map((match) => (
            <TradeMatchCard
              key={match.id}
              match={match}
              role="requester"
              otherProducer={findProducer(match.targetProducerId)}
              packages={packages}
              onAccept={handleAccept}
              onReject={handleReject}
              onWithdraw={handleWithdraw}
              onOpenTrade={handleOpenTrade}
            />
          ))}
        </View>
      )}

      {/* Offer builder. The draft is local state initialized once, so the modal
          is keyed on the match it is answering: another proposal remounts it and
          the cart starts empty again. */}
      <OfferBuilderModal
        key={offerMatch?.id ?? "none"}
        visible={!!offerMatch}
        match={offerMatch}
        requesterName={
          offerMatch ? findProducer(offerMatch.requesterId)?.name : undefined
        }
        candidates={offerMatch ? getOfferCandidates(packages, offerMatch) : []}
        allPackages={packages}
        availableUnits={availableUnits}
        onConfirm={handleConfirmOffer}
        onClose={() => setOfferMatch(null)}
      />
    </ScreenContainer.Scroll>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.systemBackground,
  },
  sectionTitle: {
    color: colors.label,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  sectionBody: {
    marginBottom: spacing.sm,
  },
});
