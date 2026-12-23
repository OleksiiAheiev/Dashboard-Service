import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, asc, desc, eq, gt, isNull, lt } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service';
import {
  authIdentities,
  authSessions,
  oauthTransactions,
  userEmails,
  users,
  workspaceMembers,
  workspaces,
} from '../database/schema';
import type { AuthIntent, AuthProvider, AuthenticatedUser, ProviderIdentity } from './auth.types';

const OAUTH_TRANSACTION_TTL_MS = 10 * 60 * 1000;

type SessionCredentials = {
  sessionToken: string;
  csrfToken: string;
  expiresAt: Date;
};

export type OAuthTransaction = {
  provider: AuthProvider;
  intent: AuthIntent;
  userId: string | null;
  nonce: string;
  codeVerifier: string;
};

export type UserProfile = {
  id: string;
  displayName: string;
  email: string | null;
  emailVerified: boolean;
  avatarUrl: string | null;
};

@Injectable()
export class AuthService {
  constructor(
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  async createOAuthTransaction(input: {
    provider: AuthProvider;
    intent: AuthIntent;
    userId?: string;
    state: string;
    nonce: string;
    codeVerifier: string;
  }): Promise<void> {
    const now = new Date();
    await this.database.db.delete(oauthTransactions).where(lt(oauthTransactions.expiresAt, now));
    await this.database.db.insert(oauthTransactions).values({
      provider: input.provider,
      purpose: input.intent,
      userId: input.userId ?? null,
      stateHash: this.digest(input.state),
      nonce: input.nonce,
      codeVerifier: input.codeVerifier,
      expiresAt: new Date(now.getTime() + OAUTH_TRANSACTION_TTL_MS),
    });
  }

  async consumeOAuthTransaction(
    provider: AuthProvider,
    state: string,
  ): Promise<OAuthTransaction | null> {
    const tokenHash = this.digest(state);
    return this.database.db.transaction(async (transaction) => {
      const [record] = await transaction
        .select()
        .from(oauthTransactions)
        .where(
          and(
            eq(oauthTransactions.provider, provider),
            eq(oauthTransactions.stateHash, tokenHash),
            gt(oauthTransactions.expiresAt, new Date()),
          ),
        )
        .limit(1);

      if (!record) return null;

      await transaction.delete(oauthTransactions).where(eq(oauthTransactions.id, record.id));
      return {
        provider,
        intent: record.purpose as AuthIntent,
        userId: record.userId,
        nonce: record.nonce,
        codeVerifier: record.codeVerifier,
      };
    });
  }

  async resolveProviderIdentity(
    identity: ProviderIdentity,
    intent: 'login' | 'register',
  ): Promise<UserProfile> {
    const existingIdentity = await this.findIdentity(identity.provider, identity.subject);
    if (existingIdentity) return this.getUserProfile(existingIdentity.userId);

    const email = identity.emailVerified && identity.email
      ? this.normalizeEmail(identity.email)
      : null;
    if (email) {
      const [emailOwner] = await this.database.db
        .select({ userId: userEmails.userId })
        .from(userEmails)
        .where(eq(userEmails.normalizedEmail, email))
        .limit(1);

      if (emailOwner) {
        throw new ConflictException({
          code: 'ACCOUNT_LINK_REQUIRED',
          message:
            'This verified email is already linked to an account. Sign in with that account and connect this provider in account settings.',
        });
      }
    }

    if (intent === 'login') {
      throw new NotFoundException({
        code: 'ACCOUNT_NOT_FOUND',
        message: 'No account is connected to this provider. Create an account or use a linked provider.',
      });
    }

    try {
      const created = await this.database.db.transaction(async (transaction) => {
        const [user] = await transaction
          .insert(users)
          .values({
            displayName: identity.displayName.trim() || identity.provider,
            avatarUrl: identity.avatarUrl ?? null,
          })
          .returning();

        const [workspace] = await transaction
          .insert(workspaces)
          .values({ name: `${user.displayName}'s workspace` })
          .returning();

        await transaction.insert(workspaceMembers).values({
          workspaceId: workspace.id,
          userId: user.id,
          role: 'owner',
          isDefault: true,
        });
        await transaction.insert(authIdentities).values({
          userId: user.id,
          provider: identity.provider,
          subject: identity.subject,
        });

        if (email) {
          await transaction.insert(userEmails).values({
            userId: user.id,
            email: identity.email!,
            normalizedEmail: email,
            isPrimary: true,
            verifiedAt: new Date(),
          });
        }

        return user;
      });

      return {
        id: created.id,
        displayName: created.displayName,
        email,
        emailVerified: Boolean(email),
        avatarUrl: created.avatarUrl,
      };
    } catch (error) {
      const racedIdentity = await this.findIdentity(identity.provider, identity.subject);
      if (racedIdentity) return this.getUserProfile(racedIdentity.userId);
      throw error;
    }
  }

  async linkProviderIdentity(userId: string, identity: ProviderIdentity): Promise<void> {
    const existingIdentity = await this.findIdentity(identity.provider, identity.subject);
    if (existingIdentity) {
      if (existingIdentity.userId === userId) return;
      throw new ConflictException({
        code: 'IDENTITY_ALREADY_LINKED',
        message: 'This provider identity belongs to another account.',
      });
    }

    const email = identity.emailVerified && identity.email
      ? this.normalizeEmail(identity.email)
      : null;
    if (email) {
      const [emailOwner] = await this.database.db
        .select({ userId: userEmails.userId })
        .from(userEmails)
        .where(eq(userEmails.normalizedEmail, email))
        .limit(1);
      if (emailOwner && emailOwner.userId !== userId) {
        throw new ConflictException({
          code: 'EMAIL_ALREADY_LINKED',
          message: 'This verified email belongs to another account. Confirm both accounts before merging them.',
        });
      }
    }

    await this.database.db.transaction(async (transaction) => {
      await transaction.insert(authIdentities).values({
        userId,
        provider: identity.provider,
        subject: identity.subject,
      });

      if (email) {
        const [existingEmail] = await transaction
          .select({ id: userEmails.id })
          .from(userEmails)
          .where(eq(userEmails.normalizedEmail, email))
          .limit(1);
        if (!existingEmail) {
          const [primaryEmail] = await transaction
            .select({ id: userEmails.id })
            .from(userEmails)
            .where(and(eq(userEmails.userId, userId), eq(userEmails.isPrimary, true)))
            .limit(1);
          await transaction.insert(userEmails).values({
            userId,
            email: identity.email!,
            normalizedEmail: email,
            isPrimary: !primaryEmail,
            verifiedAt: new Date(),
          });
        }
      }
    });
  }

  async listIdentities(userId: string) {
    return this.database.db
      .select({ id: authIdentities.id, provider: authIdentities.provider, createdAt: authIdentities.createdAt })
      .from(authIdentities)
      .where(and(eq(authIdentities.userId, userId), eq(authIdentities.provider, 'google')))
      .orderBy(asc(authIdentities.createdAt));
  }

  async unlinkIdentity(userId: string, identityId: string): Promise<void> {
    await this.database.db.transaction(async (transaction) => {
      const [identity] = await transaction
        .select({ id: authIdentities.id, provider: authIdentities.provider })
        .from(authIdentities)
        .where(and(eq(authIdentities.id, identityId), eq(authIdentities.userId, userId)))
        .limit(1);
      if (!identity || identity.provider !== 'google') {
        throw new NotFoundException('Connected provider not found');
      }

      const all = await transaction
        .select({ id: authIdentities.id })
        .from(authIdentities)
        .where(and(eq(authIdentities.userId, userId), eq(authIdentities.provider, 'google')));
      if (all.length <= 1) {
        throw new ConflictException('At least one sign-in provider must remain connected');
      }
      await transaction.delete(authIdentities).where(eq(authIdentities.id, identity.id));
    });
  }

  async createSession(userId: string, rememberMe = false): Promise<SessionCredentials> {
    const sessionToken = randomBytes(32).toString('base64url');
    const csrfToken = randomBytes(32).toString('base64url');
    const ttlMs = rememberMe
      ? this.config.getOrThrow<number>('REMEMBER_SESSION_TTL_DAYS') * 24 * 60 * 60 * 1000
      : this.config.getOrThrow<number>('SESSION_TTL_HOURS') * 60 * 60 * 1000;
    const expiresAt = new Date(Date.now() + ttlMs);
    await this.database.db.insert(authSessions).values({
      userId,
      tokenHash: this.digest(sessionToken),
      csrfTokenHash: this.digest(csrfToken),
      expiresAt,
    });
    return { sessionToken, csrfToken, expiresAt };
  }

  async resolveSession(sessionToken: string): Promise<AuthenticatedUser | null> {
    const [record] = await this.database.db
      .select({
        sessionId: authSessions.id,
        userId: users.id,
        displayName: users.displayName,
        isActive: users.isActive,
      })
      .from(authSessions)
      .innerJoin(users, eq(authSessions.userId, users.id))
      .where(
        and(
          eq(authSessions.tokenHash, this.digest(sessionToken)),
          isNull(authSessions.revokedAt),
          gt(authSessions.expiresAt, new Date()),
          eq(users.isActive, true),
          isNull(users.mergedIntoUserId),
        ),
      )
      .limit(1);
    if (!record) return null;

    const [membership] = await this.database.db
      .select({ workspaceId: workspaceMembers.workspaceId, role: workspaceMembers.role })
      .from(workspaceMembers)
      .where(eq(workspaceMembers.userId, record.userId))
      .orderBy(desc(workspaceMembers.isDefault), asc(workspaceMembers.createdAt))
      .limit(1);
    if (!membership) return null;

    const [primaryEmail] = await this.database.db
      .select({ email: userEmails.email })
      .from(userEmails)
      .where(and(eq(userEmails.userId, record.userId), eq(userEmails.isPrimary, true)))
      .limit(1);

    return {
      id: record.userId,
      displayName: record.displayName,
      email: primaryEmail?.email ?? null,
      emailVerified: Boolean(primaryEmail),
      workspaceId: membership.workspaceId,
      workspaceRole: membership.role,
      sessionId: record.sessionId,
    };
  }

  async revokeSession(sessionToken: string): Promise<void> {
    await this.database.db
      .update(authSessions)
      .set({ revokedAt: new Date() })
      .where(
        and(eq(authSessions.tokenHash, this.digest(sessionToken)), isNull(authSessions.revokedAt)),
      );
  }

  async verifyCsrf(sessionToken: string, csrfToken: string): Promise<boolean> {
    const [session] = await this.database.db
      .select({ csrfTokenHash: authSessions.csrfTokenHash })
      .from(authSessions)
      .where(
        and(
          eq(authSessions.tokenHash, this.digest(sessionToken)),
          isNull(authSessions.revokedAt),
          gt(authSessions.expiresAt, new Date()),
        ),
      )
      .limit(1);
    if (!session) return false;
    return this.constantTimeEqual(session.csrfTokenHash, this.digest(csrfToken));
  }

  async getUserProfile(userId: string): Promise<UserProfile> {
    const [user] = await this.database.db
      .select({ id: users.id, displayName: users.displayName, avatarUrl: users.avatarUrl })
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.mergedIntoUserId)))
      .limit(1);
    if (!user) throw new NotFoundException('User account not found');

    const [email] = await this.database.db
      .select({ email: userEmails.email })
      .from(userEmails)
      .where(and(eq(userEmails.userId, userId), eq(userEmails.isPrimary, true)))
      .limit(1);
    return {
      ...user,
      email: email?.email ?? null,
      emailVerified: Boolean(email),
    };
  }

  async findIdentity(provider: AuthProvider, subject: string) {
    const [identity] = await this.database.db
      .select({ id: authIdentities.id, userId: authIdentities.userId })
      .from(authIdentities)
      .where(and(eq(authIdentities.provider, provider), eq(authIdentities.subject, subject)))
      .limit(1);
    return identity ?? null;
  }

  private normalizeEmail(email: string): string {
    return email.trim().normalize('NFKC').toLocaleLowerCase('en-US');
  }

  private digest(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  private constantTimeEqual(left: string, right: string): boolean {
    const leftBuffer = Buffer.from(left, 'utf8');
    const rightBuffer = Buffer.from(right, 'utf8');
    return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
  }
}
