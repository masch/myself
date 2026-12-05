import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { View, StyleSheet, Alert } from "react-native";
import { Image } from "expo-image";
import { useKeepAwake } from "expo-keep-awake";
import { useFocusEffect } from "expo-router";
import {
  isDndActive,
  isDndCheckSupported,
  isNotificationPolicyAccessGranted,
  setDndActive,
  openDndSettings,
} from "@/modules/dnd-status";
import { useMeditation } from "@/hooks/use-meditation";
import { useReadings } from "@/hooks/use-readings";
import {
  meditationCodec,
  type MeditationViewState,
} from "@/features/meditation/meditation-view-params";
import { useUrlViewState } from "@/hooks/use-url-view-state";
import { ShareReadingButton } from "./share-reading-button";
import {
  AppButton,
  AppIcon,
  Badge,
  ChipButton,
  EmptyState,
  StepperButton,
  MeditationText,
  ScreenContainer,
  Collapsible,
  ThemedText,
  Card,
  NativeSwitch,
} from "@/components";

import {
  colors,
  fontSizes,
  fontWeights,
  letterSpacings,
  lineHeights,
  shadows,
  spacing,
  typography,
} from "@/theme";

function formatTime(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}

function formatClock(hour: number, minute: number): string {
  const h = hour.toString().padStart(2, "0");
  const m = minute.toString().padStart(2, "0");
  return `${h}:${m}`;
}

/**
 * The wake lock lives as long as this component is mounted, which is how the lock
 * follows a running session instead of the whole tab: the meditation tab stays
 * mounted while the user is elsewhere, and a lock nobody needs keeps the phone awake.
 */
function ScreenAwake() {
  useKeepAwake(undefined, { suppressDeactivateWarnings: true });
  return null;
}

/**
 * Displays the meditation session: timer, program, gong and reading.
 *
 * One of the two views of the practice tab (T4). It is not a route, so it renders no screen
 * container of its own: `PracticeScreen` owns the safe area, the segmented control and the
 * database guard, and this view fills what is left of it.
 */
