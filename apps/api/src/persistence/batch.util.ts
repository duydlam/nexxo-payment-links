// nexxo-fp: 96725b89
// Bound independently committed work without queueing the entire result set in the DB pool.
export async function runInBatches<T>(
  rows: readonly T[],
  limit: number,
  processRow: (row: T) => Promise<void>,
): Promise<void> {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('Invalid batch size');
  for (let start = 0; start < rows.length; start += limit) {
    await Promise.all(rows.slice(start, start + limit).map((row) => processRow(row)));
  }
}
