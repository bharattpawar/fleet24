const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { earningDetails, orNotAdded } = require('../src/utils/riderDisplay.ts');

const source = (path) => readFileSync(join(__dirname, '../src', path), 'utf8');

test('missing data shows "Not added"', () => {
  for (const missing of [undefined, null, '', '   ']) assert.equal(orNotAdded(missing), 'Not added');
  assert.equal(orNotAdded(' UP16AB1234 '), 'UP16AB1234');
});

test('an earning shows only the parts the server sent', () => {
  assert.deepEqual(earningDetails({ id: '1', createdAt: '' }), { amount: null, orderNumber: null, distance: null, parts: [] });
  assert.deepEqual(earningDetails({ id: '1', createdAt: '', amount: '0', metadata: { baseFare: 0, distanceUsedKm: 0 } }).parts, []);

  // The shape written by recordDeliveryEarning in backend/src/admin/admin-finance.service.ts.
  const server = { id: '1', createdAt: '', amount: '42.50', metadata: { orderNumber: 'F24-7', baseFare: 25, distanceEarning: 17.5, incentives: 0, waitingTimeEarning: 0, distanceUsedKm: 3.5 } };
  assert.deepEqual(earningDetails(server), {
    amount: '42.50', orderNumber: 'F24-7', distance: '3.5 km',
    parts: [{ label: 'Base', amount: '25.00' }, { label: 'Distance', amount: '17.50' }],
  });
});

test('no invented rider details or pay claims are left on the screens', () => {
  const files = ['screens', 'components'].flatMap((dir) => readdirSync(join(__dirname, '../src', dir))
    .filter((name) => name.endsWith('.tsx')).map((name) => `${dir}/${name}`));
  for (const file of files) {
    assert.doesNotMatch(source(file), /UP16 GN|DL14202600123|rider@fleet24\.app|Greater Noida Central|Pay Guaranteed|'30'|'1\.5'|TODAY/, file);
  }
});
