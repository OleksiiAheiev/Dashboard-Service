import { Inject, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as oidc from 'openid-client';
import { AuthService } from './auth.service';
import type { AuthIntent, AuthProvider, ProviderIdentity } from './auth.types';

const PROVIDER_ISSUERS: Record<AuthProvider, string> = {
  google: 'https://accounts.google.com',
  telegram: 'https://oauth.telegram.org',
};

@Injectable()
export class OidcService {
  private readonly configurations = new Map<AuthProvider, Promise<oidc.Configuration>>();

  constructor(
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(AuthService) private readonly authService: AuthService,
  ) {}

  async getProviderAvailability(): Promise<Record<AuthProvider, boolean>> {
    return {
      google: Boolean(
        this.config.get<string>('GOOGLE_CLIENT_ID') &&
          this.config.get<string>('GOOGLE_CLIENT_SECRET'),
      ),
      telegram: Boolean(
        this.config.get<string>('TELEGRAM_CLIENT_ID') &&
          this.config.get<string>('TELEGRAM_CLIENT_SECRET'),
      ),
    };
  }

  async beginAuthorization(
    provider: AuthProvider,
    intent: AuthIntent,
    userId?: string,
  ): Promise<string> {
    if (intent === 'link' && !userId) {
      throw new UnauthorizedException('Sign in before connecting another provider');
    }
    const configuration = await this.getConfiguration(provider);
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const codeVerifier = oidc.randomPKCECodeVerifier();
    const codeChallenge = await oidc.calculatePKCECodeChallenge(codeVerifier);
    const redirectUri = this.getCallbackUrl(provider);

    const authorizationUrl = oidc.buildAuthorizationUrl(configuration, {
      redirect_uri: redirectUri,
      scope: provider === 'google' ? 'openid email profile' : 'openid profile',
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
      nonce,
    });

    await this.authService.createOAuthTransaction({
      provider,
      intent,
      userId,
      state,
      nonce,
      codeVerifier,
    });
    return authorizationUrl.href;
  }

  async completeAuthorization(
    provider: AuthProvider,
    currentUrl: URL,
    state: string,
  ): Promise<{ intent: AuthIntent; userId: string | null; identity: ProviderIdentity }> {
    const transaction = await this.authService.consumeOAuthTransaction(provider, state);
    if (!transaction) throw new UnauthorizedException('The sign-in request expired or was already used');

    try {
      const configuration = await this.getConfiguration(provider);
      const tokens = await oidc.authorizationCodeGrant(configuration, currentUrl, {
        pkceCodeVerifier: transaction.codeVerifier,
        expectedState: state,
        expectedNonce: transaction.nonce,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      if (!claims?.sub) throw new Error('The provider ID token has no subject claim');

      const providerEmail = provider === 'google' && typeof claims.email === 'string'
        ? claims.email
        : undefined;
      const emailVerified = provider === 'google' && claims.email_verified === true;
      const displayName = typeof claims.name === 'string'
        ? claims.name
        : typeof claims.preferred_username === 'string'
          ? claims.preferred_username
          : provider;
      const avatarUrl = typeof claims.picture === 'string' ? claims.picture : undefined;

      return {
        intent: transaction.intent,
        userId: transaction.userId,
        identity: {
          provider,
          subject: claims.sub,
          email: providerEmail,
          emailVerified,
          displayName,
          avatarUrl,
        },
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) throw error;
      throw new UnauthorizedException('The provider could not verify this sign-in');
    }
  }

  getCallbackUrl(provider: AuthProvider): string {
    return this.config.getOrThrow<string>(
      provider === 'google' ? 'GOOGLE_CALLBACK_URL' : 'TELEGRAM_CALLBACK_URL',
    );
  }

  private async getConfiguration(provider: AuthProvider): Promise<oidc.Configuration> {
    const cached = this.configurations.get(provider);
    if (cached) return cached;

    const clientId = this.config.get<string>(
      provider === 'google' ? 'GOOGLE_CLIENT_ID' : 'TELEGRAM_CLIENT_ID',
    );
    const clientSecret = this.config.get<string>(
      provider === 'google' ? 'GOOGLE_CLIENT_SECRET' : 'TELEGRAM_CLIENT_SECRET',
    );
    if (!clientId || !clientSecret) {
      throw new ServiceUnavailableException(`${provider} sign-in is not configured`);
    }

    const pendingConfiguration = oidc.discovery(
      new URL(PROVIDER_ISSUERS[provider]),
      clientId,
      clientSecret,
    );
    this.configurations.set(provider, pendingConfiguration);
    try {
      return await pendingConfiguration;
    } catch (error) {
      this.configurations.delete(provider);
      throw error;
    }
  }
}
