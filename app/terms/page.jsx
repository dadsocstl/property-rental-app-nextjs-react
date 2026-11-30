import LegalPage, { LegalPlaceholder } from '@/components/LegalPage';
import Link from 'next/link';

export const metadata = {
  title: 'Terms of Service',
  description:
    'Draft terms for using Timeless Carat Properties, including listings, applications, rent payments, messaging and the AI assistant.',
};

export default function TermsPage() {
  return (
    <LegalPage
      title='Terms of Service'
      description='These Terms of Service govern access to and use of the Timeless Carat Properties website and related services. This document is a draft and is pending legal review.'
      relatedHref='/privacy'
      relatedLabel='Privacy Policy'
    >
      <h2>1. Agreement to these Terms</h2>
      <p>
        These Terms of Service (the “Terms”) are a legally binding agreement between you and{' '}
        <LegalPlaceholder>[LEGAL ENTITY NAME]</LegalPlaceholder> (“we,” “us,” or “our”), which operates the Timeless
        Carat Properties website and services (the “Service”).
      </p>
      <p>
        By creating an account, accessing the Service, or clicking to agree to these Terms, you agree to be bound by
        them and by our{' '}
        <Link href='/privacy'>Privacy Policy</Link>. If you do not agree, do not use the Service.
      </p>
      <p>
        If you use the Service on behalf of a landlord organization or other entity, you represent that you have
        authority to bind that organization, and “you” includes that organization.
      </p>

      <h2>2. Eligibility</h2>
      <p>
        The Service is intended for users who are at least 18 years old. By using the Service, you represent that you
        are at least 18 and have the legal capacity to enter into these Terms. We do not knowingly direct the Service
        to children under 18.
      </p>

      <h2>3. The Service</h2>
      <p>Timeless Carat Properties is a property-rental platform. Depending on your account and role, the Service may allow you to:</p>
      <ul>
        <li>Browse, search, view and save property listings.</li>
        <li>Create and manage listings, units, leases and related landlord records.</li>
        <li>Submit rental applications, including an identity check through Plaid Identity Verification (IDV).</li>
        <li>Pay and collect rent through Stripe (card and ACH) and through Plaid bank linking.</li>
        <li>Submit and track maintenance requests.</li>
        <li>Message other users about listings and tenancy matters.</li>
        <li>Use an AI voice and chat assistant provided through ElevenLabs.</li>
        <li>Participate in a multi-tenant landlord organization, with access limited by your organization’s membership and your role.</li>
      </ul>
      <p>
        We may add, change or discontinue features. We do not guarantee that a particular listing, application, payment
        or conversation will lead to a lease or any other result.
      </p>

      <h2>4. Accounts</h2>
      <p>
        You must provide accurate information when you register and keep it current. You are responsible for activity
        under your account and for keeping your login credentials confidential. Notify us promptly at{' '}
        <LegalPlaceholder>[CONTACT EMAIL]</LegalPlaceholder> if you believe your account has been compromised.
      </p>
      <p>
        We may refuse, suspend or close an account if we reasonably believe these Terms have been violated, the account
        is inaccurate or unsafe, or we are required to do so by law or by a payment or identity-verification partner.
      </p>

      <h2>5. Landlord organizations and authorized access</h2>
      <p>
        Landlord accounts may belong to an organization. Data associated with an organization (such as properties,
        units, leases, applications, payments, maintenance requests, messages and audit records) is visible only to
        users who are authorized for that organization and only to the extent their role allows.
      </p>
      <p>
        Organization administrators are responsible for inviting, managing and removing members and for the use of the
        Service by people they authorize. You may not attempt to access another organization’s data or another user’s
        data except as the Service expressly permits.
      </p>

      <h2>6. Listings and user content</h2>
      <p>
        You are responsible for the listings, photos, descriptions, messages, application materials, maintenance
        requests and other content you submit (“User Content”). You represent that you have the rights needed to
        submit it and that it is accurate and lawful.
      </p>
      <p>
        Listings and other public or shared content may be viewed by other users. We do not independently verify every
        listing or claim. You should do your own diligence before applying, leasing or paying.
      </p>
      <p>
        You grant us a non-exclusive, worldwide license to host, store, reproduce, display and transmit User Content
        solely to operate, improve, secure and provide the Service, and to meet legal obligations. This license ends
        when User Content is deleted from the Service, except for residual copies in backups, audit logs or records we
        must retain.
      </p>
      <p>
        We may remove or restrict User Content that we reasonably believe violates these Terms, the law, or the rights
        of others.
      </p>

      <h2>7. Rental applications and identity verification</h2>
      <p>
        When you apply to rent, you may be asked to complete an identity check, and in some cases income verification,
        through Plaid. Plaid, not us, collects certain identity documents and related information directly from you or
        from sources you authorize. We receive verification results and related application data needed to process the
        application.
      </p>
      <p>
        By starting a verification, you also agree to Plaid’s applicable terms and privacy policy. Completing
        verification does not guarantee that a landlord will approve your application. Landlords are responsible for
        their own rental decisions and for complying with fair-housing and other applicable laws.
      </p>

      <h2>8. Payments</h2>
      <p>
        Rent and related charges may be paid through Stripe (including card and ACH) and through Plaid bank linking.
        Stripe and Plaid process payment and bank-account information. We do not store full card numbers or bank
        account numbers on our systems.
      </p>
      <p>
        You authorize us and our payment processors to charge the payment method you select for amounts you confirm,
        including rent, deposits and other charges displayed at checkout. You are responsible for providing a valid
        payment method, for sufficient funds, and for any fees your bank or card issuer may charge.
      </p>
      <p>
        Payment processing is also subject to the terms and privacy policies of Stripe and, where used, Plaid. Refunds,
        chargebacks, failed payments and disputes are handled according to those processors’ rules, the lease or other
        agreement between the parties, and applicable law. We are not a bank, a money transmitter in every jurisdiction,
        or a party to the underlying lease unless we expressly agree otherwise in writing.
      </p>

      <h2>9. Maintenance requests and messaging</h2>
      <p>
        Maintenance requests and in-Service messages are tools for communicating about a property or tenancy. We do
        not guarantee response times, repairs or outcomes. Emergency conditions (such as fire, gas leaks or immediate
        danger) should be reported to emergency services and to the landlord or property manager through whatever
        method your lease requires, not solely through the Service.
      </p>
      <p>
        Messages and request records may be visible to the other party and to authorized members of a landlord
        organization, and may be retained as described in our Privacy Policy.
      </p>

      <h2>10. AI voice and chat assistant</h2>
      <p>
        The Service may include an AI voice and chat assistant powered by ElevenLabs. The assistant is available to
        signed-in users. When it looks up account or property information, it does so in the signed-in user’s context,
        so it can access only the data that user is authorized to see under the Service’s access rules.
      </p>
      <p>
        The assistant may be inaccurate, incomplete or out of date. It is not a substitute for the listing, lease,
        payment records, legal advice, financial advice or a conversation with a landlord, tenant or licensed
        professional. Do not rely on it as the sole basis for a rental, payment or legal decision. Conversation content
        may be processed by ElevenLabs and by us to provide the feature and as described in our Privacy Policy.
      </p>

      <h2>11. Acceptable use</h2>
      <p>You agree not to:</p>
      <ul>
        <li>Use the Service for any unlawful purpose, or in violation of fair-housing, consumer, privacy or payment laws.</li>
        <li>Submit false, misleading or infringing listings, applications, payment information or identity information.</li>
        <li>Attempt to access data, accounts or organizations you are not authorized to access, or to bypass access controls.</li>
        <li>Interfere with or disrupt the Service, including by introducing malware or overloading our systems or those of our processors.</li>
        <li>Scrape, harvest or use automated means to access the Service except through documented interfaces we expressly allow.</li>
        <li>Use the AI assistant to extract another user’s or organization’s data, to generate harmful or unlawful content, or to misrepresent the assistant’s output as a human or legal commitment.</li>
        <li>Misuse payment or identity-verification features, including fraudulent applications or unauthorized payments.</li>
      </ul>

      <h2>12. Third-party services</h2>
      <p>
        The Service relies on third-party processors, including Supabase (database and authentication), Stripe
        (payments), Plaid (bank linking and identity verification), Mapbox and Google Maps Platform (maps and
        geocoding), ElevenLabs (AI voice and chat) and Vercel (hosting). Your use of those services may also be
        subject to their terms and privacy policies. We are not responsible for third-party services we do not
        control.
      </p>

      <h2>13. Intellectual property</h2>
      <p>
        We and our licensors own the Service, including its design, software, trademarks and content we provide,
        other than User Content. These Terms do not grant you any right to use our names or marks, including
        “Timeless Carat Properties,” except as needed to use the Service. You may not copy, modify, or create
        derivative works from the Service except as allowed by law or with our prior written consent.
      </p>

      <h2>14. Disclaimers</h2>
      <p>
        THE SERVICE IS PROVIDED “AS IS” AND “AS AVAILABLE.” TO THE MAXIMUM EXTENT PERMITTED BY LAW, WE DISCLAIM ALL
        WARRANTIES, WHETHER EXPRESS, IMPLIED OR STATUTORY, INCLUDING WARRANTIES OF MERCHANTABILITY, FITNESS FOR A
        PARTICULAR PURPOSE, TITLE AND NON-INFRINGEMENT.
      </p>
      <p>
        We do not warrant that the Service will be uninterrupted, secure or error-free, that listings, maps, payment
        statuses, verification results or AI assistant responses will be accurate or complete, or that any rental will
        be obtained or performed. You use the Service at your own risk.
      </p>
      <p>
        Some jurisdictions do not allow certain disclaimers. In those jurisdictions, the disclaimers apply only to the
        extent permitted.
      </p>

      <h2>15. Limitation of liability</h2>
      <p>
        TO THE MAXIMUM EXTENT PERMITTED BY LAW, WE AND OUR OFFICERS, DIRECTORS, EMPLOYEES AND AGENTS WILL NOT BE
        LIABLE FOR ANY INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, EXEMPLARY OR PUNITIVE DAMAGES, OR FOR ANY LOSS
        OF PROFITS, DATA, GOODWILL OR BUSINESS, ARISING OUT OF OR RELATED TO THESE TERMS OR THE SERVICE, EVEN IF WE
        HAVE BEEN ADVISED OF THE POSSIBILITY OF SUCH DAMAGES.
      </p>
      <p>
        TO THE MAXIMUM EXTENT PERMITTED BY LAW, OUR TOTAL LIABILITY FOR ANY CLAIM ARISING OUT OF OR RELATED TO THESE
        TERMS OR THE SERVICE IS LIMITED TO THE GREATER OF THE AMOUNTS YOU PAID TO US FOR THE SERVICE IN THE TWELVE
        MONTHS BEFORE THE CLAIM OR THE MINIMUM AMOUNT THAT CANNOT BE DISCLAIMED UNDER APPLICABLE LAW.
      </p>
      <p>
        These limitations do not apply to liability that cannot be limited under applicable law, including liability
        for fraud or for death or personal injury caused by negligence where such a limitation is prohibited.
      </p>

      <h2>16. Indemnification</h2>
      <p>
        You will defend, indemnify and hold us harmless from claims, damages, losses and reasonable expenses (including
        attorneys’ fees) arising out of your User Content, your use of the Service, your listings, applications,
        payments or tenancy relationships, or your violation of these Terms or of law, except to the extent caused by
        our willful misconduct.
      </p>

      <h2>17. Suspension and termination</h2>
      <p>
        You may stop using the Service at any time and may request account deletion as described in our Privacy Policy.
        We may suspend or terminate access if you violate these Terms, if required by law or a processor, or if we
        discontinue the Service. Provisions that by their nature should survive (including intellectual property,
        disclaimers, limitations of liability, indemnification and governing law) will survive termination.
      </p>

      <h2>18. Changes to these Terms</h2>
      <p>
        We may update these Terms from time to time. We will post the updated Terms on this page and update the
        effective date. If a change is material, we will provide additional notice through the Service or by email
        when we have an address for you. The updated Terms take effect when posted, unless the notice states a later
        date. Your continued use of the Service after the effective date constitutes acceptance. If you do not agree,
        you must stop using the Service.
      </p>

      <h2>19. Governing law</h2>
      <p>
        These Terms are governed by the laws of <LegalPlaceholder>[GOVERNING LAW STATE]</LegalPlaceholder>, without
        regard to its conflict-of-law rules. The courts located in that jurisdiction will have exclusive jurisdiction
        over disputes arising out of or relating to these Terms or the Service, except that either party may seek
        injunctive or other equitable relief in any court of competent jurisdiction.
      </p>

      <h2>20. Miscellaneous</h2>
      <p>
        These Terms, together with the Privacy Policy and any additional terms we present for a specific feature, are
        the entire agreement between you and us regarding the Service. If a provision is held unenforceable, the
        remaining provisions remain in effect. Our failure to enforce a provision is not a waiver. You may not assign
        these Terms without our consent; we may assign them in connection with a reorganization, merger, sale of
        assets or similar transaction. Headings are for convenience only.
      </p>

      <h2>21. Contact</h2>
      <p>Questions about these Terms may be sent to:</p>
      <p>
        <LegalPlaceholder>[LEGAL ENTITY NAME]</LegalPlaceholder>
        <br />
        Email: <LegalPlaceholder>[CONTACT EMAIL]</LegalPlaceholder>
        <br />
        Mail: <LegalPlaceholder>[MAILING ADDRESS]</LegalPlaceholder>
      </p>
    </LegalPage>
  );
}
