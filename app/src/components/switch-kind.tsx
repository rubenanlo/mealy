/**
 * Switching an imported item between recipe and Kitchen Notes article
 * (mockups 2026-12-22, A + C): the "looks like a tip" nudge on a recipe, the
 * confirm sheet for both directions, and the Undo window on the new item.
 */

import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BottomSheetModal } from '@/components/bottom-sheet-modal';
import { UndoToast } from '@/components/groceries/parts';
import { Button, Muted } from '@/components/ui';
import { deleteArticle, articleKeys } from '@/lib/articles';
import { queryClient } from '@/lib/household-data';
import { useI18n } from '@/lib/i18n';
import { invalidateLists } from '@/lib/list-refresh';
import { removeSwitchedRecipe, SWITCH_UNDO_MS, type SwitchError } from '@/lib/switch-kind';
import { fonts, fontSize, minTapTarget, radius, screenPadding, useTheme } from '@/lib/theme';

/** Card under the recipe title: "This looks like a tip, not a recipe". */
export function TipNudge({ onMakeArticle, onKeep }: { onMakeArticle: () => void; onKeep: () => void }) {
  const { colors } = useTheme();
  const { d } = useI18n();
  return (
    <View
      style={{
        borderWidth: 1.5,
        borderColor: colors.text,
        borderRadius: radius.card,
        padding: 16,
        gap: 12,
      }}
    >
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Ionicons name="newspaper-outline" size={20} color={colors.accent} style={{ marginTop: 1 }} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.base }}>
            {d.switchKind.nudgeTitle}
          </Text>
          <Muted>{d.switchKind.nudgeBody}</Muted>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label={d.switchKind.makeArticle} onPress={onMakeArticle} style={{ flex: 1, paddingHorizontal: 12 }} />
        <Button label={d.switchKind.keepRecipe} kind="secondary" onPress={onKeep} style={{ paddingHorizontal: 14 }} />
      </View>
    </View>
  );
}

export type SwitchDirection = 'toArticle' | 'toRecipe';

