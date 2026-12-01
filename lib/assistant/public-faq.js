// Public, key-free FAQ answers used when a visitor is signed out, or when the ElevenLabs API key
// is not configured. Answers come only from the published general FAQ — never from a lease or account.

export const PUBLIC_FAQ_SECTIONS = [
  {
    id: 'emergencies',
    title: 'Emergencies',
    keywords: ['gas', 'carbon monoxide', 'co alarm', 'fire', 'spark', 'flood', 'flooding', '911', 'smoke', 'emergency', 'smell'],
    body: 'If you smell gas, leave the home right away, do not use switches or flames, and call 911 or your gas utility from outside. For a carbon monoxide alarm, fire, sparking or burning outlets, or flooding, get to safety and call 911 first. Then sign in (or file an urgent ticket) so the property manager and on-call contractor are alerted.',
  },
  {
    id: 'maintenance',
    title: 'Maintenance',
    keywords: ['repair', 'ticket', 'maintenance', 'broken', 'work order', 'leak', 'heater', 'heat', 'ac', 'furnace', 'outlet', 'breaker'],
    body: 'File a ticket from the “My rent” page (New work ticket) or ask the assistant after you sign in. Photos help the right technician come out the first time. Routine tickets: we aim to respond within 2 business days. Urgent issues affecting heat, water, power or safety: same day.',
  },
  {
    id: 'rent',
    title: 'Paying rent',
    keywords: ['rent', 'pay', 'payment', 'late fee', 'due', 'balance', 'ledger', 'card', 'bank'],
    body: 'Pay from the “My rent” page by card or bank transfer after you sign in. Payments post to your ledger as soon as they clear. Late fees, grace periods and due days are set by your lease — sign in and ask “what is my late fee?” for your own terms.',
  },
  {
    id: 'messages',
    title: 'Messages and consent',
    keywords: ['text', 'sms', 'call', 'stop', 'consent', 'opt in', 'opt-in', 'phone'],
    body: 'Text messages and automated calls are sent only if you opt in on the “My rent” page. Reply STOP to any text to stop texts, START to resume, HELP for help. Messages are not sent overnight (9 PM to 8 AM) except for emergencies.',
  },
  {
    id: 'apply',
    title: 'Applying and tours',
    keywords: ['apply', 'application', 'tour', 'showing', 'prescreen', 'income', 'pets', 'voucher', 'fair housing'],
    body: 'Use “Check availability & book a tour” on a listing. The prescreen asks only for move-in date, monthly income (all lawful income counts, including housing vouchers and benefits), pets and the number of occupants, against criteria that are published and the same for everyone. We never ask about race, color, religion, sex, national origin, familial status, disability or any other protected characteristic. Assistance animals are not pets.',
  },
];

function normalize(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function answerPublicFaq(question) {
  const q = normalize(question);
  if (!q) {
    return {
      matched: false,
      title: 'How can I help?',
      answer:
        'I can answer general questions about emergencies, maintenance, paying rent, messages, applications and tours. Sign in to ask about your own lease, balance or tickets.',
    };
  }

  let best = null;
  for (const section of PUBLIC_FAQ_SECTIONS) {
    const score = section.keywords.reduce((sum, word) => sum + (q.includes(word) ? word.length : 0), 0);
    if (score > 0 && (!best || score > best.score)) best = { section, score };
  }

  if (!best) {
    return {
      matched: false,
      title: 'I may need a person for that',
      answer:
        'I only answer general questions here (emergencies, maintenance, rent payments, messages, applications and tours). Sign in to ask about your lease, balance or a specific property, or to reach the office.',
    };
  }

  return { matched: true, title: best.section.title, answer: best.section.body, id: best.section.id };
}
