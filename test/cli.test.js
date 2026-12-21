// The command line, run as a process.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { checkReport } = require('../contract/check');

const CLI = path.join(__dirname, '../xpath-to-class-chain.js');
const SOURCE = '$("//XCUIElementTypeButton[@name=\'Go\']");\n$$("(//XCUIElementTypeButton)[2]");\n';

function run(t, ...args) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'xpath-cli-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  fs.mkdirSync(path.join(cwd, 'tests'));
  fs.writeFileSync(path.join(cwd, 'tests/spec.js'), SOURCE);
  if (args.includes('--bad-file')) { args.splice(args.indexOf('--bad-file'), 1); fs.writeFileSync(path.join(cwd, 'tests/latin.js'), Buffer.from([0xe9])); }
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 20000 });
  return { ...r, after: fs.readFileSync(path.join(cwd, 'tests/spec.js'), 'utf8'), files: fs.readdirSync(cwd) };
}

test('preview is the default and writes nothing', t => {
  const r = run(t, 'tests');
  assert.deepStrictEqual([r.status, r.after], [0, SOURCE]);
  assert.match(r.stdout, /Nothing was written[\s\S]*--loose/);
});

test('--write saves exact, --loose also close', t => {
  assert.strictEqual(run(t, 'tests', '--write').after.split('-ios class chain:').length, 2);
  assert.strictEqual(run(t, 'tests/spec.js', '--write', '--loose').after.split('-ios class chain:').length, 3);
});

test('--json prints the report to stdout and no file', t => {
  const r = run(t, 'tests', '--json');
  const report = JSON.parse(r.stdout);
  assert.deepStrictEqual(checkReport(report), []);
  assert.deepStrictEqual([report.mode, report.options, report.summary.edits, r.files], ['preview', { loose: false }, 1, ['tests']]);
});

test('--help and --version', t => {
  assert.match(run(t, '--help').stdout, /--loose/);
  assert.strictEqual(run(t, '--version').stdout.trim(), require('../package.json').version);
});

test('wrong arguments: exit 1, nothing written', t => {
  for (const args of [[], ['--write'], ['missing'], ['tests', 'other'], ['tests', '--wirte'], ['tests', '--write', '--exact'], ['tests', '--dry-run']]) {
    const r = run(t, ...args);
    assert.deepStrictEqual([r.status, r.after], [1, SOURCE], args.join(' '));
  }
});

test('a file that could not be read: exit 2, the rest is done', t => {
  const r = run(t, 'tests', '--write', '--bad-file');
  assert.strictEqual(r.status, 2);
  assert.match(r.stdout, /not processed: latin\.js/);
  assert.ok(r.after.includes('-ios class chain:'));
});
