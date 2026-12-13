import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { groupName } from '@/components/plan-taste-sheets';
import { QuotaRow, TagEditor } from '@/components/preference-controls';
import { Body, Button, Eyebrow, Field, Muted, SettingsGroup, Title } from '@/components/ui';
import {
  FODMAP_MODES,
  normalizeDietProfile,
  QUOTA_CATEGORIES,
  type DietProfile,
  type FodmapMode,
} from '@/lib/diet';
import { LIMIT_GROUPS, type FoodLimit, type LactoseLevel, type LimitGroup } from '@/lib/food-limits';
import { markPersonsChanged } from '@/lib/household-data';
import { fmt, useI18n } from '@/lib/i18n';
import { backOr } from '@/lib/nav';
import { supabase } from '@/lib/supabase';
import { fonts, fontSize, minTapTarget, radius, screenPadding, useTheme } from '@/lib/theme';

/**
 * Per-person meal preferences: protein quotas, FODMAP mode, allergens,
 * dislikes, and personal requirements. Identity/access stays on the person's
 * account page (settings/person/[id]); this page is all food logic, reached
 * from Meal preferences → Person preferences.
 */
export default function PersonPreferencesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const { d } = useI18n();
  const router = useRouter();
  // Lists showing people (week page, library) refetch once this screen closes.
  useEffect(() => () => markPersonsChanged(), []);

  const [name, setName] = useState('');
  const [isEmployee, setIsEmployee] = useState(false);
  const [profile, setProfile] = useState<DietProfile | null>(null);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Display labels only — the stored mode/category values never change.
  const fodmapLabels: Record<FodmapMode, string> = {
    off: d.person.fodmapOff,
    elimination: d.person.fodmapElimination,
    reintroduction: d.person.fodmapReintroduction,
    personalized: d.person.fodmapPersonalized,
  };
  const categoryLabels: Record<string, string> = {
    fish: d.mealPrefs.categoryFish,
    meat: d.mealPrefs.categoryMeat,
    vegetarian: d.mealPrefs.categoryVegetarian,
  };

  useEffect(() => {
    if (!id) return;
    supabase
      .from('persons')
      .select('name, is_employee, diet_profile, other_requirements')
      .eq('id', id)
      .single()
      .then(({ data }) => {
        if (!data) return;
        setName(data.name);
        setIsEmployee(data.is_employee);
        setProfile(normalizeDietProfile(data.diet_profile));
        setNotes(data.other_requirements ?? '');
      });
  }, [id]);

  const setQuota = (category: string, field: 'min' | 'max', next: number | null) => {
    if (!profile) return;
    const targets = profile.proteinQuotas.targets.map((t) =>
      t.category === category ? { ...t, [field]: next } : t
    );
    setProfile({ ...profile, proteinQuotas: { period: 'week', targets } });
  };

  const setLimits = (limits: FoodLimit[]) => profile && setProfile({ ...profile, limits });
  const addLimit = (group: LimitGroup) =>
    profile && setLimits([...profile.limits, { group, level: group === 'lactose' ? 'lactose_free_ok' : 'none' }]);
  const tt = d.taste;
  const levels: { level: LactoseLevel; label: string; hint: string }[] = [
    { level: 'none', label: tt.levelNone, hint: tt.lactoseNone },
    { level: 'lactose_free_ok', label: tt.levelFree, hint: tt.lactoseFree },
    { level: 'small_ok', label: tt.levelSmall, hint: tt.lactoseSmall },
  ];

  const save = async () => {
    if (!id || !profile) return;
    setSaving(true);
    await supabase
      .from('persons')
      .update({
        diet_profile: profile,
        // Stored verbatim (spec §2); structured proposals are Phase 3.
        other_requirements: notes,
      })
      .eq('id', id);
    setSaving(false);
    backOr('/settings/meal-preferences');
  };

  if (!profile) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bgGrouped }}>
        <View style={{ padding: screenPadding }}>
          <Muted>{d.common.loading}</Muted>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bgGrouped }} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ padding: screenPadding, gap: 20, paddingBottom: 48 }}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={d.mealPrefs.title}
          onPress={() => backOr('/settings/meal-preferences')}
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
          <Body style={{ fontFamily: fonts.uiSemi }}>{d.mealPrefs.title}</Body>
        </Pressable>
        <Title>{name}</Title>

        {isEmployee ? null : (
          <View style={{ gap: 10 }}>
            <Eyebrow>{tt.cantEat}</Eyebrow>
            <Muted>{fmt(tt.cantEatHint, { name })}</Muted>
            {profile.limits.map((limit) => {
              const label = groupName(tt, limit.group);
              const current = levels.find((l) => l.level === limit.level);
              return (
                <View key={limit.group} style={{ backgroundColor: colors.card, borderRadius: radius.card, padding: 14, gap: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Body style={{ fontFamily: fonts.uiSemi }}>{label}</Body>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={fmt(tt.removeLimit, { group: label })}
                      onPress={() => setLimits(profile.limits.filter((l) => l.group !== limit.group))}
                      style={{ width: minTapTarget, height: minTapTarget, alignItems: 'center', justifyContent: 'center' }}
                    >
                      <Ionicons name="close" size={18} color={colors.textMuted} />
                    </Pressable>
                  </View>
                  {limit.group === 'lactose' ? (
                    <>
                      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 4, backgroundColor: colors.bgGrouped, borderRadius: 10, padding: 4 }}>
                        {levels.map((l) => {
                          const selected = l.level === limit.level;
                          return (
                            <Pressable
                              key={l.level}
                              accessibilityRole="radio"
                              accessibilityState={{ selected }}
                              onPress={() =>
                                setLimits(profile.limits.map((x) => (x.group === 'lactose' ? { ...x, level: l.level } : x)))
                              }
                              style={{
                                flex: 1,
                                minHeight: minTapTarget,
                                borderRadius: 8,
                                alignItems: 'center',
                                justifyContent: 'center',
                                paddingHorizontal: 4,
                                backgroundColor: selected ? colors.card : 'transparent',
                              }}
                            >
                              <Text
                                style={{
                                  color: colors.text,
                                  fontFamily: selected ? fonts.uiSemi : fonts.ui,
                                  fontSize: fontSize.meta,
                                  textAlign: 'center',
                                }}
                              >
                                {l.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                      {current ? <Muted>{current.hint}</Muted> : null}
                    </>
                  ) : (
                    <Muted>{fmt(tt.groupHint, { name })}</Muted>
                  )}
                </View>
              );
            })}
            {LIMIT_GROUPS.some((g) => !profile.limits.some((l) => l.group === g)) ? (
              <View style={{ backgroundColor: colors.card, borderRadius: radius.card, padding: 14, gap: 10 }}>
                <Body style={{ fontFamily: fonts.uiSemi }}>{tt.addLimit}</Body>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {LIMIT_GROUPS.filter((g) => !profile.limits.some((l) => l.group === g)).map((g) => (
                    <Pressable
                      key={g}
                      accessibilityRole="button"
                      onPress={() => addLimit(g)}
                      style={({ pressed }) => ({
                        minHeight: minTapTarget,
                        paddingHorizontal: 14,
                        borderRadius: minTapTarget / 2,
                        borderWidth: 1,
                        borderColor: colors.border,
                        justifyContent: 'center',
                        backgroundColor: pressed ? colors.cardPressed : 'transparent',
                      })}
                    >
                      <Text style={{ color: colors.text, fontFamily: fonts.uiMedium, fontSize: fontSize.meta }}>+ {groupName(tt, g)}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}
          </View>
        )}

        {/* Employees cook rather than eat: no weekly protein quotas for them. */}
        {isEmployee ? null : (
          <View style={{ gap: 10 }}>
            <Eyebrow>{d.mealPrefs.quotas}</Eyebrow>
            <Muted>{d.mealPrefs.quotasHint}</Muted>
            <SettingsGroup>
              {QUOTA_CATEGORIES.map(({ category, label }) => {
                const target = profile.proteinQuotas.targets.find(
                  (t) => t.category === category
                )!;
                const displayLabel = categoryLabels[category] ?? label;
                return (
                  <QuotaRow
                    key={category}
                    label={displayLabel}
                    min={target.min}
                    max={target.max}
                    onMin={(v) => setQuota(category, 'min', v)}
                    onMax={(v) => setQuota(category, 'max', v)}
                  />
                );
              })}
            </SettingsGroup>
          </View>
        )}

        <View style={{ gap: 10 }}>
          <Eyebrow>{d.person.fodmap}</Eyebrow>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {FODMAP_MODES.map(({ mode }) => {
              const selected = profile.fodmap.mode === mode;
              return (
                <Pressable
                  key={mode}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setProfile({ ...profile, fodmap: { ...profile.fodmap, mode } })}
                  style={({ pressed }) => ({
                    minHeight: minTapTarget,
                    borderRadius: radius.control,
                    paddingHorizontal: 16,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderWidth: selected ? 0 : 1,
                    borderColor: colors.border,
                    backgroundColor: selected
                      ? colors.text
                      : pressed
                        ? colors.cardPressed
                        : 'transparent',
                  })}
                >
                  <Text
                    style={{
                      color: selected ? colors.bg : colors.text,
                      fontSize: fontSize.base,
                      fontFamily: fonts.uiMedium,
                    }}
                  >
                    {fodmapLabels[mode]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <TagEditor
          label={d.person.allergens}
          placeholder={d.person.allergensPlaceholder}
          values={profile.allergens}
          onChange={(allergens) => setProfile({ ...profile, allergens })}
        />

        <TagEditor
          label={d.person.dislikes}
          placeholder={d.person.dislikesPlaceholder}
          values={profile.dislikes}
          onChange={(dislikes) => setProfile({ ...profile, dislikes })}
        />

        <View style={{ gap: 10 }}>
          <Eyebrow>{d.person.otherRequirements}</Eyebrow>
          <Field
            value={notes}
            onChangeText={setNotes}
            placeholder={d.person.otherRequirementsPlaceholder}
            multiline
            style={{ minHeight: 100, textAlignVertical: 'top' }}
          />
        </View>

        <Button label={d.common.save} onPress={() => void save()} loading={saving} />
      </ScrollView>
    </SafeAreaView>
  );
}
