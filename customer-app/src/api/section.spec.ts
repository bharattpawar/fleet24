import { cartForSection, mergeSections, onlySection, withSection } from './section';

describe('section requests', () => {
  it('leaves food requests exactly as they are', () => {
    expect(withSection('/public/customer-home?latitude=1', 'food')).toBe('/public/customer-home?latitude=1');
  });

  it('marks grocery requests, with or without other parameters', () => {
    expect(withSection('/cart', 'grocery')).toBe('/cart?vertical=grocery');
    expect(withSection('/public/outlets?latitude=1', 'grocery')).toBe('/public/outlets?latitude=1&vertical=grocery');
  });

  it('puts food and grocery orders in one list, newest first', () => {
    const at = (id: string, createdAt: string) => ({ id, createdAt });
    const food = [at('f2', '2026-12-20T10:00:00Z'), at('f1', '2026-12-18T10:00:00Z')];
    expect(mergeSections(food, [at('g', '2026-12-19T10:00:00Z')]).map(o => o.id)).toEqual(['f2', 'g', 'f1']);
    expect(mergeSections(food, [])).toBe(food);
  });

  it('never shows restaurants or the food cart as grocery', () => {
    const outlets = [{ id: 'old' }, { id: 'r', vertical: 'restaurant' as const }, { id: 'g', vertical: 'grocery' as const }];
    expect(onlySection(outlets, 'grocery').map(o => o.id)).toEqual(['g']);
    expect(onlySection(outlets, 'food')).toBe(outlets);
    expect(cartForSection({}, 'grocery')).toBeNull();
    expect(cartForSection({ vertical: 'grocery' as const }, 'grocery')).not.toBeNull();
  });
});
