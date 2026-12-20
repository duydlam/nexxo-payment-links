// nexxo-fp: bb882ba3
import { ServiceUnavailableException } from '@nestjs/common';
import type { EntityManager, QueryRunner } from 'typeorm';

import type { AdmittedInvoice } from './payment-admission.repository';
import { ADMISSION_UNAVAILABLE_MESSAGE } from '../payment.constants';

export class PaymentAdmission {
  private state: 'open' | 'running' | 'closed' = 'open';

  constructor(
    private readonly runner: QueryRunner,
    readonly invoice: AdmittedInvoice,
    private readonly releaseSlot: () => void,
  ) {}

  get isOpen() {
    return this.state === 'open';
  }

  async run<T>(work: (tx: EntityManager) => Promise<T>): Promise<T> {
    if (!this.isOpen) throw new ServiceUnavailableException(ADMISSION_UNAVAILABLE_MESSAGE);
    this.state = 'running';
    try {
      const result = await work(this.runner.manager);
      await this.runner.commitTransaction();
      return result;
    } catch (error) {
      if (this.runner.isTransactionActive) await this.runner.rollbackTransaction();
      throw error;
    } finally {
      await this.release();
    }
  }

  async close(): Promise<void> {
    if (!this.isOpen) return;
    this.state = 'closed';
    try {
      if (this.runner.isTransactionActive) await this.runner.rollbackTransaction();
    } finally {
      await this.release();
    }
  }

  private async release() {
    this.state = 'closed';
    try {
      await this.runner.release();
    } finally {
      this.releaseSlot();
    }
  }
}
