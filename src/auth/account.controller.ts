import { Controller, Delete, Get, Inject, Param, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service';
import { OidcService } from './oidc.service';
import { CurrentUser } from './current-user.decorator';
import type { AuthenticatedUser, AuthProvider } from './auth.types';
import { SessionAuthGuard } from './session-auth.guard';
import { CsrfGuard } from './csrf.guard';
import { OriginGuard } from './origin.guard';

@Controller('account')
@UseGuards(SessionAuthGuard)
export class AccountController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(OidcService) private readonly oidc: OidcService,
  ) {}

  @Get('profile')
  profile(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.getUserProfile(user.id);
  }

  @Get('identities')
  identities(@CurrentUser() user: AuthenticatedUser) {
    return this.auth.listIdentities(user.id);
  }

  @Get('identities/:provider/link')
  async link(@Param('provider') provider: AuthProvider, @CurrentUser() user: AuthenticatedUser) {
    if (provider !== 'google' && provider !== 'telegram') throw new Error('Unsupported provider');
    return { url: await this.oidc.beginAuthorization(provider, 'link', user.id) };
  }

  @Delete('identities/:identityId')
  @UseGuards(OriginGuard, CsrfGuard)
  async unlink(@Param('identityId') identityId: string, @CurrentUser() user: AuthenticatedUser) {
    await this.auth.unlinkIdentity(user.id, identityId);
    return { success: true };
  }
}
