import ContractorShell from '@/components/documents/ContractorShell';

export const metadata = {
  title: { default: 'Projects', template: '%s · Projects | Timeless Carat Properties' },
  description: 'Milestones, payouts and project documents for contractors, subcontractors and inspectors.',
  robots: { index: false },
};

export default function ContractorLayout({ children }) {
  return <ContractorShell>{children}</ContractorShell>;
}
