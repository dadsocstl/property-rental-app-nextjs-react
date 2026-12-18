import { BrandLockup } from '@/components/BrandLogo';
import Link from 'next/link';

const Footer = () => {
  const currentYear = new Date().getFullYear();

  return (
    <footer className='mt-24 border-t border-border bg-muted'>
      <div className='container flex flex-col items-center justify-between gap-6 py-10 md:flex-row'>
        <Link href='/' className='flex items-center rounded-lg'>
          <BrandLockup className='h-10 sm:h-10' />
        </Link>
        <ul className='flex flex-wrap justify-center gap-6 text-sm text-muted-foreground'>
          <li>
            <Link href='/neighborhoods' className='transition-colors hover:text-primary'>Neighborhoods</Link>
          </li>
          <li>
            <Link href='/escrow' className='transition-colors hover:text-primary'>Escrow</Link>
          </li>
          <li>
            <Link href='/off-market' className='transition-colors hover:text-primary'>Off-market</Link>
            </li>
            <li>
              <Link href='/sell' className='transition-colors hover:text-primary'>Net sheet</Link>
            </li>
            <li>
              <Link href='/properties' className='transition-colors hover:text-primary'>
              Properties
            </Link>
          </li>
          <li>
            <Link href='/apply' className='transition-colors hover:text-primary'>
              Apply to rent
            </Link>
          </li>
          <li>
            <Link href='/prescreen' className='transition-colors hover:text-primary'>
              Prescreen &amp; tours
            </Link>
          </li>
          <li>
            <Link href='/terms' className='transition-colors hover:text-primary'>
              Terms of Service
            </Link>
          </li>
          <li>
            <Link href='/privacy' className='transition-colors hover:text-primary'>
              Privacy Policy
            </Link>
          </li>
          <li>
            <Link href='/cost-data-sources' className='transition-colors hover:text-primary'>
              Cost and neighborhood sources
            </Link>
          </li>
        </ul>
        <div className='flex flex-col items-center gap-1 text-center text-sm text-muted-foreground md:items-end md:text-right'>
          <p>&copy; {currentYear} Timeless Carat Properties. All rights reserved.</p>
          <p className='text-xs'>
            Icons by{' '}
            <a
              href='https://www.flaticon.com/free-icons/real-estate'
              target='_blank'
              rel='noopener noreferrer'
              className='underline underline-offset-2 transition-colors hover:text-primary'
            >
              Flaticon
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
