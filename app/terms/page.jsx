import LegalPage from '@/components/LegalPage';
import Link from 'next/link';

export const metadata = {
  title: 'Terms of Service',
  description: 'The terms that apply when you use the Timeless Carat Properties website.',
  alternates: { canonical: '/terms' },
};

export default function TermsPage() {
  return (
    <LegalPage title='Terms of Service' updated='[EFFECTIVE DATE]'>
      <section>
        <p>
          These terms apply to your use of the Timeless Carat Properties website (the &ldquo;Site&rdquo;), operated by
          [LEGAL ENTITY NAME AND TYPE] (&ldquo;Timeless Carat Properties&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;). By
          creating an account or using the Site you agree to them. If you do not agree, do not use the Site.
        </p>
      </section>

      <section>
        <h2>What the Site does</h2>
        <ul>
          <li>Lists rental homes and units, which you can browse, search, save and ask about.</li>
          <li>Lets account holders publish their own listings and receive messages about them.</li>
          <li>Takes rental applications, including identity and optional income verification through Plaid.</li>
          <li>Gives tenants a portal to see their lease and balance, pay rent through Stripe and submit maintenance requests.</li>
          <li>Gives our staff tools to manage properties, units, tenants, leases, rent, maintenance, applications and leads.</li>
          <li>Offers an AI assistant (powered by ElevenLabs) that answers general questions about the Site.</li>
        </ul>
      </section>

      <section>
        <h2>Your account</h2>
        <p>
          You must give accurate information, keep your password secure and tell us at [CONTACT EMAIL] if you think
          someone else is using your account. You are responsible for activity on your account. You must be at least
          [MINIMUM AGE] years old to create an account or apply to rent.
        </p>
      </section>

      <section>
        <h2>Listings and messages</h2>
        <p>
          If you publish a listing you confirm you are entitled to rent the property, that the details, prices and
          photos are accurate, and that you will comply with fair-housing and other laws that apply to you. We may
          unpublish or remove listings or messages that are inaccurate, unlawful, discriminatory or abusive. Listing
          information comes from the people who post it; we do not guarantee it.
        </p>
      </section>

      <section>
        <h2>Applications and screening</h2>
        <p>
          Submitting an application does not guarantee a lease. You must verify your identity with Plaid before an
          application can be submitted; income verification is optional. You authorize us to use the results to
          evaluate your application. Decisions are made by our staff, and if we decline an application we tell you
          the reason we recorded. [SCREENING CRITERIA AND ANY ADVERSE-ACTION NOTICE REQUIREMENTS — LEGAL REVIEW]
        </p>
      </section>

      <section>
        <h2>Rent payments</h2>
        <p>
          Online rent payments are processed by Stripe, by card or by US bank account (ACH). The amount due comes
          from your lease records; you can pay the full balance or part of it. Bank payments take several business
          days to settle and may fail if funds are not available. Your lease, not these terms, governs rent, due
          dates, late fees and deposits. Card and bank details are entered with Stripe and are not stored by us.
          [REFUND, CHARGEBACK AND RETURNED-PAYMENT FEES POLICY — IF ANY]
        </p>
      </section>

      <section>
        <h2>Maintenance requests</h2>
        <p>
          Tenants can file and follow maintenance tickets online. The portal is not for emergencies: for fire, gas,
          flooding or any danger to people, call 911 and then [EMERGENCY MAINTENANCE PHONE].
        </p>
      </section>

      <section>
        <h2>The AI assistant</h2>
        <p>
          The assistant gives general information about the Site and can be wrong. It cannot see your account, make
          decisions on applications, change a lease or take payments. Do not share passwords, card numbers or bank
          details with it. What you type or say to it is processed by ElevenLabs as described in our{' '}
          <Link href='/privacy'>Privacy Policy</Link>.
        </p>
      </section>

      <section>
        <h2>Acceptable use</h2>
        <ul>
          <li>Do not post false, unlawful or discriminatory content, or content you do not have rights to.</li>
          <li>Do not try to access other people&rsquo;s accounts or data, or get around security or rate limits.</li>
          <li>Do not scrape the Site, send spam, or interfere with its operation.</li>
        </ul>
      </section>

      <section>
        <h2>Third-party services</h2>
        <p>
          The Site relies on Supabase (accounts and database), Stripe (payments), Plaid (identity, income and bank
          verification), Mapbox and Google Maps (maps and address lookup), ElevenLabs (assistant) and Vercel
          (hosting). Your use of their features may also be subject to their terms.
        </p>
      </section>

      <section>
        <h2>Disclaimers and liability</h2>
        <p>
          [DISCLAIMER OF WARRANTIES AND LIMITATION OF LIABILITY — TO BE WRITTEN BY COUNSEL FOR THE GOVERNING
          JURISDICTION]
        </p>
      </section>

      <section>
        <h2>Ending your account</h2>
        <p>
          You can ask us to close your account at [CONTACT EMAIL]. We may suspend or close accounts that break these
          terms. Records we must keep for leases, payments or the law are kept as described in the Privacy Policy.
        </p>
      </section>

      <section>
        <h2>Changes and governing law</h2>
        <p>
          We may update these terms and will change the effective date above when we do. These terms are governed by
          the laws of [GOVERNING-LAW STATE]. [DISPUTE RESOLUTION / VENUE]
        </p>
      </section>

      <section>
        <h2>Contact</h2>
        <p>
          [LEGAL ENTITY NAME], [MAILING ADDRESS], [CONTACT EMAIL], [CONTACT PHONE].
        </p>
      </section>
    </LegalPage>
  );
}
