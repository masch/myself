import React, { useMemo, useState } from "react";
import {
  View,
  StyleSheet,
  ScrollView,
  Pressable,
  Platform,
} from "react-native";
import {
  AppBottomSheetModal,
  AppButton,
  Badge,
  Card,
  ChipButton,
  IconButton,
  ThemedText,
  ThemedTextInput,
  useToast,
} from "@/components";
import { colors, fontWeights, letterSpacings, radius, spacing } from "@/theme";
import { EXCHANGE_UNIT, type Producer, type TradeMatch } from "@myself/shared";
import { buildProducerLink } from "../barter-store";
import { productionTypeLabel } from "../production-type-labels";
import {
  hasPendingActions,
  summarizeProducerTrades,
  type ProducerTradeSummary,
} from "../inbox-utils";

interface ProducerHeaderSwitcherProps {
  activeProducer?: Producer;
  producers: Producer[];
  papConfigArs: number;
  onSelectProducer: (id: string) => void;
  onResetSeed?: () => void;
  /**
   * Every match, not only the active producer's: the selector answers "who still
   * owes an answer", which is a question about the other producers too.
   */
  matches?: TradeMatch[];
}

/**
 * Lowercase and accent-folded form of a producer field.
 *
 * Searching is how an operator reaches one of 158 producers, and nobody types
 * the tilde into a search box: "dona mecha" has to find "Doña Mecha".
 */
function foldForSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** "1 por responder" / "2 trueques": the count prefixes the stage it counts. */
function chipLabel(count: number, singular: string, plural = singular): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/**
 * The same facts as a sentence, for the row's accessibility label: a badge is
 * invisible to a screen reader, so the count has to be said out loud.
 */
function describeTradeSummary(summary: ProducerTradeSummary): string {
  const parts: string[] = [];

  if (summary.awaitingReply > 0) {
    parts.push(chipLabel(summary.awaitingReply, "por responder"));
  }
  if (summary.toCoordinate > 0) {
    parts.push(`${summary.toCoordinate} por coordinar entrega`);
  }
  if (summary.toConfirm > 0) {
    parts.push(`${summary.toConfirm} por confirmar llegada`);
  }
  if (summary.completed > 0) {
    parts.push(chipLabel(summary.completed, "trueque", "trueques"));
  }

  return parts.join(", ");
}

/**
 * Matches the query against the producer name and the place it is printed
 * under, because an operator remembers one or the other ("Doña Mecha" or
 * "Arroyo Leyes"), and the catalog is far too long to browse.
 *
 * Exported so the rule is testable without rendering: this repo has no
 * component renderer.
 */
export function filterProducers(
  producers: Producer[],
  query: string,
): Producer[] {
  const trimmed = query.trim();
  if (!trimmed) return producers;

  const needle = foldForSearch(trimmed);

  return producers.filter(
    (producer) =>
      foldForSearch(producer.name).includes(needle) ||
      foldForSearch(producer.address).includes(needle),
  );
}

