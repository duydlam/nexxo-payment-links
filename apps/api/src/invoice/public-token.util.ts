// nexxo-fp: 6a809bd4
import { NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';

const PUBLIC_TOKEN_BYTES = 32;
export function createPublicToken(): string {
  return randomBytes(PUBLIC_TOKEN_BYTES).toString('hex');
}

export function isPublicToken(token: string): boolean {
  return token.length === PUBLIC_TOKEN_BYTES * 2 && /^[a-f0-9]+$/.test(token);
}

export function publicLinkNotFound(): NotFoundException {
  return new NotFoundException('Payment link không tồn tại hoặc không hợp lệ');
}
