import { Body, Controller, Get, Inject, Param, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthenticatedUser } from '../auth/auth.types';
import { SessionAuthGuard } from '../auth/session-auth.guard';
import { CsrfGuard } from '../auth/csrf.guard';
import { OriginGuard } from '../auth/origin.guard';
import { FactoryApiService } from './factory-api.service';

const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(255),
  description: z.string(),
  requirements: z.string().optional(),
  repository_url: z.string().url().max(2048).optional(),
  default_branch: z.string().max(255).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
}).strict();
const createTaskSchema = z.object({
  title: z.string().trim().min(1).max(255),
  description: z.string().default(''),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
  parent_task_id: z.string().optional(),
  assigned_agent: z.string().trim().min(1).max(255).optional(),
  dependencies: z.array(z.string()).default([]),
}).strict();

@Controller()
@UseGuards(SessionAuthGuard)
export class FactoryApiController {
  constructor(@Inject(FactoryApiService) private readonly factory: FactoryApiService) {}

  @Get('projects')
  listProjects(@CurrentUser() user: AuthenticatedUser) {
    return this.factory.listProjects(user.workspaceId);
  }

  @Post('projects')
  @UseGuards(OriginGuard, CsrfGuard)
  createProject(@Body() body: unknown, @CurrentUser() user: AuthenticatedUser) {
    return this.factory.createProject(user.workspaceId, user.id, createProjectSchema.parse(body));
  }

  @Get('projects/:projectId/tasks')
  listTasks(@Param('projectId') projectId: string, @CurrentUser() user: AuthenticatedUser) {
    return this.factory.listTasks(user.workspaceId, projectId);
  }

  @Post('projects/:projectId/tasks')
  @UseGuards(OriginGuard, CsrfGuard)
  createTask(
    @Param('projectId') projectId: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.factory.createTask(user.workspaceId, projectId, createTaskSchema.parse(body));
  }
}