export function ProducerHeaderSwitcher({
  activeProducer,
  producers,
  papConfigArs,
  onSelectProducer,
  onResetSeed,
  matches,
}: ProducerHeaderSwitcherProps) {
  const toast = useToast();
  const [isSelectorOpen, setIsSelectorOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [onlyWithActions, setOnlyWithActions] = useState(false);

  // A producer link only means something in a browser: it is the address of the gondola,
  // which someone pastes to another browser, so on native the affordance is not rendered.
  const canCopyLink = Platform.OS === "web";

  const tradeSummaries = useMemo(
    () => summarizeProducerTrades(matches ?? []),
    [matches],
  );

  const producersWithActions = useMemo(
    () =>
      producers.filter((producer) =>
        hasPendingActions(tradeSummaries[producer.id]),
      ).length,
    [producers, tradeSummaries],
  );

  // The search and the action filter compose: both narrow the same list.
  const filteredProducers = useMemo(() => {
    const matching = filterProducers(producers, query);

    return onlyWithActions
      ? matching.filter((producer) =>
          hasPendingActions(tradeSummaries[producer.id]),
        )
      : matching;
  }, [producers, query, onlyWithActions, tradeSummaries]);

  const closeSelector = () => {
    setIsSelectorOpen(false);
    setQuery("");
    setOnlyWithActions(false);
  };

  const openSelector = () => {
    setQuery("");
    setOnlyWithActions(false);
    setIsSelectorOpen(true);
  };

  const handleSelectProducer = (id: string) => {
    onSelectProducer(id);
    closeSelector();
  };

  const handleCopyProducerLink = async (producer: Producer) => {
    const link = buildProducerLink(window.location.origin, producer.id);

    try {
      await navigator.clipboard.writeText(link);
      toast.success(`Link de ${producer.name} copiado`);
    } catch {
      toast.error(`No se pudo copiar. Link: ${link}`);
    }
  };

  const renderProducerRow = (producer: Producer) => {
    const isActive = producer.id === activeProducer?.id;
    const summary = tradeSummaries[producer.id];

    return (
      <View style={styles.selectorRowWrapper}>
        <Pressable
          accessibilityRole="radio"
          accessibilityState={{ checked: isActive }}
          accessibilityLabel={`${producer.name}, ${producer.address}, ${productionTypeLabel(
            producer.productionType,
          )}${summary ? `, ${describeTradeSummary(summary)}` : ""}`}
          onPress={() => handleSelectProducer(producer.id)}
          testID={`producer-option-${producer.id}`}
          style={[styles.selectorRow, isActive && styles.selectorRowActive]}
        >
          <View style={styles.selectorRowText}>
            <ThemedText variant="body" style={styles.selectorName}>
              {producer.name}
            </ThemedText>
            <ThemedText variant="caption1" style={styles.selectorAddress}>
              📍 {producer.address}
            </ThemedText>
            <Badge
              label={productionTypeLabel(producer.productionType)}
              variant={isActive ? "success" : "outline"}
              size="sm"
              style={styles.selectorTypeBadge}
            />
            {/* What this producer still owes, then what it has done. Ordered by
                urgency, and only rendered when there is something to say. */}
            <View style={styles.selectorChips}>
              {summary?.awaitingReply ? (
                <Badge
                  label={chipLabel(summary.awaitingReply, "por responder")}
                  variant="warning"
                  size="md"
                  testID={`producer-awaiting-reply-${producer.id}`}
                />
              ) : null}
              {summary?.toCoordinate ? (
                <Badge
                  label={chipLabel(
                    summary.toCoordinate,
                    "por coordinar entrega",
                  )}
                  variant="primary"
                  size="md"
                  testID={`producer-to-coordinate-${producer.id}`}
                />
              ) : null}
              {summary?.toConfirm ? (
                <Badge
                  label={chipLabel(summary.toConfirm, "por confirmar llegada")}
                  variant="purple"
                  size="md"
                  testID={`producer-to-confirm-${producer.id}`}
                />
              ) : null}
              {summary?.completed ? (
                <Badge
                  label={chipLabel(summary.completed, "trueque", "trueques")}
                  variant="success"
                  size="md"
                  testID={`producer-completed-trades-${producer.id}`}
                />
              ) : null}
            </View>
          </View>

          {isActive && (
            <ThemedText variant="caption2" style={styles.activeFlag}>
              EN USO
            </ThemedText>
          )}
        </Pressable>

        {canCopyLink && (
          <IconButton
            icon="sf:link"
            size="small"
            accessibilityLabel={`Copiar link de ${producer.name}`}
            testID={`copy-link-${producer.id}`}
            onPress={() => void handleCopyProducerLink(producer)}
          />
        )}
      </View>
    );
  };

  return (
    <Card variant="elevated" style={styles.card}>
      {/* Two levels instead of one crowded row. The label, the name, the reset
          and two badges shared a single line, and the name was the only item
          that yielded: on a phone it printed "Vermut Sab…". The eyebrow names
          the field, the actions keep the right edge, and the name gets the full
          card width below them. */}
      <View style={styles.topRow}>
        <ThemedText variant="caption2" style={styles.eyebrow}>
          PRODUCTOR
        </ThemedText>

        <View style={styles.headerActions}>
          {/* The destructive reset is an icon with a spoken name: in a card this
              dense a labelled chip costs a whole line, and a textless control
              still has to say what it does. */}
          {onResetSeed && (
            <IconButton
              icon="sf:arrow.clockwise"
              // `large`, not `medium`: this is a destructive control, and the
              // header rewrite must not shrink its touch target on the way past.
              size="large"
              accessibilityLabel="Reiniciar datos"
              onPress={onResetSeed}
            />
          )}

          {/* One trigger instead of one chip per producer: the catalog is 158
              long. The sentence that explained it is gone, because the chip says
              what it does and the hint carries the catalog size to a screen
              reader. It keeps its own wrapper so the identity switch stays a
              single control inside its row. */}
          <View style={styles.switchRow} testID="producer-switch-row">
            <ChipButton
              title="Cambiar"
              icon="sf:magnifyingglass"
              variant="success"
              // The decorative glyph otherwise lands in the accessible name as an
              // empty node, so the name is stated explicitly.
              accessibilityLabel="Cambiar de productor"
              accessibilityHint={`Abre el buscador de los ${producers.length} productores de la red`}
              accessibilityState={{ expanded: isSelectorOpen }}
              onPress={openSelector}
              testID="producer-switch-trigger"
            />
          </View>
        </View>
      </View>

      {/* Two lines are the budget: enough for "Vermut Sabores Artesanales", the
          longest name the catalog prints, without pushing the chips down. */}
      <ThemedText
        variant="title2"
        style={styles.producerName}
        numberOfLines={2}
        testID="active-producer-name"
      >
        {activeProducer?.name ?? "Seleccionar productor"}
      </ThemedText>

      {/* The facts wrap instead of competing for the name's width. */}
      <View style={styles.badgeRow} testID="producer-badge-column">
        <Badge
          label={`1 ${EXCHANGE_UNIT} = $${papConfigArs.toLocaleString("es-AR")}`}
          variant="success"
          size="sm"
        />
        {activeProducer?.productionType && (
          <Badge
            label={productionTypeLabel(activeProducer.productionType)}
            variant="outline"
            size="sm"
          />
        )}
      </View>

      <AppBottomSheetModal
        visible={isSelectorOpen}
        onClose={closeSelector}
        scrollable={false}
        // A definite height, not just a `maxHeight` cap: the header, the filters and
        // the footer are fixed, and the list is the only child that may take space.
        // With a cap alone the list kept its content height on some platforms and
        // printed over the footer, so the "Cancelar" button ended up behind a row.
        // The sheet already reached this cap whenever the catalog is not filtered.
        sheetStyle={styles.selectorSheet}
        contentContainerStyle={styles.selectorContent}
        testID="producer-selector-modal"
      >
        <View style={styles.selectorHeader}>
          <ThemedText variant="headline" style={styles.selectorTitle}>
            Elegir productor
          </ThemedText>
          <ThemedText
            variant="caption1"
            style={styles.selectorCount}
            testID="producer-selector-count"
          >
            {filteredProducers.length} de {producers.length}
          </ThemedText>
        </View>

        {canCopyLink && (
          <ThemedText variant="caption1" style={styles.selectorCount}>
            Copiá el link de un productor y compartilo: quien lo abra opera como
            esa contraparte, con su propia cuenta. Las propuestas viven en este
            navegador — el link cambia quién sos, no lo que ves.
          </ThemedText>
        )}

        <ThemedTextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Buscar por nombre o localidad"
          accessibilityLabel="Buscar productor por nombre o localidad"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          autoFocus
          testID="producer-search-input"
        />

        {/* Answering something is the reason to switch identity, so the list can
            be narrowed to the producers that actually have something to do.
            It reads as a filter rather than a caption: a label, a chip with a
            body, a state glyph and the count behind it. */}
        <View style={styles.selectorFilters}>
          <ThemedText variant="caption2" style={styles.selectorFilterLabel}>
            FILTRAR:
          </ThemedText>
          <ChipButton
            title={`${onlyWithActions ? "Con" : "Sólo con"} acciones (${
              producersWithActions
            })`}
            icon={onlyWithActions ? "sf:checkmark.circle.fill" : "sf:circle"}
            variant={onlyWithActions ? "success" : "secondary"}
            accessibilityState={{ selected: onlyWithActions }}
            accessibilityHint="Muestra sólo los productores con algo pendiente"
            onPress={() => setOnlyWithActions((current) => !current)}
            testID="producer-filter-actions"
          />
        </View>

        {/* A plain ScrollView inside a bounded, clipping slot, not a FlatList:
            inside this sheet the virtualized list rendered without its scroll
            container, so it neither scrolled nor clipped and the 158 rows painted
            over the "Cancelar" footer. The catalog is 158 rows at most and the
            filter narrows it further, so the virtualization was not worth an
            unusable list. */}
        <View style={styles.selectorListSlot} testID="producer-list-slot">
          <ScrollView
            style={styles.selectorScroll}
            contentContainerStyle={styles.selectorRows}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {filteredProducers.length === 0 ? (
              <ThemedText
                variant="body"
                style={styles.emptyText}
                testID="producer-selector-empty"
              >
                {onlyWithActions
                  ? "Ningún productor tiene algo pendiente."
                  : `Ningún productor coincide con “${query.trim()}”.`}
              </ThemedText>
            ) : (
              filteredProducers.map((producer) => (
                <React.Fragment key={producer.id}>
                  {renderProducerRow(producer)}
                </React.Fragment>
              ))
            )}
          </ScrollView>
        </View>

        <View style={styles.selectorFooter}>
          <AppButton
            title="Cancelar"
            variant="secondary"
            onPress={closeSelector}
          />
        </View>
      </AppBottomSheetModal>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    backgroundColor: colors.secondarySystemBackground,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.separator,
  },
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: spacing.xs,
  },
  eyebrow: {
    color: colors.secondaryLabel,
    fontWeight: fontWeights.bold,
    letterSpacing: letterSpacings.caption,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  producerName: {
    color: colors.label,
    fontWeight: fontWeights.semibold,
    marginTop: spacing.xxs,
    marginBottom: spacing.xs,
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.xs,
  },
  switchRow: {
    flexDirection: "row",
    gap: spacing.xs,
  },
  selectorSheet: {
    height: "90%",
  },
  selectorContent: {
    // Definite parent plus a flexible slot: the list scrolls and the footer keeps
    // its own row instead of being pushed past the sheet's bottom edge.
    flex: 1,
    minHeight: 0,
  },
  selectorHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  selectorTitle: {
    color: colors.label,
    fontWeight: fontWeights.heavy,
  },
  selectorCount: {
    color: colors.secondaryLabel,
  },
  selectorFilters: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  selectorFilterLabel: {
    color: colors.secondaryLabel,
    fontWeight: fontWeights.bold,
    letterSpacing: letterSpacings.caption,
  },
  selectorListSlot: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minHeight: 0,
    marginTop: spacing.sm,
    overflow: "hidden",
  },
  selectorScroll: {
    flexGrow: 1,
    flexShrink: 1,
  },
  selectorRows: {
    gap: spacing.xs,
  },
  selectorRowWrapper: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  selectorRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    paddingHorizontal: spacing.compact,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderCurve: "continuous",
    borderWidth: 1,
    borderColor: colors.separator,
    backgroundColor: colors.systemBackground,
  },
  selectorRowActive: {
    borderColor: colors.systemGreen,
    backgroundColor: colors.systemGreenSubdued,
  },
  selectorRowText: {
    flex: 1,
    gap: spacing.xxs,
  },
  selectorName: {
    color: colors.label,
    fontWeight: fontWeights.semibold,
  },
  selectorAddress: {
    color: colors.secondaryLabel,
  },
  selectorTypeBadge: {
    alignSelf: "flex-start",
  },
  selectorChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: spacing.xs,
  },
  activeFlag: {
    color: colors.systemGreen,
    fontWeight: fontWeights.bold,
    letterSpacing: letterSpacings.caption,
  },
  emptyText: {
    color: colors.secondaryLabel,
    paddingVertical: spacing.md,
  },
  selectorFooter: {
    paddingTop: spacing.sm,
    flexShrink: 0,
  },
});
