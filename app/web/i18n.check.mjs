// Fails when a language lacks a key, or when the code uses a key that the dictionary lacks.
import { readFileSync, readdirSync } from 'node:fs';
import { CATEGORIES } from './shared.js';
import { dict } from './i18n.js';

const here = new URL('./', import.meta.url);
const problems = [];
const ja = new Set(Object.keys(dict.ja));
const en = new Set(Object.keys(dict.en));
for (const k of ja) if (!en.has(k)) problems.push(`missing in en: ${k}`);
for (const k of en) if (!ja.has(k)) problems.push(`missing in ja: ${k}`);
for (const [lang, d] of Object.entries(dict)) {
  for (const [k, v] of Object.entries(d)) if (typeof v !== 'string' || !v.trim()) problems.push(`empty text: ${lang} ${k}`);
}

const namespaces = new Set([...ja].map((k) => k.split('.')[0]));
const used = new Set();
for (const f of readdirSync(here).filter((x) => x.endsWith('.jsx'))) {
  const src = readFileSync(new URL(f, here), 'utf8');
  for (const m of src.matchAll(/\bt\(\s*['"`]([^'"`]+)['"`]/g)) if (!m[1].includes('${')) used.add(m[1]);
  for (const m of src.matchAll(/['"`]([a-z]+\.[a-z0-9_]+)['"`]/g)) if (namespaces.has(m[1].split('.')[0])) used.add(m[1]);
  for (const m of src.matchAll(/`([a-z]+\.)\$\{/g)) used.add(`${m[1]}*`); // dynamic key: checked below
}
for (const k of used) {
  if (k.endsWith('*')) { if (![...ja].some((x) => x.startsWith(k.slice(0, -1)))) problems.push(`no key for prefix: ${k}`); } else if (!ja.has(k)) problems.push(`used but missing: ${k}`);
}

// Keys that the code builds at run time.
const dynamic = {
  cat: CATEGORIES,
  status: ['pending', 'approved', 'rejected', 'published', 'delisted'],
  split: ['creator', 'ip', 'platform'],
  step: ['working', 'confirm', 'connect', 'sign', 'join', 'check_terms', 'acquire', 'load', 'publish', 'check', 'approve', 'buy'],
};
for (const [ns, names] of Object.entries(dynamic)) for (const n of names) if (!ja.has(`${ns}.${n}`)) problems.push(`missing dynamic key: ${ns}.${n}`);

// Each error code that the client or a contract can raise has a message. These few use the generic text.
const generic = new Set(['http_error', 'bad_request', 'bad_siwe', 'bad_domain', 'bad_chain', 'bad_nonce', 'bad_signature', 'bad_json', 'bad_origin', 'bad_form', 'length_required', 'internal']);
const codes = new Set();
const client = readFileSync(new URL('client.js', here), 'utf8');
for (const m of client.matchAll(/KyokaError\('([a-z_]+)'/g)) codes.add(m[1]);
for (const m of client.matchAll(/'error (\w+)\(/g)) codes.add(m[1].replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase());
const server = readFileSync(new URL('../server.mjs', here), 'utf8');
for (const m of server.matchAll(/fail\(\d+, '([a-z_]+)'/g)) codes.add(m[1]);
for (const c of codes) if (!generic.has(c) && !ja.has(`err.${c}`)) problems.push(`no message for error code: ${c}`);

if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
console.log(`i18n ok: ${ja.size} keys in each language, ${used.size} used, ${codes.size} error codes`);
