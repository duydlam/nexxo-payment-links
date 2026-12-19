// nexxo-fp: b0fbeaa0
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { describe } from 'vitest';
import { migrate } from './schema';

export const integration: ReturnType<typeof describe.skipIf> = describe.skipIf(
  process.env.INTEGRATION !== '1',
);

const connection = {
  type: 'postgres' as const,
  host: '127.0.0.1',
  port: 15489,
  username: 'nexxo_test',
  password: 'test_only',
  database: 'nexxo_test',
};

// The test cluster uses a fixed loopback port and disposable credentials.
// Never inherit application or deployment connection strings.
export async function testDb(): Promise<DataSource> {
  if (process.env.INTEGRATION !== '1') throw new Error('Integration test profile required');
  const database = 'test_' + randomUUID().replaceAll('-', '');
  const admin = await new DataSource(connection).initialize();
  try {
    await admin.query('CREATE DATABASE ' + database);
  } finally {
    await admin.destroy();
  }
  class TestDataSource extends DataSource {
    override async destroy() {
      await super.destroy();
      const maintenance = await new DataSource(connection).initialize();
      try {
        await maintenance.query('DROP DATABASE ' + database);
      } finally {
        await maintenance.destroy();
      }
    }
  }
  const db = await new TestDataSource({ ...connection, database }).initialize();
  try {
    await migrate(db);
    return db;
  } catch (error) {
    await db.destroy();
    throw error;
  }
}
