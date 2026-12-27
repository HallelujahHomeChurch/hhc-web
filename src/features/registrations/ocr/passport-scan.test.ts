import {expect, it, vi} from 'vitest';
import {scanPassport as scan} from '@hallelujahhomechurch/passport-scanner';
import {scanPassport} from './passport-scan';

vi.mock('@hallelujahhomechurch/passport-scanner', () => ({scanPassport: vi.fn()}));

it('passes partial suggestions through with the same-origin Web worker and model', async () => {
  const file = new File([], 'test.jpg');
  const signal = new AbortController().signal;
  const details = {number: 'TEST1', expiry: '2033-03-04'};
  vi.mocked(scan).mockResolvedValue(details);
  const onUnreadable = vi.fn();
  expect(await scanPassport(file, signal, onUnreadable)).toEqual(details);
  const base = '/assets/passport-ocr-7-2.0.6';
  expect(scan).toHaveBeenCalledWith(file, signal, {
    workerPath: base + '/worker.min.js', corePath: base + '/core.wasm.js', langPath: base,
  }, onUnreadable);
});
