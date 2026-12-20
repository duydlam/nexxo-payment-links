// nexxo-fp: 81edab93
import { expect, it, vi } from 'vitest';
import { runInBatches } from '../../src/persistence/batch.util';

it('bounds database work and finishes the last partial batch', async () => {
  let active = 0;
  let peak = 0;
  const completed: number[] = [];
  await runInBatches([1, 2, 3, 4, 5], 2, async (id) => {
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    completed.push(id);
    active--;
  });
  expect(peak).toBe(2);
  expect(completed).toEqual([1, 2, 3, 4, 5]);
});
it('does not start the next batch after failure', async () => {
  const run = vi
    .fn()
    .mockRejectedValueOnce(new Error('DB unavailable'))
    .mockResolvedValue(undefined);
  await expect(runInBatches([1, 2, 3], 2, run)).rejects.toThrow('DB unavailable');
  expect(run).toHaveBeenCalledTimes(2);
});
it('rejects invalid batch sizes and skips empty batches', async () => {
  const run = vi.fn();
  await expect(runInBatches([1], 0, run)).rejects.toThrow(RangeError);
  await runInBatches([], 2, run);
  expect(run).not.toHaveBeenCalled();
});
