import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const files = readdirSync(new URL('src', root), { recursive: true })
  .map((name) => `src/${String(name).replaceAll('\\', '/')}`)
  .filter((name) => name.endsWith('.tsx'))
  .concat('App.tsx');
const read = (name) => readFileSync(new URL(name, root), 'utf8');

test('the Android back button closes every Modal', () => {
  let count = 0;
  for (const name of files) {
    for (const [tag] of read(name).matchAll(/<Modal\b[\s\S]*?>\s*\n/g)) {
      count += 1;
      assert.match(tag, /onRequestClose=/, name);
    }
  }
  assert.ok(count > 0);
});
