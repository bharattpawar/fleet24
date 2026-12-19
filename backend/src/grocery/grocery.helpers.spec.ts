import { ServiceUnavailableException } from '@nestjs/common';
import { categoryWithDescendants, loadActiveCategories } from './active-categories';
import { assertGroceryCheckoutEnabled } from './grocery-checkout-flag';
import { unitLabel } from './grocery-product.mapper';

describe('grocery helpers', () => {
  it('keeps checkout off unless the flag is exactly "true"', () => {
    for (const flag of [undefined, '', 'false', 'TRUE', '1']) {
      expect(() => assertGroceryCheckoutEnabled(flag)).toThrow(ServiceUnavailableException);
    }
    expect(() => assertGroceryCheckoutEnabled('true')).not.toThrow();
  });

  it('formats pack sizes without trailing zeros', () => {
    expect(unitLabel({ packSize: '500.000', packUnit: 'g' })).toBe('500 g');
    expect(unitLabel({ packSize: '1.500', packUnit: 'kg' })).toBe('1.5 kg');
  });

  it('hides everything below an inactive category, and survives a parent loop', async () => {
    const row = (id: string, parentId: string | null, isActive = true) => ({
      id,
      parentId,
      isActive,
    });
    const rows = [
      row('a', null),
      row('b', 'a'),
      row('c', 'b'),
      row('off', null, false),
      row('d', 'off'),
      row('x', 'y'),
      row('y', 'x'),
    ];
    const active = await loadActiveCategories({
      query: { productCategories: { findMany: async () => rows } },
    });
    expect(active.map((category) => category.id)).toEqual(['a', 'b', 'c']);
    expect(categoryWithDescendants(active, 'a')).toEqual(['a', 'b', 'c']);
    expect(categoryWithDescendants(active, 'off')).toEqual([]);
  });
});
