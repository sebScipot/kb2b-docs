#!/usr/bin/env node
/**
 * sync-changelog.js — updates the generated block of es/cambios.mdx and
 * en/changelog.mdx from kb2b/CHANGELOG.md plus kb2b-desktop git tags.
 *
 * Behavior:
 *   - Lists the last N=10 kb2b web versions verbatim from kb2b/CHANGELOG.md
 *   - Lists the last N=8 kb2b-desktop versions from git tags
 *   - Replaces ONLY the content between the changelog:start and
 *     changelog:end markers. Everything outside the markers
 *     (frontmatter, AUTO-GENERATED comment, Highlights / Novedades, Info
 *     banner, trailing content) is kept byte for byte.
 *   - If a page lacks exactly one start marker followed by one end marker,
 *     the script exits with an error and writes nothing.
 *   - Visible lowercase "kb2b" is written "KB2B" (identifiers, domains,
 *     URLs, code, comments and the kb2b-desktop button labels are kept)
 *   - For ES, content is shown as-is (CHANGELOG is mostly English already);
 *     full per-locale translation is a Phase 2+ concern. A banner explains.
 *
 * Usage:
 *   node scripts/sync-changelog.js
 *   node scripts/sync-changelog.js --check
 *
 * Source of truth:
 *   - kb2b/CHANGELOG.md
 *   - kb2b-desktop git tags (descriptions via `git tag -n99`)
 */

const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');

const DOCS_ROOT = path.resolve(__dirname, '..');
const KB2B_ROOT = path.resolve(DOCS_ROOT, '..', 'kb2b');
const DESKTOP_ROOT = path.resolve(DOCS_ROOT, '..', 'kb2b-desktop');

const WEB_CHANGELOG = path.join(KB2B_ROOT, 'CHANGELOG.md');
const ES_PAGE = path.join(DOCS_ROOT, 'es/cambios.mdx');
const EN_PAGE = path.join(DOCS_ROOT, 'en/changelog.mdx');

const N_WEB = 10;
const N_DESKTOP = 8;

const CHECK_ONLY = process.argv.includes('--check');

// Brand casing: the product is written "KB2B" in visible text. Lowercase
// "kb2b" is kept where it is an identifier rather than the product name:
// domains and emails (kb2b.app, privacy@kb2b.app), URLs, inline code and
// fenced code blocks, MDX/HTML comments, package names (@kb2b/ui),
// repo/path names and slugs (kb2b-desktop, kb2b/CHANGELOG.md), file names
// (kb2b.ts), snake_case identifiers (kb2b_topup_pack_id), and the quoted
// kb2b-desktop button labels "Link with kb2b" / "Vincular con kb2b".
const PROTECTED_SPANS = [
  /```[\s\S]*?(?:```|$)/g,            // fenced code blocks
  /~~~[\s\S]*?(?:~~~|$)/g,            // fenced code blocks (tildes)
  /\{\/\*[\s\S]*?\*\/\}/g,             // MDX comments {/* ... */}
  /<!--[\s\S]*?-->/g,                 // HTML comments
  /(`+)[^`]*?\1/g,                    // inline code
  /\]\([^)\s]*(?:\s+"[^"]*")?\)/g,       // markdown link/image destinations
  /<(?:https?|mailto):[^>]*>/g,        // autolinks
  /\b(?:https?|mailto):[^\s<>)"']+/g,  // bare URLs and mailto links
  /"Link with kb2b"|"Vincular con kb2b"|“Link with kb2b”|“Vincular con kb2b”|«Link with kb2b»|«Vincular con kb2b»/g,
];

// Standalone lowercase "kb2b": not glued to an identifier character on either
// side, not preceded by a dot (docs.kb2b.app) and not followed by a dot plus
// a word character (kb2b.app, kb2b.ts). A sentence-final "kb2b." is renamed.
const BRAND_RE = /(?<![A-Za-z0-9_@.\/-])kb2b(?![A-Za-z0-9_@\/-]|\.[A-Za-z0-9])/g;

function applyBrandCasing(text) {
  const spans = [];
  for (const re of PROTECTED_SPANS) {
    for (const m of text.matchAll(re)) {
      if (m[0].length) spans.push([m.index, m.index + m[0].length]);
    }
  }
  spans.sort((a, b) => a[0] - b[0]);
  let out = '';
  let pos = 0;
  const rename = (chunk) => chunk.replace(BRAND_RE, 'KB2B');
  for (const [start, end] of spans) {
    if (start < pos) continue; // nested inside an earlier protected span
    out += rename(text.slice(pos, start)) + text.slice(start, end);
    pos = end;
  }
  return out + rename(text.slice(pos));
}

