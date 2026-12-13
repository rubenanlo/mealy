import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ArticleTile } from '@/components/kitchen-notes';
import { Body, Eyebrow, Hairline, Loading, Muted, Title } from '@/components/ui';
import { articleBody, useArticles } from '@/lib/articles';
import { useHousehold } from '@/lib/auth';
import { useRefetchOnFocus } from '@/lib/household-data';
import { fmt, useI18n } from '@/lib/i18n';
import { backOr } from '@/lib/nav';
import { fonts, minTapTarget, screenPadding, useTheme } from '@/lib/theme';

/** Every Kitchen Notes article, newest first (behind "All Kitchen Notes"). */
export default function ArticlesScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const { d, locale } = useI18n();
  const { householdId } = useHousehold();
  const articlesQuery = useArticles(householdId);
  useRefetchOnFocus(articlesQuery);
  const articles = articlesQuery.data ?? [];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: screenPadding, gap: 16, paddingBottom: 48 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={d.common.back}
          onPress={() => backOr('/(tabs)/library')}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            minHeight: minTapTarget,
            alignSelf: 'flex-start',
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <Ionicons name="chevron-back" size={20} color={colors.text} />
          <Body style={{ fontFamily: fonts.uiSemi }}>{d.common.back}</Body>
        </Pressable>

        <Title>{d.notes.masthead}</Title>
        {articlesQuery.isLoading ? <Loading /> : null}
        {!articlesQuery.isLoading && articles.length === 0 ? <Muted>{d.notes.empty}</Muted> : null}

        <View>
          {articles.map((article, i) => {
            const body = articleBody(article, locale);
            if (!body) return null;
            return (
              <View key={article.id}>
                {i > 0 ? <Hairline /> : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={fmt(d.notes.openA11y, { title: body.title, n: article.read_minutes })}
                  onPress={() => router.push(`/article/${article.id}`)}
                  style={({ pressed }) => ({ flexDirection: 'row', gap: 12, paddingVertical: 14, opacity: pressed ? 0.7 : 1 })}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Eyebrow>{article.kind === 'reel' ? d.notes.fromReel : d.notes.basics}</Eyebrow>
                    <Text style={{ color: colors.text, fontFamily: fonts.displaySemi, fontSize: 18, lineHeight: 23, marginTop: 4 }}>
                      {body.title}
                    </Text>
                    <Muted style={{ marginTop: 4 }}>{fmt(d.notes.minutes, { n: article.read_minutes })}</Muted>
                  </View>
                  <ArticleTile article={article} style={{ width: 80, height: 80, borderRadius: 4 }} iconSize={26} />
                </Pressable>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
