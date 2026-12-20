// nexxo-fp: ed4c856d
import { ConfigService } from '@nestjs/config';

export function redisDatabase(config = new ConfigService()) {
  const value = config.get<string>('REDIS_DB');
  if (value === undefined) return config.get<string>('NODE_ENV') === 'production' ? 1 : 0;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new Error('Invalid configuration for REDIS_DB');
  return Number(value);
}

export function redisOptions(config: ConfigService) {
  return {
    host: config.get<string>('REDIS_HOST', '127.0.0.1'),
    port: Number(config.get<string>('REDIS_PORT', '6379')),
    username: config.get<string>('REDIS_USERNAME') || undefined,
    password: config.get<string>('REDIS_PASSWORD') || undefined,
    db: redisDatabase(config),
  };
}
