// nexxo-fp: ed4c856d
import { ConfigService } from '@nestjs/config';

import {
  DEFAULT_REDIS_DATABASE,
  DEFAULT_REDIS_HOST,
  DEFAULT_REDIS_PORT,
  PRODUCTION_REDIS_DATABASE,
} from './redis.constants';

export function redisDatabase(config = new ConfigService()) {
  const value = config.get<string>('REDIS_DB');
  if (value === undefined)
    return config.get<string>('NODE_ENV') === 'production'
      ? PRODUCTION_REDIS_DATABASE
      : DEFAULT_REDIS_DATABASE;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new Error('Invalid configuration for REDIS_DB');
  return Number(value);
}

export function redisOptions(config: ConfigService) {
  return {
    host: config.get<string>('REDIS_HOST', DEFAULT_REDIS_HOST),
    port: Number(config.get<string>('REDIS_PORT', String(DEFAULT_REDIS_PORT))),
    username: config.get<string>('REDIS_USERNAME') || undefined,
    password: config.get<string>('REDIS_PASSWORD') || undefined,
    db: redisDatabase(config),
  };
}
