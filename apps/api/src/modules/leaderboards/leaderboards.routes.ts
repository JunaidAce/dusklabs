import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ForbiddenError } from '../../utils/errors.js';
import type { PlatformSettingsService } from '../settings/settings.service.js';
import type { LeaderboardsService } from './leaderboards.service.js';

const leaderboardQuerySchema = z.object({
  type: z.enum(['INDIVIDUAL', 'TEAM']).default('INDIVIDUAL'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

function canViewHiddenScoreboard(auth: any): boolean {
  if (!auth) return false;
  const perms = auth.permissions as Set<string> | undefined;
  return Boolean(
    perms?.has('analytics:export') ||
      perms?.has('challenge:create') ||
      perms?.has('submission:inspect') ||
      perms?.has('competition:manage') ||
      perms?.has('audit:logs:read') ||
      perms?.has('user:manage'),
  );
}

function resolveFreezeAsOf(
  freezeAt: string | Date | null | undefined,
  auth: any,
): Date | undefined {
  if (!freezeAt) return undefined;
  const freezeDate = freezeAt instanceof Date ? freezeAt : new Date(freezeAt);
  if (Number.isNaN(freezeDate.getTime())) return undefined;
  if (Date.now() < freezeDate.getTime()) return undefined;
  if (canViewHiddenScoreboard(auth)) return undefined;
  return freezeDate;
}

export function registerLeaderboardRoutes(
  app: FastifyInstance,
  deps: {
    leaderboardsService: LeaderboardsService;
    settingsService: PlatformSettingsService;
    attachSession: (req: any) => Promise<void>;
  },
) {
  app.get(
    '/api/v1/leaderboards/global',
    { preHandler: [deps.attachSession] },
    async (request) => {
      const settings = await deps.settingsService.getSettings();
      if (!settings.scoreboardVisible && !canViewHiddenScoreboard(request.auth)) {
        throw new ForbiddenError('Scoreboard is currently hidden by platform settings.');
      }
      const freezeAt = (settings as any).scoreboardFreezeAt ?? null;
      const asOf = resolveFreezeAsOf(freezeAt, request.auth);
      const q = leaderboardQuerySchema.parse(request.query);
      return deps.leaderboardsService.getGlobalLeaderboard({
        entityType: q.type,
        page: q.page,
        limit: q.limit,
        viewerUserId: request.auth?.userId,
        asOf,
        freezeAt: freezeAt ? new Date(freezeAt) : null,
      });
    },
  );

  app.get(
    '/api/v1/leaderboards/competitions/:slug',
    { preHandler: [deps.attachSession] },
    async (request) => {
      const settings = await deps.settingsService.getSettings();
      if (!settings.scoreboardVisible && !canViewHiddenScoreboard(request.auth)) {
        throw new ForbiddenError('Scoreboard is currently hidden by platform settings.');
      }
      const freezeAt = (settings as any).scoreboardFreezeAt ?? null;
      const asOf = resolveFreezeAsOf(freezeAt, request.auth);
      const { slug } = z.object({ slug: z.string().min(1).max(64) }).parse(request.params);
      const q = leaderboardQuerySchema.parse(request.query);
      return deps.leaderboardsService.getCompetitionLeaderboard({
        slug,
        entityType: q.type,
        page: q.page,
        limit: q.limit,
        auth: request.auth,
        asOf,
        freezeAt: freezeAt ? new Date(freezeAt) : null,
      });
    },
  );

  app.get(
    '/api/v1/leaderboards/categories',
    { preHandler: [deps.attachSession] },
    async (request) => {
      const settings = await deps.settingsService.getSettings();
      if (!settings.scoreboardVisible && !canViewHiddenScoreboard(request.auth)) {
        throw new ForbiddenError('Scoreboard is currently hidden by platform settings.');
      }
      const freezeAt = (settings as any).scoreboardFreezeAt ?? null;
      const asOf = resolveFreezeAsOf(freezeAt, request.auth);
      const { competitionId } = z
        .object({ competitionId: z.string().cuid().optional() })
        .parse(request.query);
      return deps.leaderboardsService.getCategoryStats(competitionId, asOf);
    },
  );

  app.get(
    '/api/v1/leaderboards/global/progression',
    { preHandler: [deps.attachSession] },
    async (request) => {
      const settings = await deps.settingsService.getSettings();
      if (!settings.scoreboardVisible && !canViewHiddenScoreboard(request.auth)) {
        throw new ForbiddenError('Scoreboard is currently hidden by platform settings.');
      }
      const freezeAt = (settings as any).scoreboardFreezeAt ?? null;
      const asOf = resolveFreezeAsOf(freezeAt, request.auth);
      const q = z.object({
        type: z.enum(['INDIVIDUAL', 'TEAM']).default('INDIVIDUAL'),
        top: z.coerce.number().int().min(1).max(10).default(10),
      }).parse(request.query);
      return deps.leaderboardsService.getProgression({
        entityType: q.type,
        top: q.top,
        asOf,
        freezeAt: freezeAt ? new Date(freezeAt) : null,
      });
    },
  );

  app.get(
    '/api/v1/leaderboards/competitions/:slug/progression',
    { preHandler: [deps.attachSession] },
    async (request) => {
      const settings = await deps.settingsService.getSettings();
      if (!settings.scoreboardVisible && !canViewHiddenScoreboard(request.auth)) {
        throw new ForbiddenError('Scoreboard is currently hidden by platform settings.');
      }
      const freezeAt = (settings as any).scoreboardFreezeAt ?? null;
      const asOf = resolveFreezeAsOf(freezeAt, request.auth);
      const { slug } = z.object({ slug: z.string().min(1).max(64) }).parse(request.params);
      const q = z.object({
        type: z.enum(['INDIVIDUAL', 'TEAM']).default('INDIVIDUAL'),
        top: z.coerce.number().int().min(1).max(10).default(10),
      }).parse(request.query);
      return deps.leaderboardsService.getCompetitionProgression({
        slug,
        entityType: q.type,
        top: q.top,
        auth: request.auth,
        asOf,
        freezeAt: freezeAt ? new Date(freezeAt) : null,
      });
    },
  );
}
