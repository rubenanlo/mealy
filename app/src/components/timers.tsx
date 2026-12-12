import { Ionicons } from '@expo/vector-icons';
import { useEffect } from 'react';
import { Pressable, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { fmt, useI18n } from '@/lib/i18n';
import { formatClock, splitStepTimers } from '@/lib/step-timers';
import { fonts, fontSize, useTheme } from '@/lib/theme';
import {
  addMinute,
  pruneTimers,
  startTimer,
  stopTimer,
  useKitchenTimers,
  useNow,
  type KitchenTimer,
} from '@/lib/timers';

export interface TimerContext {
  recipeTitle: string;
  recipeId: string | null;
  /** 1-based step number. */
  step: number;
}

function useTimerCopy() {
  const { d } = useI18n();
  return (label: string, title: string, step: number) => ({
    doneTitle: fmt(d.cooking.timerDoneTitle, { time: label }),
    doneBody: fmt(d.cooking.timerDoneBody, { title, n: step }),
  });
}

/** Start a timer for a chip; shared by the recipe page and cook mode. */
export function useStartTimer() {
  const copy = useTimerCopy();
  return (ctx: TimerContext, label: string, seconds: number) =>
    void startTimer(
      { recipeTitle: ctx.recipeTitle, recipeId: ctx.recipeId, step: ctx.step, label, durationSeconds: seconds },
      copy(label, ctx.recipeTitle, ctx.step)
    );
}

/**
 * Step text with its durations as tappable timer chips ("Sear for [⏱ 2 min]").
 * A chip whose timer is running shows the countdown, filled red.
 */
export function StepText({
  text,
  ctx,
  style,
}: {
  text: string;
  ctx: TimerContext;
  style?: StyleProp<TextStyle>;
}) {
  const { colors } = useTheme();
  const { d } = useI18n();
  const timers = useKitchenTimers();
  const start = useStartTimer();
  const segments = splitStepTimers(text);
  const hasChips = segments.some((s) => s.kind === 'timer');
  const mine = timers.filter((t) => t.recipeTitle === ctx.recipeTitle && t.step === ctx.step);
  const now = useNow(hasChips && mine.some((t) => t.endsAt > Date.now()));

  return (
    <Text style={[{ color: colors.text, fontSize: fontSize.base, lineHeight: 24, fontFamily: fonts.ui }, style]}>
      {segments.map((seg, i) => {
        if (seg.kind === 'text') return seg.text;
        const running = mine.find((t) => t.label === seg.text);
        const left = running ? (running.endsAt - now) / 1000 : null;
        return (
          <Text
            key={i}
            accessibilityRole="button"
            accessibilityLabel={fmt(d.cooking.startTimerA11y, { time: seg.text })}
            onPress={() => {
              if (!running) start(ctx, seg.text, seg.seconds);
            }}
            suppressHighlighting
            style={{
              color: running ? colors.accentText : colors.accent,
              backgroundColor: running ? colors.accent : 'transparent',
              fontFamily: fonts.uiSemi,
              textDecorationLine: running ? 'none' : 'underline',
              textDecorationColor: colors.accent,
            }}
          >
            <Ionicons name="timer-outline" size={15} color={running ? colors.accentText : colors.accent} />
            {` ${running ? (left !== null && left > 0 ? formatClock(left) : d.cooking.timerDone) : seg.text}`}
          </Text>
        );
      })}
    </Text>
  );
}

/** The step's durations, for cook mode's "Start 3 min" buttons. */
export function stepTimerChips(text: string): { label: string; seconds: number }[] {
  return splitStepTimers(text).flatMap((s) => (s.kind === 'timer' ? [{ label: s.text, seconds: s.seconds }] : []));
}

/**
 * Running timers as dark pills (Phase 1 board 1): remaining time + what it
 * is for, +1 min, Stop. Finished timers say "Done" until stopped. Renders
 * nothing when no timer exists, so it can sit on any screen.
 */
export function TimerTray({ style, compact = false }: { style?: StyleProp<ViewStyle>; compact?: boolean }) {
  const timers = useKitchenTimers();
  const now = useNow(timers.length > 0);
  useEffect(() => {
    pruneTimers(now);
  }, [now]);
  if (timers.length === 0) return null;
  return (
    <View pointerEvents="box-none" style={[{ gap: 8 }, style]}>
      {timers.map((t) => (
        <TimerPill key={t.id} timer={t} now={now} compact={compact} />
      ))}
    </View>
  );
}

function TimerPill({ timer, now, compact }: { timer: KitchenTimer; now: number; compact: boolean }) {
  const { d } = useI18n();
  const copy = useTimerCopy();
  const left = (timer.endsAt - now) / 1000;
  const done = left <= 0;
  const bg = done ? '#C7442E' : '#121212';
  const btn = done ? 'rgba(255,255,255,0.22)' : '#3A3936';
  return (
    <View
      accessibilityLiveRegion={done ? 'assertive' : 'none'}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        backgroundColor: bg,
        borderRadius: 16,
        paddingVertical: compact ? 6 : 8,
        paddingLeft: 14,
        paddingRight: 8,
        shadowColor: '#000000',
        shadowOpacity: 0.2,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 4 },
        elevation: 10,
      }}
    >
      <Ionicons name={done ? 'alarm' : 'timer-outline'} size={20} color="#FFFFFF" />
      <View style={{ flex: 1 }}>
        <Text style={{ color: '#FFFFFF', fontSize: fontSize.base, fontFamily: fonts.uiSemi, fontVariant: ['tabular-nums'] }}>
          {done ? `${d.cooking.timerDone} · ${timer.label}` : `${formatClock(left)} · ${timer.label}`}
        </Text>
        <Text numberOfLines={1} style={{ color: '#E8E6E1', fontSize: fontSize.meta, fontFamily: fonts.ui }}>
          {fmt(d.cooking.timerStep, { n: timer.step, title: timer.recipeTitle })}
        </Text>
      </View>
      {done ? null : (
        <Pressable
          accessibilityRole="button"
          onPress={() => addMinute(timer.id, copy(timer.label, timer.recipeTitle, timer.step))}
          style={({ pressed }) => ({
            minHeight: 44,
            paddingHorizontal: 12,
            borderRadius: 12,
            justifyContent: 'center',
            backgroundColor: btn,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <Text style={{ color: '#FFFFFF', fontSize: fontSize.small, fontFamily: fonts.uiSemi }}>{d.cooking.addMinute}</Text>
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={fmt(d.cooking.stopTimerA11y, { time: timer.label })}
        onPress={() => stopTimer(timer.id)}
        style={({ pressed }) => ({
          minHeight: 44,
          minWidth: 44,
          paddingHorizontal: done ? 14 : 0,
          borderRadius: 12,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: done ? '#FFFFFF' : btn,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        {done ? (
          <Text style={{ color: '#C7442E', fontSize: fontSize.small, fontFamily: fonts.uiSemi }}>{d.cooking.stopTimer}</Text>
        ) : (
          <Ionicons name="close" size={20} color="#FFFFFF" />
        )}
      </Pressable>
    </View>
  );
}
