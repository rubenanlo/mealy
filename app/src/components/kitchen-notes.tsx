import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { RecipeImage } from '@/components/recipe-cards';
import { Eyebrow } from '@/components/ui';
import {
  articleBody,
  tileColor,
  type Article,
  type KitchenNotesPick,
  type LeadReason,
} from '@/lib/articles';
import { fmt, useI18n } from '@/lib/i18n';
import { fonts, fontSize, minTapTarget, radius, screenPadding, useTheme } from '@/lib/theme';

/** Drawn tile for an article without a photo: a calm colour + one icon. */
export function ArticleTile({
  article,
  style,
  iconSize = 32,
}: {
  article: Pick<Article, 'slug' | 'kind'>;
  style: StyleProp<ViewStyle>;
  iconSize?: number;
}) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        { backgroundColor: tileColor(article.slug), alignItems: 'center', justifyContent: 'center' },
        style,
      ]}
    >
      <Ionicons
        name={article.kind === 'reel' ? 'play-circle-outline' : 'flame-outline'}
        size={iconSize}
        color="#F3C9A8"
      />
    </View>
  );
}

function useKicker() {
  const { d } = useI18n();
  return (reason: LeadReason): string => {
    if (reason.kind === 'upcoming') {
      const { meal } = reason;
      const when =
        meal.daysAway === 0
          ? d.notes.today
          : meal.daysAway === 1
            ? d.notes.tomorrow
            : d.common.days[meal.day];
      return fmt(d.notes.forMeal, { when, dish: meal.title });
    }
    return reason.kind === 'reel' ? d.notes.fromReel : d.notes.basics;
  };
}

/**
 * Home's editorial band (mockup D1): masthead, one lead story with a big
 * picture, then two smaller stories with thumbnails.
 */
