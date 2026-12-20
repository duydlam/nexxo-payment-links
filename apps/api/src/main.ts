// nexxo-fp: f77dd344
import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AppModule } from './app/app.module';

import { PaymentAdmissionPool } from './payment/payment-admission-pool';
import { paymentAdmissionMiddleware } from './payment/payment-admission.middleware';
import { migrate } from './schema';
import { PaymentScheduler } from './outbox/scheduler';
import { settings } from './shared';
import { seed } from './merchant/seed';

async function bootstrap(): Promise<void> {
  const mode = process.argv[2] ?? 'api';
  const http = mode === 'api' ? await NestFactory.create(AppModule) : undefined;
  const app = http ?? (await NestFactory.createApplicationContext(AppModule));
  const db = app.get(DataSource);
  const config = app.get(ConfigService);
  settings();
  if (mode === 'seed' || mode === 'clean') {
    if (
      config.get<string>('NODE_ENV') !== 'development' ||
      config.get<string>('DB_HOST') !== 'postgres' ||
      config.get<string>('DB_NAME') !== 'nexxo_local' ||
      config.get<string>('LOCAL_SEED') !== 'enabled'
    )
      throw new Error('Seed requires local Compose');
    try {
      await seed(db, mode === 'clean');
    } finally {
      await app.close();
    }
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
  const admission = app.get(PaymentAdmissionPool);
  await admission.prepare();
  http.setGlobalPrefix('api');
  http.enableCors({
    origin: config.get<string>('FRONTEND_ORIGIN') ?? 'http://localhost:4200',
    exposedHeaders: ['X-Server-Time'],
  });
  http.use(paymentAdmissionMiddleware(admission, db));

  http.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
  );
  app.enableShutdownHooks();
  await http.listen(Number(config.get<string>('PORT') ?? 3000), '0.0.0.0');
}

void bootstrap().catch(() => {
  console.error('API or worker startup failed. Verify database, queue and mode configuration.');
  process.exit(1);
});
