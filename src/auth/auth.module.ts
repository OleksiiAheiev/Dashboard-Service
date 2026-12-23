import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AccountController } from './account.controller';
import { AuthService } from './auth.service';
import { OidcService } from './oidc.service';
import { SessionAuthGuard } from './session-auth.guard';
import { CsrfGuard } from './csrf.guard';
import { OriginGuard } from './origin.guard';

@Module({
  controllers: [AuthController, AccountController],
  providers: [AuthService, OidcService, SessionAuthGuard, CsrfGuard, OriginGuard],
  exports: [AuthService, SessionAuthGuard],
})
export class AuthModule {}
