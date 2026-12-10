import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BottomSheetModal } from '@/components/bottom-sheet-modal';
import { DuplicateReasonChip, DuplicateThumb, duplicateReasonLabel } from '@/components/duplicate-sheet';
import { Body, Button, LinkButton, Muted, Title } from '@/components/ui';
import { keepDuplicate, type CaptureJobRow } from '@/lib/capture-jobs';
import { findDuplicate, type DuplicateMatch } from '@/lib/duplicates';
import { markRecipesChanged } from '@/lib/household-data';
import { fmt, useI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { fonts, fontSize, radius, screenPadding, useTheme } from '@/lib/theme';

interface PairRecipe {
  id: string;
  title: string;
  cover_image_path: string | null;
  created_at: string;
  variant_of: string | null;
  ingredients: { name?: string | null }[] | null;
  steps: string[] | null;
  recipe_translations: { locale: string; title: string; ingredients: { name?: string | null }[] | null; steps: string[] | null }[] | null;
  recipe_sources: {
    kind: string;
    url: string | null;
    verbatim: unknown;
    media_paths: string[] | null;
    captured_at: string;
  }[] | null;
  plans: number;
  folders: number;
}

const PAIR_COLUMNS =
  'id, title, cover_image_path, created_at, variant_of, ingredients, steps, recipe_translations(locale, title, ingredients, steps), recipe_sources(kind, url, verbatim, media_paths, captured_at)';

async function loadRecipe(id: string): Promise<PairRecipe | null> {
  const [{ data }, plans, folders] = await Promise.all([
    supabase.from('recipes').select(PAIR_COLUMNS).eq('id', id).maybeSingle(),
    supabase.from('plan_entries').select('id', { count: 'exact', head: true }).eq('recipe_id', id),
    supabase.from('folder_recipes').select('recipe_id', { count: 'exact', head: true }).eq('recipe_id', id),
  ]);
  if (!data) return null;
  return { ...(data as unknown as PairRecipe), plans: plans.count ?? 0, folders: folders.count ?? 0 };
}

function firstUrl(r: PairRecipe): string | null {
  return (r.recipe_sources ?? []).find((s) => s.url)?.url ?? null;
}

/** Why the import matched the saved recipe (recomputed for the chip). */
function matchOf(fresh: PairRecipe, saved: PairRecipe): DuplicateMatch {
  const m = findDuplicate(
    {
      title: fresh.title,
      url: firstUrl(fresh),
      ingredientNames: (fresh.ingredients ?? []).map((i) => i?.name ?? ''),
    },
    [{ ...saved, variant_of: null, source_urls: (saved.recipe_sources ?? []).map((s) => s.url) }]
  );
  return m ?? { recipeId: saved.id, title: saved.title, reason: 'title' };
}

/**
 * "Keep mine, drop the new one": give the saved recipe what only the import
 * has (steps when it has none, the source link when it has none), then delete
 * the import. Plans and folders stay on the saved recipe.
 */
async function keepMine(jobId: string, fresh: PairRecipe, saved: PairRecipe): Promise<void> {
  if ((saved.steps ?? []).length === 0 && (fresh.steps ?? []).length > 0) {
    await supabase.from('recipes').update({ steps: fresh.steps }).eq('id', saved.id);
    for (const t of fresh.recipe_translations ?? []) {
      if ((t.steps ?? []).length === 0) continue;
      await supabase.from('recipe_translations').update({ steps: t.steps }).eq('recipe_id', saved.id).eq('locale', t.locale);
    }
  }
  const freshSource = (fresh.recipe_sources ?? []).find((s) => s.url);
  if (freshSource && !firstUrl(saved)) {
    // recipe_sources rows are immutable: copy, never move.
    await supabase.from('recipe_sources').insert({ ...freshSource, recipe_id: saved.id });
  }
  await keepDuplicate(jobId);
  const { error } = await supabase.from('recipes').delete().eq('id', fresh.id);
  if (error) throw new Error(error.message);
  markRecipesChanged();
}

/**
 * Library card for a finished background import that looks like a recipe
 * already saved, with the compare sheet behind "Compare".
 */
export function DuplicateJobCard({ job, onChanged }: { job: CaptureJobRow; onChanged: () => void }) {
  const { colors } = useTheme();
  const { d } = useI18n();
  const router = useRouter();
  const [fresh, setFresh] = useState<PairRecipe | null>(null);
  const [saved, setSaved] = useState<PairRecipe | null>(null);
  const [comparing, setComparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    if (!job.recipe_id || !job.duplicate_of) return;
    void Promise.all([loadRecipe(job.recipe_id), loadRecipe(job.duplicate_of)]).then(([a, b]) => {
      if (!alive) return;
      setFresh(a);
      setSaved(b);
    });
    return () => {
      alive = false;
    };
  }, [job.recipe_id, job.duplicate_of]);

  const keepBoth = useCallback(async () => {
    setBusy(true);
    await keepDuplicate(job.id);
    setComparing(false);
    setBusy(false);
    onChanged();
  }, [job.id, onChanged]);

  const dropNew = useCallback(async () => {
    if (!fresh || !saved) return;
    setBusy(true);
    setError(null);
    try {
      await keepMine(job.id, fresh, saved);
      setComparing(false);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : d.duplicates.dropFailed);
    } finally {
      setBusy(false);
    }
  }, [job.id, fresh, saved, onChanged, d]);

  if (!fresh || !saved) return null;
  const match = matchOf(fresh, saved);
  const reason = duplicateReasonLabel(match, d, firstUrl(fresh));
  const savedOn = new Date(saved.created_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderRadius: radius.card,
        borderWidth: 1,
        borderColor: '#E2CFA3',
        padding: 14,
        gap: 10,
      }}
    >
      <DuplicateReasonChip label={reason} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <DuplicateThumb path={fresh.cover_image_path} size={64} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: colors.text, fontSize: fontSize.base, fontFamily: fonts.uiSemi }}>{fresh.title}</Text>
          <Muted numberOfLines={1}>{fmt(d.duplicates.justImported, { source: job.input })}</Muted>
        </View>
      </View>
      <Muted>
        {fmt(d.duplicates.alreadyHaveSince, { title: saved.title, date: savedOn, plans: String(saved.plans) })}
      </Muted>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button label={d.duplicates.compare} kind="secondary" onPress={() => setComparing(true)} />
        </View>
        <View style={{ flex: 1 }}>
          <Button label={d.duplicates.keepBoth} kind="secondary" onPress={() => void keepBoth()} loading={busy} />
        </View>
      </View>

      <BottomSheetModal
        visible={comparing}
        onClose={() => setComparing(false)}
        closeLabel={d.common.close}
        cardStyle={{
          backgroundColor: colors.bg,
          borderTopLeftRadius: radius.card * 2,
          borderTopRightRadius: radius.card * 2,
          maxHeight: '90%',
        }}
      >
        <SafeAreaView edges={['bottom']}>
          <ScrollView contentContainerStyle={{ padding: screenPadding, gap: 14 }}>
            <DuplicateReasonChip label={reason} />
            <Title>{d.duplicates.compareTitle}</Title>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {(
                [
                  [d.duplicates.tagNew, fresh],
                  [d.duplicates.tagYours, saved],
                ] as const
              ).map(([tag, r]) => (
                <View key={tag} style={{ flex: 1, gap: 6, minWidth: 0 }}>
                  <Text style={{ color: colors.textMuted, fontSize: fontSize.eyebrow, fontFamily: fonts.uiSemi, letterSpacing: 1 }}>
                    {tag.toUpperCase()}
                  </Text>
                  <DuplicateThumb path={r.cover_image_path} size={150} />
                  <Body style={{ fontFamily: fonts.uiSemi }}>{r.title}</Body>
                  <Muted>
                    {fmt(d.duplicates.counts, {
                      ingredients: String((r.ingredients ?? []).length),
                      steps: String((r.steps ?? []).length),
                    })}
                  </Muted>
                  {r.plans > 0 || r.folders > 0 ? (
                    <Muted>{fmt(d.duplicates.usage, { plans: String(r.plans), folders: String(r.folders) })}</Muted>
                  ) : null}
                </View>
              ))}
            </View>
            <Muted>{d.duplicates.keepMineHint}</Muted>
            {error ? <Body style={{ color: colors.danger }}>{error}</Body> : null}
            <Button label={d.duplicates.keepMine} onPress={() => void dropNew()} loading={busy} />
            <Button label={d.duplicates.keepBoth} kind="secondary" onPress={() => void keepBoth()} disabled={busy} />
            <LinkButton
              label={d.duplicates.openNewFirst}
              onPress={() => {
                setComparing(false);
                router.push({ pathname: '/recipe/[id]', params: { id: fresh.id } });
              }}
              style={{ alignSelf: 'center' }}
            />
          </ScrollView>
        </SafeAreaView>
      </BottomSheetModal>
    </View>
  );
}
