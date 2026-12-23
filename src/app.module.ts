import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import { envSchema } from './config/env.schema';
import { DatabaseModule } from './database/database.module';
import { HealthController } from './health/health.controller';
import { AuthModule } from './auth/auth.module';
import { FactoryApiModule } from './factory-api/factory-api.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: (environment) => envSchema.parse(environment),
    }),
    LoggerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        pinoHttp: { level: config.get<string>('LOG_LEVEL', 'info') },
      }),
    }),
    DatabaseModule,
    AuthModule,
    FactoryApiModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
