const test = require('node:test');
const assert = require('node:assert/strict');
const { harness } = require('./render.js');

const { copyToAllDays, dayError, defaultSchedule, displayTime, timeOptions, toHoursPayload } = harness().load('src/utils/hours');
const same = (actual, expected) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);

const HHMM = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/; // what the server accepts
const week = () => Array.from({ length: 7 }, (_, dayOfWeek) => ({ id: `h${dayOfWeek}`, outletId: 'o1', dayOfWeek, openTime: '09:00:00', closeTime: '23:00:00', isClosed: dayOfWeek === 1 }));

test('hours are saved in the same format as before', () => {
  const sent = toHoursPayload(week());
  same(sent[0], { dayOfWeek: 0, openTime: '09:00:00', closeTime: '23:00:00', isClosed: false });
  same(sent[1], { dayOfWeek: 1, openTime: '09:00:00', closeTime: '23:00:00', isClosed: true });
  assert.equal(sent.length, 7);
  same(toHoursPayload([{ dayOfWeek: 2, openTime: '09:00', closeTime: '21:30' }]), [{ dayOfWeek: 2, openTime: '09:00', closeTime: '21:30', isClosed: false }]);
  for (const day of toHoursPayload(defaultSchedule())) assert.match(day.openTime + day.closeTime, /^09:0023:00$/);
});

test('every time on offer is one the server accepts, 15 minutes apart', () => {
  const opens = timeOptions('open', '09:00:00');
  assert.equal(opens.length, 96);
  same(opens.slice(0, 3), ['00:00', '00:15', '00:30']);
  const closes = timeOptions('close', '23:10:00');
  assert.ok(closes.includes('23:10'), 'a time saved earlier must stay');
  assert.ok(!closes.includes('00:00'), 'closing at midnight would be before opening');
  assert.equal(closes.at(-1), '23:59');
  for (const time of [...opens, ...closes]) assert.match(time, HHMM);
});

test('times read like a clock', () => {
  same(['00:00:00', '09:05', '12:00', '21:30:00'].map(displayTime), ['12:00 AM', '9:05 AM', '12:00 PM', '9:30 PM']);
});

test('a day must close after it opens, unless it is closed', () => {
  assert.equal(dayError({ dayOfWeek: 0, openTime: '09:00:00', closeTime: '23:00' }), undefined);
  assert.ok(dayError({ dayOfWeek: 0, openTime: '09:00', closeTime: '09:00:00' }));
  assert.ok(dayError({ dayOfWeek: 0, openTime: '21:00', closeTime: '02:00' }));
  assert.equal(dayError({ dayOfWeek: 0, openTime: '21:00', closeTime: '02:00', isClosed: true }), undefined);
});

test('copying one day opens every day with its times', () => {
  const copied = copyToAllDays(week(), { dayOfWeek: 2, openTime: '10:00', closeTime: '22:00' });
  same([...new Set(copied.map((day) => `${day.openTime}-${day.closeTime}-${day.isClosed}`))], ['10:00-22:00-false']);
  same(copied.map((day) => day.dayOfWeek), [0, 1, 2, 3, 4, 5, 6]);
});
