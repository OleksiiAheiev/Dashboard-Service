import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';
import { envSchema } from './config/env.schema';

const environment = envSchema.parse(process.env);

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/schema/index.ts',
  out: './drizzle',
  dbCredentials: { url: environment.DATABASE_URL },
});
