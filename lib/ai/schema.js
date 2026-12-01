// A small, dependency-free JSON Schema subset validator for model output. It supports exactly what the
// workflow schemas use: type (object, array, string, number, integer, boolean, null, or a list of them),
// properties, required, additionalProperties: false, enum, minimum/maximum, minLength/maxLength,
// items, minItems/maxItems and pattern. Unknown keywords are rejected so a schema typo cannot silently pass.

const KNOWN = new Set([
  'type', 'properties', 'required', 'additionalProperties', 'enum', 'minimum', 'maximum', 'minLength', 'maxLength',
  'items', 'minItems', 'maxItems', 'pattern', 'description', 'title',
]);

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number';
  return typeof value;
}

function matchesType(value, type) {
  const actual = typeOf(value);
  if (type === 'number') return actual === 'number' || actual === 'integer';
  return actual === type;
}

function check(schema, value, path, errors) {
  for (const key of Object.keys(schema)) {
    if (!KNOWN.has(key)) throw new Error(`Unsupported schema keyword "${key}" at ${path || '$'}`);
  }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => matchesType(value, t))) {
      errors.push(`${path || '$'} must be ${types.join(' or ')}`);
      return;
    }
  }
  if (schema.enum && !schema.enum.some((option) => option === value)) {
    errors.push(`${path || '$'} must be one of ${schema.enum.join(', ')}`);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) errors.push(`${path || '$'} must be finite`);
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path || '$'} must be >= ${schema.minimum}`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path || '$'} must be <= ${schema.maximum}`);
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${path || '$'} is too short`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${path || '$'} is too long`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${path || '$'} has the wrong format`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path || '$'} needs at least ${schema.minItems} items`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path || '$'} allows at most ${schema.maxItems} items`);
    if (schema.items) value.forEach((item, index) => check(schema.items, item, `${path}[${index}]`, errors));
  }
  if (typeOf(value) === 'object') {
    const props = schema.properties ?? {};
    for (const name of schema.required ?? []) {
      if (!Object.hasOwn(value, name)) errors.push(`${path ? `${path}.` : ''}${name} is required`);
    }
    for (const [name, child] of Object.entries(value)) {
      if (props[name]) check(props[name], child, path ? `${path}.${name}` : name, errors);
      else if (schema.additionalProperties === false) errors.push(`${path ? `${path}.` : ''}${name} is not allowed`);
    }
  }
}

/** Returns { valid, errors[] }. Throws only for an invalid schema (a programming error). */
export function validate(schema, value) {
  const errors = [];
  check(schema, value, '', errors);
  return { valid: errors.length === 0, errors };
}

/**
 * Parses model text into JSON: accepts a bare object or one wrapped in a ```json fence or surrounded by prose
 * (takes the outermost {...}). Returns { ok, value, error }.
 */
export function parseModelJson(text) {
  if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'empty response' };
  let candidate = text.trim();
  const fenced = candidate.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) candidate = fenced[1].trim();
  if (!candidate.startsWith('{')) {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start === -1 || end <= start) return { ok: false, error: 'no JSON object found' };
    candidate = candidate.slice(start, end + 1);
  }
  try {
    const value = JSON.parse(candidate);
    if (typeOf(value) !== 'object') return { ok: false, error: 'top-level value is not an object' };
    return { ok: true, value };
  } catch (error) {
    return { ok: false, error: `invalid JSON: ${error.message}` };
  }
}

/** parse + validate in one step. */
export function parseAndValidate(text, schema) {
  const parsed = parseModelJson(text);
  if (!parsed.ok) return { ok: false, errors: [parsed.error] };
  const { valid, errors } = validate(schema, parsed.value);
  return valid ? { ok: true, value: parsed.value } : { ok: false, errors, value: parsed.value };
}
