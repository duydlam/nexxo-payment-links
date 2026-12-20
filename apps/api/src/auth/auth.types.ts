// nexxo-fp: 3c391459
export interface RequestIdentity {
  sub: string;
  sid: string;
}

export function isRequestIdentity(value: unknown): value is RequestIdentity {
  if (!value || typeof value !== 'object') return false;
  const identity = value as Record<string, unknown>;
  return (
    typeof identity.sub === 'string' &&
    identity.sub.length > 0 &&
    typeof identity.sid === 'string' &&
    identity.sid.length > 0
  );
}

export interface MerchantIdentity {
  id: string;
  displayName: string;
  email: string;
}

export interface AuthResult {
  accessToken: string;
  sessionId: string;
  merchant: MerchantIdentity;
}
