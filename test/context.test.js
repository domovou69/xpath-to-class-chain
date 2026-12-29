// lib/context.js: a string that is not the whole locator, or whose value goes to an XPath call elsewhere. Every case is
// written to a folder with `--write` and read back.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { scanPath, scanText } = require('../lib/scanner');
const { checkReport } = require('../contract/check');

const A = "//XCUIElementTypeButton[@name='a']", B = "//XCUIElementTypeButton[@name='b']";
const CHAIN = "**/XCUIElementTypeButton[`name == 'a'`]";
const PART = 'call-not-supported', JOINED = 'unreadable-string', NAME = 'no-call';

// One folder in the temp directory of the system for the whole run, a subfolder per case
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'xpath-context-'));
let count = 0;

// The files after `--write`, and the outcome of each record: 'edit' or a code
function writeAll(files, loose) {
  const root = path.join(base, String(++count));
  fs.mkdirSync(root);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(root, name), text);
  const report = scanPath(root, { write: true, loose });
  assert.deepStrictEqual(checkReport(report), []);
  return {
    after: Object.fromEntries(Object.keys(files).map(name => [name, fs.readFileSync(path.join(root, name), 'utf8')])),
    outcomes: report.records.map(r => (r.edit ? 'edit' : (r.blocked || r.reason).code)),
  };
}

