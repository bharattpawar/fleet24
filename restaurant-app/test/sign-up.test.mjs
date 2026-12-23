import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  REGISTRATION_STEPS, emptyRestaurantForm, firstMistake, maskAccountNumber, reviewRows, validateRestaurantForm,
} from '../src/utils/restaurantOnboarding.ts';
import { countdown } from '../src/utils/otp.ts';

const account = '998877665544';
const form = {
  ...emptyRestaurantForm(), restaurantName: 'Sharma Store', cuisines: ['Thali'], ownerName: 'Rakesh Sharma', contactPhone: '9811100000',
  outletAddress: 'Shop 4, Noida', latitude: 28.5, longitude: 77.3, fssaiNumber: '12345678901234', panNumber: 'abcde1234f',
  bankAccountHolder: 'Rakesh Sharma', bankAccountNumber: account, bankAccountNumberConfirm: account, bankIfsc: 'HDFC0001234',
};

test('every answer belongs to exactly one of the five steps', () => {
  assert.equal(REGISTRATION_STEPS.length, 5);
  assert.deepEqual(REGISTRATION_STEPS.flatMap((step) => step.fields).sort(), Object.keys(emptyRestaurantForm()).sort());
});

test('a step stops only for its own mistakes, and starts with the top one', () => {
  const errors = validateRestaurantForm(emptyRestaurantForm());
  assert.deepEqual(firstMistake(errors, 0), { step: 0, field: 'restaurantName' });
  assert.deepEqual(firstMistake(errors, 4), { step: 4, field: 'bankAccountHolder' });
  assert.deepEqual(firstMistake(errors), { step: 0, field: 'restaurantName' });
  assert.deepEqual(firstMistake(validateRestaurantForm({ ...form, bankIfsc: '' })), { step: 4, field: 'bankIfsc' });
  assert.equal(firstMistake(validateRestaurantForm(form)), null);
});

test('the review never shows the whole account number', () => {
  assert.equal(maskAccountNumber('1234 5678 9012'), '•••• 9012');
  const shown = JSON.stringify(reviewRows(form, 'Restaurant name'));
  assert.match(shown, /•••• 5544/);
  assert.doesNotMatch(shown, new RegExp(account.slice(0, -4)));
});

test('the review leaves out what was not filled in', () => {
  const labels = (over) => reviewRows({ ...form, ...over }, 'Shop name').flat().map((row) => row.label);
  assert.ok(!labels().includes('GSTIN') && !labels().includes('Email'));
  assert.ok(!labels({ vertical: 'grocery' }).includes('Cuisines'));
});

test('sign-up answers are never written to the phone', () => {
  for (const file of ['screens/RestaurantRegistrationScreen.tsx', 'components/onboarding/OutletAddressSearch.tsx', 'utils/restaurantOnboarding.ts']) {
    assert.doesNotMatch(readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8'), /AsyncStorage|SecureStore|localStorage|authStorage/, file);
  }
});

test('the timers read like a clock', () => {
  assert.deepEqual([0, 9, 60, 272].map(countdown), ['0:00', '0:09', '1:00', '4:32']);
});
