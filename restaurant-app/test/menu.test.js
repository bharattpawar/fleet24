const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, nodes, textOf, buttons } = require('./render.js');

const app = harness({ mocks: { restaurantApi: { restaurantApi: {} } } });
const { MenuItemRow } = app.load('src/components/menu/MenuItemRow');
const { ItemSheet } = app.load('src/components/menu/ItemSheet');
const { partnerWording } = app.load('src/utils/partnerWording');

const item = { id: 'm1', name: 'Veg Thali', categoryId: 'c1', isVeg: true, isAvailable: true, effectivePrice: '200.00', discountType: 'percentage', discountValue: '20.00' };
const row = (props) => MenuItemRow({ item, grocery: false, noPhotoLabel: 'No photo', onEdit() {}, onToggle() {}, toggling: false, toggleDisabled: false, ...props });
const switchOf = (tree) => nodes(tree).find((node) => node.type === 'Switch').props;

test('the availability switch moves at once and slides back when the server says no', () => {
  assert.equal(switchOf(row()).value, true);
  const waiting = row({ toggling: true, toggleDisabled: true });
  assert.equal(switchOf(waiting).value, false);
  assert.match(textOf(waiting), /Sold out/);
  const refused = row({ error: 'No connection' });
  assert.equal(switchOf(refused).value, true);
  assert.match(textOf(refused), /Available.*No connection/);
});

test('a row shows what the customer pays and the old price', () => {
  assert.match(textOf(row()), /₹160 \| ₹200 \| 20% OFF/);
});

test('people who may not change the menu cannot open an item', () => {
  assert.deepEqual(buttons(row()), ['Edit Veg Thali, ₹160']);
  assert.deepEqual(buttons(row({ onEdit: undefined })), []);
});

test('the grocery form asks for a pack size and never speaks of dishes', () => {
  const form = (vertical) => ItemSheet({
    visible: true, item: null, outletId: 'o1', categories: [{ id: 'c1', name: 'Dairy' }], grocery: vertical === 'grocery',
    words: partnerWording(vertical), onClose() {}, onSaved() {},
  });
  const grocery = textOf(form('grocery'));
  assert.match(grocery, /Pack size/);
  assert.doesNotMatch(grocery, /dish|kitchen|menu|restaurant/i);
  assert.doesNotMatch(textOf(form('restaurant')), /Pack size/);
});
