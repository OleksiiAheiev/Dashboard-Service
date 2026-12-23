import { ForbiddenException, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import type { AuthenticatedRequest } from './authenticated-request';
import type { AuthService } from './auth.service';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (SAFE_METHODS.has(request.method)) return true;

    const sessionName = this.config.getOrThrow<string>('SESSION_COOKIE_NAME');
    const sessionToken = request.cookies?.[sessionName];
    const csrfCookie = request.cookies?.dashboard_csrf;
    const csrfHeader = request.get('X-CSRF-Token');
    if (!sessionToken || !csrfCookie || !csrfHeader) {
      throw new ForbiddenException('CSRF validation failed');
    }

    const cookieBytes = Buffer.from(csrfCookie);
    const headerBytes = Buffer.from(csrfHeader);
    if (
      cookieBytes.length !== headerBytes.length ||
      !timingSafeEqual(cookieBytes, headerBytes) ||
      !(await this.authService.verifyCsrf(sessionToken, csrfHeader))
    ) {
      throw new ForbiddenException('CSRF validation failed');
    }
    return true;
  }
}
