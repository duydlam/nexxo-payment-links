// nexxo-fp: c99fbf07
import { IsOptional, IsUUID } from 'class-validator';
import type { ServerResponse } from 'node:http';

export const MERCHANT_PAGE_SIZE = 50;
export const NEXT_CURSOR_HEADER = 'X-Next-Cursor';
export class MerchantPage {
  @IsOptional()
  @IsUUID()
  after?: string;
}

export type Page<T> = { items: T[]; nextCursor?: string };

export const sendPage = <T>(response: ServerResponse, page: Page<T>) => {
  if (page.nextCursor) response.setHeader(NEXT_CURSOR_HEADER, page.nextCursor);
  return page.items;
};
