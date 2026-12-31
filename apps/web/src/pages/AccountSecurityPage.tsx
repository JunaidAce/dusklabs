import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { StatusBanner } from '../components/ui/StatusBanner';
import { ApiClientError, apiFetch } from '../lib/api';

interface MfaStatus {
  enabled: boolean;
  enabledAt: string | null;
  recoveryCodesRemaining: number;
}

interface MfaSetupResponse {
  secret: string;
  otpauthUri: string;
  qrDataUrl: string;
  expiresAt: string;
}

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof ApiClientError ? err.message : fallback;
}

export function AccountSecurityPage() {
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [setupPassword, setSetupPassword] = useState('');
  const [setup, setSetup] = useState<MfaSetupResponse | null>(null);
  const [setupCode, setSetupCode] = useState('');
  const [setupBusy, setSetupBusy] = useState(false);
  const [enableBusy, setEnableBusy] = useState(false);

  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [copied, setCopied] = useState(false);

  const [regenPassword, setRegenPassword] = useState('');
  const [regenCode, setRegenCode] = useState('');
  const [regenBusy, setRegenBusy] = useState(false);

  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [disableBusy, setDisableBusy] = useState(false);

  const loadStatus = useCallback(async () => {
    const res = await apiFetch<MfaStatus>('/api/v1/auth/mfa');
    setStatus(res);
  }, []);

  useEffect(() => {
    let active = true;
    apiFetch<MfaStatus>('/api/v1/auth/mfa')
      .then((res) => {
        if (active) setStatus(res);
      })
      .catch((err) => {
        if (active) setError(errorMessage(err, 'Unable to load two-factor status'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleBeginSetup(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setRecoveryCodes(null);
    setSetupBusy(true);
    try {
      const res = await apiFetch<MfaSetupResponse>('/api/v1/auth/mfa/setup', {
        method: 'POST',
        body: JSON.stringify({ password: setupPassword }),
      });
      setSetup(res);
      setSetupCode('');
      setSetupPassword('');
    } catch (err) {
      setError(errorMessage(err, 'Unable to start two-factor setup'));
    } finally {
      setSetupBusy(false);
    }
  }

  async function handleEnable(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setEnableBusy(true);
    try {
      const res = await apiFetch<{ enabled: boolean; recoveryCodes: string[] }>(
        '/api/v1/auth/mfa/enable',
        {
          method: 'POST',
          body: JSON.stringify({ code: setupCode }),
        },
      );
      setSetup(null);
      setSetupCode('');
      setRecoveryCodes(res.recoveryCodes);
      setNotice('Two-factor authentication is now enabled.');
      await loadStatus();
    } catch (err) {
      setError(errorMessage(err, 'Unable to enable two-factor authentication'));
    } finally {
      setEnableBusy(false);
    }
  }

  async function handleRegenerate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setRecoveryCodes(null);
    setRegenBusy(true);
    try {
      const res = await apiFetch<{ recoveryCodes: string[] }>(
        '/api/v1/auth/mfa/recovery-codes/regenerate',
        {
          method: 'POST',
          body: JSON.stringify({ password: regenPassword, code: regenCode }),
        },
      );
      setRecoveryCodes(res.recoveryCodes);
      setRegenPassword('');
      setRegenCode('');
      setNotice('Recovery codes regenerated. Previous codes no longer work.');
      await loadStatus();
    } catch (err) {
      setError(errorMessage(err, 'Unable to regenerate recovery codes'));
    } finally {
      setRegenBusy(false);
    }
  }

  async function handleDisable(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setRecoveryCodes(null);
    setDisableBusy(true);
    try {
      await apiFetch('/api/v1/auth/mfa/disable', {
        method: 'POST',
        body: JSON.stringify({ password: disablePassword, code: disableCode }),
      });
      setDisablePassword('');
      setDisableCode('');
      setSetup(null);
      setNotice('Two-factor authentication has been disabled.');
      await loadStatus();
    } catch (err) {
      setError(errorMessage(err, 'Unable to disable two-factor authentication'));
    } finally {
      setDisableBusy(false);
    }
  }

  async function handleCopyCodes() {
    if (!recoveryCodes) return;
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Clipboard is unavailable. Select and copy the codes manually.');
    }
  }

  async function handleCopySecret() {
    if (!setup) return;
    try {
      await navigator.clipboard.writeText(setup.secret);
      setNotice('Setup key copied to clipboard.');
    } catch {
      setError('Clipboard is unavailable. Copy the setup key manually.');
    }
  }

  return (
    <section className="dl-section" style={{ borderBottom: 'none' }}>
      <div className="dl-container" style={{ maxWidth: '760px' }}>
        <div className="dl-label">ACCOUNT SECURITY</div>
        <h1 className="dl-section-title" style={{ marginBottom: '24px' }}>
          TWO-FACTOR AUTHENTICATION
        </h1>

        {error && <StatusBanner kind="error" message={error} />}
        {notice && <StatusBanner kind="success" message={notice} />}

        {loading ? (
          <div className="dl-label">LOADING SECURITY STATUS...</div>
        ) : status ? (
          <>
            <Card style={{ marginBottom: '24px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', alignItems: 'center', flexWrap: 'wrap' }}>
                <div>
                  <div className="dl-label">STATUS</div>
                  <div className="dl-feature-title" style={{ marginTop: '8px' }}>
                    {status.enabled ? 'ENABLED' : 'NOT ENABLED'}
                  </div>
                </div>
                <span className={`dl-badge ${status.enabled ? 'dl-badge-gold' : ''}`}>
                  {status.enabled ? 'TOTP ACTIVE' : 'OFF'}
                </span>
              </div>
              <p style={{ color: 'var(--text-ash)', fontSize: '14px', lineHeight: 1.6, marginBottom: status.enabled ? '12px' : 0 }}>
                Protect your account with an authenticator app such as Google Authenticator,
                Authy, 1Password, or Microsoft Authenticator. After you enable it, signing in
                requires your password plus a 6-digit code.
              </p>
              {status.enabled && (
                <div className="dl-label" style={{ marginTop: 0 }}>
                  {status.enabledAt ? `ACTIVE SINCE ${new Date(status.enabledAt).toLocaleString()}` : 'ACTIVE'}
                  {' / '}
                  RECOVERY CODES REMAINING: {status.recoveryCodesRemaining}
                </div>
              )}
            </Card>

            {recoveryCodes && (
              <Card style={{ marginBottom: '24px', borderColor: 'rgba(255, 122, 24, 0.45)' }}>
                <div className="dl-label" style={{ color: 'var(--color-gold)' }}>
                  SAVE YOUR RECOVERY CODES
                </div>
                <p style={{ color: 'var(--text-ash)', fontSize: '14px', lineHeight: 1.6 }}>
                  Each code works once if you lose access to your authenticator app. These codes
                  are shown only once. Store them somewhere safe and offline.
                </p>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                    gap: '8px',
                    margin: '16px 0',
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                    fontSize: '14px',
                    letterSpacing: '1px',
                    color: 'var(--color-white)',
                  }}
                >
                  {recoveryCodes.map((code) => (
                    <span key={code}>{code}</span>
                  ))}
                </div>
                <Button type="button" variant="ghost" onClick={() => void handleCopyCodes()}>
                  {copied ? 'COPIED' : 'COPY CODES'}
                </Button>
              </Card>
            )}

            {!status.enabled && (
              <Card>
                <div className="dl-label" style={{ marginBottom: '12px' }}>
                  SET UP AUTHENTICATOR
                </div>
                {!setup ? (
                  <form onSubmit={handleBeginSetup}>
                    <p style={{ color: 'var(--text-ash)', fontSize: '14px', lineHeight: 1.6, marginTop: 0 }}>
                      Confirm your account password to generate a new authenticator setup key and
                      QR code.
                    </p>
                    <Input
                      id="mfa-setup-password"
                      label="ACCOUNT PASSWORD"
                      type="password"
                      autoComplete="current-password"
                      value={setupPassword}
                      onChange={(e) => setSetupPassword(e.target.value)}
                      required
                    />
                    <Button type="submit" disabled={setupBusy}>
                      {setupBusy ? 'GENERATING...' : 'SET UP AUTHENTICATOR'}
                    </Button>
                  </form>
                ) : (
                  <div>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                        gap: '24px',
                        alignItems: 'start',
                      }}
                    >
                      <div>
                        <div className="dl-label" style={{ marginBottom: '8px' }}>
                          SCAN QR CODE
                        </div>
                        <img
                          src={setup.qrDataUrl}
                          alt="QR code for adding StrawLabs to an authenticator app"
                          width={220}
                          height={220}
                          style={{ background: '#fff', padding: '10px', borderRadius: '2px', display: 'block' }}
                        />
                      </div>
                      <div>
                        <div className="dl-label" style={{ marginBottom: '8px' }}>
                          OR ENTER SETUP KEY MANUALLY
                        </div>
                        <div
                          style={{
                            padding: '10px 12px',
                            border: '1px solid var(--border-hairline)',
                            background: 'rgba(8, 7, 11, 0.6)',
                            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                            fontSize: '14px',
                            letterSpacing: '1.5px',
                            wordBreak: 'break-all',
                            marginBottom: '10px',
                          }}
                        >
                          {setup.secret}
                        </div>
                        <Button type="button" variant="ghost" onClick={() => void handleCopySecret()}>
                          COPY SETUP KEY
                        </Button>
                        <p style={{ color: 'var(--text-ash)', fontSize: '13px', lineHeight: 1.6 }}>
                          Choose time-based (TOTP) in your authenticator app. The setup key
                          expires at {new Date(setup.expiresAt).toLocaleTimeString()}.
                        </p>
                      </div>
                    </div>

                    <form onSubmit={handleEnable} style={{ marginTop: '20px' }}>
                      <Input
                        id="mfa-setup-code"
                        label="6-DIGIT CODE FROM YOUR AUTHENTICATOR"
                        type="text"
                        autoComplete="one-time-code"
                        placeholder="123456"
                        hint="Enter the current code shown in your authenticator app to finish enabling."
                        value={setupCode}
                        onChange={(e) => setSetupCode(e.target.value)}
                        required
                      />
                      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                        <Button type="submit" disabled={enableBusy}>
                          {enableBusy ? 'VERIFYING...' : 'VERIFY & ENABLE'}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={enableBusy}
                          onClick={() => {
                            setSetup(null);
                            setSetupCode('');
                          }}
                        >
                          CANCEL
                        </Button>
                      </div>
                    </form>
                  </div>
                )}
              </Card>
            )}

            {status.enabled && (
              <>
                <Card style={{ marginBottom: '24px' }}>
                  <div className="dl-label" style={{ marginBottom: '12px' }}>
                    REGENERATE RECOVERY CODES
                  </div>
                  <p style={{ color: 'var(--text-ash)', fontSize: '14px', lineHeight: 1.6, marginTop: 0 }}>
                    Replace all recovery codes with a fresh set. Old codes stop working
                    immediately.
                  </p>
                  <form onSubmit={handleRegenerate}>
                    <Input
                      id="mfa-regen-password"
                      label="ACCOUNT PASSWORD"
                      type="password"
                      autoComplete="current-password"
                      value={regenPassword}
                      onChange={(e) => setRegenPassword(e.target.value)}
                      required
                    />
                    <Input
                      id="mfa-regen-code"
                      label="AUTHENTICATOR OR RECOVERY CODE"
                      type="text"
                      autoComplete="one-time-code"
                      placeholder="123456"
                      value={regenCode}
                      onChange={(e) => setRegenCode(e.target.value)}
                      required
                    />
                    <Button type="submit" disabled={regenBusy}>
                      {regenBusy ? 'GENERATING...' : 'REGENERATE RECOVERY CODES'}
                    </Button>
                  </form>
                </Card>

                <Card>
                  <div className="dl-label" style={{ marginBottom: '12px' }}>
                    DISABLE TWO-FACTOR AUTHENTICATION
                  </div>
                  <p style={{ color: 'var(--text-ash)', fontSize: '14px', lineHeight: 1.6, marginTop: 0 }}>
                    Disabling removes the second factor from sign-in and deletes all recovery
                    codes.
                  </p>
                  <form onSubmit={handleDisable}>
                    <Input
                      id="mfa-disable-password"
                      label="ACCOUNT PASSWORD"
                      type="password"
                      autoComplete="current-password"
                      value={disablePassword}
                      onChange={(e) => setDisablePassword(e.target.value)}
                      required
                    />
                    <Input
                      id="mfa-disable-code"
                      label="AUTHENTICATOR OR RECOVERY CODE"
                      type="text"
                      autoComplete="one-time-code"
                      placeholder="123456"
                      value={disableCode}
                      onChange={(e) => setDisableCode(e.target.value)}
                      required
                    />
                    <Button type="submit" variant="ghost" disabled={disableBusy}>
                      {disableBusy ? 'DISABLING...' : 'DISABLE TWO-FACTOR AUTHENTICATION'}
                    </Button>
                  </form>
                </Card>
              </>
            )}
          </>
        ) : null}
      </div>
    </section>
  );
}
