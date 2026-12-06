import React, { useCallback, useEffect, useMemo, useState } from "react";
import { View, StyleSheet } from "react-native";
import { router } from "expo-router";
import {
  ScreenContainer,
  EmptyState,
  ThemedText,
  useToast,
} from "@/components";
import { colors, fontWeights, layout, spacing } from "@/theme";
import {
  useBarter,
  ProducerHeaderSwitcher,
  ProductPackageCard,
  GondolaFilterBar,
  GondolaSearch,
  TradeProposalModal,
  InboxEntryRow,
  isAwaitingReply,
  useGondolaParams,
  filterGondolaPackages,
  toggleProducerFilter,
  DEFAULT_CARD_VARIANT,
  type CardVariant,
  type GondolaPackage,
  type TradeLine,
} from "@/features/barter";
import type { ProductPackage } from "@myself/shared";

/**
 * How many cards the list draws before the operator scrolls.
 *
 * The gondola carries 1531 packages (four POC packs plus every printed product),
 * so only a screenful is mounted up front and the rest follows while scrolling:
 * rendering all of them froze the screen and defeated the search.
 */
const INITIAL_PACKAGES = 8;
const PACKAGES_PER_BATCH = 8;
/**
 * How many viewports of rows stay mounted, counted from the visible one. Seven
 * keeps the scroll back and forward immediate without holding a thousand cards
 * alive, which is what a plain scroll view did.
 */
const GONDOLA_WINDOW_SIZE = 7;

/** FlatList asks repeatedly: the package id is the row identity. */
const gondolaKeyExtractor = (pkg: GondolaPackage) => pkg.id;

/**
 * The gondola, as a tab (S2, T3).
 *
 * It used to be a pushed screen in the root stack, which is why its container claimed only
 * the bottom safe-area edge and the header owned the rest. A tab has no header and no
 * parent to go back to: the tab bar is the way out, and the container owns the whole safe
 * area again.
 *
 * It touches no SQLite, so it was also one of the two screens a barter simulation tab could
 * render before T5 removed that mode; the reason the screen lives inside the tab group is
 * that the gondola is a tab.
 */
