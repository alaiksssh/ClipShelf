import test from 'node:test';
import assert from 'node:assert/strict';
import { momentSpans, partName } from '../src/shared/queue.mjs';

const moments = [
  { kind: 'mark', time: 20 },
  { kind: 'kill', time: 3 },
  { kind: 'kill', time: 8 },
  { kind: 'death', time: 50 },
  { kind: 'mark', time: 58 },
  { kind: 'mark', time: Number.NaN },
];

test('moments close together give one extract, kept inside the file', () => {
  const kills = momentSpans(moments, { kinds: ['kill'], before: 5, after: 5, duration: 60 });
  assert.deepEqual(kills, [{ start: 0, end: 13, time: 3 }]);
  const marks = momentSpans(moments, { kinds: ['mark'], before: 5, after: 5, duration: 60 });
  assert.deepEqual(marks, [{ start: 15, end: 25, time: 20 }, { start: 53, end: 60, time: 58 }]);
  const all = momentSpans(moments, { kinds: ['mark', 'kill', 'death'], before: 10, after: 10, duration: 60 });
  assert.deepEqual(all.map((s) => [s.start, s.end]), [[0, 30], [40, 60]]);
  assert.deepEqual(momentSpans(null, { kinds: ['mark'], before: 5, after: 5, duration: 60 }), []);
});

test('an extract is named by the time of its first moment', () => {
  assert.equal(partName(42.7), '0m42s');
  assert.equal(partName(125), '2m05s');
  assert.equal(partName(-1), '0m00s');
});