const find = 'd.find_element(AppiumBy.XPATH, ';
// [file, source, expected]: a string is the file after --write; a list is the outcome of each record, and the file stays
// as it was when none of them is 'edit'.
for (const [name, source, want] of [
  // a comment that ends at offset 1 does not blank the file
  ['a.py', `#\n# Licence\n${find}"${A}" if new else "${B}")`, [PART, NAME]],
  ['a.rb', `#\n# Licence\nd.find_element(:xpath, "${A}" || other)`, [PART]],
  ['a.py', `#\n# Licence\n${find}"${A}")`, `#\n# Licence\nd.find_element(AppiumBy.IOS_CLASS_CHAIN, "${CHAIN}")`],
  // a comment does not start in a regex
  ['a.ts', `const u = s.replace(/^https?:\\/\\//, ''); const X = "${A}";\nBy.xpath(X);`, [NAME]],
  ['a.ts', `const u = s.split(/[/*]/);\nconst X = "${A}";\nBy.xpath(a ? b : X);`, [NAME]],

  // a quoted key
  ['a.ts', `const L = { 'save-btn': "${A}" };\nBy.xpath(L['save-btn']);`, [NAME]],
  ['a.ts', `const L = { 'save-btn': "${A}" };\n$(L['save-btn'] + '/XCUIElementTypeImage');`, [NAME]],
  ['a.ts', `const L = { 'the button': "${A}" };\n$(\`\${L['the button']}/XCUIElementTypeImage\`);`, [NAME]],
  ['a.ts', `const L = { 'save-btn': "${A}" };\n$(L['save-btn']);`, ['edit']],

  // a function that returns the string after other lines
  ['a.ts', `function save(n) {\n  log(n);\n  return "${A}";\n}\nBy.xpath(save(1));`, [NAME]],
  ['a.ts', `const save = n => {\n  if (n) {\n    return "${A}";\n  }\n  return "${B}";\n};\nBy.xpath(save(1));`, [NAME, NAME]],
  ['a.ts', `class P {\n  get save() {\n    log();\n    return "${A}";\n  }\n  tap() { return By.xpath(this.save); }\n}`, [NAME]],
  ['a.ts', `function save(n) {\n  log(n);\n  return "${A}";\n}\n$(save(1));`, ['edit']],

  // any name of the argument
  ['a.ts', `const L = { save: "${A}" };\nBy.xpath(a ? b : L.save);`, [NAME]],
  ['a.ts', `const L = { save: "${A}" };\nd.findElement('xpath', custom || L.save);`, [NAME]],
  ['a.ts', `const X = "${A}";\nBy.xpath(\`(\${X})[2]\`);`, [NAME]],
  ['a.ts', `enum L { SAVE = "${A}" }\nconst l = { using: 'xpath', value: L.SAVE };`, [NAME]],

  // a list
  ['a.ts', `const X = ["${A}", "${B}"];\nBy.xpath(X[1]);`, [NAME, NAME]],
  ['a.ts', `const X = ["${A}"];\n$(X[0] + '/XCUIElementTypeImage');`, [NAME]],
  ['a.ts', `const X = ["${A}", "${B}"];\n$(X[1]);`, ['edit', 'edit']],

  // names that only look alike, and a constant used whole
  ['a.ts', `const X = "${A}";\nawait $(X).click();`, `const X = "-ios class chain:${CHAIN}";\nawait $(X).click();`],
  ['a.ts', `const X = "${A}";\nconst XY = 1;\nBy.xpath(XY);`, ['edit']],
  ['a.ts', `const X = "${A}";\nit('xpath', async () => { await $(X); });`, ['edit']],
  ['a.ts', `const X = "${A}";\nconsole.log('rows: ' + $$(X).length);`, ['edit']],

  // Ruby: a method with no brackets keeps the locator
  ['a.rb', `d.find_element(:xpath, "${A}".freeze)`, `d.find_element(:class_chain, "${CHAIN}".freeze)`],
  ['a.rb', `LOC = [:xpath, "${A}".strip.freeze]`, ['edit']],
  ['a.rb', `find_element :xpath, "${A}" rescue nil\n`, ['edit']],

  // Python: a tuple with no brackets ends with the line
  ['a.py', `from appium.webdriver.common.appiumby import AppiumBy\nLOC = AppiumBy.XPATH, "${A}"\nif x:\n    pass\n`,
    `from appium.webdriver.common.appiumby import AppiumBy\nLOC = AppiumBy.IOS_CLASS_CHAIN, "${CHAIN}"\nif x:\n    pass\n`],
  ['a.py', `def save(self): return AppiumBy.XPATH, "${A}"\n\nif x: pass\n`, ['edit']],
  ['a.py', `LOC = AppiumBy.XPATH, "${A}" if new else other\n`, [PART]],
  ['a.py', `d.find_element(\n    by=AppiumBy.XPATH,\n    value="${A}"\n    if new\n    else other)`, [PART]],
  ['a.py', `d.find_element(\n    by=AppiumBy.XPATH,\n    value="${A}"\n    "/XCUIElementTypeImage")`, [JOINED]],
  ['a.py', `${find}"//XCUIElementTypeButton[@name='%s']" % "OK")`, ['edit']],
  ['a.py', `${find}"${A}")  # or "x"\n`, ['edit']],

  // too far to tell where the string goes
  ['a.ts', `const X = [\n${`  "${A}",\n`.repeat(1000)}];`, null],
]) {
  test(`${name} ${source.replace(/\n/g, '⏎').slice(0, 130)}`, () => {
    for (const loose of [false, true]) {
      const { after, outcomes } = writeAll({ [name]: source }, loose);
      if (want === null) {
        assert.deepStrictEqual([...new Set(outcomes)].sort(), ['edit', NAME]);
        assert.strictEqual(outcomes.at(-1), NAME);
      } else if (typeof want === 'string') assert.strictEqual(after[name], want);
      else {
        assert.deepStrictEqual(outcomes, want);
        assert.strictEqual(after[name] !== source, want.includes('edit'));
      }
    }
  });
}

test('the use is in another file of the folder', () => {
  const declared = `export const LIST = ["${A}"];\nexport const L = { 'save-btn': "${B}" };\n`;
  for (const [use, list, save] of [
    ['By.xpath(LIST[0]);', false, true],
    ["By.xpath(a ? b : L['save-btn']);", true, false],
    ["$(L['save-btn'] + '/XCUIElementTypeImage');", true, false],
    ['$(`${LIST[0]}/XCUIElementTypeImage`);', false, true],
    ["$(LIST[0]); $(L['save-btn']);", true, true],
  ]) {
    for (const [a, b] of [['a.ts', 'b.js'], ['b.ts', 'a.js']]) { // read before and after
      const { after } = writeAll({ [a]: declared, [b]: use }, false);
      assert.deepStrictEqual(after[a].split('\n').slice(0, 2).map(line => line.includes('-ios class chain:')), [list, save], use);
      assert.strictEqual(after[b], use);
    }
  }
});

test('names and brackets that never close do not hang the scan', () => {
  const start = Date.now();
  for (const s of ['${x ', 'x(', 'By.xpath(', 'x + ', 'x.', '} ', ', ']) scanText(`const x = "${A}";${s.repeat(10000)}`, '.js');
  assert.ok(Date.now() - start < 5000);
});
