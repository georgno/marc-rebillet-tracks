#!/usr/bin/env node
/**
 * build.mjs - build the static site into dist/.
 *
 *   npm run build                 validate data, assemble dist/, minify
 *   npm run build -- --no-minify  same without minifying (used by npm run dev)
 *
 * The page source (site/index.html) points at ../vendor/kakao-components/ and
 * ../data/ so it also works unbuilt. The build copies exactly the kakao files
 * the page references (plus the fonts their CSS pulls in) to dist/kakao/ and
 * rewrites the paths. No network, YouTube or yt-dlp needed.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative } from 'node:path';
import { SCHEMA_VERSION, validate } from './lib/dataset.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const SITE = join(ROOT, 'site');
const DIST = join(ROOT, 'dist');
const KAKAO = join(ROOT, 'vendor', 'kakao-components');
const DATA = join(ROOT, 'data', 'tracks.json');
const VENDOR_PREFIX = '../vendor/kakao-components/';

// Markers kakao reads at runtime (construction pages, theme-switch).
const KEEP_AS_WRITTEN = /@kakao-settings|@theme |@generated/;

class BuildError extends Error {}

function readDataset() {
  if (!existsSync(DATA)) throw new BuildError('data/tracks.json is missing. Run `npm run scrape` first.');
  let ds;
  try {
    ds = JSON.parse(readFileSync(DATA, 'utf8'));
  } catch (e) {
    throw new BuildError(`data/tracks.json is not valid JSON: ${e.message}`);
  }
  if (ds.schemaVersion !== SCHEMA_VERSION) {
    throw new BuildError(`data/tracks.json has schemaVersion ${ds.schemaVersion}; this build supports ${SCHEMA_VERSION}.`);
  }
  const errors = validate(ds, JSON.parse(readFileSync(join(ROOT, 'data', 'schema.json'), 'utf8')));
  if (errors.length) throw new BuildError(`data/tracks.json fails the schema:\n  ${errors.slice(0, 10).join('\n  ')}`);
  return ds;
}

/** Kakao paths (relative to the repo root of kakao-components) the page uses. */
function kakaoFiles(html) {
  if (!existsSync(join(KAKAO, 'shared', 'tokens.css'))) {
    throw new BuildError('vendor/kakao-components is empty. Run `git submodule update --init`.');
  }
  const files = new Set();
  const re = /(?:src|href)="\.\.\/vendor\/kakao-components\/([^"]+)"/g;
  for (const m of html.matchAll(re)) files.add(m[1]);
  // CSS can pull in more files (fonts) through relative url(...).
  for (const f of [...files]) {
    if (!f.endsWith('.css') || !existsSync(join(KAKAO, f))) continue;
    const css = readFileSync(join(KAKAO, f), 'utf8');
    for (const m of css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) {
      const ref = m[1];
      if (/^(?:data:|https?:|#|\/)/.test(ref)) continue;
      files.add(posix.normalize(posix.join(posix.dirname(f), ref.split(/[?#]/)[0])));
    }
  }
  // page-cloak.js preloads fonts relative to shared/; include them so dist/ has no 404s.
  if (files.has('shared/page-cloak.js') && existsSync(join(KAKAO, 'shared/page-cloak.js'))) {
    const cloak = readFileSync(join(KAKAO, 'shared/page-cloak.js'), 'utf8');
    const block = cloak.match(/const\s+FONTS\s*=\s*\[([\s\S]*?)\]/);
    if (block) {
      for (const m of block[1].matchAll(/['"]([^'"]+\.woff2?)['"]/g)) {
        files.add(posix.normalize(posix.join('shared', m[1])));
      }
    }
  }
  const missing = [...files].filter((f) => !existsSync(join(KAKAO, f)));
  if (missing.length) {
    throw new BuildError(
      `kakao-components files are missing:\n  ${missing.join('\n  ')}\n` +
        'Run `git submodule update --init`, or check the submodule version.',
    );
  }
  return [...files];
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
}

async function minify(dir) {
  let htmlMin, terser, CleanCSS;
  try {
    ({ minify: htmlMin } = await import('html-minifier-terser'));
    terser = await import('terser');
    CleanCSS = (await import('clean-css')).default;
  } catch {
    throw new BuildError('Minifiers not installed. Run `npm ci` (or build with --no-minify).');
  }
  for (const file of walk(dir)) {
    const src = readFileSync(file, 'utf8');
    // Same rules as kakao's own deploy (tools/minify-site.mjs): files with settings
    // blocks or theme markers are read as text at runtime, and vendor files are
    // already minified. Keep all of those as written.
    if (/\.(js|css|html)$/.test(file) && KEEP_AS_WRITTEN.test(src)) continue;
    if (/\.min\.(js|css)$/.test(file) || file.includes(`${join('kakao', 'shared', 'vendor')}`)) continue;
    let out = null;
    if (file.endsWith('.html')) {
      out = await htmlMin(src, {
        collapseWhitespace: true,
        conservativeCollapse: true,
        removeComments: true,
        minifyCSS: true,
        minifyJS: true,
      });
    } else if (file.endsWith('.js')) {
      out = (await terser.minify(src, { module: file.endsWith('app.js') })).code;
    } else if (file.endsWith('.css')) {
      out = new CleanCSS({ level: 1, rebase: false }).minify(src).styles;
    } else if (file.endsWith('.json')) {
      out = JSON.stringify(JSON.parse(src));
    }
    if (out !== null && out !== undefined) writeFileSync(file, out);
  }
}

export async function build({ minify: doMinify = true } = {}) {
  const t0 = Date.now();
  const dataset = readDataset();
  const html = readFileSync(join(SITE, 'index.html'), 'utf8');
  const kakao = kakaoFiles(html);

  rmSync(DIST, { recursive: true, force: true });
  mkdirSync(DIST, { recursive: true });

  // Site sources (rewrite paths in index.html).
  for (const file of walk(SITE)) {
    const rel = relative(SITE, file);
    mkdirSync(dirname(join(DIST, rel)), { recursive: true });
    if (rel === 'index.html') {
      writeFileSync(join(DIST, rel), html.replaceAll(VENDOR_PREFIX, 'kakao/').replaceAll('"../data/', '"data/'));
    } else {
      cpSync(file, join(DIST, rel));
    }
  }
  // Kakao files, same layout under dist/kakao/.
  for (const f of kakao) {
    mkdirSync(dirname(join(DIST, 'kakao', f)), { recursive: true });
    cpSync(join(KAKAO, f), join(DIST, 'kakao', f));
  }
  // Data.
  mkdirSync(join(DIST, 'data'), { recursive: true });
  cpSync(DATA, join(DIST, 'data', 'tracks.json'));
  writeFileSync(join(DIST, '.nojekyll'), '');

  if (doMinify) await minify(DIST);

  const tracks = dataset.videos.reduce((n, v) => n + v.tracks.length, 0);
  console.log(
    `Built dist/ in ${Date.now() - t0} ms: ${dataset.videos.length} videos, ${tracks} tracks, ` +
      `${kakao.length} kakao files${doMinify ? ', minified' : ''}.`,
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  build({ minify: !process.argv.includes('--no-minify') }).catch((e) => {
    console.error(e instanceof BuildError ? `Build failed: ${e.message}` : e);
    process.exit(1);
  });
}
