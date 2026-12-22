import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ArticleTile } from '@/components/kitchen-notes';
import { RecipeImage } from '@/components/recipe-cards';
import { SwitchedUndo, SwitchSheet, type SwitchedParams } from '@/components/switch-kind';
import { Body, Button, Eyebrow, Loading, Muted } from '@/components/ui';
import {
  articleBody,
  articleKeys,
  deleteArticle,
  recipesUsing,
  useArticles,
  useTechniqueLinks,
} from '@/lib/articles';
import { useHousehold } from '@/lib/auth';
import { confirmDestructive } from '@/lib/confirm';
import { queryClient, useHouseholdRecipes } from '@/lib/household-data';
import { fmt, useI18n } from '@/lib/i18n';
import { backOr } from '@/lib/nav';
import { supabase } from '@/lib/supabase';
import { invalidateLists } from '@/lib/list-refresh';
import { convertArticleToRecipe, type SwitchError } from '@/lib/switch-kind';
import { localizedTitle } from '@/lib/translations';
import { fonts, fontSize, minTapTarget, radius, screenPadding, useTheme } from '@/lib/theme';

/** One Kitchen Notes article (mockups board 3 + the reel article). */
export default function ArticleScreen() {
  const { id, switchedFrom, switchedKind, keep } = useLocalSearchParams<{ id: string } & SwitchedParams>();
  const router = useRouter();
  const { colors } = useTheme();
  const { d, locale } = useI18n();
  const { householdId } = useHousehold();
  const articlesQuery = useArticles(householdId);
  const linksQuery = useTechniqueLinks(householdId);
  const recipesQuery = useHouseholdRecipes(householdId);
  const [transcript, setTranscript] = useState<string | null | undefined>(undefined);
  const [showTranscript, setShowTranscript] = useState(false);
  const insets = useSafeAreaInsets();
  const [switchOpen, setSwitchOpen] = useState(false);
  const [switchBusy, setSwitchBusy] = useState(false);
  const [switchError, setSwitchError] = useState<SwitchError | null>(null);

  const articles = useMemo(() => articlesQuery.data ?? [], [articlesQuery.data]);
  const article = articles.find((a) => a.id === id);
  const body = article ? articleBody(article, locale) : null;

  const usedIn = useMemo(() => {
    if (!article) return [];
    const steps = recipesUsing(article, articles, linksQuery.data ?? []);
    return (recipesQuery.data ?? [])
      .filter((r) => steps.has(r.id))
      .map((r) => ({
        id: r.id,
        title: localizedTitle({ title: r.title, recipe_translations: r.recipe_translations }, locale),
        cover: r.cover_image_path ?? null,
        step: (steps.get(r.id) ?? 0) + 1,
      }));
  }, [article, articles, linksQuery.data, recipesQuery.data, locale]);

  const back = () => backOr('/(tabs)/library');

  if (!article || !body) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <BackButton onPress={back} />
        {articlesQuery.isLoading ? <Loading /> : <Body style={{ padding: screenPadding }}>{d.notes.notFound}</Body>}
      </SafeAreaView>
    );
  }

  const reel = article.kind === 'reel';

  const toggleTranscript = async () => {
    const next = !showTranscript;
    setShowTranscript(next);
    if (next && transcript === undefined) {
      // Verbatim capture is only fetched when asked for: it can be long.
      const { data } = await supabase.from('articles').select('source_verbatim').eq('id', article.id).single();
      const v = (data?.source_verbatim ?? null) as
        | { caption?: string | null; transcript?: string | null; overlay_text?: string | null }
        | null;
      const text = [v?.transcript, v?.overlay_text, v?.caption].filter((t) => t && t.trim()).join('\n\n');
      setTranscript(text || null);
    }
  };

  const confirmSwitch = async (keepArticle: boolean) => {
    if (switchBusy) return;
    setSwitchBusy(true);
    setSwitchError(null);
    const result = await convertArticleToRecipe(article.id);
    setSwitchBusy(false);
    if ('error' in result) {
      setSwitchError(result.error);
      return;
    }
    setSwitchOpen(false);
    invalidateLists('library');
    router.replace({
      pathname: '/recipe/[id]',
      params: { id: result.id, switchedFrom: article.id, switchedKind: 'article', keep: keepArticle ? '1' : '0' },
    });
  };

  const remove = () =>
    confirmDestructive({
      title: d.notes.removeTitle,
      message: d.notes.removeBody,
      confirmLabel: d.notes.remove,
      cancelLabel: d.common.cancel,
      onConfirm: () => {
        void deleteArticle(article.id).then((ok) => {
          if (!ok) return;
          void queryClient.invalidateQueries({ queryKey: articleKeys.all(householdId) });
          back();
        });
      },
    });

  const h2 = { color: colors.text, fontFamily: fonts.display, fontSize: 21, marginTop: 28, marginBottom: 10 } as const;
  const list = (items: string[], ordered: boolean) => (
    <View style={{ gap: 8 }}>
      {items.map((item, i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
          <Text style={{ color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.base, lineHeight: 25, minWidth: 18 }}>
            {ordered ? `${i + 1}.` : '•'}
          </Text>
          <Body style={{ flex: 1, lineHeight: 25 }}>{item}</Body>
        </View>
      ))}
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={{ paddingBottom: 48 }}>
        <View>
          <ArticleTile article={article} style={{ width: '100%', aspectRatio: 4 / 3 }} iconSize={96} />
          <View style={{ position: 'absolute', left: 12, top: 12 }}>
            <BackButton onPress={back} floating />
          </View>
          {reel && article.source_url ? (
            <Pressable
              accessibilityRole="link"
              onPress={() => void Linking.openURL(article.source_url!)}
              style={({ pressed }) => ({
                position: 'absolute',
                left: 16,
                bottom: 14,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                minHeight: minTapTarget,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Ionicons name="play" size={16} color="#FFFFFF" />
              <Text style={{ color: '#FFFFFF', fontFamily: fonts.uiSemi, fontSize: fontSize.meta }}>{d.notes.watchOriginal}</Text>
            </Pressable>
          ) : null}
        </View>

        <View style={{ paddingHorizontal: screenPadding, paddingTop: 20 }}>
          <Eyebrow style={{ color: colors.accent }}>
            {`${reel ? d.notes.fromReel : d.notes.technique} · ${fmt(d.notes.readMinutes, { n: article.read_minutes })}`}
          </Eyebrow>
          <Text
            accessibilityRole="header"
            style={{ color: colors.text, fontFamily: fonts.display, fontSize: 30, lineHeight: 36, marginTop: 6 }}
          >
            {body.title}
          </Text>
          {body.lede ? (
            <Text style={{ color: colors.text, opacity: 0.85, fontFamily: fonts.ui, fontSize: 18, lineHeight: 27, marginTop: 10 }}>
              {body.lede}
            </Text>
          ) : null}

          {reel ? (
            <View style={{ marginTop: 16, padding: 12, borderRadius: radius.card, backgroundColor: colors.bgGrouped }}>
              <Muted>
                {article.source_author
                  ? fmt(d.notes.sourceCredit, { author: article.source_author })
                  : d.notes.sourceCreditNoAuthor}
              </Muted>
            </View>
          ) : null}

          {body.moments.length > 0 ? (
            <>
              <Text style={h2}>{d.notes.whatVideoShows}</Text>
              {list(body.moments, true)}
            </>
          ) : null}
          {body.why ? (
            <>
              <Text style={h2}>{d.notes.whyItWorks}</Text>
              <Body style={{ lineHeight: 25 }}>{body.why}</Body>
            </>
          ) : null}
          {body.steps.length > 0 ? (
            <>
              <Text style={h2}>{d.notes.stepByStep}</Text>
              {list(body.steps, true)}
            </>
          ) : null}
          {body.mistakes.length > 0 ? (
            <>
              <Text style={h2}>{d.notes.commonMistakes}</Text>
              {list(body.mistakes, false)}
            </>
          ) : null}
        </View>

        {usedIn.length > 0 ? (
          <View>
            <Text style={[h2, { paddingHorizontal: screenPadding }]}>{d.notes.inYourRecipes}</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 10, paddingHorizontal: screenPadding }}
            >
              {usedIn.map((r) => (
                <Pressable
                  key={r.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${r.title}, ${fmt(d.notes.stepN, { n: r.step })}`}
                  onPress={() => router.push(`/recipe/${r.id}`)}
                  style={({ pressed }) => ({ width: 150, opacity: pressed ? 0.7 : 1 })}
                >
                  <RecipeImage path={r.cover} style={{ width: 150, height: 110, borderRadius: radius.card }} />
                  <Text numberOfLines={2} style={{ color: colors.text, fontFamily: fonts.displaySemi, fontSize: 15, marginTop: 8 }}>
                    {r.title}
                  </Text>
                  <Muted>{fmt(d.notes.stepN, { n: r.step })}</Muted>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {reel ? (
          <View style={{ paddingHorizontal: screenPadding, marginTop: 28, gap: 16 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showTranscript }}
              onPress={() => void toggleTranscript()}
              style={({ pressed }) => ({
                borderTopWidth: 1,
                borderBottomWidth: 1,
                borderColor: colors.border,
                paddingVertical: 14,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ color: colors.text, fontFamily: fonts.uiSemi, fontSize: fontSize.small }}>{d.notes.transcript}</Text>
                <Ionicons name={showTranscript ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
              </View>
              {showTranscript ? (
                transcript === undefined ? (
                  <Loading style={{ paddingVertical: 12 }} />
                ) : (
                  <Muted style={{ marginTop: 10 }}>{transcript ?? d.notes.noTranscript}</Muted>
                )
              ) : null}
            </Pressable>
            <View style={{ gap: 6 }}>
              <Button
                label={d.switchKind.saveAsRecipeInstead}
                kind="secondary"
                onPress={() => {
                  setSwitchError(null);
                  setSwitchOpen(true);
                }}
              />
              <Muted style={{ textAlign: 'center' }}>{d.switchKind.saveAsRecipeHint}</Muted>
            </View>
            <Button label={d.notes.removeArticle} kind="danger" onPress={remove} />
          </View>
        ) : null}
      </ScrollView>
      <SwitchSheet
        visible={switchOpen}
        direction="toRecipe"
        busy={switchBusy}
        error={switchError}
        onConfirm={(k) => void confirmSwitch(k)}
        onClose={() => setSwitchOpen(false)}
      />
      <SwitchedUndo
        params={{ switchedFrom, switchedKind, keep }}
        newId={article.id}
        newKind="article"
        householdId={householdId}
        bottom={insets.bottom + 24}
      />
    </SafeAreaView>
  );
}

function BackButton({ onPress, floating = false }: { onPress: () => void; floating?: boolean }) {
  const { colors } = useTheme();
  const { d } = useI18n();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={d.common.back}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: floating ? 'rgba(255,255,255,0.92)' : 'transparent',
        margin: floating ? 0 : 8,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Ionicons name="chevron-back" size={22} color={floating ? '#121212' : colors.text} />
    </Pressable>
  );
}
