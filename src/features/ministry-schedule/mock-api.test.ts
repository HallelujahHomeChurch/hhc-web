import {test} from 'vitest';
import {deepEqual, equal, throws} from 'node:assert/strict';
import {mockApi, MockConflictError} from './mock-api';
import {initialPlan} from './planning';

test('mock data survives a reload and keeps checklists separate by occurrence', () => {
  const data = new Map<string, string>();
  const original = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value)
  }});
  try {
    const plan = initialPlan('2026-12-24');
    const saved = mockApi.savePlan(plan);
    equal(saved.mockRevision, 1);
    deepEqual(mockApi.loadPlan('2026-12-25'), saved);
    mockApi.saveChecklist('first', ['sound:0']);
    mockApi.saveChecklist('second', ['welcome:0']);
    deepEqual(mockApi.loadChecklist('first'), ['sound:0']);
    deepEqual(mockApi.loadChecklist('second'), ['welcome:0']);
    mockApi.saveEditors(['林信宏']);
    deepEqual(mockApi.loadEditors(), ['林信宏']);
    equal(mockApi.loadPlan('2026-12-25').blocks.length, plan.blocks.length);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: original});
  }
});

test('a stale tab cannot overwrite an already saved plan', () => {
  const data = new Map<string, string>();
  const original = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value)
  }});
  try {
    const tabA = mockApi.loadPlan('2026-12-24');
    const tabB = mockApi.loadPlan('2026-12-24');
    const saved = mockApi.savePlan({...tabA, blocks: []});
    equal(saved.mockRevision, 1);
    throws(() => mockApi.savePlan(tabB), (error: unknown) =>
      error instanceof MockConflictError && error.currentRevision === 1);
    deepEqual(mockApi.loadPlan('2026-12-24'), saved);
    const retry = mockApi.savePlan(mockApi.loadPlan('2026-12-24'));
    equal(retry.mockRevision, 2);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: original});
  }
});

test('legacy plans without a version or seed boundary migrate on the next save', () => {
  const legacy = initialPlan('2026-12-24');
  delete legacy.seedThrough;
  const data = new Map<string, string>([['hhc:mock:planning:v1', JSON.stringify(legacy)]]);
  const original = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value)
  }});
  try {
    const loaded = mockApi.loadPlan('2026-12-24');
    equal(loaded.mockRevision, undefined);
    equal(typeof loaded.seedThrough, 'string');
    const saved = mockApi.savePlan(loaded);
    equal(saved.mockRevision, 1);
    deepEqual(mockApi.loadPlan('2026-12-25'), saved);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: original});
  }
});
