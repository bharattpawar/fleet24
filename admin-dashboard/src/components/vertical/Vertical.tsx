import React from 'react';
import { ShoppingBasket, UtensilsCrossed } from 'lucide-react';

export type Vertical = 'restaurant' | 'grocery';
export type VerticalFilterValue = 'all' | Vertical;

export const VERTICAL_TABS: Array<{ label: string; value: VerticalFilterValue }> = [
  { label: 'All', value: 'all' },
  { label: 'Food', value: 'restaurant' },
  { label: 'Grocery', value: 'grocery' },
];

/** Query param for admin lists: undefined means both sections. */
export const verticalParam = (value: VerticalFilterValue): Vertical | undefined =>
  value === 'all' ? undefined : value;

/** Singular/plural wording for a partner of the given section. */
export const partnerLabel = (value: VerticalFilterValue, plural = false): string => {
  if (value === 'grocery') return plural ? 'Grocery shops' : 'Grocery shop';
  if (value === 'restaurant') return plural ? 'Restaurants' : 'Restaurant';
  return plural ? 'Restaurants & shops' : 'Restaurant / shop';
};

export const VerticalBadge: React.FC<{ vertical?: Vertical | null }> = ({ vertical }) => {
  if (!vertical) return null;
  const grocery = vertical === 'grocery';
  const Icon = grocery ? ShoppingBasket : UtensilsCrossed;
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
        grocery
          ? 'bg-[#D9F078]/40 text-[#24533F] border-[#3F7D5C]/40'
          : 'bg-slate-100 text-slate-600 border-[#E0E9E2]'
      }`}
    >
      <Icon className="w-3 h-3" aria-hidden="true" />
      {grocery ? 'Grocery' : 'Food'}
    </span>
  );
};

export const VerticalFilter: React.FC<{
  value: VerticalFilterValue;
  onChange: (value: VerticalFilterValue) => void;
}> = ({ value, onChange }) => (
  <div role="group" aria-label="Section" className="flex items-center bg-[#FFFFFF] border border-[#E0E9E2] rounded-lg p-1">
    {VERTICAL_TABS.map((tab) => (
      <button
        key={tab.value}
        type="button"
        aria-pressed={value === tab.value}
        onClick={() => onChange(tab.value)}
        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all cursor-pointer ${
          value === tab.value
            ? 'bg-[#24533F] text-white shadow-sm font-semibold'
            : 'text-slate-600 hover:text-[#17211B] hover:bg-slate-100'
        }`}
      >
        {tab.label}
      </button>
    ))}
  </div>
);
