import type { ReactNode } from 'react';
import { ScrollView } from 'react-native';

import { FilterChip } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { QUICK_FILTERS, type QuickFilter } from '@/lib/quick-filters';
import { screenPadding } from '@/lib/theme';

/** Horizontal stackable filter chips for the Home feed (spec Part 2). */
export function QuickFilters({
  active,
  onToggle,
  leading,
}: {
  active: ReadonlySet<QuickFilter>;
  onToggle: (filter: QuickFilter) => void;
  /** Rendered before the toggles — the Home feed's "added by" select chip. */
  leading?: ReactNode;
}) {
  const { d } = useI18n();
  const labels: Record<QuickFilter, string> = {
    under30: d.components.filterUnder30,
    fodmapFriendly: d.components.filterFodmap,
    meat: d.components.catMeat,
    fish: d.components.catFish,
    vegetarian: d.components.catVegetarian,
    needsReview: d.components.filterNeedsReview,
  };
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8, paddingHorizontal: screenPadding }}
      style={{ marginHorizontal: -screenPadding }}
    >
      {leading}
      {QUICK_FILTERS.map((filter) => {
        const selected = active.has(filter);
        return (
          <FilterChip
            key={filter}
            label={labels[filter]}
            selected={selected}
            onPress={() => onToggle(filter)}
            tone="accent"
          />
        );
      })}
    </ScrollView>
  );
}
