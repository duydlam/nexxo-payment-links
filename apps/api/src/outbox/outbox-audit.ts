// nexxo-fp: 6fc65f84
import type { EntityManager } from 'typeorm';
import { AUDIT_EVENT } from '../audit/audit.constants';
import { audit } from '../audit/audit.repository';
import { OUTBOX_STATUS } from './outbox.constants';
import type { ClaimRow, Claim, Recovery } from './outbox.repository';

export const recordClaims = async (tx: EntityManager, rows: ClaimRow[]) => {
  // Serialize audit inserts on this transaction connection.
  for (const row of rows) {
    if (row.status !== OUTBOX_STATUS.FAILED && !row.retries) continue;
    await audit(
      tx,
      row.status === OUTBOX_STATUS.FAILED
        ? AUDIT_EVENT.OUTBOX_FAILED
        : AUDIT_EVENT.OUTBOX_PROCESSING,
      {
        attemptId: row.attempt_id,
        details: { actor: 'system', kind: row.kind, retries: row.retries },
      },
    );
  }
};
export const recordFailure = async (
  tx: EntityManager,
  job: Claim,
  reason: string,
  exhausted: boolean,
) => {
  await audit(tx, exhausted ? AUDIT_EVENT.OUTBOX_FAILED : AUDIT_EVENT.OUTBOX_RETRY_SCHEDULED, {
    attemptId: job.attempt_id,
    reason,
    details: { actor: 'system', kind: job.kind, retries: job.retries },
  });
};
export const recordRecoveryFailure = async (tx: EntityManager, job: Recovery, reason: string) => {
  await audit(tx, AUDIT_EVENT.OUTBOX_RECOVERY_FAILED, {
    attemptId: job.attempt_id,
    reason,
    details: { actor: 'system', outboxId: job.id },
  });
};
