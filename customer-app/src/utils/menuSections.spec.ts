import { menuEntries, menuSections } from './menuSections';
import type { MenuItemData } from '../components/MenuItemCard';

const dish = (id: string, categoryName?: string, extra: Partial<MenuItemData> = {}): MenuItemData => ({
  id, name: id, description: null, basePrice: '100', effectivePrice: '100', isVeg: true, imageUrl: null, effectiveIsAvailable: true, categoryName, ...extra,
});
const shape = (sections: ReturnType<typeof menuSections>) => sections.map(({ title, items }) => [title, items.map(item => item.id)]);

describe('menu sections', () => {
  const menu = [
    dish('naan', 'Breads'),
    dish('water'),
    dish('chicken', 'Starters', { isVeg: false, description: 'Smoky kebab' }),
    dish('roti', ' breads '),
    dish('tikka', 'Starters'),
  ];

  it('keeps the first-seen order, joins spellings of one category and puts loose dishes last', () => {
    expect(shape(menuSections(menu))).toEqual([['Breads', ['naan', 'roti']], ['Starters', ['chicken', 'tikka']], ['More dishes', ['water']]]);
  });

  it('is one plain menu when nothing has a category', () => {
    expect(shape(menuSections([dish('a'), dish('b', '  ')]))).toEqual([['Menu', ['a', 'b']]]);
    expect(menuSections([])).toEqual([]);
  });

  it('veg mode and search work together and drop empty sections', () => {
    expect(shape(menuSections(menu, { vegOnly: true }))).toEqual([['Breads', ['naan', 'roti']], ['Starters', ['tikka']], ['More dishes', ['water']]]);
    expect(shape(menuSections(menu, { query: ' KEBAB ' }))).toEqual([['Starters', ['chicken']]]);
    expect(shape(menuSections(menu, { query: 'starters', vegOnly: true }))).toEqual([['Starters', ['tikka']]]);
    expect(menuSections(menu, { query: 'pizza' })).toEqual([]);
  });

  it('lays the sections out as rows, with the tabs first', () => {
    const sections = menuSections(menu, { query: 'ti' });
    expect(menuEntries(menuSections(menu), true).slice(0, 3).map(entry => entry.kind)).toEqual(['tabs', 'section', 'dish']);
    expect(menuEntries(sections, false).map(entry => entry.key)).toEqual(['section:Breads', 'roti', 'section:Starters', 'tikka']);
  });
});
