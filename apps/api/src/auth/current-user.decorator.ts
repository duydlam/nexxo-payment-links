// nexxo-fp: e0ed8908
import { createParamDecorator, ExecutionContext } from '@nestjs/common';

import { RequestIdentity } from './auth.types';

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): RequestIdentity | undefined => {
    const request = context.switchToHttp().getRequest<{ user?: RequestIdentity }>();
    return request.user;
  },
);
