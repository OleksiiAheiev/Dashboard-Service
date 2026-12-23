import { HttpService } from '@nestjs/axios';
import { Inject, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import { and, eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service';
import { factoryProjects } from '../database/schema';

@Injectable()
export class FactoryApiService {
  private readonly baseUrl: string;
  private readonly token?: string;

  constructor(
    @Inject(HttpService) private readonly http: HttpService,
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(DatabaseService) private readonly database: DatabaseService,
  ) {
    this.baseUrl = config.getOrThrow<string>('FACTORY_API_URL').replace(/\/$/, '');
    this.token = config.get<string>('FACTORY_API_TOKEN');
  }

  async listProjects(workspaceId: string) {
    const linked = await this.database.db
      .select({ id: factoryProjects.factoryProjectId })
      .from(factoryProjects)
      .where(eq(factoryProjects.workspaceId, workspaceId));
    const projects = await this.request<Array<Record<string, unknown>>>('GET', '/projects');
    const allowedIds = new Set(linked.map(({ id }) => id));
    return projects.filter((project) => allowedIds.has(String(project.id)));
  }

  async createProject(workspaceId: string, userId: string, payload: Record<string, unknown>) {
    const project = await this.request<Record<string, unknown>>('POST', '/projects', payload);
    const id = String(project.id ?? '');
    if (!id) throw new ServiceUnavailableException('Factory API returned an invalid project');
    await this.database.db.insert(factoryProjects).values({
      factoryProjectId: id,
      workspaceId,
      createdByUserId: userId,
    });
    return project;
  }

  async listTasks(workspaceId: string, projectId: string) {
    await this.assertProjectAccess(workspaceId, projectId);
    return this.request<Array<Record<string, unknown>>>('GET', `/projects/${encodeURIComponent(projectId)}/tasks`);
  }

  async createTask(workspaceId: string, projectId: string, payload: Record<string, unknown>) {
    await this.assertProjectAccess(workspaceId, projectId);
    return this.request<Record<string, unknown>>(
      'POST',
      `/projects/${encodeURIComponent(projectId)}/tasks`,
      payload,
    );
  }

  private async assertProjectAccess(workspaceId: string, projectId: string) {
    const [project] = await this.database.db
      .select({ id: factoryProjects.factoryProjectId })
      .from(factoryProjects)
      .where(and(
        eq(factoryProjects.workspaceId, workspaceId),
        eq(factoryProjects.factoryProjectId, projectId),
      ))
      .limit(1);
    if (!project) throw new NotFoundException('Project not found');
  }

  private async request<T>(method: 'GET' | 'POST', path: string, data?: unknown): Promise<T> {
    try {
      const response = await firstValueFrom(this.http.request<T>({
        method,
        url: `${this.baseUrl}${path}`,
        data,
        timeout: 10_000,
        headers: {
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
          ...(data ? { 'Content-Type': 'application/json' } : {}),
        },
      }));
      return response.data;
    } catch (error) {
      const status = (error as { response?: { status?: number } }).response?.status;
      if (status === 404) throw new NotFoundException('Factory resource not found');
      throw new ServiceUnavailableException('Factory API is unavailable');
    }
  }
}
