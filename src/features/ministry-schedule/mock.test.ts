import {test} from 'vitest';
import {deepStrictEqual, equal, ok} from 'node:assert/strict';
import {checklist, covers, nextService, published, taipeiTime} from './mock';

const today = '2026-12-24';

test('the full list includes both Sunday meetings and a confirmed empty roster', () => {
  const list = published('2026-12', 'list', false, today);
  deepStrictEqual(list.filter(item => covers(item, '2026-12-06')).map(item => item.occurrence.meetingName),
    ['主日聚會', '青年聚會']);
  ok(list.some(item => item.positions.length === 0));
  const leader = list[0].positions[0];
  equal(checklist(leader), undefined);
});

test('both views include historical assignments and all my roles, without the afternoon meeting', () => {
  for (const view of ['list', 'calendar'] as const) {
    const mine = published('2026-12', view, true, today).filter(item => covers(item, '2026-12-06'));
    equal(mine.length, 1);
    deepStrictEqual(mine[0].positions.map(p => p.name), ['招待', '音控']);
    ok(mine[0].positions.every(p => checklist(p)?.length));
  }
});

test('a cross-year meeting has one ID, appears on both calendar days and only in the December list', () => {
  const dec = published('2026-12', 'list', true, today).at(-1)!;
  const jan = published('2027-01', 'calendar', true, today)[0];
  equal(dec.occurrence.occurrenceId, jan.occurrence.occurrenceId);
  ok(covers(dec, '2026-12-31') && covers(jan, '2027-01-01'));
  ok(!published('2027-01', 'list', true, today).some(item => covers(item, '2027-01-01')));
  equal(nextService('2027-01-01T00:30')?.occurrence.occurrenceId, jan.occurrence.occurrenceId);
  const midnight = {...dec, occurrence: {...dec.occurrence, endsAt: '2027-01-01T00:00:00+08:00'}};
  equal(covers(midnight, '2027-01-01'), false);
  equal(taipeiTime(new Date('2026-12-31T16:30Z')), '2027-01-01T00:30');
});
