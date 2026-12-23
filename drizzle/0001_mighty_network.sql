UPDATE "auth_sessions" SET "revoked_at" = now() WHERE "user_id" IN (SELECT "user_id" FROM "auth_identities" WHERE "provider" = 'telegram') AND "revoked_at" IS NULL;--> statement-breakpoint
DELETE FROM "auth_identities" WHERE "provider" = 'telegram';--> statement-breakpoint
DELETE FROM "oauth_transactions" WHERE "provider" = 'telegram';--> statement-breakpoint
ALTER TABLE "auth_identities" ADD CONSTRAINT "auth_identities_provider_check" CHECK ("auth_identities"."provider" = 'google');--> statement-breakpoint
ALTER TABLE "oauth_transactions" ADD CONSTRAINT "oauth_transactions_provider_check" CHECK ("oauth_transactions"."provider" = 'google');
