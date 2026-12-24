import type { MenuItemData } from '../components/MenuItemCard';
import { ALL_ITEMS, shopCategories, shopItems } from './groceryShop';

const item = (id: string, categoryName?: string, imageUrl: string | null = null) => ({ id, name: id, description: null, categoryName, imageUrl }) as MenuItemData;
const ITEMS = [item('Soap'), item('Atta', 'Staples'), item('Milk', 'Dairy', 'milk.jpg'), item('Rice', 'staples ', 'rice.jpg'), item('Dal', 'Staples', 'dal.jpg')];
const ids = (items: MenuItemData[]) => items.map(({ id }) => id);

describe('grocery shop', () => {
  it('lists All, then the shop’s own order, then what has no category', () => {
    expect(shopCategories(ITEMS).map(({ title }) => title)).toEqual(['All', 'Staples', 'Dairy', 'Other items']);
  });

  it('uses the first photo a category really has, and none for All', () => {
    expect(shopCategories(ITEMS).map(({ photo }) => photo)).toEqual([null, 'rice.jpg', 'milk.jpg', null]);
  });

  it('offers no choice where there is only one', () => {
    expect(shopCategories([item('Atta', 'Staples'), item('Dal', 'staples')])).toEqual([]);
    expect(shopCategories([item('Soap')])).toEqual([]);
  });

  it('filters by category, however its name was typed', () => {
    const [, staples, , other] = shopCategories(ITEMS);
    expect(ids(shopItems(ITEMS, { category: staples.id }))).toEqual(['Atta', 'Rice', 'Dal']);
    expect(ids(shopItems(ITEMS, { category: other.id }))).toEqual(['Soap']);
    expect(shopItems(ITEMS, { category: ALL_ITEMS })).toHaveLength(5);
  });

  it('search looks at names and categories', () => {
    expect(ids(shopItems(ITEMS, { query: ' da' }))).toEqual(['Milk', 'Dal']);
  });
});
