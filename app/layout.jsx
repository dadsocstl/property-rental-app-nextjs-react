import '@/assets/styles/globals.css';
import AgentChatLauncher from '@/components/agent-chat/AgentChatLauncher';
import CommandPalette from '@/components/CommandPalette';
import AuthProvider from '@/components/AuthProvider';
import ChunkReloadGuard from '@/components/ChunkReloadGuard';
import Footer from '@/components/Footer';
import DemoBanner from '@/components/DemoBanner';
import Navbar from '@/components/Navbar';
import { SITE_NAME, getSiteUrl } from '@/lib/site';
import { Analytics } from '@vercel/analytics/next';
import ScrollProgress from '@/components/motion/ScrollProgress';
import { Cormorant_Garamond, Inter, Space_Grotesk } from 'next/font/google';
import '@flaticon/flaticon-uicons/css/regular/rounded.css';
import 'photoswipe/dist/photoswipe.css';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
const display = Space_Grotesk({ subsets: ['latin'], variable: '--font-display', display: 'swap' });
const serif = Cormorant_Garamond({ subsets: ['latin'], weight: ['400', '500', '600', '700'], style: ['normal', 'italic'], variable: '--font-serif', display: 'swap' });

const description =
  'Browse, bookmark and list rental properties: apartments, cabins, lofts and homes for short or long stays.';

export const metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: { default: `${SITE_NAME} | Find the perfect rental`, template: `%s | ${SITE_NAME}` },
  description,
  keywords: ['rental', 'property', 'real estate', 'apartments', 'vacation rentals', 'property management'],
  applicationName: SITE_NAME,
  alternates: { canonical: '/' },
  openGraph: { siteName: SITE_NAME, title: SITE_NAME, description, type: 'website', url: '/' },
  twitter: { card: 'summary_large_image', title: SITE_NAME, description },
  robots: { index: true, follow: true },
};

export const viewport = {
  themeColor: '#0B1F35',
  colorScheme: 'dark',
};

const MainLayout = ({ children }) => {
  return (
    <html lang='en' className={`${inter.variable} ${display.variable} ${serif.variable} bg-background`}>
      <body className='flex min-h-screen flex-col'>
        <a
          href='#main-content'
          className='sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground'
        >
          Skip to content
        </a>
        <ScrollProgress />
        <AuthProvider>
          <DemoBanner />
          <Navbar />
          <main id='main-content' className='min-w-0 flex-1 pb-24'>
            {children}
          </main>
          <Footer />
          <ToastContainer theme='dark' position='bottom-right' />
          <CommandPalette />
          <AgentChatLauncher />
        </AuthProvider>
        <ChunkReloadGuard />
        <Analytics />
      </body>
    </html>
  );
};

export default MainLayout;
