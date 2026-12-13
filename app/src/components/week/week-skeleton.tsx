// Loading state of the week page: grey blocks in the shape of the page that
// is coming (chips, status line, ideas, people tabs, meal rows), gently
// pulsing, so nothing moves when the real page fades in over it.

import { useEffect } from 'react';
import { View, type DimensionValue, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { useI18n } from '@/lib/i18n';
import { useReducedMotion } from '@/lib/motion';
import { screenPadding, useTheme } from '@/lib/theme';

function usePulse() {
  const reduced = useReducedMotion();
  const pulse = useSharedValue(1);
  useEffect(() => {
    pulse.value = reduced
      ? 1
      : withRepeat(withTiming(0.45, { duration: 700, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [reduced, pulse]);
  return useAnimatedStyle(() => ({ opacity: pulse.value }));
}

function Block({ width, height, style }: { width: DimensionValue; height: number; style?: ViewStyle }) {
  const { colors } = useTheme();
  return <View style={[{ width, height, borderRadius: 8, backgroundColor: colors.bgGrouped }, style]} />;
}

/** Placeholder chips for the top bar. */
export function ChipsSkeleton() {
  const pulseStyle = usePulse();
  return (
    <Animated.View
      style={[{ flexDirection: 'row', gap: 8, marginHorizontal: -screenPadding, paddingHorizontal: screenPadding, overflow: 'hidden' }, pulseStyle]}
    >
      {[72, 110, 110, 110].map((w, i) => (
        <Block key={i} width={w} height={50} style={{ borderRadius: 12 }} />
      ))}
    </Animated.View>
  );
}

/** Placeholder for everything under the switch. `rowsOnly` skips the status lines. */
export function WeekSkeleton({ rowsOnly = false }: { rowsOnly?: boolean }) {
  const { d } = useI18n();
  const pulseStyle = usePulse();
  const row = (key: string) => (
    <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 }}>
      <Block width={56} height={12} />
      <Block width={44} height={44} style={{ borderRadius: 6 }} />
      <Block width="50%" height={14} />
    </View>
  );
  return (
    <Animated.View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={d.common.loading}
      style={[{ gap: 14 }, pulseStyle]}
    >
      {rowsOnly ? null : (
        <>
          <Block width={230} height={18} />
          <Block width="85%" height={16} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[104, 104, 104].map((w, i) => (
              <Block key={i} width={w} height={40} style={{ borderRadius: 20 }} />
            ))}
          </View>
        </>
      )}
      {[0, 1].map((day) => (
        <View key={day} style={{ gap: 4 }}>
          <Block width={70} height={20} style={{ marginVertical: 6 }} />
          {row(`${day}l`)}
          {row(`${day}d`)}
        </View>
      ))}
    </Animated.View>
  );
}
