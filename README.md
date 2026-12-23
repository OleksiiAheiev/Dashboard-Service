# Dashboard Service

TypeScript API for the Dashboard. It owns Dashboard authentication and access control, then calls the AI Software Factory API over HTTP. It does not duplicate Factory project, task, or workflow business logic.

## Stack

- NestJS and TypeScript
- PostgreSQL with Drizzle ORM and Drizzle Kit migrations
- Zod for environment and request validation
- OIDC providers for Google and Telegram
- Server-side sessions in PostgreSQL

## Local setup

1. Copy `.env.example` to `.env` and set a unique `POSTGRES_PASSWORD` and matching `DATABASE_URL`.
2. Start PostgreSQL with `docker compose up -d`.
3. Install dependencies with `npm install`.
4. Generate/apply migrations with `npm run schema:generate` and `npm run schema:migrate`.
5. Start the API with `npm run start:local`.

The API listens on port `3001`. The Factory API remains a separate service, normally on port `8000` in local development.
