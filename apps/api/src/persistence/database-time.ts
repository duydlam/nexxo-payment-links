// nexxo-fp: c0e3de94
import type { EntityManager } from 'typeorm';
export async function databaseTime(tx: EntityManager): Promise<Date> {
  const [row] = await tx.query('SELECT clock_timestamp() AS now');
  return row.now as Date;
}
