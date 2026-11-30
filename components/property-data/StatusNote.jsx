const LABELS = {
  not_configured: 'Not configured',
  rate_limited: 'Monthly limit reached',
  error: 'Unavailable',
  invalid: 'Needs an address',
  not_found: 'No match',
  unavailable: 'Unavailable',
  skipped: 'Not loaded yet',
};

export default function StatusNote({ state, className = '' }) {
  if (!state || state === 'ok') return null;
  const label = LABELS[state] || 'Unavailable';
  return (
    <p className={`text-sm text-muted-foreground ${className}`}>
      <span className='font-medium text-foreground'>{label}.</span>
    </p>
  );
}
