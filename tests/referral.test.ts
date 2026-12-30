import test from 'node:test';
import assert from 'node:assert/strict';
import { rankFor } from '../src/lib/ranks.ts';

const short = (active: number) => {
  const { current, next, missing } = rankFor(active);
  return [current?.name ?? null, next?.name ?? null, missing];
};

test('Rang richtet sich nach aktiven Freunden', () => {
  assert.deepEqual(short(0), [null, 'Bronze', 1]);
  assert.deepEqual(short(1), ['Bronze', 'Silber', 4]);
  assert.deepEqual(short(5), ['Silber', 'Gold', 5]);
  assert.deepEqual(short(10), ['Gold', null, 0]);
});
