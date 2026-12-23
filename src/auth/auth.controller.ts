import { Controller, Get, HttpCode, HttpException, Inject, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuthService } from './auth.service';
import { OidcService } from './oidc.service';
import { OriginGuard } from './origin.guard';
import { SessionAuthGuard } from './session-auth.guard';
import { CsrfGuard } from './csrf.guard';
import { CurrentUser } from './current-user.decorator';
import type { AuthenticatedUser, AuthProvider } from './auth.types';

const intentSchema = z.enum(['login', 'register', 'link']).default('login');

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(OidcService) private readonly oidc: OidcService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  @Get('providers')
  providers() {
    return this.oidc.getProviderAvailability();
  }

  @Get('google')
  async begin(
    @Query('intent') rawIntent: string | undefined,
    @Req() request: Request,
    @Res() response: Response,
    @CurrentUser() user?: AuthenticatedUser,
  ) {
    const provider: AuthProvider = 'google';
    const intent = intentSchema.parse(rawIntent);
    const url = await this.oidc.beginAuthorization(provider, intent, user?.id);
    return response.redirect(url);
  }

  @Get('google/callback')
  async callback(
    @Req() request: Request,
    @Res() response: Response,
  ) {
    const provider: AuthProvider = 'google';
    const state = z.string().min(1).parse(request.query.state);
    const callbackUrl = new URL(this.oidc.getCallbackUrl());
    callbackUrl.search = new URLSearchParams(
      Object.entries(request.query).flatMap(([key, value]) =>
        typeof value === 'string' ? [[key, value]] : [],
      ),
    ).toString();
    const result = await this.oidc.completeAuthorization(provider, callbackUrl, state);

    if (result.intent === 'link') {
      if (!result.userId) throw new Error('Missing account for identity link');
      await this.auth.linkProviderIdentity(result.userId, result.identity);
      return response.redirect(`${this.config.getOrThrow('DASHBOARD_URL')}/account?provider_linked=${provider}`);
    }

    let user;
    try {
      user = await this.auth.resolveProviderIdentity(result.identity, result.intent);
    } catch (error) {
      const body = error instanceof HttpException ? error.getResponse() : null;
      const code = typeof body === 'object' && body !== null && 'code' in body ? body.code : null;
      if (code === 'ACCOUNT_NOT_FOUND') {
        const registerUrl = new URL('/uk/auth/register', this.config.getOrThrow<string>('DASHBOARD_URL'));
        registerUrl.searchParams.set('theme', 'light');
        registerUrl.searchParams.set('error', 'account_not_found');
        return response.redirect(registerUrl.href);
      }
      throw error;
    }
    const session = await this.auth.createSession(user.id);
    const secure = this.config.get<boolean>('COOKIE_SECURE', false);
    response.cookie(this.config.getOrThrow<string>('SESSION_COOKIE_NAME'), session.sessionToken, {
      httpOnly: true, secure, sameSite: 'lax', path: '/', expires: session.expiresAt,
    });
    response.cookie('dashboard_csrf', session.csrfToken, {
      httpOnly: false, secure, sameSite: 'lax', path: '/', expires: session.expiresAt,
    });
    const dashboardUrl = new URL('/dashboard', this.config.getOrThrow<string>('DASHBOARD_URL'));
    return response.redirect(dashboardUrl.href);
  }

  @Get('session/current')
  @UseGuards(SessionAuthGuard)
  current(@CurrentUser() user: AuthenticatedUser) {
    return { user };
  }

  @Post('logout')
  @HttpCode(204)
  @UseGuards(OriginGuard, SessionAuthGuard, CsrfGuard)
  async logout(@Req() request: Request, @Res() response: Response) {
    const cookieName = this.config.getOrThrow<string>('SESSION_COOKIE_NAME');
    const token = request.cookies?.[cookieName];
    if (token) await this.auth.revokeSession(token);
    const secure = this.config.get<boolean>('COOKIE_SECURE', false);
    response.clearCookie(cookieName, { httpOnly: true, secure, sameSite: 'lax', path: '/' });
    response.clearCookie('dashboard_csrf', { secure, sameSite: 'lax', path: '/' });
    return response.status(204).send();
  }
}
