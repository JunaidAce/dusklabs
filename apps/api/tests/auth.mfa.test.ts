import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import {
  base32Decode,
  base32Encode,
  generateTotp,
  TOTP_PERIOD_SECONDS,
  verifyTotp,
} from '../src/utils/mfa.js';

function extractCookie(setCookieHeader: string | string[] | undefined): string {
  const raw = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!raw) return '';
  return raw.split(';')[0] ?? '';
}

function currentStep(offset = 0): number {
  return Math.floor(Date.now() / 1000 / TOTP_PERIOD_SECONDS) + offset;
}

function advanceStep(steps = 1): void {
  vi.setSystemTime(new Date(Date.now() + steps * TOTP_PERIOD_SECONDS * 1000));
}

describe('TOTP primitives', () => {
  it('matches the RFC 6238 SHA-1 test vector and round-trips base32', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890', 'ascii'));
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode('gezd gnbv gy3t qojq gezd gnbv gy3t qojq').toString('ascii')).toBe(
      '12345678901234567890',
    );
    expect(generateTotp(secret, 1, 8)).toBe('94287082');
    expect(generateTotp(secret, 1)).toBe('287082');
    expect(verifyTotp(secret, '287082', { nowMs: 59_000, window: 0 })).toBe(1);
    expect(verifyTotp(secret, '000000', { nowMs: 59_000, window: 0 })).toBeNull();
  });
});

