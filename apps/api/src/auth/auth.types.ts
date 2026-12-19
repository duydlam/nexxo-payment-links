// nexxo-fp: 3c391459
export interface RequestIdentity {
  sub: string;
  sid: string;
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
