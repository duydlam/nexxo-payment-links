// nexxo-fp: 8c424a24
export const JWT_TTL_CONFIG_KEY = 'JWT_TTL_SECONDS';
export const DEFAULT_JWT_TTL_SECONDS = 60 * 60;
export const AUTH_MESSAGES = {
  emailAlreadyUsed: 'Email đã được sử dụng',
  invalidCredentials: 'Email hoặc mật khẩu không chính xác',
  sessionRevoked: 'Session revoked',
  bearerRequired: 'Bearer token is required',
  bearerInvalid: 'Bearer token is invalid',
  sessionStoreUnavailable: 'Session store unavailable',
} as const;

export const ARGON2ID_ALGORITHM = 2;
export const ARGON2_MEMORY_COST_KIB = 19_456;
export const ARGON2_TIME_COST = 2;
export const ARGON2_PARALLELISM = 1;

export const MAX_EMAIL_LENGTH = 254;
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;
export const MAX_DISPLAY_NAME_LENGTH = 100;
