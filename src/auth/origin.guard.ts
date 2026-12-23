import { ForbiddenException, Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class OriginGuard implements CanActivate {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const origin = request.get('origin');
    if (!origin && SAFE_METHODS.has(request.method)) return true;
    if (!origin) throw new ForbiddenException('Request origin is required');

    const allowedOrigins = this.config
      .getOrThrow<string>('DASHBOARD_ORIGINS')
      .split(',')
      .map((value) => value.trim().replace(/\/$/, ''));
    if (allowedOrigins.includes(origin.replace(/\/$/, ''))) return true;
    throw new ForbiddenException('Request origin is not allowed');
  }
}
