// Lets plain Node run lib/core and lib/server/pg.js: resolves the "@/..." alias and stubs "server-only".
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export async function resolve(specifier, context, next) {
  if (specifier === 'server-only') return { url: 'data:text/javascript,export {}', shortCircuit: true };
  // next/* subpaths (next/server for after()) are CommonJS files without an exports map.
  if (/^next\/[a-z-]+$/.test(specifier)) return next(`${specifier}.js`, context);
  if (specifier.startsWith('@/')) {
    const base = path.join(root, specifier.slice(2));
    const file = [base, `${base}.js`, `${base}.mjs`, path.join(base, 'index.js')].find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
    return { url: pathToFileURL(file).href, shortCircuit: true, format: 'module' };
  }
  return next(specifier, context);
}

export async function load(url, context, next) {
  if (url.startsWith('file:') && url.includes(`${root}/lib/`) && url.endsWith('.js')) {
    return { ...(await next(url, { ...context, format: 'module' })), format: 'module' };
  }
  return next(url, context);
}
