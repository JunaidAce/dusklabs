import type { PrismaClient } from '@prisma/client';
import { timingSafeEqual } from 'node:crypto';
import type { RoleName } from '@strawlabs/shared';
import type { AuditService } from '../audit/audit.service.js';
import type { PlatformSettingsService } from '../settings/settings.service.js';
import {
  dummyVerifyPassword,
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from '../../utils/crypto.js';
import { decryptSecret, encryptSecret } from '../../utils/flagCrypto.js';
import {
  buildOtpAuthUri,
  buildQrDataUrl,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  normalizeRecoveryCode,
  verifyTotp,
} from '../../utils/mfa.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  UnauthorizedError,
} from '../../utils/errors.js';

const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_FAILED_LOGINS = 3;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
const MFA_CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MFA_CHALLENGE_MAX_ATTEMPTS = 5;
const MFA_PENDING_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MFA_RECOVERY_CODE_COUNT = 10;

type SecondFactorResult =
  | { method: 'TOTP'; step: number }
  | { method: 'RECOVERY_CODE'; recoveryCodeId: string };

export interface DevTokenOutbox {
  emailVerifyTokens: Map<string, string>;
  passwordResetTokens: Map<string, string>;
}

export class AuthService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
    private readonly isNonProduction: boolean,
    readonly devOutbox: DevTokenOutbox = {
      emailVerifyTokens: new Map(),
      passwordResetTokens: new Map(),
    },
    private readonly settingsService?: PlatformSettingsService,
    private readonly mfaKeyHex: string = '',
  ) {}

  async register(
    input: {
      username: string;
      displayName: string;
      email: string;
      password: string;
      country?: string;
      registrationCode?: string;
    },
    ipAddress?: string,
  ) {
    const cfg = await this.settingsService?.getSettings();
    if (cfg && !cfg.registrationEnabled) {
      throw new ForbiddenError('New user registrations are currently disabled', 'REGISTRATION_DISABLED');
    }

    if (cfg?.registrationCode) {
      const expected = Buffer.from(cfg.registrationCode, 'utf8');
      const provided = Buffer.from(sha256Hex(input.registrationCode ?? ''), 'utf8');
      const matches = expected.length === provided.length && timingSafeEqual(expected, provided);
      if (!matches) {
        throw new ForbiddenError('A valid registration code is required', 'REGISTRATION_CODE_REQUIRED');
      }
    }

    const existing = await this.prisma.user.findFirst({
      where: {
        OR: [{ username: input.username }, { email: input.email }],
      },
      select: { username: true, email: true },
    });

    if (existing) {
      throw new ConflictError(
        existing.email === input.email
          ? 'Email address is already registered'
          : 'Username is already taken',
      );
    }

    const participantRole = await this.prisma.role.findUnique({
      where: { name: 'PARTICIPANT' satisfies RoleName },
    });
    if (!participantRole) {
      throw new Error('System role PARTICIPANT is missing; run database seed');
    }

    const passwordHash = await hashPassword(input.password);
    const verifyToken = generateOpaqueToken(32);
    const verifyTokenHash = sha256Hex(verifyToken);

    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          username: input.username,
          displayName: input.displayName,
          email: input.email,
          passwordHash,
          country: input.country ?? null,
          emailVerifyTokenHash: verifyTokenHash,
          emailVerifyExpiresAt: new Date(Date.now() + EMAIL_VERIFY_TTL_MS),
        },
        select: {
          id: true,
          username: true,
          displayName: true,
          email: true,
          country: true,
          accountStatus: true,
          createdAt: true,
        },
      });

      await tx.userRole.create({
        data: {
          userId: created.id,
          roleId: participantRole.id,
        },
      });

      return created;
    });

    if (this.isNonProduction) {
      this.devOutbox.emailVerifyTokens.set(user.email, verifyToken);
    }

    await this.audit.record({
      actorId: user.id,
      action: 'AUTH_REGISTER',
      entityType: 'User',
      entityId: user.id,
      metadata: { username: user.username },
      ipAddress,
    });

    return { user };
  }

  async verifyEmail(token: string, ipAddress?: string) {
    const tokenHash = sha256Hex(token);
    const user = await this.prisma.user.findFirst({
      where: {
        emailVerifyTokenHash: tokenHash,
        emailVerifyExpiresAt: { gt: new Date() },
      },
    });

    if (!user) {
      throw new BadRequestError('Verification token is invalid or expired', 'INVALID_TOKEN');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        emailVerifiedAt: new Date(),
        emailVerifyTokenHash: null,
        emailVerifyExpiresAt: null,
      },
    });

    await this.audit.record({
      actorId: user.id,
      action: 'AUTH_EMAIL_VERIFIED',
      entityType: 'User',
      entityId: user.id,
      ipAddress,
    });

    return { verified: true };
  }

  async login(
    input: { identifier: string; password: string },
    meta: { ipAddress?: string; userAgent?: string },
  ) {
    const normalized = input.identifier.trim();
    const user = await this.prisma.user.findFirst({
      where: {
        OR: [{ username: normalized }, { email: normalized.toLowerCase() }],
      },
    });

    if (!user || user.deletedAt) {
      await dummyVerifyPassword(input.password);
      throw new UnauthorizedError('Invalid credentials');
    }

    if (user.accountStatus === 'BANNED') {
      throw new ForbiddenError('Account is banned', 'ACCOUNT_RESTRICTED');
    }

    if (user.accountStatus === 'SUSPENDED') {
      if (user.suspendedUntil && user.suspendedUntil.getTime() <= Date.now()) {
        // Temporary suspension has expired — restore atomically before continuing login
        await this.prisma.$transaction([
          this.prisma.user.update({
            where: { id: user.id },
            data: {
              accountStatus: 'ACTIVE',
              suspendedUntil: null,
              version: { increment: 1 },
            },
          }),
          this.prisma.accountModerationRecord.create({
            data: {
              userId: user.id,
              action: 'RESTORED',
              previousStatus: 'SUSPENDED',
              newStatus: 'ACTIVE',
              reason: 'Temporary suspension expired',
              actorId: null,
            },
          }),
        ]);
        await this.audit.record({
          actorId: null,
          action: 'USER_SUSPENSION_EXPIRED',
          entityType: 'User',
          entityId: user.id,
          metadata: { previousStatus: 'SUSPENDED', newStatus: 'ACTIVE' },
          ipAddress: meta.ipAddress,
        });
      } else {
        throw new ForbiddenError('Account is suspended', 'ACCOUNT_RESTRICTED');
      }
    }


    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      const remainingMinutes = Math.max(
        1,
        Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000),
      );
      throw new ForbiddenError(
        `Account temporarily locked after ${MAX_FAILED_LOGINS} failed login attempts. Try again in ${remainingMinutes} minute${remainingMinutes === 1 ? '' : 's'}.`,
        'ACCOUNT_LOCKED',
      );
    }

    const passwordValid = await verifyPassword(user.passwordHash, input.password);
    if (!passwordValid) {
      const nextFailures = user.failedLoginAttempts + 1;
      const shouldLock = nextFailures >= MAX_FAILED_LOGINS;
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: shouldLock ? 0 : nextFailures,
          lockedUntil: shouldLock ? new Date(Date.now() + LOCKOUT_DURATION_MS) : null,
        },
      });

      await this.audit.record({
        actorId: user.id,
        action: shouldLock ? 'AUTH_ACCOUNT_LOCKED' : 'AUTH_LOGIN_FAILED',
        entityType: 'User',
        entityId: user.id,
        metadata: { attempts: nextFailures },
        ipAddress: meta.ipAddress,
      });

      throw new UnauthorizedError('Invalid credentials');
    }

    const cfgLogin = await this.settingsService?.getSettings();
    if (cfgLogin?.requireEmailVerificationForLogin && !user.emailVerifiedAt) {
      throw new ForbiddenError(
        'Email verification is required before signing in',
        'EMAIL_VERIFICATION_REQUIRED',
      );
    }

    if (user.mfaEnabled) {
      if (!user.mfaSecret) {
        throw new ForbiddenError(
          'Two-factor authentication is misconfigured for this account',
          'MFA_MISCONFIGURED',
        );
      }
      const rawChallengeToken = generateOpaqueToken(32);
      const challengeTokenHash = sha256Hex(rawChallengeToken);
      const challengeExpiresAt = new Date(Date.now() + MFA_CHALLENGE_TTL_MS);
      await this.prisma.$transaction([
        this.prisma.user.update({
          where: { id: user.id },
          data: { failedLoginAttempts: 0, lockedUntil: null },
        }),
        this.prisma.mfaChallenge.deleteMany({
          where: {
            userId: user.id,
            OR: [{ expiresAt: { lt: new Date() } }, { consumedAt: { not: null } }],
          },
        }),
        this.prisma.mfaChallenge.updateMany({
          where: { userId: user.id, consumedAt: null },
          data: { consumedAt: new Date() },
        }),
        this.prisma.mfaChallenge.create({
          data: {
            userId: user.id,
            tokenHash: challengeTokenHash,
            expiresAt: challengeExpiresAt,
          },
        }),
      ]);

      await this.audit.record({
        actorId: user.id,
        action: 'AUTH_MFA_CHALLENGE_ISSUED',
        entityType: 'User',
        entityId: user.id,
        ipAddress: meta.ipAddress,
      });

      return {
        mfaRequired: true as const,
        challengeToken: rawChallengeToken,
        expiresAt: challengeExpiresAt,
      };
    }

    const rawSessionToken = generateOpaqueToken(32);
    const tokenHash = sha256Hex(rawSessionToken);
    const csrfSecret = generateOpaqueToken(24);
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: 0,
          lockedUntil: null,
          lastLoginAt: new Date(),
        },
      }),
      this.prisma.session.create({
        data: {
          userId: user.id,
          tokenHash,
          csrfSecret,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
          expiresAt,
        },
      }),
    ]);

    await this.audit.record({
      actorId: user.id,
      action: 'AUTH_LOGIN_SUCCESS',
      entityType: 'User',
      entityId: user.id,
      ipAddress: meta.ipAddress,
    });

    return {
      mfaRequired: false as const,
      rawSessionToken,
      csrfSecret,
      expiresAt,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        email: user.email,
      },
    };
  }

  private async requireActiveUser(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt || user.accountStatus !== 'ACTIVE') {
      throw new UnauthorizedError('Authentication required');
    }
    return user;
  }

  private async resolveSecondFactor(
    user: { id: string; mfaSecret: string | null; mfaLastUsedStep: number | null },
    code: string,
  ): Promise<SecondFactorResult | null> {
    if (!user.mfaSecret) return null;
    const trimmed = code.trim();
    const digits = trimmed.replace(/\s+/g, '');
    if (/^\d{6}$/.test(digits)) {
      let secret: string;
      try {
        secret = decryptSecret(user.mfaSecret, this.mfaKeyHex);
      } catch {
        return null;
      }
      const step = verifyTotp(secret, digits);
      if (step === null) return null;
      if (user.mfaLastUsedStep !== null && step <= user.mfaLastUsedStep) {
        return null;
      }
      return { method: 'TOTP', step };
    }

    if (normalizeRecoveryCode(trimmed).length !== 10) return null;
    const codeHash = hashRecoveryCode(trimmed, this.mfaKeyHex);
    const row = await this.prisma.mfaRecoveryCode.findUnique({ where: { codeHash } });
    if (!row || row.userId !== user.id || row.usedAt) return null;
    return { method: 'RECOVERY_CODE', recoveryCodeId: row.id };
  }

  async verifyMfaLogin(
    input: { challengeToken: string; code: string },
    meta: { ipAddress?: string; userAgent?: string },
  ) {
    const challenge = await this.prisma.mfaChallenge.findUnique({
      where: { tokenHash: sha256Hex(input.challengeToken) },
      include: { user: true },
    });
    const now = Date.now();
    const invalidChallengeMessage =
      'Verification session is invalid or has expired. Sign in again.';

    if (
      !challenge ||
      challenge.consumedAt ||
      challenge.expiresAt.getTime() <= now ||
      challenge.attempts >= MFA_CHALLENGE_MAX_ATTEMPTS
    ) {
      throw new UnauthorizedError(invalidChallengeMessage, 'MFA_CHALLENGE_INVALID');
    }

    const user = challenge.user;
    if (
      !user ||
      user.deletedAt ||
      user.accountStatus !== 'ACTIVE' ||
      !user.mfaEnabled ||
      !user.mfaSecret
    ) {
      throw new UnauthorizedError(invalidChallengeMessage, 'MFA_CHALLENGE_INVALID');
    }

    const factor = await this.resolveSecondFactor(user, input.code);
    if (!factor) {
      const nextAttempts = challenge.attempts + 1;
      await this.prisma.mfaChallenge.update({
        where: { id: challenge.id },
        data: { attempts: nextAttempts },
      });
      await this.audit.record({
        actorId: user.id,
        action: 'AUTH_MFA_FAILED',
        entityType: 'User',
        entityId: user.id,
        metadata: { attempts: nextAttempts },
        ipAddress: meta.ipAddress,
      });
      if (nextAttempts >= MFA_CHALLENGE_MAX_ATTEMPTS) {
        throw new UnauthorizedError(
          'Too many invalid verification codes. Sign in again.',
          'MFA_CHALLENGE_LOCKED',
        );
      }
      throw new UnauthorizedError('Invalid verification code', 'MFA_INVALID_CODE');
    }

    const rawSessionToken = generateOpaqueToken(32);
    const tokenHash = sha256Hex(rawSessionToken);
    const csrfSecret = generateOpaqueToken(24);
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    const method = await this.prisma.$transaction(async (tx) => {
      const consumedChallenge = await tx.mfaChallenge.updateMany({
        where: {
          id: challenge.id,
          consumedAt: null,
          expiresAt: { gt: new Date() },
          attempts: { lt: MFA_CHALLENGE_MAX_ATTEMPTS },
        },
        data: { consumedAt: new Date() },
      });
      if (consumedChallenge.count !== 1) {
        throw new UnauthorizedError(invalidChallengeMessage, 'MFA_CHALLENGE_INVALID');
      }

      if (factor.method === 'TOTP') {
        const claimed = await tx.user.updateMany({
          where: {
            id: user.id,
            OR: [{ mfaLastUsedStep: null }, { mfaLastUsedStep: { lt: factor.step } }],
          },
          data: {
            mfaLastUsedStep: factor.step,
            lastLoginAt: new Date(),
            failedLoginAttempts: 0,
            lockedUntil: null,
          },
        });
        if (claimed.count !== 1) {
          throw new UnauthorizedError('Invalid verification code', 'MFA_INVALID_CODE');
        }
      } else {
        const consumedCode = await tx.mfaRecoveryCode.updateMany({
          where: { id: factor.recoveryCodeId, userId: user.id, usedAt: null },
          data: { usedAt: new Date() },
        });
        if (consumedCode.count !== 1) {
          throw new UnauthorizedError('Invalid verification code', 'MFA_INVALID_CODE');
        }
        await tx.user.update({
          where: { id: user.id },
          data: { lastLoginAt: new Date(), failedLoginAttempts: 0, lockedUntil: null },
        });
      }

      await tx.session.create({
        data: {
          userId: user.id,
          tokenHash,
          csrfSecret,
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
          expiresAt,
        },
      });

      await tx.mfaChallenge.updateMany({
        where: { userId: user.id, consumedAt: null, id: { not: challenge.id } },
        data: { consumedAt: new Date() },
      });

      return factor.method;
    });

    await this.audit.record({
      actorId: user.id,
      action: 'AUTH_MFA_VERIFIED',
      entityType: 'User',
      entityId: user.id,
      metadata: { method },
      ipAddress: meta.ipAddress,
    });
    await this.audit.record({
      actorId: user.id,
      action: 'AUTH_LOGIN_SUCCESS',
      entityType: 'User',
      entityId: user.id,
      metadata: { mfa: true },
      ipAddress: meta.ipAddress,
    });

    return {
      rawSessionToken,
      csrfSecret,
      expiresAt,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        email: user.email,
      },
    };
  }

  async getMfaStatus(userId: string) {
    const user = await this.requireActiveUser(userId);
    const recoveryCodesRemaining = user.mfaEnabled
      ? await this.prisma.mfaRecoveryCode.count({
          where: { userId: user.id, usedAt: null },
        })
      : 0;
    return {
      enabled: user.mfaEnabled,
      enabledAt: user.mfaEnabledAt,
      recoveryCodesRemaining,
    };
  }

  async beginMfaSetup(userId: string, password: string, meta: { ipAddress?: string }) {
    const user = await this.requireActiveUser(userId);
    if (user.mfaEnabled) {
      throw new ConflictError(
        'Two-factor authentication is already enabled. Disable it before setting up again.',
        'MFA_ALREADY_ENABLED',
      );
    }
    if (!(await verifyPassword(user.passwordHash, password))) {
      await this.audit.record({
        actorId: user.id,
        action: 'AUTH_MFA_SETUP_FAILED',
        entityType: 'User',
        entityId: user.id,
        metadata: { reason: 'INVALID_PASSWORD' },
        ipAddress: meta.ipAddress,
      });
      throw new UnauthorizedError('Invalid password', 'INVALID_PASSWORD');
    }

    const secret = generateTotpSecret();
    const encryptedSecret = encryptSecret(secret, this.mfaKeyHex);
    const expiresAt = new Date(Date.now() + MFA_PENDING_TTL_MS);
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        mfaPendingSecret: encryptedSecret,
        mfaPendingExpiresAt: expiresAt,
      },
    });

    const otpauthUri = buildOtpAuthUri({ secret, accountName: user.email });
    const qrDataUrl = buildQrDataUrl(otpauthUri);

    await this.audit.record({
      actorId: user.id,
      action: 'AUTH_MFA_SETUP_STARTED',
      entityType: 'User',
      entityId: user.id,
      ipAddress: meta.ipAddress,
    });

    return { secret, otpauthUri, qrDataUrl, expiresAt };
  }

  async enableMfa(userId: string, code: string, meta: { ipAddress?: string }) {
    const user = await this.requireActiveUser(userId);
    if (user.mfaEnabled) {
      throw new ConflictError('Two-factor authentication is already enabled', 'MFA_ALREADY_ENABLED');
    }
    if (
      !user.mfaPendingSecret ||
      !user.mfaPendingExpiresAt ||
      user.mfaPendingExpiresAt.getTime() <= Date.now()
    ) {
      throw new BadRequestError(
        'Two-factor setup has expired. Start setup again.',
        'MFA_SETUP_EXPIRED',
      );
    }

    let pendingSecret: string;
    try {
      pendingSecret = decryptSecret(user.mfaPendingSecret, this.mfaKeyHex);
    } catch {
      throw new BadRequestError(
        'Two-factor setup has expired. Start setup again.',
        'MFA_SETUP_EXPIRED',
      );
    }

    const matchedStep = verifyTotp(pendingSecret, code);
    if (matchedStep === null) {
      await this.audit.record({
        actorId: user.id,
        action: 'AUTH_MFA_ENABLE_FAILED',
        entityType: 'User',
        entityId: user.id,
        metadata: { reason: 'INVALID_CODE' },
        ipAddress: meta.ipAddress,
      });
      throw new BadRequestError('Invalid verification code', 'MFA_INVALID_CODE');
    }

    const recoveryCodes = generateRecoveryCodes(MFA_RECOVERY_CODE_COUNT);
    const encryptedPendingSecret = user.mfaPendingSecret;

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.updateMany({
        where: {
          id: user.id,
          mfaEnabled: false,
          mfaPendingSecret: encryptedPendingSecret,
        },
        data: {
          mfaEnabled: true,
          mfaSecret: encryptedPendingSecret,
          mfaPendingSecret: null,
          mfaPendingExpiresAt: null,
          mfaEnabledAt: new Date(),
          mfaLastUsedStep: null,
        },
      });
      if (updated.count !== 1) {
        throw new ConflictError(
          'Two-factor authentication state changed. Reload and retry.',
          'MFA_CONFLICT',
        );
      }
      await tx.mfaRecoveryCode.deleteMany({ where: { userId: user.id } });
      for (const recoveryCode of recoveryCodes) {
        await tx.mfaRecoveryCode.create({
          data: {
            userId: user.id,
            codeHash: hashRecoveryCode(recoveryCode, this.mfaKeyHex),
          },
        });
      }
    });

    await this.audit.record({
      actorId: user.id,
      action: 'AUTH_MFA_ENABLED',
      entityType: 'User',
      entityId: user.id,
      metadata: { recoveryCodes: recoveryCodes.length },
      ipAddress: meta.ipAddress,
    });

    return { enabled: true, recoveryCodes };
  }

  async disableMfa(
    userId: string,
    input: { password: string; code: string },
    meta: { ipAddress?: string },
  ) {
    const user = await this.requireActiveUser(userId);
    if (!user.mfaEnabled || !user.mfaSecret) {
      throw new BadRequestError('Two-factor authentication is not enabled', 'MFA_NOT_ENABLED');
    }
    if (!(await verifyPassword(user.passwordHash, input.password))) {
      await this.audit.record({
        actorId: user.id,
        action: 'AUTH_MFA_DISABLE_FAILED',
        entityType: 'User',
        entityId: user.id,
        metadata: { reason: 'INVALID_PASSWORD' },
        ipAddress: meta.ipAddress,
      });
      throw new UnauthorizedError('Invalid password', 'INVALID_PASSWORD');
    }
    const factor = await this.resolveSecondFactor(user, input.code);
    if (!factor) {
      await this.audit.record({
        actorId: user.id,
        action: 'AUTH_MFA_DISABLE_FAILED',
        entityType: 'User',
        entityId: user.id,
        metadata: { reason: 'INVALID_CODE' },
        ipAddress: meta.ipAddress,
      });
      throw new BadRequestError('Invalid verification code', 'MFA_INVALID_CODE');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          mfaEnabled: false,
          mfaSecret: null,
          mfaPendingSecret: null,
          mfaPendingExpiresAt: null,
          mfaLastUsedStep: null,
          mfaEnabledAt: null,
        },
      });
      await tx.mfaRecoveryCode.deleteMany({ where: { userId: user.id } });
      await tx.mfaChallenge.updateMany({
        where: { userId: user.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
    });

    await this.audit.record({
      actorId: user.id,
      action: 'AUTH_MFA_DISABLED',
      entityType: 'User',
      entityId: user.id,
      metadata: { method: factor.method },
      ipAddress: meta.ipAddress,
    });

    return { enabled: false };
  }

  async regenerateRecoveryCodes(
    userId: string,
    input: { password: string; code: string },
    meta: { ipAddress?: string },
  ) {
    const user = await this.requireActiveUser(userId);
    if (!user.mfaEnabled || !user.mfaSecret) {
      throw new BadRequestError('Two-factor authentication is not enabled', 'MFA_NOT_ENABLED');
    }
    if (!(await verifyPassword(user.passwordHash, input.password))) {
      await this.audit.record({
        actorId: user.id,
        action: 'AUTH_MFA_RECOVERY_CODES_FAILED',
        entityType: 'User',
        entityId: user.id,
        metadata: { reason: 'INVALID_PASSWORD' },
        ipAddress: meta.ipAddress,
      });
      throw new UnauthorizedError('Invalid password', 'INVALID_PASSWORD');
    }
    const factor = await this.resolveSecondFactor(user, input.code);
    if (!factor) {
      await this.audit.record({
        actorId: user.id,
        action: 'AUTH_MFA_RECOVERY_CODES_FAILED',
        entityType: 'User',
        entityId: user.id,
        metadata: { reason: 'INVALID_CODE' },
        ipAddress: meta.ipAddress,
      });
      throw new BadRequestError('Invalid verification code', 'MFA_INVALID_CODE');
    }

    const recoveryCodes = generateRecoveryCodes(MFA_RECOVERY_CODE_COUNT);
    await this.prisma.$transaction(async (tx) => {
      if (factor.method === 'TOTP') {
        const claimed = await tx.user.updateMany({
          where: {
            id: user.id,
            OR: [{ mfaLastUsedStep: null }, { mfaLastUsedStep: { lt: factor.step } }],
          },
          data: { mfaLastUsedStep: factor.step },
        });
        if (claimed.count !== 1) {
          throw new ConflictError(
            'Verification code was already used. Retry with a new code.',
            'MFA_CODE_USED',
          );
        }
      } else {
        const consumed = await tx.mfaRecoveryCode.updateMany({
          where: { id: factor.recoveryCodeId, userId: user.id, usedAt: null },
          data: { usedAt: new Date() },
        });
        if (consumed.count !== 1) {
          throw new ConflictError('Recovery code was already used.', 'MFA_CODE_USED');
        }
      }
      await tx.mfaRecoveryCode.deleteMany({ where: { userId: user.id } });
      for (const recoveryCode of recoveryCodes) {
        await tx.mfaRecoveryCode.create({
          data: {
            userId: user.id,
            codeHash: hashRecoveryCode(recoveryCode, this.mfaKeyHex),
          },
        });
      }
    });

    await this.audit.record({
      actorId: user.id,
      action: 'AUTH_MFA_RECOVERY_CODES_REGENERATED',
      entityType: 'User',
      entityId: user.id,
      metadata: { recoveryCodes: recoveryCodes.length, method: factor.method },
      ipAddress: meta.ipAddress,
    });

    return { recoveryCodes };
  }

  async logout(sessionId: string, userId: string, ipAddress?: string) {
    await this.prisma.session.update({
      where: { id: sessionId },
      data: { revokedAt: new Date() },
    });

    await this.audit.record({
      actorId: userId,
      action: 'AUTH_LOGOUT',
      entityType: 'Session',
      entityId: sessionId,
      ipAddress,
    });
  }

  async forgotPassword(email: string, ipAddress?: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.accountStatus !== 'ACTIVE' || user.deletedAt) {
      // Anti-enumeration: identical response regardless of whether account exists
      return { requested: true };
    }

    const rawToken = generateOpaqueToken(32);
    const tokenHash = sha256Hex(rawToken);

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        passwordResetTokenHash: tokenHash,
        passwordResetExpiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
      },
    });

    if (this.isNonProduction) {
      this.devOutbox.passwordResetTokens.set(user.email, rawToken);
    }

    await this.audit.record({
      actorId: user.id,
      action: 'AUTH_PASSWORD_RESET_REQUESTED',
      entityType: 'User',
      entityId: user.id,
      ipAddress,
    });

    return { requested: true };
  }

  async resetPassword(token: string, newPassword: string, ipAddress?: string) {
    const tokenHash = sha256Hex(token);
    const user = await this.prisma.user.findFirst({
      where: {
        passwordResetTokenHash: tokenHash,
        passwordResetExpiresAt: { gt: new Date() },
      },
    });

    if (!user) {
      throw new BadRequestError('Password reset token is invalid or expired', 'INVALID_TOKEN');
    }

    const newHash = await hashPassword(newPassword);

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: user.id },
        data: {
          passwordHash: newHash,
          passwordResetTokenHash: null,
          passwordResetExpiresAt: null,
          failedLoginAttempts: 0,
          lockedUntil: null,
        },
      }),
      // Revoke every existing session on credential reset
      this.prisma.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await this.audit.record({
      actorId: user.id,
      action: 'AUTH_PASSWORD_RESET_COMPLETED',
      entityType: 'User',
      entityId: user.id,
      ipAddress,
    });

    return { reset: true };
  }
}
