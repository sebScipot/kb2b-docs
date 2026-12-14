#!/usr/bin/env node
// Tests for the brand casing applied by sync-changelog.js.
// Run: node --test scripts/sync-changelog.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { applyBrandCasing } = require('./sync-changelog.js');

const unchanged = [
  'New home at kb2b.app (EN, ES, CA)',
  'cookie, so kb2b.app and docs.kb2b.app keep the same identifier',
  'the shared `.kb2b.app` cookie',
  'contact `privacy@kb2b.app`',
  'write to privacy@kb2b.app for help',
  'use `https://kb2b.app` instead of `https://kb2b.fly.dev`',
  'see https://github.com/smtx/kb2b/releases/tag/v0.9.1',
  '<https://kb2b.app/desktop/link>',
  '[release](https://github.com/smtx/kb2b)',
  '[Pair with your KB2B workspace](/en/desktop/pair-with-kb2b)',
  '`@kb2b/ui` mapped `--font-sans`',
  'en `infra/bin/kb2b.ts` haga fallar',
  'names `kb2b-active-org` and kb2b-cookie-consent',
  '(`kb2b_topup_pack_id`) and kb2b_topup_pack_id',
  'al vincular kb2b-desktop vivía 90 días',
  'guide in kb2b-docs',
  'service `ai.kb2b.desktop`',
  '{/* AUTO-GENERATED: scripts/sync-changelog.js writes this file from kb2b/CHANGELOG.md and kb2b-desktop git tags. */}',
  '```\nnpm i kb2b\n```',
  'you\'ll see "Link with kb2b".',
  'verás "Vincular con kb2b".',
  'Click “Link with kb2b” again',
];

const changed = [
  ['## kb2b (web)', '## KB2B (web)'],
  ['## kb2b Desktop', '## KB2B Desktop'],
  ['description: "Release notes for kb2b (web) and kb2b Desktop"', 'description: "Release notes for KB2B (web) and KB2B Desktop"'],
  ['description: "Notas de versión de kb2b (web)"', 'description: "Notas de versión de KB2B (web)"'],
  ['El token que kb2b entrega', 'El token que KB2B entrega'],
  ['Nada en kb2b emite un token así', 'Nada en KB2B emite un token así'],
  ['solo dejamos de surfacearlo en kb2b.', 'solo dejamos de surfacearlo en KB2B.'],
  ['liberar la petición en kb2b;', 'liberar la petición en KB2B;'],
  ['The kb2b SDK now', 'The KB2B SDK now'],
  ['(Approach D, kb2b client)', '(Approach D, KB2B client)'],
  ['the "How does kb2b work?" panel', 'the "How does KB2B work?" panel'],
  ['**kb2b** and *kb2b*', '**KB2B** and *KB2B*'],
  ['[kb2b](https://kb2b.app)', '[KB2B](https://kb2b.app)'],
  ['kb2b\'s docs', 'KB2B\'s docs'],
];

test('keeps identifiers, domains, URLs, code, comments and desktop button labels', () => {
  for (const s of unchanged) assert.equal(applyBrandCasing(s), s);
});

test('renames the product name in visible text', () => {
  for (const [input, expected] of changed) assert.equal(applyBrandCasing(input), expected);
});

test('is idempotent', () => {
  const all = [...unchanged, ...changed.map(c => c[0])].join('\n');
  const once = applyBrandCasing(all);
  assert.equal(applyBrandCasing(once), once);
});
