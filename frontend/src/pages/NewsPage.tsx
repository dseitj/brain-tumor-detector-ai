import { useEffect, useState } from 'react';
import { getNews } from '../api';
import type { NewsArticle } from '../types';
import { useToast } from '../context/ToastContext';

function SkeletonGrid() {
  return (
    <div className="news-grid">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="news-skeleton-card">
          <div className="skeleton" style={{ height: 16, borderRadius: 4, width: '90%' }} />
          <div className="skeleton" style={{ height: 16, borderRadius: 4, width: '70%' }} />
          <div className="skeleton" style={{ height: 12, borderRadius: 4, width: '55%' }} />
          <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
            <div className="skeleton" style={{ height: 20, borderRadius: 99, width: 80 }} />
            <div className="skeleton" style={{ height: 20, borderRadius: 99, width: 60 }} />
          </div>
          <div className="skeleton" style={{ height: 13, borderRadius: 4, width: 100, marginTop: 4 }} />
        </div>
      ))}
    </div>
  );
}

export function NewsPage() {
  const { notify } = useToast();
  const [articles, setArticles] = useState<NewsArticle[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => { document.title = 'Medical News — NeuraScan'; return () => { document.title = 'NeuraScan'; }; }, []);

  useEffect(() => {
    getNews()
      .then(setArticles)
      .catch((e) => notify(e.message, 'error'))
      .finally(() => setLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="page">
      <div className="page-header">
        <h1>Medical News</h1>
        <p>Latest brain tumor research from PubMed — updated hourly</p>
      </div>

      {loading ? (
        <SkeletonGrid />
      ) : !articles.length ? (
        <div className="empty-state">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round">
            <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 0-2 2zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/>
          </svg>
          <h3>No articles found</h3>
          <p>PubMed returned no recent articles.</p>
        </div>
      ) : (
        <div className="news-grid">
          {articles.map((a) => (
            <div key={a.pmid} className="news-card">
              <div className="news-title">{a.title}</div>
              {a.authors.length > 0 && (
                <div className="news-authors">{a.authors.slice(0, 3).join(', ')}{a.authors.length > 3 ? ' et al.' : ''}</div>
              )}
              <div className="news-meta">
                {a.journal && (
                  <span className="badge badge-blue" style={{ fontSize: 10 }}>
                    {a.journal.substring(0, 35)}{a.journal.length > 35 ? '…' : ''}
                  </span>
                )}
                <span>{a.published}</span>
              </div>
              <a className="news-link" href={a.url} target="_blank" rel="noopener noreferrer">
                Read on PubMed →
              </a>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