function MeditationScreen({ active = true }: { active?: boolean }) {
  // The lock is taken only while a session is running and this screen is the one on
  // top: the tab navigator keeps every tab mounted, so an unconditional hook held a
  // lock for a session the user might not even be looking at.
  const [isScreenFocused, setIsScreenFocused] = useState(true);
  /**
   * Whether this view is the one on show inside the practice tab.
   *
   * The navigator's focus is not enough: the tab keeps a visited view mounted (so a running
   * session survives a switch), and with both mounted the route stays `/practice` for both.
   * Everything that must follow the *visible* view — the wake lock today — reads this.
   */
  const shown = active;
  useFocusEffect(
    useCallback(() => {
      setIsScreenFocused(true);
      return () => setIsScreenFocused(false);
    }, []),
  );
  const {
    status,
    moments,
    currentMomentIndex,
    currentMoment,
    isWaitingForScheduledTime,
    elapsedSeconds,
    targetHour,
    targetMinute,
    alarmEnabled,
    setTargetHour,
    setTargetMinute,
    setAlarmEnabled,
    startSession,
    pauseSession,
    resumeSession,
    nextMoment,
    resetSession,
    playSingleGong,
    playTripleGong,
  } = useMeditation();

  const { readings, recordRead, isLoading } = useReadings();
  const [currentReadingOffset, setCurrentReadingOffset] = useState(0);
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [showDndNotice, setShowDndNotice] = useState(false);

  const recordedSessionReadingIdRef = useRef<string | null>(null);

  const incrementHour = () => setTargetHour((prev) => (prev + 1) % 24);
  const decrementHour = () => setTargetHour((prev) => (prev - 1 + 24) % 24);
  const incrementMinute = () => setTargetMinute((prev) => (prev + 1) % 60);
  const decrementMinute = () => setTargetMinute((prev) => (prev - 1 + 60) % 60);

  const isRunning = status === "running";
  const isPaused = status === "paused";
  const isCompleted = status === "completed";
  const isIdle = status === "idle";

  // Prioritize unread readings (times_read === 0), fallback to all readings
  const unreadReadings = readings.filter((r) => r.times_read === 0);
  const candidateReadings =
    unreadReadings.length > 0 ? unreadReadings : readings;
  // The reading on screen travels in the address, so "leé esto" is a link. The
  // identity is the id, never the offset: the list is unread-first, so an offset
  // points at a different text as soon as one gets read.
  //
  // A reading that has already been read is not among the unread-first candidates,
  // and the screen records readings as read on its own — so a shared link would
  // stop resolving right after the receiver finishes it. The linked reading is
  // therefore pinned and shown until the arrows move somewhere else.
  const [pinnedReadingId, setPinnedReadingId] = useState<string | null>(null);
  const pinnedReading =
    pinnedReadingId !== null
      ? (readings.find((reading) => reading.id === pinnedReadingId) ?? null)
      : null;
  const activeReading =
    pinnedReading ??
    (candidateReadings.length > 0
      ? candidateReadings[currentReadingOffset % candidateReadings.length]
      : null);

  const moveReading = useCallback((delta: number) => {
    setPinnedReadingId(null);
    setCurrentReadingOffset((previous) => previous + delta);
  }, []);

  const meditationView = useMemo<MeditationViewState>(
    () => ({ readingId: activeReading?.id }),
    [activeReading?.id],
  );

  const applyMeditationView = useCallback(
    (next: MeditationViewState) => {
      if (!next.readingId) return true;

      // Anything the device knows can be shown, including a reading that is not in
      // the unread-first candidates.
      const known = readings.find((reading) => reading.id === next.readingId);
      if (!known) {
        // Nothing loaded yet: ask for the same address again. Once loading is over,
        // the id does not exist and the address must stop naming it.
        return isLoading ? false : "rejected";
      }

      const index = candidateReadings.findIndex(
        (reading) => reading.id === next.readingId,
      );

      if (index < 0) {
        setPinnedReadingId(next.readingId);
        return true;
      }

      setPinnedReadingId(null);
      setCurrentReadingOffset(index);
      return true;
    },
    [readings, candidateReadings, isLoading],
  );

  useUrlViewState({
    route: "/meditation",
    codec: meditationCodec,
    state: meditationView,
    onApply: applyMeditationView,
  });

  // Auto-record reading log as read when transitioning to Moment 2 (index 1) or beyond
  useEffect(() => {
    if (
      currentMomentIndex >= 1 &&
      activeReading &&
      recordedSessionReadingIdRef.current !== activeReading.id
    ) {
      recordedSessionReadingIdRef.current = activeReading.id;
      recordRead(activeReading.id).catch((err) => {
        console.error("Failed to auto-record reading log on Moment 2:", err);
      });
    }
  }, [currentMomentIndex, activeReading, recordRead]);

  // Turn off DND when session is completed
  useEffect(() => {
    if (
      status === "completed" &&
      isDndCheckSupported() &&
      isNotificationPolicyAccessGranted()
    ) {
      setDndActive(false);
    }
  }, [status]);

  const handleResetSession = () => {
    recordedSessionReadingIdRef.current = null;
    setShowDndNotice(false);
    if (isDndCheckSupported() && isNotificationPolicyAccessGranted()) {
      setDndActive(false);
    }
    void resetSession().catch(() => {});
  };

  const handleStartSession = () => {
    if (isDndCheckSupported()) {
      if (isNotificationPolicyAccessGranted()) {
        // Granted: silence automatically
        setDndActive(true);
      } else {
        const dnd = isDndActive();
        if (!dnd) {
          Alert.alert(
            "Modo No Molestar Requerido",
            "Para no recibir interrupciones durante la meditación, permitile el acceso a No Molestar a la app Myself en los ajustes o activalo manualmente.",
            [
              {
                text: "Abrir Ajustes",
                onPress: () => openDndSettings(),
              },
              {
                text: "Cancelar",
                style: "cancel",
              },
            ],
            { cancelable: false },
          );
          return;
        }
      }
    }

    recordedSessionReadingIdRef.current = null;
    setShowDndNotice(false);
    void startSession().catch(() => {});
  };

  return (
    // The tab's top inset belongs to `PracticeScreen`, which paints the segmented control
    // above this view; taking it here too would leave the control floating below a gap. The
    // bottom inset stays: the content scrolls under the tab bar, so the end of it needs the
    // room, not the start.
    <ScreenContainer.Scroll edges={["bottom"]}>
      {/* The lock follows the session and the screen, not the tab being mounted. */}
      {isRunning && isScreenFocused && shown ? <ScreenAwake /> : null}
      {/* Main Timer Display Card */}
      <Card variant="elevated" padding="none" style={styles.timerCard}>
        <Badge
          variant={
            isRunning
              ? "primary"
              : isCompleted
                ? "success"
                : isPaused
                  ? "warning"
                  : "neutral"
          }
          label={
            isIdle
              ? "LISTO PARA COMENZAR"
              : isRunning
                ? "EN MEDITACIÓN"
                : isPaused
                  ? "EN PAUSA"
                  : "SESIÓN COMPLETADA"
          }
        />

        <ThemedText variant="largeTitle" style={styles.timerText}>
          {formatTime(elapsedSeconds)}
        </ThemedText>

        {/* Current Phase Indicator */}
        {!isIdle && !isCompleted && (
          <View style={styles.momentContainer}>
            <ThemedText
              variant="caption1"
              color={colors.systemBlue}
              style={styles.momentStep}
            >
              Momento {currentMomentIndex + 1} de {moments.length}
            </ThemedText>
            <ThemedText variant="title2" style={styles.momentTitle}>
              {currentMoment}
            </ThemedText>
            {isWaitingForScheduledTime && (
              <ThemedText
                variant="callout"
                color={colors.secondaryLabel}
                style={styles.scheduledNotice}
              >
                🔔 Avanzará al Momento 3 al llegar a las{" "}
                {formatClock(targetHour, targetMinute)} hs
              </ThemedText>
            )}
          </View>
        )}

        {isCompleted && (
          <View style={styles.momentContainer}>
            <ThemedText variant="title2" style={styles.momentTitle}>
              ¡Meditación Finalizada!
            </ThemedText>
            <ThemedText
              variant="callout"
              color={colors.secondaryLabel}
              style={styles.momentSubtitle}
            >
              Completaste los 3 momentos de la práctica.
            </ThemedText>
          </View>
        )}

        {/* Progress dots */}
        <View style={styles.dotsRow}>
          {moments.map((_, index) => {
            const isActive = !isIdle && index === currentMomentIndex;
            const isPassed = !isIdle && index < currentMomentIndex;
            return (
              <View
                key={index}
                style={[
                  styles.dot,
                  {
                    backgroundColor: isActive
                      ? colors.systemBlue
                      : isPassed
                        ? colors.label
                        : colors.secondaryLabel,
                    opacity: isActive ? 1 : isPassed ? 0.7 : 0.25,
                    transform: [{ scale: isActive ? 1.25 : 1 }],
                  },
                ]}
              />
            );
          })}
        </View>
      </Card>

      {/* DND Reminder Notice on Moment 1 if inactive or on iOS */}
      {showDndNotice && (isRunning || isPaused) && currentMomentIndex === 0 && (
        <Card
          variant="outlined"
          padding="none"
          style={[styles.dndNoticeCard, { borderColor: colors.systemPurple }]}
        >
          <View style={styles.dndNoticeHeader}>
            <View style={styles.dndNoticeLeft}>
              <Image
                source="sf:moon.fill"
                style={[
                  styles.dndNoticeIcon,
                  { tintColor: colors.systemPurple },
                ]}
              />
              <View style={{ flex: 1 }}>
                <ThemedText variant="headline" style={styles.dndNoticeTitle}>
                  {isDndCheckSupported()
                    ? "Modo No Molestar desactivado"
                    : "Sugerencia: activá No Molestar"}
                </ThemedText>
                <ThemedText
                  variant="caption1"
                  color={colors.secondaryLabel}
                  style={styles.dndNoticeSubtitle}
                >
                  {isDndCheckSupported()
                    ? "Detectamos que las notificaciones están activas. Te sugerimos poner el teléfono en No Molestar para meditar sin interrupciones."
                    : "Poné tu teléfono en modo Enfoque / No Molestar para meditar sin interrupciones."}
                </ThemedText>
              </View>
            </View>
            <ChipButton
              title="Entendido"
              variant="purple"
              onPress={() => setShowDndNotice(false)}
            />
          </View>
        </Card>
      )}

      {/* Reading Card: Selected before starting OR during Moment 1 */}
      {(isIdle || (!isCompleted && currentMomentIndex === 0)) && (
        <Card
          variant="subdued"
          padding="none"
          style={[
            styles.readingStepCard,
            { borderLeftColor: colors.systemPurple },
          ]}
        >
          {activeReading ? (
            <>
              <View style={styles.readingStepHeader}>
                <View style={styles.readingAuthorInfo}>
                  <Image
                    source="sf:book.closed.fill"
                    style={[
                      styles.readingStepIcon,
                      { tintColor: colors.systemPurple },
                    ]}
                  />
                  <View style={{ flex: 1 }}>
                    <ThemedText
                      variant="caption2"
                      color={colors.systemPurple}
                      style={styles.readingCardTag}
                    >
                      {isIdle
                        ? "LECTURA SELECCIONADA PARA LA SESIÓN"
                        : "MOMENTO 1: LECTURA Y REFLEXIÓN"}
                    </ThemedText>
                    <ThemedText
                      variant="headline"
                      style={styles.readingAuthorName}
                    >
                      {activeReading.author_name}
                    </ThemedText>
                    {activeReading.author_bio ? (
                      <ThemedText
                        variant="caption1"
                        color={colors.secondaryLabel}
                        style={styles.readingAuthorBio}
                      >
                        {activeReading.author_bio}
                      </ThemedText>
                    ) : null}
                  </View>
                </View>

                <View style={styles.readingStepActions}>
                  {/*
                    The link to this text (T7): the meditation view is where a reading is
                    being read, so it is where the address that opens it is produced.
                  */}
                  <ShareReadingButton
                    readingId={activeReading.id}
                    title={activeReading.title || activeReading.author_name}
                  />
                  {candidateReadings.length > 1 && (
                    <ChipButton
                      title="Elegir otra"
                      icon="sf:arrow.triangle.2.circlepath"
                      variant="purple"
                      onPress={() => moveReading(1)}
                    />
                  )}
                </View>
              </View>

              <View style={styles.quoteBox}>
                {Boolean(activeReading.title) && (
                  <ThemedText
                    variant="headline"
                    color={colors.systemPurple}
                    style={styles.readingTitle}
                    testID="meditation-reading-title"
                  >
                    {activeReading.title}
                  </ThemedText>
                )}
                <MeditationText
                  content={activeReading.content}
                  baseFontSize={15}
                  baseLineHeight={23}
                  textColor={colors.label}
                  accentColor={colors.systemPurple}
                />
              </View>

              <View style={styles.readingFooter}>
                <ThemedText
                  variant="caption1"
                  color={colors.secondaryLabel}
                  style={styles.readCountBadge}
                >
                  {activeReading.times_read === 0
                    ? "✨ Texto nuevo (sin leer)"
                    : `📖 Leído ${activeReading.times_read} ${activeReading.times_read === 1 ? "vez" : "veces"}`}
                </ThemedText>

                <ThemedText
                  variant="caption2"
                  color={colors.secondaryLabel}
                  style={styles.autoRecordHint}
                >
                  {isIdle
                    ? "Se marcará como leído al pasar al Momento 2"
                    : "Pasa al Momento 2 para registrarla como leída"}
                </ThemedText>
              </View>
            </>
          ) : (
            <EmptyState
              icon="sf:book.closed"
              iconColor={colors.systemPurple}
              iconSize={40}
              title="Sin textos en la biblioteca"
              description="Podés crear nuevas lecturas en la pestaña 'Lecturas'."
              style={{ padding: spacing.lg }}
            />
          )}
        </Card>
      )}

      {/* Moment 2 & 3: Badge confirming read has been registered */}
      {!isIdle && !isCompleted && currentMomentIndex >= 1 && activeReading && (
        <Card
          variant="subdued"
          padding="none"
          style={styles.readRegisteredBadge}
        >
          <AppIcon
            name="sf:checkmark.circle.fill"
            size={20}
            color={colors.systemGreen}
          />
          <ThemedText variant="callout" style={styles.readRegisteredText}>
            Lectura de{" "}
            <ThemedText
              variant="callout"
              style={{ fontWeight: fontWeights.semibold }}
            >
              {activeReading.author_name}
            </ThemedText>{" "}
            registrada como leída en esta sesión.
          </ThemedText>
        </Card>
      )}

      {/* Primary Actions */}
      <View style={styles.actionSection}>
        {isIdle && (
          <AppButton
            title="Iniciar Meditación"
            subtitle="Suena 1 gong y comienza el Momento 1 con la lectura elegida"
            variant="primary"
            onPress={handleStartSession}
          />
        )}

        {(isRunning || isPaused) && (
          <View style={styles.runningControls}>
            {/* Context-aware Next/Finish Button */}
            {currentMomentIndex === 0 && (
              <AppButton
                title="Pasar a Meditación Programada (Momento 2)"
                subtitle="Registra la lectura como leída y suena 1 gong"
                variant="purple"
                onPress={nextMoment}
              />
            )}

            {currentMomentIndex === 1 && (
              <AppButton
                title="Avanzar a Momento 3 (Manual)"
                subtitle={`O esperar a las ${formatClock(targetHour, targetMinute)} para pase automático con 1 gong`}
                variant="gray"
                onPress={nextMoment}
              />
            )}

            {currentMomentIndex === 2 && (
              <AppButton
                title="Finalizar Meditación (3 Gongs)"
                subtitle="Suena triple gong de cierre"
                variant="green"
                onPress={nextMoment}
              />
            )}

            <View style={styles.secondaryControlsRow}>
              <AppButton
                title={isRunning ? "Pausar" : "Reanudar"}
                variant="secondary"
                style={styles.flex1}
                onPress={isRunning ? pauseSession : resumeSession}
              />

              <AppButton
                title="Reiniciar"
                variant="secondary"
                titleStyle={{ color: colors.systemRed }}
                style={styles.flex1}
                onPress={handleResetSession}
              />
            </View>
          </View>
        )}

        {isCompleted && (
          <AppButton
            title="Nueva Meditación"
            variant="primary"
            onPress={handleResetSession}
          />
        )}
      </View>

      {/* Scheduled Clock Alarm Settings & Sound test */}
      <View style={styles.settingsSection}>
        <View style={styles.groupContainer}>
          <ThemedText
            variant="caption1"
            color={colors.secondaryLabel}
            style={styles.sectionTitle}
          >
            CONFIGURACIÓN DE ALARMA Y SONIDOS
          </ThemedText>

          <Card variant="subdued" padding="none" style={styles.card}>
            {/* Alarm Active Switch */}
            <View style={styles.settingRow}>
              <Image
                source="sf:bell.fill"
                style={[styles.iconSetting, { tintColor: colors.systemOrange }]}
              />
              <View style={styles.settingContent}>
                <ThemedText variant="body" style={styles.settingTitle}>
                  Alarma de Pared Programada
                </ThemedText>
                <ThemedText
                  variant="caption1"
                  color={colors.secondaryLabel}
                  style={styles.settingSubtitle}
                >
                  Suena 1 gong al llegar a la hora objetivo
                </ThemedText>
              </View>
              <NativeSwitch
                value={alarmEnabled}
                onValueChange={setAlarmEnabled}
                accessibilityLabel="Alarma de Pared Programada"
              />
            </View>

            <View style={styles.divider} />

            {/* Target Time Setting Collapsible */}
            <Collapsible open={isConfigOpen} onOpenChange={setIsConfigOpen}>
              <View style={styles.settingRow}>
                <Image
                  source="sf:clock.fill"
                  style={[styles.iconSetting, { tintColor: colors.systemBlue }]}
                />
                <View style={styles.settingContent}>
                  <ThemedText variant="body" style={styles.settingTitle}>
                    Hora Objetivo
                  </ThemedText>
                  <ThemedText
                    variant="caption1"
                    color={colors.secondaryLabel}
                    style={styles.settingSubtitle}
                  >
                    {formatClock(targetHour, targetMinute)} hs
                  </ThemedText>
                </View>
                <Collapsible.Trigger asChild>
                  <ChipButton
                    title={isConfigOpen ? "Cerrar" : "Editar"}
                    variant="blue"
                  />
                </Collapsible.Trigger>
              </View>

              <Collapsible.Content>
                <View style={styles.divider} />
                <View style={styles.timePickerContainer}>
                  {/* Hours column */}
                  <View style={styles.pickerColumn}>
                    <ThemedText
                      variant="caption2"
                      color={colors.secondaryLabel}
                      style={styles.pickerLabel}
                    >
                      HORA
                    </ThemedText>
                    <StepperButton direction="up" onPress={incrementHour} />
                    <ThemedText variant="title1" style={styles.pickerValue}>
                      {targetHour.toString().padStart(2, "0")}
                    </ThemedText>
                    <StepperButton direction="down" onPress={decrementHour} />
                  </View>

                  <ThemedText variant="title1" style={styles.colonSeparator}>
                    :
                  </ThemedText>

                  {/* Minutes column */}
                  <View style={styles.pickerColumn}>
                    <ThemedText
                      variant="caption2"
                      color={colors.secondaryLabel}
                      style={styles.pickerLabel}
                    >
                      MINUTO
                    </ThemedText>
                    <StepperButton direction="up" onPress={incrementMinute} />
                    <ThemedText variant="title1" style={styles.pickerValue}>
                      {targetMinute.toString().padStart(2, "0")}
                    </ThemedText>
                    <StepperButton direction="down" onPress={decrementMinute} />
                  </View>
                </View>
              </Collapsible.Content>
            </Collapsible>

            <View style={styles.divider} />

            {/* Test Single Gong */}
            <View style={styles.settingRow}>
              <Image
                source="sf:speaker.wave.2.fill"
                style={[styles.iconSetting, { tintColor: colors.systemPurple }]}
              />
              <View style={styles.settingContent}>
                <ThemedText variant="body" style={styles.settingTitle}>
                  Probar Gong Simple
                </ThemedText>
                <ThemedText
                  variant="caption1"
                  color={colors.secondaryLabel}
                  style={styles.settingSubtitle}
                >
                  Sonido de inicio y cambio de fase
                </ThemedText>
              </View>
              <ChipButton
                title="1 Gong"
                variant="blue"
                onPress={playSingleGong}
              />
            </View>

            <View style={styles.divider} />

            {/* Test Triple Gong */}
            <View style={styles.settingRow}>
              <Image
                source="sf:speaker.wave.3.fill"
                style={[styles.iconSetting, { tintColor: colors.systemGreen }]}
              />
              <View style={styles.settingContent}>
                <ThemedText variant="body" style={styles.settingTitle}>
                  Probar Triple Gong
                </ThemedText>
                <ThemedText
                  variant="caption1"
                  color={colors.secondaryLabel}
                  style={styles.settingSubtitle}
                >
                  Sonido de cierre de meditación
                </ThemedText>
              </View>
              <ChipButton
                title="3 Gongs"
                variant="success"
                onPress={playTripleGong}
              />
            </View>
          </Card>
        </View>
      </View>
    </ScreenContainer.Scroll>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  timerCard: {
    borderRadius: 24,
    paddingVertical: 28,
    paddingHorizontal: 20,
    alignItems: "center",
    justifyContent: "center",
    borderCurve: "continuous",
    boxShadow: shadows.card,
    elevation: 3,
  },
  timerText: {
    fontSize: typography.largeTitle.fontSize,
    fontWeight: fontWeights.extraLight,
    fontVariant: ["tabular-nums"],
    letterSpacing: letterSpacings.timer,
    marginVertical: 4,
  },
  momentContainer: {
    alignItems: "center",
    marginTop: 10,
    marginBottom: 6,
  },
  momentStep: {
    fontSize: typography.caption1.fontSize,
    fontWeight: fontWeights.bold,
    textTransform: "uppercase",
    letterSpacing: letterSpacings.caption,
    marginBottom: 2,
  },
  momentTitle: {
    fontSize: typography.title2.fontSize,
    fontWeight: fontWeights.semibold,
    textAlign: "center",
  },
  scheduledNotice: {
    fontSize: fontSizes.sm,
    textAlign: "center",
    marginTop: 6,
    fontWeight: fontWeights.medium,
  },
  momentSubtitle: {
    fontSize: fontSizes.sm,
    textAlign: "center",
    marginTop: 4,
  },
  dotsRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 18,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  readingStepCard: {
    borderRadius: 20,
    padding: 18,
    gap: 12,
    borderCurve: "continuous",
    borderLeftWidth: 4,
  },
  readingStepHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
  },
  readingStepActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    // The author block shrinks and wraps; the controls keep the width of their titles.
    flexShrink: 0,
  },
  readingAuthorInfo: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    flex: 1,
  },
  readingStepIcon: {
    width: 24,
    height: 24,
    marginTop: 2,
  },
  readingCardTag: {
    fontSize: fontSizes.xs,
    fontWeight: fontWeights.bold,
    letterSpacing: letterSpacings.sectionTitle,
    marginBottom: 2,
  },
  readingAuthorName: {
    fontSize: fontSizes.lg,
    fontWeight: fontWeights.bold,
  },
  readingAuthorBio: {
    fontSize: typography.caption1.fontSize,
  },
  quoteBox: {
    paddingLeft: 4,
    gap: 8,
  },
  readingTitle: {
    fontSize: fontSizes.lg,
    fontWeight: fontWeights.bold,
    letterSpacing: letterSpacings.title,
  },
  reflectionText: {
    fontSize: typography.body.fontSize,
    lineHeight: lineHeights.xl,
    fontStyle: "italic",
    marginTop: -6,
  },
  readingFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator,
    gap: 8,
  },
  readCountBadge: {
    fontSize: typography.caption1.fontSize,
    fontWeight: fontWeights.medium,
  },
  autoRecordHint: {
    fontSize: typography.caption1.fontSize,
    fontStyle: "italic",
  },
  readRegisteredBadge: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: 14,
    gap: 10,
    borderCurve: "continuous",
  },
  readRegisteredText: {
    fontSize: fontSizes.sm,
    flex: 1,
  },
  actionSection: {
    marginBottom: 20,
  },
  runningControls: {
    gap: 12,
  },
  secondaryControlsRow: {
    flexDirection: "row",
    gap: 12,
  },
  flex1: {
    flex: 1,
  },
  settingsSection: {
    gap: 16,
  },
  groupContainer: {
    gap: 8,
  },
  sectionTitle: {
    fontSize: typography.caption1.fontSize,
    fontWeight: fontWeights.semibold,
    letterSpacing: letterSpacings.sectionTitle,
    marginLeft: 4,
  },
  card: {
    borderRadius: 16,
    overflow: "hidden",
    borderCurve: "continuous",
  },
  settingRow: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    gap: 12,
  },
  settingContent: {
    flex: 1,
    gap: 2,
  },
  settingTitle: {
    fontSize: fontSizes.lg,
    fontWeight: fontWeights.medium,
  },
  settingSubtitle: {
    fontSize: fontSizes.sm,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.separator,
    marginLeft: 52,
  },

  timePickerContainer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 16,
    gap: 20,
  },
  pickerColumn: {
    alignItems: "center",
    gap: 6,
  },
  pickerLabel: {
    fontSize: fontSizes.xs,
    fontWeight: fontWeights.bold,
    letterSpacing: letterSpacings.microLabel,
  },
  pickerValue: {
    fontSize: typography.title1.fontSize,
    fontWeight: fontWeights.semibold,
    fontVariant: ["tabular-nums"],
  },
  colonSeparator: {
    fontSize: typography.title1.fontSize,
    fontWeight: fontWeights.light,
    marginTop: 14,
  },
  iconSetting: {
    width: 26,
    height: 26,
  },
  dndNoticeCard: {
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 16,
    borderCurve: "continuous",
  },
  dndNoticeHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  dndNoticeLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  dndNoticeIcon: {
    width: 24,
    height: 24,
  },
  dndNoticeTitle: {
    fontSize: fontSizes.md,
    fontWeight: fontWeights.semibold,
    marginBottom: 2,
  },
  dndNoticeSubtitle: {
    fontSize: typography.caption1.fontSize,
    lineHeight: lineHeights.xs,
  },
});

/**
 * The meditation view of the practice tab (T4).
 *
 * It used to be `(tabs)/meditation.tsx`, a route that wrapped itself in
 * its own route file and named itself with `MeditationRoute`. That wrapper moved out and
 * up (`PracticeScreen` renders it above both views), so this file is the screen and nothing
 * else — its body is unchanged.
 */
export interface MeditationViewProps {
  /**
   * False while the practice tab is showing the other view.
   *
   * The host keeps a visited view mounted so a running session survives a switch, which means
   * the navigator's focus is true for both. Anything that must follow what the person is
   * actually looking at — the wake lock — reads this instead.
   */
  active?: boolean;
}

export function MeditationView({ active = true }: MeditationViewProps) {
  return <MeditationScreen active={active} />;
}
