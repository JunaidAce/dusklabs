import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { PagesService } from './pages.service.js';

const slugSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,64}$/);
const upsertPageSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(2).max(120),
  content: z.string().max(50000),
  isPublished: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
});
const updatePageSchema = z.object({
  title: z.string().trim().min(2).max(120).optional(),
  content: z.string().max(50000).optional(),
  isPublished: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
});

export function registerPagesRoutes(
  app: FastifyInstance,
  deps: {
    pagesService: PagesService;
    attachSession: (req: any) => Promise<void>;
    requireAuth: (req: any, rep: any) => Promise<void>;
    requireCsrf: (req: any, rep: any) => Promise<void>;
    requirePermission: (...perms: any[]) => (req: any, rep: any) => Promise<void>;
  },
) {
  app.get('/api/v1/pages/:slug', async (request) => {
    const { slug } = z.object({ slug: slugSchema }).parse(request.params);
    return deps.pagesService.getPublicPageBySlug(slug);
  });

  app.get(
    '/api/v1/admin/pages',
    {
      preHandler: [
        deps.attachSession,
        deps.requireAuth,
        deps.requirePermission('platform:settings:manage'),
      ],
    },
    async () => deps.pagesService.listAdminPages(),
  );

  app.get(
    '/api/v1/admin/pages/:id',
    {
      preHandler: [
        deps.attachSession,
        deps.requireAuth,
        deps.requirePermission('platform:settings:manage'),
      ],
    },
    async (request) => {
      const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
      return deps.pagesService.getAdminPageById(id);
    },
  );

  app.post(
    '/api/v1/admin/pages',
    {
      preHandler: [
        deps.attachSession,
        deps.requireAuth,
        deps.requireCsrf,
        deps.requirePermission('platform:settings:manage'),
      ],
    },
    async (request) => {
      const body = upsertPageSchema.parse(request.body);
      return deps.pagesService.upsertPage(request.auth!, body, {
        correlationId: request.id,
        ipAddress: request.ip,
      });
    },
  );

  app.patch(
    '/api/v1/admin/pages/:id',
    {
      preHandler: [
        deps.attachSession,
        deps.requireAuth,
        deps.requireCsrf,
        deps.requirePermission('platform:settings:manage'),
      ],
    },
    async (request) => {
      const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
      const body = updatePageSchema.parse(request.body);
      return deps.pagesService.updatePage(request.auth!, id, body, {
        correlationId: request.id,
        ipAddress: request.ip,
      });
    },
  );

  app.delete(
    '/api/v1/admin/pages/:id',
    {
      preHandler: [
        deps.attachSession,
        deps.requireAuth,
        deps.requireCsrf,
        deps.requirePermission('platform:settings:manage'),
      ],
    },
    async (request) => {
      const { id } = z.object({ id: z.string().min(1) }).parse(request.params);
      return deps.pagesService.deletePage(request.auth!, id, {
        correlationId: request.id,
        ipAddress: request.ip,
      });
    },
  );
}
