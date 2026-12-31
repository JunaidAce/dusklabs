import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { StatusBanner } from '../components/ui/StatusBanner';
import { useAuth } from '../context/AuthContext';
import { ApiClientError } from '../lib/api';

export function LoginPage() {
  const { login, verifyMfa } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = (location.state as { from?: string } | null)?.from ?? '/dashboard';

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [challengeToken, setChallengeToken] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result = await login(identifier, password);
      if (result.mfaRequired && result.challengeToken) {
        setChallengeToken(result.challengeToken);
        setCode('');
        return;
      }
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    if (!challengeToken) return;
    setError(null);
    setSubmitting(true);
    try {
      await verifyMfa(challengeToken, code);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to verify code');
    } finally {
      setSubmitting(false);
    }
  }

  function resetMfaStep() {
    setChallengeToken(null);
    setCode('');
    setError(null);
  }

  return (
    <section className="dl-section" style={{ borderBottom: 'none' }}>
      <div className="dl-container" style={{ maxWidth: '520px' }}>
        <div className="dl-label">OPERATOR ACCESS</div>
        <h1 className="dl-section-title" style={{ marginBottom: '24px' }}>
          SIGN IN
        </h1>

        {error && <StatusBanner kind="error" message={error} />}

        <Card>
          {challengeToken ? (
            <form onSubmit={handleVerify} noValidate>
              <div className="dl-label" style={{ marginBottom: '12px' }}>
                TWO-FACTOR VERIFICATION
              </div>
              <p
                style={{
                  color: 'var(--text-ash)',
                  fontSize: '14px',
                  lineHeight: 1.6,
                  marginTop: 0,
                  marginBottom: '20px',
                }}
              >
                Enter the 6-digit code from your authenticator app, or use one of your recovery
                codes.
              </p>
              <Input
                label="AUTHENTICATION CODE"
                type="text"
                autoComplete="one-time-code"
                autoFocus
                placeholder="123456 or ABCDE-FGHJK"
                hint="Authenticator codes change every 30 seconds. Recovery codes work once."
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
              />
              <Button type="submit" disabled={submitting} style={{ width: '100%', marginTop: '8px' }}>
                {submitting ? 'VERIFYING...' : 'VERIFY & SIGN IN'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={submitting}
                onClick={resetMfaStep}
                style={{ width: '100%', marginTop: '10px' }}
              >
                BACK TO SIGN IN
              </Button>
            </form>
          ) : (
            <form onSubmit={handleSubmit} noValidate>
              <Input
                label="USERNAME OR EMAIL"
                type="text"
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                required
              />
              <Input
                label="PASSWORD"
                type="password"
                autoComplete="current-password"
                hint="3 wrong attempts will lock your account for 15 minutes."
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <Button type="submit" disabled={submitting} style={{ width: '100%', marginTop: '8px' }}>
                {submitting ? 'AUTHENTICATING...' : 'LOGIN'}
              </Button>
            </form>
          )}

          {!challengeToken && (
            <div
              style={{
                marginTop: '24px',
                paddingTop: '16px',
                borderTop: '1px solid var(--border-hairline)',
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: '12px',
                letterSpacing: '0.96px',
                textTransform: 'uppercase',
              }}
            >
              <Link to="/forgot-password">FORGOT PASSWORD</Link>
              <Link to="/register" style={{ color: 'var(--color-gold)' }}>
                CREATE ACCOUNT
              </Link>
            </div>
          )}
        </Card>
      </div>
    </section>
  );
}
