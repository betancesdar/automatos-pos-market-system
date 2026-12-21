import { createParamDecorator, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Request } from 'express';
import type { TokenPayload } from './jwt.util';

export const UserId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    const request = ctx.switchToHttp().getRequest<Request & { user?: TokenPayload }>();
    const user = request.user;
    if (!user?.sub) throw new ForbiddenException('Authentication required');
    return user.sub;
  },
);
