// nexxo-fp: ce77419d
import {
  Module,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { AuditEntity } from '../audit/audit.entity';
import { RequestKeyEntity } from '../persistence/request-key.entity';
import { OutboxModule } from '../outbox/outbox.module';
import { InvoiceValidationFilter } from '../validation.filter';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import type { ServerResponse } from 'node:http';
import { tap } from 'rxjs';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InvoiceModule } from '../invoice/invoice.module';
import { ReconciliationModule } from '../reconciliation/reconciliation.module';
import { HealthModule } from '../health/health.module';
import { AppController } from './app.controller';
import { RedisModule } from '../redis/redis.module';
import { paymentSettings } from '../config/payment-settings';
import { validateConfiguration } from '../config/validate-configuration';

// Sample time after the handler finishes, including any wait for a row lock.
// A cached response would provide a stale clock and invoice status together.
const responseClock: NestInterceptor = {
  intercept(context: ExecutionContext, next: CallHandler) {
    const response = context.switchToHttp().getResponse<ServerResponse>();
    return next.handle().pipe(
      tap(() => {
        response.setHeader('Cache-Control', 'no-store');
        response.setHeader('X-Server-Time', String(Date.now()));
      }),
    );
  },
};

@Module({
  providers: [
    { provide: APP_FILTER, useClass: InvoiceValidationFilter },
    { provide: APP_INTERCEPTOR, useValue: responseClock },
  ],
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [paymentSettings],
      envFilePath: ['apps/api/.env', '.env'],
      validate: validateConfiguration,
    }),
    RedisModule,
    HealthModule,
    InvoiceModule,
    ReconciliationModule,
    OutboxModule,
    TypeOrmModule.forFeature([RequestKeyEntity, AuditEntity]),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres' as const,
        host: config.get<string>('DB_HOST', 'localhost'),
        port: Number(config.get<string>('DB_PORT', '5432')),
        username: config.get<string>('DB_USER', 'nexxo_local'),
        password: config.get<string>('DB_PASSWORD', 'nexxo_local_password'),
        database: config.get<string>('DB_NAME', 'nexxo_local'),
        autoLoadEntities: true,
        synchronize: false,
        migrationsRun: false,
        retryAttempts: 10,
        retryDelay: 2000,
      }),
    }),
  ],
  controllers: [AppController],
})
export class AppModule {}
