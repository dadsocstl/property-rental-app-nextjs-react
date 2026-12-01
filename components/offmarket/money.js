export function dollarsToCents(value) {
  if (value == null || value === '') return null;
  const num = Number(String(value).replace(/[$,]/g, ''));
  if (!Number.isFinite(num)) return null;
  return Math.round(num * 100);
}

export function centsToInput(cents) {
  if (cents == null || cents === '') return '';
  return (Number(cents) / 100).toString();
}

export function percentToRate(value) {
  if (value == null || value === '') return null;
  const num = Number(String(value).replace(/%/g, ''));
  if (!Number.isFinite(num)) return null;
  return num / 100;
}

export function rateToPercentInput(rate) {
  if (rate == null || rate === '') return '';
  return String(Number(rate) * 100);
}
