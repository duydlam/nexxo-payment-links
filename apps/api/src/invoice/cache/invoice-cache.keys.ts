// nexxo-fp: e35c6ff2
import { createHash } from 'node:crypto';

export function publicCacheKeys(token: string): string[] {
  const hash = createHash('sha256').update(token).digest('hex');
  return ['terminal', 'immutable', 'negative'].map((kind) => `cache:payment-link:${kind}:${hash}`);
}
