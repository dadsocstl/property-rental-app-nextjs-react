'use client';

import { useEffect } from 'react';

// Last-resort boundary for errors thrown by the root layout itself. It replaces the whole document,
// so it cannot rely on the app's fonts, providers or stylesheet.
export default function GlobalError({ error, reset }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang='en'>
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', background: '#0B1F35', color: '#f8fafc' }}>
        <main style={{ maxWidth: 560, margin: '0 auto', padding: '96px 24px', textAlign: 'center' }}>
          <h1 style={{ fontSize: 28, marginBottom: 12 }}>Something went wrong</h1>
          <p style={{ opacity: 0.8, marginBottom: 24 }}>
            Timeless Carat Properties could not load. Please try again.
            {error?.digest ? ` (Reference: ${error.digest})` : ''}
          </p>
          <button
            type='button'
            onClick={() => reset()}
            style={{ padding: '10px 20px', borderRadius: 6, border: 0, background: '#F5A100', color: '#0B1F35', fontWeight: 600, cursor: 'pointer' }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
