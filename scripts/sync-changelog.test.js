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

// --- Marker-scoped replacement -------------------------------------------
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { replaceBetweenMarkers } = require('./sync-changelog.js');

const REPO = path.resolve(__dirname, '..');
const START = '{/* changelog:start */}';
const END = '{/* changelog:end */}';

function outside(page) {
  const s = page.indexOf(START);
  const e = page.indexOf(END);
  return { before: page.subarray(0, s + START.length), after: page.subarray(e) };
}

// Builds a throwaway copy of the docs repo with sibling kb2b sources.
function makeFixture({ dropMarkers = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kb2b-docs-sync-'));
  const docs = path.join(root, 'kb2b-docs');
  fs.mkdirSync(path.join(docs, 'scripts'), { recursive: true });
  fs.mkdirSync(path.join(docs, 'en'));
  fs.mkdirSync(path.join(docs, 'es'));
  fs.copyFileSync(path.join(__dirname, 'sync-changelog.js'), path.join(docs, 'scripts', 'sync-changelog.js'));
  for (const f of ['en/changelog.mdx', 'es/cambios.mdx']) {
    let page = fs.readFileSync(path.join(REPO, f), 'utf8');
    if (dropMarkers && f.startsWith('es/')) page = page.replace(END, '');
    fs.writeFileSync(path.join(docs, f), page);
  }
  const kb2b = path.join(root, 'kb2b');
  fs.mkdirSync(kb2b);
  fs.writeFileSync(path.join(kb2b, 'CHANGELOG.md'), [
    '# Changelog', '',
    '## [Unreleased]', '',
    '## [9.9.0] - 2026-12-01', '',
    '- kb2b now works with kb2b-desktop at kb2b.app. Click "Link with kb2b".', '',
    '## [9.8.0] - 2026-11-01', '',
    '- Older entry about kb2b.', '',
  ].join('\n'));
  const desktop = path.join(root, 'kb2b-desktop');
  fs.mkdirSync(desktop);
  const git = (...args) => execFileSync('git', ['-C', desktop, ...args], { stdio: 'ignore' });
  git('init', '-q');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'release: v9.9.0 for kb2b desktop');
  git('tag', 'v9.9.0');
  return { root, docs };
}

function runSync(docs, ...args) {
  return spawnSync(process.execPath, [path.join(docs, 'scripts', 'sync-changelog.js'), ...args], { encoding: 'utf8' });
}

const PAGES = ['en/changelog.mdx', 'es/cambios.mdx'];

test('sync replaces only the content between the markers; Highlights and Novedades stay byte for byte', () => {
  const { docs } = makeFixture();
  const before = Object.fromEntries(PAGES.map(f => [f, fs.readFileSync(path.join(docs, f))]));
  const res = runSync(docs);
  assert.equal(res.status, 0, res.stderr);
  for (const f of PAGES) {
    const after = fs.readFileSync(path.join(docs, f));
    const o1 = outside(before[f]);
    const o2 = outside(after);
    assert.ok(o1.before.equals(o2.before), `${f}: content before changelog:start changed`);
    assert.ok(o1.after.equals(o2.after), `${f}: content after changelog:end changed`);
    assert.ok(!before[f].equals(after), `${f}: block between markers should have been regenerated`);
    const text = after.toString('utf8');
    assert.match(text, /## \[9\.9\.0\]/);
    assert.match(text, /## KB2B \(web\)/);
    assert.match(text, /KB2B now works with kb2b-desktop at kb2b\.app\. Click "Link with kb2b"\./);
  }
  const en = fs.readFileSync(path.join(docs, 'en/changelog.mdx'), 'utf8');
  const es = fs.readFileSync(path.join(docs, 'es/cambios.mdx'), 'utf8');
  assert.ok(en.includes('## Highlights — week of May 25, 2026'));
  assert.ok(es.includes('## Novedades — semana del 25 de mayo de 2026'));
});

test('sync is idempotent', () => {
  const { docs } = makeFixture();
  assert.equal(runSync(docs).status, 0);
  const once = PAGES.map(f => fs.readFileSync(path.join(docs, f)));
  assert.equal(runSync(docs).status, 0);
  PAGES.forEach((f, i) => assert.ok(once[i].equals(fs.readFileSync(path.join(docs, f))), `${f} changed on second run`));
  const check = runSync(docs, '--check');
  assert.equal(check.status, 0, check.stderr);
});

test('--check reports drift inside the markers only', () => {
  const { docs } = makeFixture();
  assert.equal(runSync(docs).status, 0);
  const f = path.join(docs, 'en/changelog.mdx');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('## Highlights — week of May 25, 2026', '## Highlights — edited'));
  assert.equal(runSync(docs, '--check').status, 0);
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('## [9.9.0]', '## [9.9.1]'));
  assert.equal(runSync(docs, '--check').status, 1);
});

test('missing markers: fails with a clear error and writes nothing', () => {
  const { docs } = makeFixture({ dropMarkers: true });
  const before = Object.fromEntries(PAGES.map(f => [f, fs.readFileSync(path.join(docs, f))]));
  for (const args of [[], ['--check']]) {
    const res = runSync(docs, ...args);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /es\/cambios\.mdx: expected exactly one .* marker/);
    for (const f of PAGES) assert.ok(before[f].equals(fs.readFileSync(path.join(docs, f))), `${f} was modified`);
  }
});

test('replaceBetweenMarkers rejects duplicated or inverted markers', () => {
  assert.throws(() => replaceBetweenMarkers(`a ${START} b ${START} c ${END}`, 'x', 'p'), /found 2 start/);
  assert.throws(() => replaceBetweenMarkers(`a ${END} b ${START} c`, 'x', 'p'), /appears before/);
  assert.throws(() => replaceBetweenMarkers('no markers', 'x', 'p'), /found 0 start and 0 end/);
  assert.equal(replaceBetweenMarkers(`A${START}old${END}B`, 'NEW', 'p'), `A${START}NEW${END}B`);
});
