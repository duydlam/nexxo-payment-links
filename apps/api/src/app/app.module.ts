// nexxo-fp: ce77419d
import {
  Module,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import type { ServerResponse } from 'node:http';
import { tap } from 'rxjs';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MerchantModule } from '../merchant/merchant.module';
import { HealthModule } from '../health/health.module';
import { AppController } from './app.controller';
import { RedisModule } from '../redis/redis.module';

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
  providers: [{ provide: APP_INTERCEPTOR, useValue: responseClock }],
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['apps/api/.env', '.env'] }),
    RedisModule,
    HealthModule,
    MerchantModule,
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
