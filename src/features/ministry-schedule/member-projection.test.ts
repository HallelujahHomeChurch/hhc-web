import {test} from 'vitest';
import {equal, ok} from 'node:assert/strict';
import {memberSchedule} from './member-projection';
import {initialPlan} from './planning';
import {schedule} from './mock';

test('future expired membership is redacted for members but the published source stays intact',()=>{
  const plan=initialPlan('2026-12-24');
  const item=schedule('2026-12-27',0,'10:00','12:00', [['音控','李柏翰'],['招待','陳以恩']]);
  const projected=memberSchedule(item,plan,'2026-12-24T12:00');
  equal(projected.positions[0].servants[0].status,'to_be_rearranged');
  equal(projected.positions[1].servants[0].status,'assigned');
  ok(!JSON.stringify(projected).includes('李柏翰'));
  equal(item.positions[0].servants[0].status,'assigned');
});

test('completed meetings retain historical names and unresolved future identity is redacted',()=>{
  const plan=initialPlan('2026-12-24');
  const ended=schedule('2026-12-20',0,'10:00','12:00', [['音控','李柏翰']]);
  equal(memberSchedule(ended,plan,'2026-12-24T12:00').positions[0].servants[0].status,'assigned');
  const unknown=schedule('2026-12-27',0,'10:00','12:00', [['音控','未核對會員']]);
  const projected=memberSchedule(unknown,plan,'2026-12-24T12:00');
  equal(projected.positions[0].servants[0].status,'to_be_rearranged');
  ok(!JSON.stringify(projected).includes('未核對會員'));
});
