import { Image } from 'expo-image';
import { useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BottomSheetModal } from '@/components/bottom-sheet-modal';
import { Body, Button, LinkButton, Muted, Title } from '@/components/ui';
import { findDuplicate, normalizeSourceUrl, type DuplicateMatch } from '@/lib/duplicates';
import { loadDuplicateLibrary, type LibraryRecipe } from '@/lib/duplicates-data';
import { fmt, useI18n, type Dict } from '@/lib/i18n';
import { useImageSource } from '@/lib/media';
import { fonts, fontSize, radius, screenPadding, useTheme } from '@/lib/theme';

/** Why two recipes look the same, as a short chip label. */
export function duplicateReasonLabel(match: DuplicateMatch, d: Dict, url?: string | null): string {
  if (match.reason === 'link') {
    return normalizeSourceUrl(url)?.startsWith('instagram:') ? d.duplicates.reasonReel : d.duplicates.reasonLink;
  }
  if (match.reason === 'title') return d.duplicates.reasonTitle;
  return fmt(d.duplicates.reasonIngredients, { shared: String(match.shared ?? 0), total: String(match.total ?? 0) });
}

/** Amber "why it matched" chip, shared by the sheet and the title hint. */
export function DuplicateReasonChip({ label }: { label: string }) {
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        backgroundColor: '#F7EEDC',
        borderRadius: 20,
        paddingHorizontal: 11,
        paddingVertical: 5,
      }}
    >
      <Text style={{ color: '#6B4E12', fontSize: fontSize.meta, fontFamily: fonts.uiSemi }}>{label}</Text>
    </View>
  );
}

export function DuplicateThumb({ path, size }: { path: string | null | undefined; size: number }) {
  const { colors } = useTheme();
  const source = useImageSource(path);
  return (
    <View style={{ width: size, height: size, borderRadius: radius.card, overflow: 'hidden', backgroundColor: colors.bgGrouped }}>
      {source ? <Image source={source} style={{ width: size, height: size }} contentFit="cover" /> : null}
    </View>
  );
}

/**
 * "You already saved this": shown before importing a link that is already in
 * the library. The primary action opens the existing recipe; the secondary
 * one imports a second copy anyway (never blocked).
 */
export function DuplicateSheet({
  visible,
  match,
  coverPath,
  sourceUrl,
  onOpenMine,
  onImportAnyway,
  onClose,
}: {
  visible: boolean;
  match: DuplicateMatch | null;
  coverPath?: string | null;
  sourceUrl?: string | null;
  onOpenMine: () => void;
  onImportAnyway: () => void;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const { d } = useI18n();
  return (
    <BottomSheetModal
      visible={visible}
      onClose={onClose}
      closeLabel={d.common.close}
      cardStyle={{
        backgroundColor: colors.bg,
        borderTopLeftRadius: radius.card * 2,
        borderTopRightRadius: radius.card * 2,
      }}
    >
      <SafeAreaView edges={['bottom']}>
        {match ? (
          <View style={{ padding: screenPadding, gap: 14 }}>
            <DuplicateReasonChip label={duplicateReasonLabel(match, d, sourceUrl)} />
            <Title>{d.duplicates.alreadySavedTitle}</Title>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <DuplicateThumb path={coverPath} size={64} />
              <Body style={{ flex: 1, fontFamily: fonts.uiSemi }}>{match.title}</Body>
            </View>
            <Muted>{d.duplicates.alreadySavedBody}</Muted>
            <Button label={d.duplicates.openMine} onPress={onOpenMine} />
            <Button label={d.duplicates.importAnyway} kind="secondary" onPress={onImportAnyway} />
          </View>
        ) : null}
      </SafeAreaView>
    </BottomSheetModal>
  );
}

/**
 * Quiet hint under a recipe title being typed: "You already have Leek
 * Frittata · Open". Matches on the title in any language; no popup.
 */
export function DuplicateTitleHint({
  householdId,
  title,
  excludeId,
  onOpen,
}: {
  householdId: string;
  title: string;
  excludeId?: string | null;
  onOpen: (recipeId: string) => void;
}) {
  const { d } = useI18n();
  const [library, setLibrary] = useState<LibraryRecipe[] | null>(null);
  const [typed, setTyped] = useState(title);

  useEffect(() => {
    let alive = true;
    loadDuplicateLibrary(householdId)
      .then((rows) => alive && setLibrary(rows))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [householdId]);

  // Wait for a pause in typing before matching.
  useEffect(() => {
    const t = setTimeout(() => setTyped(title), 300);
    return () => clearTimeout(t);
  }, [title]);

  const match = useMemo(() => {
    if (!library) return null;
    const m = findDuplicate({ title: typed }, library, excludeId);
    return m?.reason === 'title' ? m : null;
  }, [library, typed, excludeId]);
  const cover = match ? library?.find((r) => r.id === match.recipeId)?.cover_image_path : null;

  if (!match) return null;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        backgroundColor: '#F7EEDC',
        borderRadius: radius.card,
        paddingHorizontal: 12,
        paddingVertical: 8,
      }}
    >
      <DuplicateThumb path={cover} size={40} />
      <Body style={{ flex: 1, color: '#3A3936' }}>{fmt(d.duplicates.youHave, { title: match.title })}</Body>
      <LinkButton label={d.duplicates.open} onPress={() => onOpen(match.recipeId)} />
    </View>
  );
}
