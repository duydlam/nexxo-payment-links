// nexxo-fp: ce77419d
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MerchantModule } from '../merchant/merchant.module';
import { HealthModule } from '../health/health.module';
import { AppController } from './app.controller';
import { RedisModule } from '../redis/redis.module';

@Module({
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
