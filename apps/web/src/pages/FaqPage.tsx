import { useEffect, useState } from 'react';
import { Card } from '../components/ui/Card';
import { SafeMarkdown } from '../components/ui/SafeMarkdown';
import { apiFetch } from '../lib/api';

const DEFAULT_FAQ = `## General

### What is StrawLabs?
StrawLabs is a Jeopardy-style Capture The Flag (CTF) platform for security learning and competition.

### How do I participate?
Create an account, join a competition (if required), open challenges, download artifacts, solve locally, and submit flags.

## Challenges & Scoring

### Why did my points change?
Dynamic challenges can be rescored based on competition scoring policy. Hint unlocks may deduct points.

### What is First Blood?
The first eligible solve on a challenge can receive a First Blood bonus when enabled.

## Support

### I found a platform bug or security issue.
Use the Contact page and report it responsibly.`;

export function FaqPage() {
  const [cms, setCms] = useState<{ title: string; content: string } | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    apiFetch<{ page: { title: string; content: string } }>('/api/v1/pages/faq')
      .then((res) => setCms(res.page))
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  return (
    <section className="dl-section" style={{ borderBottom: 'none' }}>
      <div className="dl-container">
        <div className="dl-label">FREQUENTLY ASKED QUESTIONS</div>
        <h1 className="dl-display-2" style={{ marginBottom: '32px' }}>
          {cms?.title?.trim() || 'FAQ'}
        </h1>
        <Card>
          {cms?.content ? <SafeMarkdown content={cms.content} /> : loaded ? <SafeMarkdown content={DEFAULT_FAQ} /> : <div className="dl-label">LOADING...</div>}
        </Card>
      </div>
    </section>
  );
}