/** Confirm sheet for either direction, with "Also keep the …". */
export function SwitchSheet({
  visible,
  direction,
  planned = false,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  visible: boolean;
  direction: SwitchDirection;
  /** The recipe is in a week plan: removing it would take it off. */
  planned?: boolean;
  busy: boolean;
  error: SwitchError | null;
  onConfirm: (keep: boolean) => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const { d } = useI18n();
  const insets = useSafeAreaInsets();
  const [keep, setKeep] = useState(planned);
  useEffect(() => {
    if (visible) setKeep(planned);
  }, [visible, planned]);
  const toArticle = direction === 'toArticle';
  const points = toArticle
    ? [d.switchKind.toArticle1, d.switchKind.toArticle2]
    : [d.switchKind.toRecipe1, d.switchKind.toRecipe2, d.switchKind.toRecipe3];
  const errorText =
    error === 'no_source'
      ? d.switchKind.errorNoSource
      : error === 'no_recipe'
        ? d.switchKind.errorNoRecipe
        : error
          ? d.switchKind.errorFailed
          : null;
  return (
    <BottomSheetModal
      visible={visible}
      onClose={busy ? () => {} : onClose}
      closeLabel={d.common.close}
      scrimColor="rgba(0,0,0,0.45)"
      cardStyle={{
        backgroundColor: colors.bg,
        paddingHorizontal: screenPadding,
        paddingTop: 10,
        paddingBottom: insets.bottom + 20,
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        gap: 14,
      }}
    >
      <View style={{ alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border }} />
      <Text accessibilityRole="header" style={{ color: colors.text, fontFamily: fonts.display, fontSize: 22, lineHeight: 28 }}>
        {toArticle ? d.switchKind.toArticleTitle : d.switchKind.toRecipeTitle}
      </Text>
      <View style={{ gap: 10 }}>
        {points.map((point, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
            <Text style={{ color: colors.accent, fontFamily: fonts.uiSemi, fontSize: fontSize.base }}>{i + 1}</Text>
            <Text style={{ flex: 1, color: colors.text, fontFamily: fonts.ui, fontSize: fontSize.base, lineHeight: 22 }}>
              {point}
            </Text>
          </View>
        ))}
      </View>
      {toArticle && planned ? (
        <View style={{ backgroundColor: colors.bgGrouped, borderRadius: radius.card, padding: 12 }}>
          <Muted>{d.switchKind.plannedNote}</Muted>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: minTapTarget }}>
        <Text style={{ color: colors.text, fontFamily: fonts.ui, fontSize: fontSize.base, flex: 1 }}>
          {toArticle ? d.switchKind.alsoKeepRecipe : d.switchKind.alsoKeepArticle}
        </Text>
        <Switch
          value={keep}
          onValueChange={setKeep}
          disabled={busy}
          accessibilityLabel={toArticle ? d.switchKind.alsoKeepRecipe : d.switchKind.alsoKeepArticle}
          trackColor={{ true: colors.accent, false: colors.border }}
        />
      </View>
      {errorText ? <Text style={{ color: colors.danger, fontFamily: fonts.ui, fontSize: fontSize.small }}>{errorText}</Text> : null}
      {busy ? <Muted>{toArticle ? d.switchKind.writingArticle : d.switchKind.buildingRecipe}</Muted> : null}
      <Button
        label={toArticle ? d.switchKind.makeArticle : d.switchKind.saveAsRecipe}
        onPress={() => onConfirm(keep)}
        loading={busy}
      />
      <Pressable
        accessibilityRole="button"
        onPress={onClose}
        disabled={busy}
        style={({ pressed }) => ({ minHeight: minTapTarget, alignItems: 'center', justifyContent: 'center', opacity: busy ? 0.4 : pressed ? 0.6 : 1 })}
      >
        <Text style={{ color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.base }}>{d.common.cancel}</Text>
      </Pressable>
    </BottomSheetModal>
  );
}

/** Route params the new item's screen gets after a switch. */
export type SwitchedParams = {
  /** Id of the item that was switched (the old recipe or article). */
  switchedFrom?: string;
  /** What the old item was. */
  switchedKind?: 'recipe' | 'article';
  /** '1' when the person asked to keep the old item too. */
  keep?: string;
};

/**
 * Undo window on the screen of the item a switch created. When it passes,
 * or the screen closes, the old item is removed (unless kept). Undo removes
 * the new item and goes back to the old one.
 */
export function SwitchedUndo({
  params,
  newId,
  newKind,
  householdId,
  bottom,
}: {
  params: SwitchedParams;
  newId: string;
  newKind: 'recipe' | 'article';
  householdId: string;
  bottom: number;
}) {
  const router = useRouter();
  const { d } = useI18n();
  const { switchedFrom, switchedKind } = params;
  const keep = params.keep === '1';
  const [visible, setVisible] = useState(!!switchedFrom);
  const settled = useRef(!switchedFrom);

  const commit = useCallback(() => {
    if (settled.current || !switchedFrom) return;
    settled.current = true;
    setVisible(false);
    if (keep) return;
    void (async () => {
      if (switchedKind === 'recipe') {
        if (await removeSwitchedRecipe(switchedFrom)) invalidateLists('library', 'plan', 'groceries');
      } else if (await deleteArticle(switchedFrom)) {
        void queryClient.invalidateQueries({ queryKey: articleKeys.all(householdId) });
      }
    })();
  }, [switchedFrom, switchedKind, keep, householdId]);

  const leaving = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!switchedFrom) return;
    // A remount right after an unmount (dev StrictMode) is not leaving.
    if (leaving.current) clearTimeout(leaving.current);
    const timer = setTimeout(commit, SWITCH_UNDO_MS);
    return () => {
      clearTimeout(timer);
      leaving.current = setTimeout(commit, 0); // leaving the screen ends the Undo window
    };
  }, [switchedFrom, commit]);

  if (!visible || !switchedFrom) return null;

  const undo = () => {
    if (settled.current) return;
    settled.current = true;
    setVisible(false);
    void (async () => {
      if (newKind === 'article') {
        await deleteArticle(newId);
        void queryClient.invalidateQueries({ queryKey: articleKeys.all(householdId) });
      } else {
        await removeSwitchedRecipe(newId);
        invalidateLists('library', 'plan', 'groceries');
      }
      if (switchedKind === 'recipe') router.replace({ pathname: '/recipe/[id]', params: { id: switchedFrom } });
      else router.replace({ pathname: '/article/[id]', params: { id: switchedFrom } });
    })();
  };

  const message =
    newKind === 'article'
      ? keep
        ? d.switchKind.savedToNotes
        : d.switchKind.movedToNotes
      : keep
        ? d.switchKind.savedAsRecipe
        : d.switchKind.movedToRecipes;
  return <UndoToast message={message} actionLabel={d.switchKind.undo} onAction={undo} bottom={bottom} />;
}
