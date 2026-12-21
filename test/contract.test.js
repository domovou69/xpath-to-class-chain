// The contract of the three converters (contract/README.md): the schema accepts the right examples and rejects the wrong
// ones, and the scanner gives the status and code of every case of cases.json, in a report the schema accepts.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { checkReport, checkResult } = require('../contract/check');
const { valid, invalid } = require('../contract/examples.json');
const { cases } = require('../contract/cases.json');
const schema = require('../contract/report.schema.json');
const { scanText } = require('../lib/scanner');

const check = e => (e.report ? checkReport(e.report) : checkResult(e.result));

for (const e of valid) test(`accepts: ${e.name}`, () => assert.deepStrictEqual(check(e), []));
for (const e of invalid) test(`rejects: ${e.name}`, () => assert.notDeepStrictEqual(check(e), []));

test('the cases use the codes of the schema', () => {
  const codes = JSON.stringify(schema);
  for (const c of cases) for (const code of [c.status, c.reason, c.blocked]) if (code) assert.ok(codes.includes(`"${code}"`), `${c.name}: ${code}`);
});

// {own}: an iOS element type; {other}: an Android class; {attr}: an attribute that converts exactly
const fill = text => text.replaceAll('{own}', 'XCUIElementTypeButton').replaceAll('{other}', 'android.widget.Button').replaceAll('{attr}', 'name');

const reportOf = (records, loose) => {
  const n = of => records.filter(of).length;
  const summary = { exact: n(r => r.status === 'exact'), close: n(r => r.status === 'close'), unsupported: n(r => r.status === 'unsupported'),
    ignored: n(r => r.status === 'ignored'), edits: n(r => r.edit), blocked: n(r => r.blocked) };
  return { format: 1, tool: 'xpath-to-class-chain', version: '2.0.0', mode: 'preview', options: { loose }, files: 1, summary, records, errors: [] };
};

for (const c of cases) {
  test(`case: ${c.name}`, () => {
    for (const loose of [false, true]) {
      const { records } = scanText(fill(c.source), c.ext, { file: `case${c.ext}`, loose });
      assert.deepStrictEqual(checkReport(reportOf(records, loose)), []);
      assert.strictEqual(records.length, c.records ?? 1);
      if (!records.length) continue;
      const [r] = records;
      assert.strictEqual(r.status, c.status);
      if (c.reason) assert.strictEqual(r.reason.code, c.reason);
      if (c.blocked) assert.strictEqual(r.blocked.code, c.blocked);
      if (c.edit) assert.ok(r.edit && !r.blocked, 'an edit is expected');
    }
  });
}
