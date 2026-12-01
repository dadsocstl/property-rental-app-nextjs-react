// FCRA adverse action notice: TEMPLATE STUB for legal review. Not legal advice and not a final form.
//
// When a landlord denies (or conditions) an application based in whole or in part on information in a consumer
// report, the Fair Credit Reporting Act (15 U.S.C. § 1681m) requires an adverse action notice. Have counsel or a
// licensed tenant-screening provider approve the final wording, the CRA details and any state-law additions
// before this is sent to anyone. Placeholders are in [[double brackets]].

export const ADVERSE_ACTION_PLACEHOLDERS = [
  'APPLICANT_NAME',
  'PROPERTY_ADDRESS',
  'DECISION_DATE',
  'REASON_SUMMARY',
  'CRA_NAME',
  'CRA_ADDRESS',
  'CRA_PHONE',
  'CRA_WEBSITE',
  'CREDIT_SCORE_DISCLOSURE',
  'LANDLORD_NAME',
  'LANDLORD_CONTACT',
];

export const ADVERSE_ACTION_TEMPLATE = `[[DECISION_DATE]]

Dear [[APPLICANT_NAME]],

Thank you for applying to rent [[PROPERTY_ADDRESS]]. We are unable to approve your application as submitted.

Our decision was based in whole or in part on information obtained in a report from the consumer reporting agency
listed below. [[REASON_SUMMARY]]

[[CRA_NAME]]
[[CRA_ADDRESS]]
[[CRA_PHONE]] · [[CRA_WEBSITE]]

The consumer reporting agency did not make this decision and is unable to tell you the specific reasons for it.

You have the right to obtain a free copy of your report from the consumer reporting agency named above if you ask
within 60 days of receiving this notice, and to dispute the accuracy or completeness of any information in the report
directly with the agency.

[[CREDIT_SCORE_DISCLOSURE]]

[[LANDLORD_NAME]]
[[LANDLORD_CONTACT]]

[TEMPLATE: requires legal review before use. Add any notices your state or city requires.]`;

/** Fills known placeholders; anything still unknown stays visible as [[NAME]] so it cannot be sent by accident. */
export function fillAdverseAction(values = {}) {
  return ADVERSE_ACTION_TEMPLATE.replace(/\[\[([A-Z_]+)\]\]/g, (match, key) => (values[key] ? String(values[key]) : match));
}

export const hasOpenPlaceholders = (text) => /\[\[[A-Z_]+\]\]/.test(text);
