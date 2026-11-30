import LegalPage from '@/components/LegalPage';

export const metadata = {
  title: 'Privacy Policy',
  description: 'What information Timeless Carat Properties collects, why, and who processes it.',
  alternates: { canonical: '/privacy' },
};

const PROCESSORS = [
  ['Supabase', 'Account sign-in, the database that stores everything listed above, and listing photo storage.'],
  ['Stripe', 'Rent payments by card or US bank account. Stripe collects your card or bank details directly.'],
  ['Plaid', 'Identity verification (ID document and selfie, or a bank-account identity match), optional income verification from bank deposits, and identity checks staff run on prospective renters.'],
  ['ElevenLabs', 'The AI assistant: the text you type or the audio you speak, and its replies.'],
  ['Mapbox', 'Map tiles on listing pages. Your browser requests them directly, so Mapbox sees your IP address.'],
  ['Google Maps Platform', 'Turning a listing address into map coordinates (the listing address is sent, not your data).'],
  ['Vercel', 'Hosting, server logs and privacy-friendly page-view analytics (Vercel Web Analytics).'],
];

export default function PrivacyPage() {
  return (
    <LegalPage title='Privacy Policy' updated='[EFFECTIVE DATE]'>
      <section>
        <p>
          This policy explains what [LEGAL ENTITY NAME AND TYPE] (&ldquo;Timeless Carat Properties&rdquo;,
          &ldquo;we&rdquo;) collects through this website, why, and who processes it for us. Questions: [CONTACT EMAIL].
        </p>
      </section>

      <section>
        <h2>What we collect</h2>
        <ul>
          <li><strong>Account:</strong> your name, email address and password (stored by Supabase Auth in hashed form), and your role on the Site.</li>
          <li><strong>Listings you publish:</strong> address, description, rates, amenities, photos and the contact name, email and phone you enter.</li>
          <li><strong>Messages:</strong> the name, email, phone and message you send to a listing&rsquo;s owner.</li>
          <li><strong>Saved listings</strong> you bookmark.</li>
          <li><strong>Rental applications:</strong> name, email, phone, employer, stated income, desired move-in date, notes, and the results of identity and income checks (see Plaid below).</li>
          <li><strong>Tenancy records</strong> kept by our staff: tenant contact details, emergency contact, lease terms, rent charges and payments, and maintenance tickets with their messages.</li>
          <li><strong>Payments:</strong> amount, date, method (card or bank) and Stripe&rsquo;s reference numbers. We do not receive or store full card or bank account numbers.</li>
          <li><strong>Prospective-renter (lead) records</strong> staff create: contact details, budget, notes, activity and verification results.</li>
          <li><strong>Assistant conversations</strong> with the AI assistant, which are processed by ElevenLabs. Voice chat uses your microphone only after you start it and allow access.</li>
          <li><strong>Technical data:</strong> IP address, browser and pages visited, in hosting logs and aggregate analytics.</li>
        </ul>
      </section>

      <section>
        <h2>Identity and income verification</h2>
        <p>
          Before you can submit an application, you verify your identity with Plaid, either with Plaid Identity
          Verification (a photo of your ID and a selfie) or by linking a bank account whose owner name we compare with
          your application. You may also link the account your pay goes into so Plaid can report your verified income.
          We receive the outcome (for example: verified, name matched, monthly income) and keep it with your
          application. If a bank link is kept for later checks, the access credential is encrypted on our servers and
          never sent to your browser. See Plaid&rsquo;s End User Privacy Policy at plaid.com/legal.
        </p>
      </section>

      <section>
        <h2>How we use information</h2>
        <ul>
          <li>To run your account, show listings and deliver messages.</li>
          <li>To evaluate rental applications and manage leases, rent, payments and maintenance.</li>
          <li>To prevent fraud and abuse and keep the Site secure.</li>
          <li>To answer questions, including through the AI assistant.</li>
          <li>To meet legal, tax and accounting obligations.</li>
        </ul>
        <p>We do not sell personal information. [CONFIRM: NO SHARING FOR CROSS-CONTEXT BEHAVIORAL ADVERTISING]</p>
      </section>

      <section>
        <h2>Who processes it for us</h2>
        <ul>
          {PROCESSORS.map(([name, use]) => (
            <li key={name}>
              <strong>{name}:</strong> {use}
            </li>
          ))}
        </ul>
        <p>
          Staff of Timeless Carat Properties who manage properties can see applications, tenancy, payment, maintenance
          and lead records. Listing owners see the messages sent to them. [LIST ANY OTHER RECIPIENTS, E.G. OWNERS,
          SCREENING AGENCIES, AS REQUIRED]
        </p>
      </section>

      <section>
        <h2>Cookies and browser storage</h2>
        <p>
          We use cookies to keep you signed in (set by Supabase Auth) and to protect payment pages (set by Stripe).
          Vercel Web Analytics does not use cookies. The demo version of the Site stores sample data in your
          browser&rsquo;s own storage; it is never sent to us.
        </p>
      </section>

      <section>
        <h2>How long we keep it</h2>
        <p>[RETENTION PERIODS FOR ACCOUNTS, APPLICATIONS (INCLUDING DECLINED), LEASES, PAYMENTS, LEADS AND ASSISTANT TRANSCRIPTS]</p>
      </section>

      <section>
        <h2>Security</h2>
        <p>
          Data is sent over HTTPS. Every database table enforces access rules so each person can reach only their own
          records (and staff only what they manage); payment and verification secrets stay on our servers. No system
          is perfectly secure; tell us at [CONTACT EMAIL] if you find a problem.
        </p>
      </section>

      <section>
        <h2>Your choices and rights</h2>
        <p>
          You can update your name and email on your profile page, and ask us to access, correct or delete your
          information at [CONTACT EMAIL]. Some records (such as leases and payments) may need to be kept by law.
          [STATE-SPECIFIC RIGHTS AND HOW TO EXERCISE THEM — LEGAL REVIEW]
        </p>
      </section>

      <section>
        <h2>Children</h2>
        <p>The Site is not intended for children, and we do not knowingly collect information from anyone under [MINIMUM AGE].</p>
      </section>

      <section>
        <h2>Changes and contact</h2>
        <p>
          We will change the effective date above when this policy changes. Contact: [LEGAL ENTITY NAME], [MAILING
          ADDRESS], [CONTACT EMAIL], [CONTACT PHONE].
        </p>
      </section>
    </LegalPage>
  );
}
