import 'server-only';

// Messages from lib/core are written for the person using the app ("Name is required"), so they are passed
// through. Database and programming errors are logged here and replaced with something generic.
const PG_MESSAGES = {
  42501: 'You do not have permission to do that',
  23505: 'That already exists',
  23503: 'That record is linked to something that no longer exists',
  23514: 'Some of those values are not allowed',
  '22P02': 'Not found',
  '22007': 'Enter a valid date',
  '22008': 'Enter a valid date',
};

export function publicErrorMessage(error) {
  if (error?.code && typeof error.code === 'string') {
    const known = PG_MESSAGES[error.code];
    if (!known) console.error('Database error', error.code, error.message);
    // Raised by our own triggers with a sentence meant for the user.
    if (error.code === '42501' && error.where?.includes('PL/pgSQL')) return error.message;
    return known ?? 'Something went wrong. Please try again.';
  }
  if (error && error.constructor === Error && error.message) return error.message;
  console.error(error);
  return 'Something went wrong. Please try again.';
}