function readWebVersions(n) {
  if (!fs.existsSync(WEB_CHANGELOG)) {
    console.warn(`  warn: ${WEB_CHANGELOG} not found, skipping web changelog`);
    return [];
  }
  const src = fs.readFileSync(WEB_CHANGELOG, 'utf8');
  // Split on ## [version] - date headers
  const sections = src.split(/^## \[/m).slice(1);
  return sections.slice(0, n).map(block => '## [' + block.trim());
}

function readDesktopTags(n) {
  if (!fs.existsSync(path.join(DESKTOP_ROOT, '.git'))) {
    console.warn(`  warn: ${DESKTOP_ROOT}/.git not found, skipping desktop tags`);
    return [];
  }
  try {
    const tagsRaw = execSync(`git -C "${DESKTOP_ROOT}" tag --sort=-creatordate`, { encoding: 'utf8' });
    const tags = tagsRaw.trim().split('\n').filter(Boolean).slice(0, n);
    return tags.map(tag => {
      let date = '';
      let subject = '';
      try {
        date = execSync(`git -C "${DESKTOP_ROOT}" log -1 --format=%cd --date=short "${tag}"`, { encoding: 'utf8' }).trim();
      } catch {}
      try {
        subject = execSync(`git -C "${DESKTOP_ROOT}" log -1 --format=%s "${tag}"`, { encoding: 'utf8' }).trim();
      } catch {}
      return { tag, date, subject };
    });
  } catch (e) {
    console.warn(`  warn: failed to read desktop tags: ${e.message}`);
    return [];
  }
}

function buildBlock(webVersions, desktopTags, locale) {
  const webBlock = webVersions.length
    ? webVersions.join('\n\n')
    : (locale === 'es' ? '_No hay versiones publicadas todavía._' : '_No published versions yet._');
  const desktopBlock = desktopTags.length
    ? desktopTags.map(t => `- **${t.tag}** (${t.date}) — ${t.subject}`).join('\n')
    : (locale === 'es' ? '_No hay tags todavía._' : '_No tags yet._');

  // Content that goes BETWEEN the markers (markers excluded).
  return `\n
## kb2b (web)

${webBlock}

## kb2b Desktop

${desktopBlock}

`;
}

const START_MARKER = '{/* changelog:start */}';
const END_MARKER = '{/* changelog:end */}';

function countOccurrences(text, needle) {
  let n = 0;
  let i = text.indexOf(needle);
  while (i !== -1) {
    n++;
    i = text.indexOf(needle, i + needle.length);
  }
  return n;
}

// Returns `page` with only the content between the changelog markers replaced
// by `block`. Throws if the markers are missing, duplicated or out of order.
function replaceBetweenMarkers(page, block, label) {
  const starts = countOccurrences(page, START_MARKER);
  const ends = countOccurrences(page, END_MARKER);
  if (starts !== 1 || ends !== 1) {
    throw new Error(
      `${label}: expected exactly one ${START_MARKER} and one ${END_MARKER} marker, ` +
      `found ${starts} start and ${ends} end marker(s); refusing to rewrite the file`
    );
  }
  const start = page.indexOf(START_MARKER) + START_MARKER.length;
  const end = page.indexOf(END_MARKER);
  if (end < start) {
    throw new Error(
      `${label}: ${END_MARKER} appears before ${START_MARKER}; refusing to rewrite the file`
    );
  }
  return page.slice(0, start) + block + page.slice(end);
}

function main() {
  const web = readWebVersions(N_WEB);
  const desktop = readDesktopTags(N_DESKTOP);

  console.log(`Web changelog: ${web.length} versions`);
  console.log(`Desktop tags: ${desktop.length} (${desktop.map(t => t.tag).join(', ')})`);

  const pages = [
    { file: ES_PAGE, locale: 'es' },
    { file: EN_PAGE, locale: 'en' },
  ];

  // Compute every page first; write nothing if any page is invalid.
  let results;
  try {
    results = pages.map(({ file, locale }) => {
      const current = fs.readFileSync(file, 'utf8');
      const block = applyBrandCasing(buildBlock(web, desktop, locale));
      const next = replaceBetweenMarkers(current, block, path.relative(DOCS_ROOT, file));
      return { file, current, next };
    });
  } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exit(1);
  }

  if (CHECK_ONLY) {
    const drift = results.filter(r => r.next !== r.current);
    if (drift.length) {
      console.error(`✗ drift detected in ${drift.map(r => path.relative(DOCS_ROOT, r.file)).join(', ')} — run \`npm run sync:changelog\` to regenerate`);
      process.exit(1);
    }
    console.log(`✓ changelog pages in sync`);
    process.exit(0);
  }

  for (const { file, next } of results) {
    fs.writeFileSync(file, next);
    console.log(`✓ wrote ${file}`);
  }
}

if (require.main === module) {
  main();
}

module.exports = { applyBrandCasing, buildBlock, replaceBetweenMarkers };
