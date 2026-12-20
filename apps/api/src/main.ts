// nexxo-fp: f77dd344
import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AppModule } from './app/app.module';
import { PaymentService } from './payment/payment.service';
import { PaymentAdmissionPool } from './payment/payment-admission-pool';
import { migrate } from './schema';
import { PaymentScan, startScheduler } from './scan';
import { settings } from './shared';
import { seed } from './merchant/seed';
import { InvoiceValidationFilter } from './validation.filter';

async function bootstrap(): Promise<void> {
  const mode = process.argv[2] ?? 'api';
  const http = mode === 'api' ? await NestFactory.create(AppModule) : undefined;
  const app = http ?? (await NestFactory.createApplicationContext(AppModule));
  const db = app.get(DataSource);
  settings();
  if (mode === 'seed' || mode === 'clean') {
    if (
      process.env.NODE_ENV !== 'development' ||
      process.env.DB_HOST !== 'postgres' ||
      process.env.DB_NAME !== 'nexxo_local' ||
      process.env.LOCAL_SEED !== 'enabled'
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
    const scan = new PaymentScan(db, app.get(PaymentService));
    const scheduler = await startScheduler(() => scan.run());
    const stop = async () => {
      await scheduler.close();
      await app.close();
    };
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
    return;
  }
  if (mode === 'migrate') {
    await app.close();
    return;
  }
  if (!http) throw new Error('Invalid process mode');
  await app.get(PaymentAdmissionPool).prepare();
  // Capture arrival before Nest parses the body or runs validation.
  http.use((request: { paymentReceivedAt?: Date }, _response: unknown, next: () => void) => {
    request.paymentReceivedAt = new Date();
    next();
  });
  http.setGlobalPrefix('api');
  http.enableCors({ origin: process.env.FRONTEND_ORIGIN ?? 'http://localhost:4200' });
  http.useGlobalFilters(new InvoiceValidationFilter(db));
  http.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
  );
  app.enableShutdownHooks();
  await http.listen(Number(process.env.PORT ?? 3000), '0.0.0.0');
}

void bootstrap().catch(() => {
  console.error('API or worker startup failed. Verify database, queue and mode configuration.');
  process.exit(1);
});