export default function BarterScreen() {
  const toast = useToast();
  const {
    activeProducer,
    producers,
    papConfigArs,
    gondolaPackages,
    packages,
    availableUnits,
    incomingMatches,
    outgoingMatches,
    matches,
    productionTypeFilter,
    maxDistanceKm,
    producerFilterId,
    setActiveProducer,
    setProductionTypeFilter,
    setMaxDistanceKm,
    setProducerFilter,
    createTradeProposal,
    checkExpiredMatches,
    resetToSeed,
  } = useBarter();

  const [query, setQuery] = useState("");
  // Which of the two validation layouts the gondola draws. It lives beside the
  // filters because it is part of the gondola view: `useGondolaParams` carries it
  // into the address, so the choice survives a reload and can be shared as a link.
  const [cardVariant, setCardVariant] =
    useState<CardVariant>(DEFAULT_CARD_VARIANT);
  const [selectedTargetPackage, setSelectedTargetPackage] =
    useState<ProductPackage | null>(null);

  // The gondola view lives in the URL: the address reproduces the page and the
  // browser back button reverts a search, because a search that starts pushes one
  // history entry instead of hiding in component state.
  useGondolaParams({
    query,
    productionType: productionTypeFilter ?? "ALL",
    maxDistanceKm,
    cardVariant,
    producerFilter: producerFilterId,
    activeProducerId: activeProducer?.id,
    onApply: (state) => {
      setQuery(state.query);
      setProductionTypeFilter(state.productionType);
      setMaxDistanceKm(state.maxDistanceKm);
      setCardVariant(state.cardVariant);
      setProducerFilter(state.producerFilter);
    },
  });

  // Expiry is lazy, so the screen that counts owed answers settles it first:
  // the badge then reads the same statuses the inbox cards show. The predicate
  // itself comes from the inbox, so the two can never disagree about who owes
  // what.
  useEffect(() => {
    checkExpiredMatches();
  }, [checkExpiredMatches]);

  // Proposals waiting on the active producer's decision: only a request it
  // received has an answer owed. Its own pending proposals wait on the other
  // side, so they are not counted here.
  const actionableCount = activeProducer
    ? incomingMatches.filter((m) => isAwaitingReply(m, activeProducer.id))
        .length
    : 0;

  // The search and the two chip filters narrow the same list, so the header count
  // and the empty state always describe what is on screen.
  const visiblePackages = useMemo(
    () => filterGondolaPackages(gondolaPackages, query),
    [gondolaPackages, query],
  );

  // Asked once per render instead of once per row: a thousand cards would
  // otherwise rescan every outgoing proposal each time they mount.
  const pendingPackageIds = useMemo(
    () =>
      new Set(
        outgoingMatches
          .filter((m) => m.status === "PENDING")
          .flatMap((m) => m.targetLines.map((line) => line.packageId)),
      ),
    [outgoingMatches],
  );

  const handleOpenProposal = useCallback((pkg: ProductPackage) => {
    setSelectedTargetPackage(pkg);
  }, []);

  // One control, two states: the card chip and the header chip both come back
  // here, so pressing an active chip clears the filter instead of narrowing again.
  const handleToggleProducerFilter = useCallback(
    (producerId: string) => {
      setProducerFilter(toggleProducerFilter(producerFilterId, producerId));
    },
    [producerFilterId, setProducerFilter],
  );

  const handleClearProducerFilter = useCallback(() => {
    setProducerFilter(undefined);
  }, [setProducerFilter]);

  const handleConfirmProposal = (targetLines: TradeLine[]) => {
    if (!selectedTargetPackage || !activeProducer) return;

    try {
      // One side only (S1): the requester names what it wants, and nothing of
      // its own is reserved until the target answers with its offer.
      createTradeProposal({
        requesterId: activeProducer.id,
        targetProducerId: selectedTargetPackage.producerId,
        targetLines,
      });

      toast.success(
        `Propuesta enviada a ${
          producers.find((p) => p.id === selectedTargetPackage.producerId)?.name
        }.`,
      );
      setSelectedTargetPackage(null);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Error al enviar la propuesta",
      );
    }
  };

  const renderPackage = useCallback(
    ({ item }: { item: GondolaPackage }) => (
      <ProductPackageCard
        packageItem={item}
        variant={cardVariant}
        hasPendingProposal={pendingPackageIds.has(item.id)}
        producerFilterId={producerFilterId}
        onProposeTrade={handleOpenProposal}
        onToggleProducerFilter={handleToggleProducerFilter}
      />
    ),
    [
      pendingPackageIds,
      handleOpenProposal,
      handleToggleProducerFilter,
      cardVariant,
      producerFilterId,
    ],
  );

  const targetProducer = producers.find(
    (p) => p.id === selectedTargetPackage?.producerId,
  );
  // The ask side is a cart (issue #162): the target producer's in-stock
  // inventory, so the operator may ask for several products of the same
  // producer in one trade. The tapped card is excluded from the list — it is
  // already the cart's first line.
  const targetProducerPackages = useMemo(
    () =>
      packages.filter(
        (pkg) =>
          pkg.producerId === selectedTargetPackage?.producerId &&
          pkg.stockUnits > 0,
      ),
    [packages, selectedTargetPackage],
  );

  // The header names the filter; a stored or shared id the catalog lost resolves to
  // no name, and the gondola is unfiltered by then (see `deriveGondolaPackages`).
  const producerFilterName = producerFilterId
    ? producers.find((p) => p.id === producerFilterId)?.name
    : undefined;

  const trimmedQuery = query.trim();

  // Everything above the list is its header, so the producer switcher, the inbox,
  // the filters and the count scroll with the gondola instead of being a second
  // scrollable layer on top of it. The search field is the exception: it is
  // pinned above the list (see `fixedHeader` below), because a field that scrolls
  // is a field the software keyboard can cover.
  const listHeader = (
    <View style={styles.listHeader}>
      {/* Producer identity header and multi-tab switcher */}
      <ProducerHeaderSwitcher
        activeProducer={activeProducer}
        producers={producers}
        papConfigArs={papConfigArs}
        matches={matches}
        onSelectProducer={setActiveProducer}
        onResetSeed={resetToSeed}
      />

      {/* Inbox entry point */}
      <View style={styles.inboxRow}>
        <InboxEntryRow
          awaitingCount={actionableCount}
          onPress={() => router.push("/barter-inbox")}
        />
      </View>

      {/* Filter bar: production type, distance and the card layout under test */}
      <GondolaFilterBar
        selectedType={productionTypeFilter}
        onSelectType={setProductionTypeFilter}
        maxDistanceKm={maxDistanceKm}
        onSelectMaxDistance={setMaxDistanceKm}
        cardVariant={cardVariant}
        onSelectCardVariant={setCardVariant}
        producerFilterName={producerFilterName}
        onClearProducerFilter={handleClearProducerFilter}
      />

      <View style={styles.sectionHeader}>
        <ThemedText variant="title2" style={styles.sectionTitle}>
          Góndola de Productores ({visiblePackages.length})
        </ThemedText>
        <ThemedText variant="caption1" style={styles.sectionSubtitle}>
          Seleccioná un producto para proponer un trueque exacto de 1 PAP
        </ThemedText>
      </View>
    </View>
  );

  return (
    <>
      {/* Virtualised: 1531 packages cannot be a `map` inside a scroll view. The
          container owns the safe area, the gutter and the software keyboard, so
          the list is the screen's root the way `ScreenContainer.Scroll` is
          elsewhere. Since barter became a tab (T3) there is no stack header above
          this screen, so the container's default edges own the status bar too —
          the same geometry the other tabs scroll in.
          No back control: a tab has no parent screen to go back to, and the tab bar
          (or, on a pushed route, the header it belongs to) is where leaving lives. */}
      <ScreenContainer.List
        // The gutter belongs to the rows, not to the container: the switcher, the
        // filter bar, the search row and the card each carry `spacing.md`, so the
        // container's default padding added a second inset on top of theirs and
        // charged the cards 12px per side for nothing. Zero here and the 16 of the
        // rows is the whole gutter, which is also what keeps every element aligned.
        horizontalPadding={0}
        data={visiblePackages}
        keyExtractor={gondolaKeyExtractor}
        renderItem={renderPackage}
        fixedHeader={
          <View style={styles.searchRow}>
            {/* The field is on screen by construction, whatever the keyboard
                does: nothing covers it, so nothing has to dock it. */}
            <GondolaSearch value={query} onChangeText={setQuery} />
          </View>
        }
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          <EmptyState
            icon="sf:cart"
            title={
              trimmedQuery
                ? "Ningún producto coincide"
                : "No hay productos disponibles"
            }
            description={
              trimmedQuery
                ? `No encontramos “${trimmedQuery}” en el nombre de un producto ni en el de un productor. Probá con otra palabra o limpiá la búsqueda.`
                : "Probá cambiar los filtros de certificación o de distancia para ver productos de otros productores."
            }
            style={styles.emptyState}
          />
        }
        // The container owns the whole safe area, the gutter and the keyboard
        // reservation, exactly like `ScreenContainer.Scroll` does for scrolling
        // screens.
        initialNumToRender={INITIAL_PACKAGES}
        maxToRenderPerBatch={PACKAGES_PER_BATCH}
        windowSize={GONDOLA_WINDOW_SIZE}
        showsVerticalScrollIndicator={false}
        testID="gondola-list"
      />

      {/* Proposal initiation modal. The modal keeps its preselection in state
          initialized once, so it is keyed on the identity it belongs to: a new
          active producer or a new target package remounts it and preselection
          resets, instead of keeping the previous producer's package id. */}
      <TradeProposalModal
        key={`${activeProducer?.id ?? "none"}:${selectedTargetPackage?.id ?? "none"}`}
        visible={!!selectedTargetPackage}
        targetPackage={selectedTargetPackage}
        targetProducerName={targetProducer?.name}
        availableTargetPackages={targetProducerPackages}
        availableUnits={availableUnits}
        onConfirmProposal={handleConfirmProposal}
        onClose={() => setSelectedTargetPackage(null)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  listHeader: {
    gap: layout.cardGap,
  },
  inboxRow: {
    marginHorizontal: spacing.md,
  },
  searchRow: {
    marginHorizontal: spacing.md,
    paddingBottom: spacing.sm,
  },
  sectionHeader: {
    marginHorizontal: spacing.md,
  },
  sectionTitle: {
    color: colors.label,
    fontWeight: fontWeights.bold,
  },
  sectionSubtitle: {
    color: colors.secondaryLabel,
    marginTop: spacing.xxs,
  },
  emptyState: {
    marginVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
  },
});