export function KitchenNotesBand({
  pick,
  leadCover,
  dateLabel,
  onOpen,
  onSeeAll,
}: {
  pick: KitchenNotesPick;
  /** Photo of the upcoming recipe the lead story is for, if any. */
  leadCover: string | null;
  dateLabel: string;
  onOpen: (article: Article) => void;
  onSeeAll: () => void;
}) {
  const { colors } = useTheme();
  const { d, locale } = useI18n();
  const kicker = useKicker();
  const lead = articleBody(pick.lead, locale);
  if (!lead) return null;

  return (
    <View
      accessibilityLabel={d.notes.masthead}
      style={{ backgroundColor: colors.bgGrouped, paddingHorizontal: screenPadding, paddingTop: 24, paddingBottom: 20 }}
    >
      <View
        style={{
          borderTopWidth: 3,
          borderBottomWidth: 1,
          borderColor: colors.text,
          paddingTop: 8,
          paddingBottom: 6,
          flexDirection: 'row',
          alignItems: 'baseline',
          justifyContent: 'space-between',
        }}
      >
        <Text
          accessibilityRole="header"
          style={{ color: colors.text, fontFamily: fonts.display, fontSize: 28, letterSpacing: -0.3 }}
        >
          {d.notes.masthead}
        </Text>
        <Eyebrow>{dateLabel}</Eyebrow>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={fmt(d.notes.openA11y, { title: lead.title, n: pick.lead.read_minutes })}
        onPress={() => onOpen(pick.lead)}
        style={({ pressed }) => ({ marginTop: 16, opacity: pressed ? 0.75 : 1 })}
      >
        {leadCover ? (
          <RecipeImage
            path={leadCover}
            style={{ width: '100%', aspectRatio: 16 / 10, borderRadius: 4 }}
            iconSize={40}
          />
        ) : (
          <ArticleTile
            article={pick.lead}
            style={{ width: '100%', aspectRatio: 16 / 10, borderRadius: 4 }}
            iconSize={72}
          />
        )}
        <Eyebrow style={{ color: colors.accent, marginTop: 12 }}>{kicker(pick.reason)}</Eyebrow>
        <Text
          style={{
            color: colors.text,
            fontFamily: fonts.display,
            fontSize: fontSize.heroTitle,
            lineHeight: 31,
            marginTop: 4,
          }}
        >
          {lead.title}
        </Text>
        {lead.lede ? (
          <Text
            numberOfLines={3}
            style={{ color: colors.text, opacity: 0.8, fontFamily: fonts.ui, fontSize: fontSize.small, lineHeight: 22, marginTop: 8 }}
          >
            {lead.lede}
          </Text>
        ) : null}
        <Text style={{ color: colors.textMuted, fontFamily: fonts.uiMedium, fontSize: fontSize.meta, marginTop: 6 }}>
          {fmt(d.notes.readMinutes, { n: pick.lead.read_minutes })}
        </Text>
      </Pressable>

      {pick.more.map(({ article, reason }) => {
        const body = articleBody(article, locale);
        if (!body) return null;
        const meta =
          article.kind === 'reel' && article.source_author
            ? `${fmt(d.notes.basedOn, { author: article.source_author })} · ${fmt(d.notes.minutes, { n: article.read_minutes })}`
            : fmt(d.notes.minutes, { n: article.read_minutes });
        return (
          <View key={article.id}>
            <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 16 }} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={fmt(d.notes.openA11y, { title: body.title, n: article.read_minutes })}
              onPress={() => onOpen(article)}
              style={({ pressed }) => ({ flexDirection: 'row', gap: 12, opacity: pressed ? 0.75 : 1 })}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Eyebrow>{reason.kind === 'upcoming' ? kicker(reason) : article.kind === 'reel' ? d.notes.fromReel : d.notes.basics}</Eyebrow>
                <Text
                  style={{ color: colors.text, fontFamily: fonts.displaySemi, fontSize: 18, lineHeight: 23, marginTop: 4 }}
                >
                  {body.title}
                </Text>
                <Text style={{ color: colors.textMuted, fontFamily: fonts.uiMedium, fontSize: fontSize.meta, marginTop: 4 }}>
                  {meta}
                </Text>
              </View>
              <ArticleTile article={article} style={{ width: 96, height: 96, borderRadius: 4 }} />
            </Pressable>
          </View>
        );
      })}

      <Pressable
        accessibilityRole="button"
        onPress={onSeeAll}
        style={({ pressed }) => ({ marginTop: 14, minHeight: minTapTarget, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
      >
        <Text style={{ color: colors.accent, fontFamily: fonts.uiSemi, fontSize: fontSize.small }}>{d.notes.allNotes}</Text>
      </Pressable>
    </View>
  );
}

/** Technique chips under a recipe step (mockup Steps A). */
export function StepTechniques({
  articles,
  onOpen,
}: {
  articles: Article[];
  onOpen: (article: Article) => void;
}) {
  const { colors, dark } = useTheme();
  const { d, locale } = useI18n();
  if (articles.length === 0) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {articles.map((article) => {
        const body = articleBody(article, locale);
        if (!body) return null;
        return (
          <Pressable
            key={article.id}
            accessibilityRole="button"
            accessibilityLabel={fmt(d.notes.chipA11y, { title: body.title })}
            onPress={() => onOpen(article)}
            hitSlop={6}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: 10,
              paddingVertical: 6,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: dark ? '#6B3A30' : '#E9B8AE',
              backgroundColor: dark ? '#2A1A16' : '#FDF6F4',
              opacity: pressed ? 0.7 : 1,
              maxWidth: '100%',
            })}
          >
            <Ionicons name="flame-outline" size={15} color={colors.accent} />
            <Text numberOfLines={1} style={{ color: colors.accent, fontFamily: fonts.uiSemi, fontSize: fontSize.meta, flexShrink: 1 }}>
              {body.title}
            </Text>
            <Text style={{ color: colors.accent, opacity: 0.8, fontFamily: fonts.uiMedium, fontSize: fontSize.meta }}>
              · {fmt(d.notes.minutes, { n: article.read_minutes })}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Cook mode's how-to line above Back / Next: the one-line tip, tap for steps. */
export function CookTechniquePeek({ article }: { article: Article }) {
  const { d, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const body = articleBody(article, locale);
  if (!body) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={fmt(open ? d.notes.peekHideA11y : d.notes.peekShowA11y, { title: body.title })}
      onPress={() => setOpen((v) => !v)}
      style={({ pressed }) => ({
        backgroundColor: tileColor(article.slug),
        borderRadius: radius.card + 2,
        padding: 12,
        gap: 8,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Ionicons name="flame-outline" size={24} color="#F3C9A8" />
        <View style={{ flex: 1 }}>
          <Text style={{ color: '#F3C9A8', fontFamily: fonts.uiSemi, fontSize: fontSize.eyebrow, letterSpacing: 1.2, textTransform: 'uppercase' }}>
            {body.title}
          </Text>
          {body.tip ? (
            <Text style={{ color: '#FFFFFF', fontFamily: fonts.ui, fontSize: fontSize.small, lineHeight: 20, marginTop: 2 }}>
              {body.tip}
            </Text>
          ) : null}
        </View>
        <Ionicons name={open ? 'chevron-down' : 'chevron-up'} size={18} color="#F3C9A8" />
      </View>
      {open
        ? body.steps.map((step, i) => (
            <Text key={i} style={{ color: '#FFFFFF', fontFamily: fonts.ui, fontSize: fontSize.small, lineHeight: 21 }}>
              {i + 1}. {step}
            </Text>
          ))
        : null}
    </Pressable>
  );
}
