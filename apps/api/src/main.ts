// nexxo-fp: f77dd344
import 'reflect-metadata';
import {
  type INestApplication,
  type INestApplicationContext,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { CacheService } from './cache/cache.service';
import { AppModule } from './app/app.module';

import { PaymentAdmissionPool } from './payment/admission/payment-admission-pool';
import { paymentAdmissionMiddleware } from './payment/admission/payment-admission.middleware';
import { NEXT_CURSOR_HEADER } from './persistence/merchant-page';
import { migrate } from './schema';
import { PaymentScheduler } from './outbox/payment-scheduler.service';

import { seed } from './scripts/seed-local';

async function bootstrap(): Promise<void> {
  const mode = process.argv[2] ?? 'api';
  const http = mode === 'api' ? await NestFactory.create(AppModule) : undefined;
  const app = http ?? (await NestFactory.createApplicationContext(AppModule));
  const db = app.get(DataSource);
  const config = app.get(ConfigService);

  if (mode === 'seed' || mode === 'clean') {
    await runLocalSeed(app, mode === 'clean');
    return;
  }
  await migrate(db);
  if (mode === 'worker') {
    await app.get(PaymentScheduler).start();
    app.enableShutdownHooks();
    return;
  }
  if (mode === 'migrate') {
    await app.close();
    return;
  }
  if (!http) throw new Error('Invalid process mode');
  await startApi(http, config, db);
}

async function runLocalSeed(app: INestApplicationContext, clean: boolean): Promise<void> {
  const config = app.get(ConfigService);
  const db = app.get(DataSource);
  if (
    config.get<string>('NODE_ENV') !== 'development' ||
    config.get<string>('DB_HOST') !== 'postgres' ||
    config.get<string>('DB_NAME') !== 'nexxo_local' ||
    config.get<string>('LOCAL_SEED') !== 'enabled'
  )
    throw new Error('Seed requires local Compose');
  try {
    await seed(db, clean, app.get(CacheService));
  } finally {
    await app.close();
  }
}
async function startApi(
  http: INestApplication,
  config: ConfigService,
  db: DataSource,
): Promise<void> {
  const admission = http.get(PaymentAdmissionPool);
  await admission.prepare();
  http.setGlobalPrefix('api');
  http.enableCors({
    origin: config.get<string>('FRONTEND_ORIGIN') ?? 'http://localhost:4200',
    exposedHeaders: ['X-Server-Time', NEXT_CURSOR_HEADER],
  });
  http.use(paymentAdmissionMiddleware(admission, db));

  http.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
  );
  http.enableShutdownHooks();
  await http.listen(Number(config.get<string>('PORT') ?? 3000), '0.0.0.0');
}

void bootstrap().catch(() => {
  console.error('API or worker startup failed. Verify database, queue and mode configuration.');
  process.exit(1);
});
