# Dashboard Service

TypeScript API for the Dashboard. It owns Dashboard authentication and access control, then calls the AI Software Factory API over HTTP. It does not duplicate Factory project, task, or workflow business logic.

## Stack

- NestJS and TypeScript
- PostgreSQL with Drizzle ORM and Drizzle Kit migrations
- Zod for environment and request validation
- Google OpenID Connect sign-in with explicit account linking
- Server-side sessions in PostgreSQL

Google identities are linked to one local user by the provider's stable subject identifier. Email/password login is intentionally not part of this service; a verified email is optional profile contact information.

## Local setup

1. Copy `.env.example` to `.env` and set a unique `POSTGRES_PASSWORD` and matching `DATABASE_URL`.
2. Start PostgreSQL with `docker compose up -d`.
3. Install dependencies with `npm install`.
4. Generate/apply migrations with `npm run schema:generate` and `npm run schema:migrate`.
5. Start the API with `npm run start:local`.

The API listens on port `3001`. The Factory API remains a separate service, normally on port `8000` in local development.

## API surface (first iteration)

- `GET /auth/providers`, `GET /auth/google?intent=login|register`.
- `GET /auth/session/current` and `POST /auth/logout`.
- `GET /account/profile`, `GET /account/identities`, and `GET /account/identities/:provider/link`.
- `GET`/`POST /projects` and `GET`/`POST /projects/:projectId/tasks`.

All project and task routes require a Dashboard session. Projects created through this API are assigned to the user's default workspace, and task access is checked against that workspace. Existing Factory projects are currently not imported automatically. Google must be configured in the provider console with the exact callback URL shown in `.env.example` before sign-in works.
