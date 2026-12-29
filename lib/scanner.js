// Reads and saves the files around scanText (scantext.js).
//
//   scanPath(path, opts) → report   the report of contract/report.schema.json
//   opts.write  save the files; opts.loose  also change `close` locators
const { readdirSync, lstatSync, readFileSync, writeFileSync, chmodSync, statSync, renameSync, rmSync, realpathSync } = require('fs');
const { join, extname, dirname, relative } = require('path');
const { scanText } = require('./scantext');
const { usedNames } = require('./context');
const { LANGUAGE_BY_EXTENSION } = require('./literal');

const FILE_EXTENSIONS = [
  // JS / TS ecosystem (WebdriverIO, Appium JS/TS clients)
  '.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.jsx', '.tsx',
  // JVM (Java / Kotlin / Groovy Appium & Selenium clients)
  '.java', '.kt', '.kts', '.groovy',
  // Python (Appium-Python-Client, pytest-bdd)
  '.py',
  // Ruby (appium_lib)
  '.rb',
  // .NET (Appium dotnet driver)
  '.cs',
  // PHP
  '.php',
  // Swift / Objective-C (XCUITest-style sources)
  '.swift', '.m',
  // Data / config / BDD files that often hold page-object locators
  '.json', '.yaml', '.yml', '.xml', '.feature', '.properties', '.txt',
];

// Directories we never want to descend into — scanning them is slow and, worse,
// would rewrite locator-looking strings inside third-party/build artifacts.
const IGNORE_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'coverage', '.cache']);

// Walks `dir` depth-first, invoking `callback` for every regular file.
//
// Symlinks (and Windows directory junctions, which lstat also reports as links)
// are never followed. Following them lets a link inside the target tree point
// anywhere on disk, and --write would then rewrite files the user never asked
// us to touch — plus a link cycle would recurse until ELOOP. A skipped
// directory link is announced, since it may hide files the user expected to see.
//
// A directory we cannot read goes to `onError` and is stepped over: one
// permission-denied folder should not throw away the whole scan.
function walkDir(dir, callback, onError = () => {}) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch (e) {
    onError(dir, `cannot read directory: ${e.code || e.message}`);
    return;
  }

  entries.forEach(entry => {
    const entryPath = join(dir, entry);
    let stat;
    try {
      stat = lstatSync(entryPath);
    } catch (e) {
      onError(entryPath, `cannot stat: ${e.code || e.message}`);
      return;
    }

    if (stat.isSymbolicLink()) {
      if (!IGNORE_DIRS.has(entry)) console.error(`[skip] symlink not followed: ${entryPath}`);
      return;
    }
    if (stat.isDirectory()) {
      if (IGNORE_DIRS.has(entry)) return;
      walkDir(entryPath, callback, onError);
    } else if (stat.isFile()) {
      callback(entryPath);
    }
  });
}

// Saves through a temporary file in the same folder and a rename, so an interrupted run
// never leaves a half-written source file; the file keeps its mode.
function writeFileAtomic(filePath, text) {
  const tmp = `${filePath}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, text, 'utf8');
    chmodSync(tmp, statSync(filePath).mode & 0o7777);
    renameSync(tmp, filePath);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

// Decoding a latin-1 / UTF-16 file as utf8 replaces every undecodable byte with U+FFFD across the WHOLE file, so
// writing it back destroys the entire file rather than editing one locator. Such a file is not read at all.
function readUtf8(filePath) {
  const buf = readFileSync(filePath);
  const content = buf.toString('utf8');
  if (!Buffer.from(content, 'utf8').equals(buf)) throw new Error('not valid UTF-8');
  return content;
}

function scanPath(target, opts = {}) {
  const isDir = statSync(target).isDirectory();
  // a link named by the user: the file behind it is saved, the link stays
  const root = isDir ? target : dirname(realpathSync(target));
  // Relative to the scan root: a repo with ten index.ts files would otherwise give ten identical rows.
  const name = p => relative(root, p).replace(/\\/g, '/') || '.';
  const records = [], errors = [], paths = [];
  const onError = (p, error) => errors.push({ file: name(p), error });
  if (isDir) walkDir(target, p => { if (FILE_EXTENSIONS.includes(extname(p).toLowerCase())) paths.push(p); }, onError);
  else if (FILE_EXTENSIONS.includes(extname(target).toLowerCase())) paths.push(realpathSync(target));

  // First the names that the JS/TS files use as an XPath: the constant is often in another file
  const names = { xpath: new Set(), base: new Set() };
  for (const p of paths) {
    if (LANGUAGE_BY_EXTENSION[extname(p).toLowerCase()] !== 'js') continue;
    let content;
    try { content = readUtf8(p); } catch { continue; } // reported below
    const used = usedNames(content);
    for (const key of ['xpath', 'base']) for (const n of used[key]) names[key].add(n);
  }

  let files = 0;
  for (const p of paths) {
    let step = 'read';
    try {
      const content = readUtf8(p);
      step = 'process';
      const { records: found, output } = scanText(content, extname(p).toLowerCase(), { loose: opts.loose, file: name(p), usedNames: names });
      step = 'write';
      if (opts.write && output !== content) writeFileAtomic(p, output);
      files++;
      records.push(...found);
    } catch (e) { onError(p, `cannot ${step}: ${e.code || e.message}`); }
  }

  const n = of => records.filter(of).length;
  const summary = {
    ...Object.fromEntries(['exact', 'close', 'unsupported', 'ignored'].map(status => [status, n(r => r.status === status)])),
    edits: n(r => r.edit), blocked: n(r => r.blocked),
  };
  return {
    format: 1, tool: 'xpath-to-class-chain', version: require('../package.json').version, mode: opts.write ? 'write' : 'preview',
    options: { loose: !!opts.loose }, files, summary, records, errors,
  };
}

module.exports = { FILE_EXTENSIONS, IGNORE_DIRS, walkDir, scanText, scanPath };
