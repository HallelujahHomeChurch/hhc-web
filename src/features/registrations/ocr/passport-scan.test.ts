import {expect, it, vi} from 'vitest';
import {createWorker, type Worker} from 'tesseract.js';
import {scanPassport} from './passport-scan';

vi.mock('tesseract.js', () => ({createWorker: vi.fn(), OEM: {}, PSM: {}}));

it('terminates a worker that finishes loading after cancellation', async () => {
  const controller = new AbortController();
  const terminate = vi.fn(async () => {});
  vi.mocked(createWorker).mockImplementationOnce(async () => {
    controller.abort();
    return {terminate} as unknown as Worker;
  });
  await expect(scanPassport(new File([], 'test.jpg'), controller.signal)).rejects.toMatchObject({name: 'AbortError'});
  expect(terminate).toHaveBeenCalledOnce();
});
