#!/usr/bin/env node
// Skill entry point: runs the deterministic xpath-to-class-chain engine on
// locators or source files and prints one JSON report on stdout. Read-only:
// it never writes a file (saving is the main CLI's `--write`).
//
//   node convert.js '<xpath>' ['<xpath>' ...]
//   node convert.js --file locators.txt     one locator per line
//   node convert.js --stdin < locators.txt  same, from stdin
//   node convert.js --scan ./src            source files, as the main CLI sees them
//
// Exit codes: 0 report printed, 2 bad usage, 3 engine not found or older than 2.0 (the skill then
// falls back to the rules in references/class-chain-rules.md).
const { existsSync, readFileSync } = require('fs');
const { dirname, join, resolve } = require('path');

const USAGE = `Usage: convert.js [--file <list> | --stdin | --scan <file-or-dir>] [locator ...]`;

// Where the engine comes from, in order: an explicit checkout, the repository
// this skill ships in, an installed npm package (local, then global).
function findEngine() {
  const candidates = [];
  if (process.env.XPATH_TO_CLASS_CHAIN_HOME) {
    candidates.push({ root: resolve(process.env.XPATH_TO_CLASS_CHAIN_HOME), source: 'XPATH_TO_CLASS_CHAIN_HOME' });
  }
  candidates.push({ root: resolve(__dirname, '../../../..'), source: 'repository' });
  for (const base of [process.cwd(), __dirname]) {
    try {
      const pkg = require.resolve('xpath-to-class-chain/package.json', { paths: [base] });
      candidates.push({ root: dirname(pkg), source: 'npm package' });
    } catch { /* not installed here */ }
  }
  const found = candidates.map(check).find(Boolean);
  if (found) return found;
  // `npm root -g` costs a process spawn, so it is the last resort.
  try {
    const globalRoot = require('child_process').execSync('npm root -g', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return check({ root: join(globalRoot, 'xpath-to-class-chain'), source: 'global npm package' });
  } catch { /* npm not on PATH */ }
  return null;
}

function check(c) {
  const pkgPath = join(c.root, 'package.json');
  if (!existsSync(join(c.root, 'lib', 'converter.js')) || !existsSync(pkgPath)) return null;
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  return pkg.name === 'xpath-to-class-chain' ? { ...c, version: pkg.version } : null;
}

// A pasted locator often keeps the quotes of the source line around it.
function unquote(s) {
  const t = s.trim();
  if (t.length > 1 && /^['"`]/.test(t) && t[t.length - 1] === t[0]) return t.slice(1, -1);
  return t;
}

// convert() as it is (contract/README.md in the repository). A class chain is repaired or optimized instead: `repaired`
// is the new one, or the same when there is nothing to change.
function convertOne(input, lib) {
  if (!input.startsWith('-ios class chain:')) return { input, ...lib.convert(input) };
  const v = lib.optimizeClassChain(input);
  return { input, ...lib.convert(input), ...(v.valid ? { repaired: v.fixedLocator } : { problem: v.reason }) };
}

function main(argv) {
  const args = [...argv];
  let lines = [];
  let scanTarget = null;
  while (args.length) {
    const a = args.shift();
    if (a === '-h' || a === '--help') { console.log(USAGE); return 0; }
    if (a === '--file') {
      const f = args.shift();
      if (!f) { console.error(USAGE); return 2; }
      lines.push(...readFileSync(f, 'utf8').split(/\r?\n/));
    } else if (a === '--stdin') {
      lines.push(...readFileSync(0, 'utf8').split(/\r?\n/));
    } else if (a === '--scan') {
      scanTarget = args.shift();
      if (!scanTarget) { console.error(USAGE); return 2; }
    } else if (a.startsWith('--')) {
      console.error(`Unknown flag: ${a}\n${USAGE}`);
      return 2;
    } else {
      lines.push(a);
    }
  }
  const inputs = lines.map(unquote).filter(Boolean);
  if (!inputs.length && !scanTarget) { console.error(USAGE); return 2; }

  const engine = findEngine();
  if (!engine) {
    console.error('Engine not found. Set XPATH_TO_CLASS_CHAIN_HOME to a checkout of github.com/domovou69/xpath-to-class-chain, or install it: npm i -g xpath-to-class-chain');
    return 3;
  }
  const lib = require(join(engine.root, 'xpath-to-class-chain.js'));
  if (!lib.convert) {
    console.error(`The skill needs xpath-to-class-chain 2.0 or newer, found ${engine.version} (${engine.root}). Update it: npm i -g xpath-to-class-chain`);
    return 3;
  }

  const results = inputs.map(i => convertOne(i, lib));
  if (scanTarget) {
    const target = resolve(scanTarget);
    if (!existsSync(target)) { console.error(`Not found: ${target}`); return 2; }
    const report = lib.scanPath(target);
    results.push(...report.records.map(({ xpath, ...r }) => ({ input: xpath, ...r })));
    for (const e of report.errors) console.error(`Not processed: ${e.file}: ${e.error}`);
  }

  const summary = { total: results.length };
  for (const status of ['exact', 'close', 'unsupported', 'ignored']) summary[status] = results.filter(r => r.status === status).length;
  console.log(JSON.stringify({ engine: { source: engine.source, version: engine.version, root: engine.root }, summary, results }, null, 2));
  return 0;
}

process.exitCode = main(process.argv.slice(2));
