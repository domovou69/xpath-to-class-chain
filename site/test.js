// The playground must give what convert() gives: run the built bundle and
// playground.js in a vm and compare on every reference case (audit/coverage-cases.json:
// the spec matrix, the edge cases and the GitHub corpus), with and without the optimizer.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { build, OUT } = require('./build');
const { convert } = require('../xpath-to-class-chain');

build();
const ctx = vm.createContext({});
for (const f of ['converter.js', 'playground.js']) vm.runInContext(fs.readFileSync(path.join(OUT, f), 'utf8'), ctx, { filename: f });
const { convert: browser } = ctx.XpathToClassChain;
const { convertLines } = ctx.Playground;
const plain = v => JSON.parse(JSON.stringify(v));

// the context cases are file fragments, not XPath strings
const CASES = require('../audit/coverage-cases.json').filter(c => typeof c.xpath === 'string');
assert(CASES.length >= 1500, `only ${CASES.length} reference cases`);
let skipped = 0;
let optimizable = 0;
for (const c of CASES) {
  const plainWant = convert(c.xpath, { optimize: false });
  const optWant = convert(c.xpath);
  assert.deepStrictEqual(plain(browser(c.xpath, { optimize: false })), plain(plainWant), `${c.id}: bundle differs`);
  assert.deepStrictEqual(plain(browser(c.xpath)), plain(optWant), `${c.id}: bundle differs with the optimizer`);
  if (/[\r\n]/.test(c.xpath)) { skipped++; continue; } // the page takes one XPath per line, so it cannot hold a line break
  const changed = optWant.locator !== plainWant.locator;
  for (const optimize of [false, true]) {
    const [row] = plain(convertLines(c.xpath, browser, optimize));
    assert.deepStrictEqual(row, plain({ xpath: c.xpath.trim(), ...(optimize ? optWant : plainWant), optimizable: changed }), `${c.id} (optimize ${optimize})`);
  }
  if (changed) optimizable++;
}
// several lines: one entry each, blank lines dropped
const rows = convertLines('\n//XCUIElementTypeButton\r\n\n  //XCUIElementTypeCell  \n', browser, false);
assert.deepStrictEqual(plain(rows.map(r => r.xpath)), ['//XCUIElementTypeButton', '//XCUIElementTypeCell']);
// the page's examples show the status on their label, and one of them shows the optimizer
for (const e of ctx.Playground.EXAMPLES) {
  for (const r of convertLines(e.text, browser, false)) assert.strictEqual(r.status, e.label, `example ${e.label}: ${r.xpath}`);
}
assert(ctx.Playground.EXAMPLES.some(e => convertLines(e.text, browser, false).some(r => r.optimizable)), 'no example shows the optimizer');
// the bundle carries the whole core and nothing of Node
const src = fs.readFileSync(path.join(OUT, 'converter.js'), 'utf8');
assert(!/require\(['"](?:fs|path|os|child_process)['"]\)/.test(src));
assert(!/\b(?:process|Buffer)\b/.test(src.replace(/\/\/.*$/gm, '')), 'bundle mentions process or Buffer');
fs.rmSync(OUT, { recursive: true, force: true });
console.log(`playground: ${CASES.length} reference cases match convert(), with and without the optimizer (${optimizable} changed by the optimizer, ${skipped} with a line break checked on the bundle only)`);
