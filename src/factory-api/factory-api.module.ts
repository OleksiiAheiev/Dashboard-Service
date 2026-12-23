import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { FactoryApiController } from './factory-api.controller';
import { FactoryApiService } from './factory-api.service';

@Module({
  imports: [HttpModule, AuthModule],
  controllers: [FactoryApiController],
  providers: [FactoryApiService],
})
export class FactoryApiModule {}
