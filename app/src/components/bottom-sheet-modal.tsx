import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

const SCRIM = 'rgba(18,18,18,0.38)';

/**
 * Motion shared by every bottom sheet: the scrim fades in place while only the
 * card slides up (and back down on close). `mounted` stays true until the
 * closing slide has finished, so the modal can stay open for it.
 */
export function useSheetMotion(visible: boolean) {
  const { height } = useWindowDimensions();
  const [mounted, setMounted] = useState(visible);
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (visible) setMounted(true);
    const anim = Animated.timing(progress, {
      toValue: visible ? 1 : 0,
      duration: visible ? 300 : 220,
      easing: visible ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    });
    anim.start(({ finished }) => {
      if (finished && !visible) setMounted(false);
    });
    return () => anim.stop();
  }, [visible, progress]);
  return {
    mounted: visible || mounted,
    scrimStyle: { opacity: progress },
    cardStyle: { transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) }] },
  };
}

/** Fading scrim that closes the sheet when tapped. */
export function SheetScrim({
  style,
  onPress,
  accessibilityLabel,
  color = SCRIM,
}: {
  style: object;
  onPress: () => void;
  accessibilityLabel?: string;
  color?: string;
}) {
  return (
    <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        style={{ flex: 1, backgroundColor: color }}
      />
    </Animated.View>
  );
}

/**
 * A bottom sheet in its own modal: the scrim fades in place, only the card
 * (styled by `cardStyle`) slides up. Use it for every sheet so they all move
 * the same way.
 */
export function BottomSheetModal({
  visible,
  onClose,
  closeLabel,
  scrimColor,
  cardStyle,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  /** Accessibility label of the scrim ("Close"). */
  closeLabel?: string;
  scrimColor?: string;
  cardStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const motion = useSheetMotion(visible);
  return (
    <Modal visible={motion.mounted} transparent animationType="none" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, justifyContent: 'flex-end' }}
      >
        <SheetScrim style={motion.scrimStyle} onPress={onClose} accessibilityLabel={closeLabel} color={scrimColor} />
        <Animated.View style={[cardStyle, motion.cardStyle]}>{children}</Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
