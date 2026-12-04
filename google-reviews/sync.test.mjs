import test from 'node:test';
import assert from 'node:assert/strict';
import { keep, toFieldData } from './sync.mjs';

const review = (rating, text = 'Bra jobbat') => ({
  name: 'places/abc/reviews/xyz', rating, publishTime: '2026-11-03T10:00:00Z',
  text: { text }, authorAttribution: { displayName: 'Anna A', photoUri: 'https://lh3.googleusercontent.com/a/p=s128-c0x00000000-cc-rp-mo' },
});

test('only 4+ stars with text are kept', () => {
  assert.deepEqual([3, 4, 5].map((n) => keep(review(n))), [false, true, true]);
  assert.equal(keep(review(5, '')), false);
});

test('maps to Webflow fields', () => {
  const f = toFieldData(review(5, 'x'.repeat(400)));
  assert.equal(f.comment.length, 300);
  assert.equal(f['review-date'], '2026-11-03T10:00:00Z');
  assert.match(f.avatar.url, /=s60-/);
  assert.equal(f.slug, toFieldData(review(4)).slug); // same review id -> same slug, so no duplicates
});
