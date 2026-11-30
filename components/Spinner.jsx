'use client';

import ClipLoader from 'react-spinners/ClipLoader';

const override = {
  display: 'block',
  margin: '100px auto',
};

const Spinner = ({ loading = true, label = 'Loading' }) => {
  if (!loading) return null;
  return (
    <div role='status' aria-live='polite'>
      <ClipLoader color='#F5A100' loading cssOverride={override} size={120} aria-hidden='true' />
      <span className='sr-only'>{label}…</span>
    </div>
  );
};

export default Spinner;
