import { useCallback, useEffect, useState } from 'react';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { StatusBanner } from '../components/ui/StatusBanner';
import { useAuth } from '../context/AuthContext';
import { ApiClientError, apiFetch } from '../lib/api';

interface SitePageItem {
  id: string;
  slug: string;
  title: string;
  isPublished: boolean;
  sortOrder: number;
  updatedAt: string;
  updatedBy?: { username: string } | null;
}

const EMPTY_FORM = { id: '', slug: '', title: '', content: '', isPublished: true, sortOrder: 0 };

export function AdminPagesPage() {
  const { user } = useAuth();
  const canManage = Boolean(user?.permissions.includes('platform:settings:manage'));
  const [pages, setPages] = useState<SitePageItem[]>([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canManage) { setLoading(false); return; }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ pages: SitePageItem[] }>('/api/v1/admin/pages');
      setPages(res.pages);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load pages');
    } finally {
      setLoading(false);
    }
  }, [canManage]);

  useEffect(() => { void load(); }, [load]);

  async function openPage(id: string) {
    setBusy(true); setError(null); setNotice(null);
    try {
      const res = await apiFetch<{ page: SitePageItem & { content: string } }>(`/api/v1/admin/pages/${id}`);
      setForm({
        id: res.page.id,
        slug: res.page.slug,
        title: res.page.title,
        content: res.page.content,
        isPublished: res.page.isPublished,
        sortOrder: res.page.sortOrder,
      });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load page');
    } finally { setBusy(false); }
  }

  async function savePage(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    try {
      if (form.id) {
        await apiFetch(`/api/v1/admin/pages/${form.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ title: form.title, content: form.content, isPublished: form.isPublished, sortOrder: Number(form.sortOrder) }),
        });
        setNotice('Page updated.');
      } else {
        await apiFetch('/api/v1/admin/pages', {
          method: 'POST',
          body: JSON.stringify({ slug: form.slug, title: form.title, content: form.content, isPublished: form.isPublished, sortOrder: Number(form.sortOrder) }),
        });
        setNotice('Page created.');
      }
      setForm(EMPTY_FORM);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to save page');
    } finally { setBusy(false); }
  }

  async function deletePage() {
    if (!form.id) return;
    if (!window.confirm(`Delete page "${form.slug}"?`)) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      await apiFetch(`/api/v1/admin/pages/${form.id}`, { method: 'DELETE' });
      setNotice('Page deleted.');
      setForm(EMPTY_FORM);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to delete page');
    } finally { setBusy(false); }
  }

  if (!canManage) {
    return (
      <section className="dl-section" style={{ borderBottom: 'none' }}>
        <div className="dl-container"><StatusBanner kind="error" message="You do not have permission to manage pages." /></div>
      </section>
    );
  }

  return (
    <section className="dl-section" style={{ borderBottom: 'none' }}>
      <div className="dl-container">
        <div className="dl-label">PLATFORM CONTENT</div>
        <h1 className="dl-section-title" style={{ marginBottom: '24px' }}>PAGES CMS</h1>
        {error && <StatusBanner kind="error" message={error} />}
        {notice && <StatusBanner kind="success" message={notice} />}

        <div className="dl-grid dl-grid-2" style={{ alignItems: 'start' }}>
          <Card>
            <h2 className="dl-feature-title" style={{ fontSize: '20px', marginBottom: '12px' }}>PAGES</h2>
            {loading ? <div className="dl-label">LOADING...</div> : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {pages.map((p) => (
                  <button key={p.id} type="button" className="dl-badge" onClick={() => void openPage(p.id)} style={{ cursor: 'pointer', textAlign: 'left', justifyContent: 'space-between', display: 'flex', gap: '8px' }}>
                    <span>{p.slug} — {p.title}</span>
                    <span>{p.isPublished ? 'PUBLISHED' : 'DRAFT'}</span>
                  </button>
                ))}
                {pages.length === 0 && <div className="dl-label">No pages yet. Create rules/about/faq.</div>}
                <Button type="button" variant="ghost" onClick={() => setForm(EMPTY_FORM)}>NEW PAGE</Button>
              </div>
            )}
          </Card>

          <Card>
            <h2 className="dl-feature-title" style={{ fontSize: '20px', marginBottom: '12px' }}>{form.id ? 'EDIT PAGE' : 'CREATE PAGE'}</h2>
            <form onSubmit={savePage} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <Input label="SLUG (e.g. rules, about, faq)" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} disabled={Boolean(form.id)} />
              <Input label="TITLE" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
              <div className="dl-field">
                <label className="dl-label">CONTENT (MARKDOWN)</label>
                <textarea className="dl-input" style={{ minHeight: '260px', fontFamily: 'monospace' }} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} />
              </div>
              <Input label="SORT ORDER" type="number" value={String(form.sortOrder)} onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value || 0) })} />
              <label style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <input type="checkbox" checked={form.isPublished} onChange={(e) => setForm({ ...form, isPublished: e.target.checked })} />
                <span className="dl-label" style={{ color: 'var(--color-white)' }}>PUBLISHED</span>
              </label>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <Button type="submit" variant="gold" disabled={busy}>{busy ? 'SAVING...' : 'SAVE PAGE'}</Button>
                {form.id && <Button type="button" variant="ghost" disabled={busy} onClick={() => void deletePage()}>DELETE</Button>}
              </div>
            </form>
          </Card>
        </div>
      </div>
    </section>
  );
}