describe('Multi-Factor Authentication (TOTP + recovery codes)', () => {
  const prisma = new PrismaClient();
  const suffix = Date.now().toString(36);
  const env = loadEnv({
    NODE_ENV: 'test',
    SESSION_SECRET: 'test-session-secret-with-more-than-32-chars-0001',
    FLAG_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    FLAG_HMAC_PEPPER: 'test-flag-pepper-with-more-than-32-chars-00001',
    DATABASE_URL: process.env.DATABASE_URL ?? 'file:./dev.db',
  });

  let appCtx: Awaited<ReturnType<typeof buildApp>>;
  const createdUserIds: string[] = [];

  const email = `mfa_${suffix}@strawlabs.local`;
  const username = `mfa_${suffix}`;
  const password = 'MfaPassword#2026!Strong';

  let cookie = '';
  let csrfToken = '';
  let secret = '';

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date());
    await prisma.$connect();
    appCtx = await buildApp({ env, prisma, authRateLimitMax: 200 });

    const regRes = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { username, displayName: 'MFA Tester', email, password },
    });
    expect(regRes.statusCode).toBe(201);
    createdUserIds.push(regRes.json().user.id);

    const verifyToken = appCtx.authService.devOutbox.emailVerifyTokens.get(email);
    expect(verifyToken).toBeDefined();
    const verifyRes = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email',
      payload: { token: verifyToken },
    });
    expect(verifyRes.statusCode).toBe(200);

    const loginRes = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: username, password },
    });
    expect(loginRes.statusCode).toBe(200);
    expect(loginRes.json().mfaRequired).toBe(false);
    cookie = extractCookie(loginRes.headers['set-cookie']);
    csrfToken = loginRes.json().csrfToken;
    expect(cookie).not.toBe('');
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await appCtx.app.close();
    await prisma.$disconnect();
    vi.useRealTimers();
  });

  it('requires authentication and CSRF to view or change MFA settings', async () => {
    const noAuth = await appCtx.app.inject({ method: 'GET', url: '/api/v1/auth/mfa' });
    expect(noAuth.statusCode).toBe(401);

    const noCsrf = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/setup',
      headers: { cookie },
      payload: { password },
    });
    expect(noCsrf.statusCode).toBe(403);

    const statusRes = await appCtx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/mfa',
      headers: { cookie },
    });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json()).toMatchObject({ enabled: false, recoveryCodesRemaining: 0 });
  });

  it('rejects setup with a wrong password and never accepts enable before setup', async () => {
    const wrongPw = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/setup',
      headers: { cookie, 'x-csrf-token': csrfToken },
      payload: { password: 'NotThePassword#1!' },
    });
    expect(wrongPw.statusCode).toBe(401);

    const enableEarly = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/enable',
      headers: { cookie, 'x-csrf-token': csrfToken },
      payload: { code: '123456' },
    });
    expect(enableEarly.statusCode).toBe(400);
    expect(enableEarly.json().error.code).toBe('MFA_SETUP_EXPIRED');
  });

  it('begins setup and requires a valid TOTP code to enable', async () => {
    const setupRes = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/setup',
      headers: { cookie, 'x-csrf-token': csrfToken },
      payload: { password },
    });
    expect(setupRes.statusCode).toBe(200);
    const setup = setupRes.json();
    expect(setup.secret).toMatch(/^[A-Z2-7]+$/);
    expect(setup.otpauthUri).toContain('otpauth://totp/StrawLabs:');
    expect(setup.otpauthUri).toContain(`secret=${setup.secret}`);
    expect(setup.qrDataUrl).toMatch(/^data:image\/svg\+xml/);
    secret = setup.secret;

    const stored = await prisma.user.findUniqueOrThrow({ where: { id: createdUserIds[0]! } });
    expect(stored.mfaPendingSecret).toBeTruthy();
    expect(stored.mfaPendingSecret).not.toContain(secret);

    const badCode = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/enable',
      headers: { cookie, 'x-csrf-token': csrfToken },
      payload: { code: '000000' },
    });
    expect(badCode.statusCode).toBe(400);

    const goodCode = generateTotp(secret, currentStep());
    const enableRes = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/enable',
      headers: { cookie, 'x-csrf-token': csrfToken },
      payload: { code: goodCode },
    });
    expect(enableRes.statusCode).toBe(200);
    const enabled = enableRes.json();
    expect(enabled.enabled).toBe(true);
    expect(enabled.recoveryCodes).toHaveLength(10);
    for (const code of enabled.recoveryCodes) {
      expect(code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);
    }

    const storedAfter = await prisma.user.findUniqueOrThrow({ where: { id: createdUserIds[0]! } });
    expect(storedAfter.mfaEnabled).toBe(true);
    expect(storedAfter.mfaPendingSecret).toBeNull();
    expect(storedAfter.mfaSecret).toBeTruthy();
    expect(storedAfter.mfaSecret).not.toContain(secret);
    expect(await prisma.mfaRecoveryCode.count({ where: { userId: storedAfter.id } })).toBe(10);

    const statusRes = await appCtx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/mfa',
      headers: { cookie },
    });
    expect(statusRes.json()).toMatchObject({ enabled: true, recoveryCodesRemaining: 10 });
  });

  it('requires a second factor on login and never issues a session after the password step', async () => {
    const res = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: username, password },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.mfaRequired).toBe(true);
    expect(body.challengeToken).toBeTypeOf('string');
    expect(body.user).toBeUndefined();
    expect(body.csrfToken).toBeUndefined();
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('rejects invalid codes, locks the challenge after 5 failures, and rejects the valid code afterward', async () => {
    const loginRes = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: username, password },
    });
    const { challengeToken } = loginRes.json();

    for (let attempt = 1; attempt <= 4; attempt++) {
      const bad = await appCtx.app.inject({
        method: 'POST',
        url: '/api/v1/auth/login/mfa',
        payload: { challengeToken, code: '000000' },
      });
      expect(bad.statusCode).toBe(401);
      expect(bad.json().error.code).toBe('MFA_INVALID_CODE');
    }

    const fifth = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login/mfa',
      payload: { challengeToken, code: '000000' },
    });
    expect(fifth.statusCode).toBe(401);
    expect(fifth.json().error.code).toBe('MFA_CHALLENGE_LOCKED');

    const afterLock = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login/mfa',
      payload: { challengeToken, code: generateTotp(secret, currentStep()) },
    });
    expect(afterLock.statusCode).toBe(401);
    expect(afterLock.json().error.code).toBe('MFA_CHALLENGE_INVALID');
  });

  it('completes login with a valid TOTP code, sets an HttpOnly session cookie, and blocks replay', async () => {
    const loginRes = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: username, password },
    });
    const supersededToken = loginRes.json().challengeToken;
    const secondLogin = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: username, password },
    });
    const { challengeToken } = secondLogin.json();
    const code = generateTotp(secret, currentStep());

    const superseded = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login/mfa',
      payload: { challengeToken: supersededToken, code },
    });
    expect(superseded.statusCode).toBe(401);
    expect(superseded.json().error.code).toBe('MFA_CHALLENGE_INVALID');

    const verifyRes = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login/mfa',
      payload: { challengeToken, code },
    });
    expect(verifyRes.statusCode).toBe(200);
    expect(String(verifyRes.headers['set-cookie']).toLowerCase()).toContain('httponly');
    expect(verifyRes.json().mfaRequired).toBe(false);
    expect(verifyRes.json().user.username).toBe(username);
    expect(verifyRes.json().csrfToken).toBeTypeOf('string');

    const newCookie = extractCookie(verifyRes.headers['set-cookie']);
    const meRes = await appCtx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: newCookie },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().user.username).toBe(username);

    // Reusing the same challenge is rejected
    const reuseChallenge = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login/mfa',
      payload: { challengeToken, code },
    });
    expect(reuseChallenge.statusCode).toBe(401);
    expect(reuseChallenge.json().error.code).toBe('MFA_CHALLENGE_INVALID');

    // Reusing the same TOTP time-step on a fresh challenge is rejected
    const replayLogin = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: username, password },
    });
    const replayAttempt = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login/mfa',
      payload: { challengeToken: replayLogin.json().challengeToken, code },
    });
    expect(replayAttempt.statusCode).toBe(401);
    expect(replayAttempt.json().error.code).toBe('MFA_INVALID_CODE');

    // A code from the next time-step is accepted
    advanceStep(1);
    const freshLogin = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: username, password },
    });
    const freshVerify = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login/mfa',
      payload: {
        challengeToken: freshLogin.json().challengeToken,
        code: generateTotp(secret, currentStep()),
      },
    });
    expect(freshVerify.statusCode).toBe(200);
  });

  it('consumes recovery codes once and invalidates the rest on regeneration', async () => {
    advanceStep(1);
    const regenInitial = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/recovery-codes/regenerate',
      headers: { cookie, 'x-csrf-token': csrfToken },
      payload: { password, code: generateTotp(secret, currentStep()) },
    });
    expect(regenInitial.statusCode).toBe(200);
    const codes: string[] = regenInitial.json().recoveryCodes;
    expect(codes).toHaveLength(10);

    const loginWithRecovery = async (code: string) => {
      const start = await appCtx.app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { identifier: username, password },
      });
      return appCtx.app.inject({
        method: 'POST',
        url: '/api/v1/auth/login/mfa',
        payload: { challengeToken: start.json().challengeToken, code },
      });
    };

    const first = await loginWithRecovery(codes[0]!.toLowerCase());
    expect(first.statusCode).toBe(200);
    expect(extractCookie(first.headers['set-cookie'])).not.toBe('');

    const reused = await loginWithRecovery(codes[0]!);
    expect(reused.statusCode).toBe(401);

    const statusRes = await appCtx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/mfa',
      headers: { cookie },
    });
    expect(statusRes.json().recoveryCodesRemaining).toBe(9);

    const regen = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/recovery-codes/regenerate',
      headers: { cookie, 'x-csrf-token': csrfToken },
      payload: { password, code: codes[1]! },
    });
    expect(regen.statusCode).toBe(200);
    const replacement: string[] = regen.json().recoveryCodes;
    for (const code of replacement) {
      expect(codes).not.toContain(code);
    }

    const oldCodeAttempt = await loginWithRecovery(codes[2]!);
    expect(oldCodeAttempt.statusCode).toBe(401);

    const newCodeAttempt = await loginWithRecovery(replacement[0]!);
    expect(newCodeAttempt.statusCode).toBe(200);
  });

  it('requires password and a valid second factor to disable, then restores password-only login', async () => {
    advanceStep(1);
    const wrongPassword = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/disable',
      headers: { cookie, 'x-csrf-token': csrfToken },
      payload: { password: 'WrongPassword#1!', code: generateTotp(secret, currentStep()) },
    });
    expect(wrongPassword.statusCode).toBe(401);

    const wrongCode = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/disable',
      headers: { cookie, 'x-csrf-token': csrfToken },
      payload: { password, code: 'ABCDE-FGHJK' },
    });
    expect(wrongCode.statusCode).toBe(400);

    const disableRes = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/mfa/disable',
      headers: { cookie, 'x-csrf-token': csrfToken },
      payload: { password, code: generateTotp(secret, currentStep()) },
    });
    expect(disableRes.statusCode).toBe(200);
    expect(disableRes.json()).toEqual({ enabled: false });

    const stored = await prisma.user.findUniqueOrThrow({ where: { id: createdUserIds[0]! } });
    expect(stored.mfaEnabled).toBe(false);
    expect(stored.mfaSecret).toBeNull();
    expect(await prisma.mfaRecoveryCode.count({ where: { userId: stored.id } })).toBe(0);

    const loginRes = await appCtx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { identifier: username, password },
    });
    expect(loginRes.statusCode).toBe(200);
    expect(loginRes.json().mfaRequired).toBe(false);
    expect(loginRes.json().user.username).toBe(username);
    expect(extractCookie(loginRes.headers['set-cookie'])).not.toBe('');
  });
});
