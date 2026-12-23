import { Inject, Injectable, UnauthorizedException, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthenticatedRequest } from './authenticated-request';
import { AuthService } from './auth.service';

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const cookieName = this.config.getOrThrow<string>('SESSION_COOKIE_NAME');
    const sessionToken = request.cookies?.[cookieName];
    if (!sessionToken) throw new UnauthorizedException('Authentication required');

    const user = await this.authService.resolveSession(sessionToken);
    if (!user) throw new UnauthorizedException('Authentication required');
    request.authUser = user;
    return true;
  }
}
