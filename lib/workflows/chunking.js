// Splits lease / building-rule text into retrieval chunks that keep their section label for citations.
// Pure and unit-tested.

const HEADING = /^\s*((?:section|article|clause|rule)\s+[0-9ivxlc]+(?:\.[0-9]+)*\b.*|[0-9]{1,2}(?:\.[0-9]{1,2})*[.)]\s+[A-Z][^\n]{2,80}|#{1,4}\s+.+|[A-Z][A-Z0-9 ,&/'-]{4,80}:?)\s*$/i;

export function normalizeText(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Returns [{ section, content, index }], each content <= maxChars, with a small overlap between pieces. */
export function chunkDocument(text, { maxChars = 1200, overlap = 150 } = {}) {
  const lines = normalizeText(text).split('\n');
  const sections = [];
  let current = { section: null, lines: [] };
  for (const line of lines) {
    const isHeading = line.trim().length <= 90 && HEADING.test(line) && !/[.;,]$/.test(line.trim().replace(/:$/, ''));
    if (isHeading && current.lines.join('').trim()) {
      sections.push(current);
      current = { section: line.trim().replace(/^#+\s*/, '').replace(/:$/, ''), lines: [] };
    } else if (isHeading) {
      current.section = line.trim().replace(/^#+\s*/, '').replace(/:$/, '');
    } else {
      current.lines.push(line);
    }
  }
  if (current.lines.join('').trim()) sections.push(current);

  const chunks = [];
  for (const s of sections) {
    const body = s.lines.join('\n').trim();
    if (!body) continue;
    if (body.length <= maxChars) {
      chunks.push({ section: s.section, content: body });
      continue;
    }
    const sentences = body.split(/(?<=[.!?])\s+(?=[A-Z0-9("])/);
    let buffer = '';
    for (const sentence of sentences) {
      if ((buffer + ' ' + sentence).trim().length > maxChars && buffer) {
        chunks.push({ section: s.section, content: buffer.trim() });
        buffer = buffer.slice(-overlap);
      }
      buffer = `${buffer} ${sentence}`.trim();
      while (buffer.length > maxChars) {
        chunks.push({ section: s.section, content: buffer.slice(0, maxChars) });
        buffer = buffer.slice(maxChars - overlap);
      }
    }
    if (buffer.trim()) chunks.push({ section: s.section, content: buffer.trim() });
  }
  return chunks.map((c, index) => ({ ...c, section: c.section ? c.section.slice(0, 200) : null, index }));
}
