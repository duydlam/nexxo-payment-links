// nexxo-fp: 6a5d6d12
import { NotFoundException } from '@nestjs/common';

export function isPublicToken(token: string): boolean {
  return /^[a-f0-9]{64}$/.test(token);
}

export function publicLinkNotFound(): NotFoundException {
  return new NotFoundException('Payment link không tồn tại hoặc không hợp lệ');
}
