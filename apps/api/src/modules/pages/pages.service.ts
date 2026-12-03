import type { PrismaClient } from '@prisma/client';
import type { AuthenticatedContext } from '../../middleware/auth.js';
import { ConflictError, NotFoundError } from '../../utils/errors.js';
import type { AuditService } from '../audit/audit.service.js';

export class PagesService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
  ) {}

  async listPublicPages() {
    const pages = await this.prisma.sitePage.findMany({
      where: { isPublished: true },
      orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }],
      select: { slug: true, title: true, sortOrder: true, updatedAt: true },
    });
    return { pages };
  }

  async getPublicPageBySlug(slug: string) {
    const page = await this.prisma.sitePage.findFirst({
      where: { slug, isPublished: true },
      select: { slug: true, title: true, content: true, updatedAt: true },
    });
    if (!page) throw new NotFoundError('Page not found');
    return { page };
  }

  async listAdminPages() {
    const pages = await this.prisma.sitePage.findMany({
      orderBy: [{ sortOrder: 'asc' }, { title: 'asc' }],
      select: {
        id: true,
        slug: true,
        title: true,
        isPublished: true,
        sortOrder: true,
        updatedAt: true,
        updatedBy: { select: { username: true } },
      },
    });
    return { pages };
  }

  async getAdminPageById(id: string) {
    const page = await this.prisma.sitePage.findUnique({
      where: { id },
      include: { updatedBy: { select: { id: true, username: true } } },
    });
    if (!page) throw new NotFoundError('Page not found');
    return { page };
  }

  async upsertPage(
    actor: AuthenticatedContext,
    input: { slug: string; title: string; content: string; isPublished?: boolean; sortOrder?: number },
    meta: { correlationId?: string; ipAddress?: string },
  ) {
    const slug = input.slug.trim().toLowerCase();
    const existing = await this.prisma.sitePage.findUnique({ where: { slug } });
    const page = await this.prisma.sitePage.upsert({
      where: { slug },
      update: {
        title: input.title.trim(),
        content: input.content,
        isPublished: input.isPublished ?? existing?.isPublished ?? true,
        sortOrder: input.sortOrder ?? existing?.sortOrder ?? 0,
        updatedById: actor.userId,
      },
      create: {
        slug,
        title: input.title.trim(),
        content: input.content,
        isPublished: input.isPublished ?? true,
        sortOrder: input.sortOrder ?? 0,
        updatedById: actor.userId,
      },
      include: { updatedBy: { select: { id: true, username: true } } },
    });

    await this.audit.record({
      actorId: actor.userId,
      action: existing ? 'SITE_PAGE_UPDATED' : 'SITE_PAGE_CREATED',
      entityType: 'SitePage',
      entityId: page.id,
      metadata: { slug: page.slug, title: page.title, isPublished: page.isPublished },
      correlationId: meta.correlationId,
      ipAddress: meta.ipAddress,
    });
    return { page };
  }

  async updatePage(
    actor: AuthenticatedContext,
    id: string,
    input: { title?: string; content?: string; isPublished?: boolean; sortOrder?: number },
    meta: { correlationId?: string; ipAddress?: string },
  ) {
    const existing = await this.prisma.sitePage.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError('Page not found');

    const page = await this.prisma.sitePage.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        ...(input.content !== undefined ? { content: input.content } : {}),
        ...(input.isPublished !== undefined ? { isPublished: input.isPublished } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        updatedById: actor.userId,
      },
      include: { updatedBy: { select: { id: true, username: true } } },
    });

    await this.audit.record({
      actorId: actor.userId,
      action: 'SITE_PAGE_UPDATED',
      entityType: 'SitePage',
      entityId: page.id,
      metadata: { slug: page.slug, title: page.title, isPublished: page.isPublished },
      correlationId: meta.correlationId,
      ipAddress: meta.ipAddress,
    });
    return { page };
  }

  async deletePage(
    actor: AuthenticatedContext,
    id: string,
    meta: { correlationId?: string; ipAddress?: string },
  ) {
    const existing = await this.prisma.sitePage.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError('Page not found');

    await this.prisma.sitePage.delete({ where: { id } });
    await this.audit.record({
      actorId: actor.userId,
      action: 'SITE_PAGE_DELETED',
      entityType: 'SitePage',
      entityId: existing.id,
      metadata: { slug: existing.slug, title: existing.title },
      correlationId: meta.correlationId,
      ipAddress: meta.ipAddress,
    });
    return { deleted: true };
  }
}
