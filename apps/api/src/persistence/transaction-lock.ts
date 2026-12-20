// nexxo-fp: 6cacbdbd
import type { EntityManager } from 'typeorm';
export const lock = async (tx: EntityManager, name: string, shared = false) => {
  const fn = shared ? 'pg_advisory_xact_lock_shared' : 'pg_advisory_xact_lock';
  await tx.query(`SELECT ${fn}(hashtextextended($1,0))`, [name]);
};
