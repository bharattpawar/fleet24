import { cartForSection, onlySection, withSection } from './section';

describe('section requests', () => {
  it('leaves food requests exactly as they are', () => {
    expect(withSection('/public/customer-home?latitude=1', 'food')).toBe('/public/customer-home?latitude=1');
  });

  it('marks grocery requests, with or without other parameters', () => {
    expect(withSection('/cart', 'grocery')).toBe('/cart?vertical=grocery');
    expect(withSection('/public/outlets?latitude=1', 'grocery')).toBe('/public/outlets?latitude=1&vertical=grocery');
  });

  it('never shows restaurants or the food cart as grocery', () => {
    const outlets = [{ id: 'old' }, { id: 'r', vertical: 'restaurant' as const }, { id: 'g', vertical: 'grocery' as const }];
    expect(onlySection(outlets, 'grocery').map(o => o.id)).toEqual(['g']);
    expect(onlySection(outlets, 'food')).toBe(outlets);
    expect(cartForSection({}, 'grocery')).toBeNull();
    expect(cartForSection({ vertical: 'grocery' as const }, 'grocery')).not.toBeNull();
  });
});
