// Token Radar, model radar-3. Runs on Node 22 with the standard library only.
//
// What it does, in order: read the sealed snapshot (from /input/snapshot.json, or --input
// <file|dir>), score every pre-token protocol with lib/model.ts, refuse a board the gate would
// refuse, then write the ranked board to /output/board.json, the dashboard's data to /output/data.js,
// this repository's dashboard/ and screenshots/ into /output, and /output/dossier.json last, with the
// vendored make.fun library. The dossier is built from the finished /output, so the scorer can
// rebuild it byte for byte.
//
// The dashboard is a static page with no network: dashboard/index.html, dashboard/app.css and
// dashboard/app.js read /output/data.js, the same board this program writes.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const root = fileURLToPath(new URL('.', import.meta.url));

/** The gate's own caps: the text cap shapes the dossier's bytes, the others only refuse. */
const DOSSIER_TEXT_BYTES = 65_536;
const SHOTS = { max: 4, max_bytes: 524_288 };
const DASH = { max_files: 400, max_bytes: 4_194_304 };
const SHOT_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** The value after `--name <value>` or `--name=<value>`, else `fallback`. */
function flag(name: string, fallback: string): string {
  const argv = process.argv;
  const spot = argv.indexOf(`--${name}`);
  if (spot >= 0 && spot + 1 < argv.length) return argv[spot + 1] as string;
  const glued = argv.find((a) => a.startsWith(`--${name}=`));
  return glued === undefined ? fallback : glued.slice(name.length + 3);
}

/** Where the snapshot comes from: a file, or the snapshot.json inside a directory. */
function snapshotPath(given: string): string {
  return given.endsWith('.json') ? given : join(given, 'snapshot.json');
}

const input = snapshotPath(flag('input', '/input'));
if (!existsSync(input)) {
  process.stderr.write(
    `token radar: no snapshot at ${input}\n` +
      `token radar: pass --input <snapshot.json|directory>, or mount the sealed /input\n`,
  );
  process.exit(2);
}
const output = resolve(flag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output'));

const snapshot = parseSnapshot(readFileSync(input, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const problem = boardIssue(board, snapshot);
if (problem !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${problem}\n`);
  process.exit(1);
}

mkdirSync(output, { recursive: true });
writeFileSync(join(output, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(output, 'data.js'), dataScript(radar));

/** Copy a directory's plain files into `dest`, skipping dot-names; returns what it copied. */
function copyDir(from: string, dest: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(dest, { recursive: true });
  const done: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const src = join(from, name);
    if (!statSync(src).isFile()) continue;
    copyFileSync(src, join(dest, name));
    done.push(name);
  }
  return done;
}

const pageFiles = copyDir(join(root, 'dashboard'), join(output, 'dashboard'));
const shots = copyDir(join(root, 'screenshots'), join(output, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(
    `token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}; ` +
      `hand in 3: the board, a detail view and a filtered view\n`,
  );
  process.exit(1);
}
for (const name of shots) {
  if (!SHOT_NAME.test(name)) {
    process.stderr.write(
      `token radar: screenshots/${name} is not a plain name: letters, digits and . _ -, 1 to 128 characters\n`,
    );
    process.exit(1);
  }
}

// Dossier last, from the finished /output: the scorer rebuilds it and compares the bytes.
writeFileSync(
  join(output, 'dossier.json'),
  buildDossier(output, { text_max_bytes: DOSSIER_TEXT_BYTES, screenshots: SHOTS, dashboard: DASH }),
);

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ` +
    `${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: wrote ${join(output, 'board.json')}, ${join(output, 'data.js')}, ` +
    `${join(output, 'dashboard')} (${pageFiles.length} files), ${join(output, 'screenshots')} ` +
    `(${shots.length} images) and ${join(output, 'dossier.json')}\n`,
);
