// scanText and scanPath: what is rewritten, what is left alone and why, and the report they give.
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { scanText, scanPath, walkDir } = require('../lib/scanner');
const { checkReport } = require('../contract/check');

const DQ = "//XCUIElementTypeButton[@name='OK']"; // for double-quoted strings
const SQ = '//XCUIElementTypeButton[@name="OK"]'; // for single-quoted strings
const DC = "**/XCUIElementTypeButton[`name == 'OK'`]";
const SC = '**/XCUIElementTypeButton[`name == "OK"`]';
const PREFIX = '-ios class chain:';

const codeOf = r => (r.edit ? 'edit' : (r.reason || r.blocked).code);
const outcomes = records => records.map(r => `${r.status} ${codeOf(r)}`);
const scan = (ext, source, opts) => scanText(source, ext, opts);

function folder(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xpath-scan-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return { root, read: name => fs.readFileSync(path.join(root, name), 'utf8') };
}

// --- the call is rewritten with the string ---

for (const [ext, source, output] of [
  ['.java', `driver.findElement(AppiumBy.xpath("${DQ}"));`, `driver.findElement(AppiumBy.iOSClassChain("${DC}"));`],
  ['.java', `driver.findElement(MobileBy.xpath("${DQ}"));`, `driver.findElement(MobileBy.iOSClassChain("${DC}"));`],
  ['.java', `driver.findElement(By.xpath("${DQ}"));`, `driver.findElement(io.appium.java_client.AppiumBy.iOSClassChain("${DC}"));`],
  ['.java', `import io.appium.java_client.AppiumBy;\ndriver.findElement(By.xpath("${DQ}"));`, `import io.appium.java_client.AppiumBy;\ndriver.findElement(AppiumBy.iOSClassChain("${DC}"));`],
  ['.java', `import io.appium.java_client.MobileBy;\ndriver.findElement(By.xpath("${DQ}"));`, `import io.appium.java_client.MobileBy;\ndriver.findElement(MobileBy.iOSClassChain("${DC}"));`],
  ['.java', `driver.findElement(\n    AppiumBy.xpath(\n        "${DQ}"));`, `driver.findElement(\n    AppiumBy.iOSClassChain(\n        "${DC}"));`],
  ['.java', `@iOSXCUITFindBy(xpath = "${DQ}")\nWebElement e;`, `@iOSXCUITFindBy(iOSClassChain = "${DC}")\nWebElement e;`],
  ['.java', `@iOSXCUITFindBys({@iOSXCUITBy(xpath = "${DQ}")})\nWebElement e;`, `@iOSXCUITFindBys({@iOSXCUITBy(iOSClassChain = "${DC}")})\nWebElement e;`],
  ['.java', 'driver.findElement(AppiumBy.xpath("//XCUIElementTypeButton[@name=\\"OK\\"]"));', 'driver.findElement(AppiumBy.iOSClassChain("**/XCUIElementTypeButton[`name == \\"OK\\"`]"));'],
  ['.kt', `@iOSXCUITFindBy(xpath = "${DQ}")\nlateinit var e: WebElement`, `@iOSXCUITFindBy(iOSClassChain = "${DC}")\nlateinit var e: WebElement`],
  // `$` starts a template in Kotlin; `$name` is one, the `$` of a class chain is not
  ['.kt', 'driver.findElement(AppiumBy.xpath("//XCUIElementTypeCell[.//XCUIElementTypeButton[@name=\'$name\']]"))', 'driver.findElement(AppiumBy.iOSClassChain("**/XCUIElementTypeCell[\\$type == \\"XCUIElementTypeButton\\" AND name == \'$name\'\\$]"))'],
  ['.groovy', `driver.findElement(AppiumBy.xpath('${SQ}'))`, `driver.findElement(AppiumBy.iOSClassChain('${SC}'))`],
  ['.py', `driver.find_element(AppiumBy.XPATH, '${SQ}')`, `driver.find_element(AppiumBy.IOS_CLASS_CHAIN, '${SC}')`],
  ['.py', `driver.find_element(by=MobileBy.XPATH, value='${SQ}')`, `driver.find_element(by=MobileBy.IOS_CLASS_CHAIN, value='${SC}')`],
  ['.py', `B0 = (By.XPATH, "${DQ}")`, `B0 = ('${PREFIX.slice(0, -1)}', "${DC}")`],
  ['.py', `from appium.webdriver.common.appiumby import AppiumBy\nB0 = (By.XPATH, "${DQ}")`, `from appium.webdriver.common.appiumby import AppiumBy\nB0 = (AppiumBy.IOS_CLASS_CHAIN, "${DC}")`],
  ['.py', `driver.find_element("xpath", '${SQ}')`, `driver.find_element("-ios class chain", '${SC}')`],
  ['.py', 'driver.find_element(AppiumBy.XPATH, f\'//XCUIElementTypeButton[@name="{n}"]\')', 'driver.find_element(AppiumBy.IOS_CLASS_CHAIN, f\'**/XCUIElementTypeButton[`name == "{n}"`]\')'],
  ['.cs', `driver.FindElement(MobileBy.XPath("${DQ}"));`, `driver.FindElement(MobileBy.IosClassChain("${DC}"));`],
  ['.cs', `driver.FindElement(By.XPath("${DQ}"));`, `driver.FindElement(OpenQA.Selenium.Appium.MobileBy.IosClassChain("${DC}"));`],
  ['.cs', `driver.FindElement("xpath", "${DQ}");`, `driver.FindElement("-ios class chain", "${DC}");`],
  ['.rb', `driver.find_element(:xpath, '${SQ}')`, `driver.find_element(:class_chain, '${SC}')`],
  ['.rb', `driver.find_element(xpath: '${SQ}')`, `driver.find_element(class_chain: '${SC}')`],
  ['.js', `await driver.findElement('xpath', '${SQ}');`, `await driver.findElement('-ios class chain', '${SC}');`],
  // JS/TS with no call: WebdriverIO and CodeceptJS read the strategy from the string
  ['.js', `const a = '${SQ}';`, `const a = '${PREFIX}${SC}';`],
  ['.js', `const xpath = '${SQ}';`, `const xpath = '${PREFIX}${SC}';`], // a variable name is not a strategy
  ['.js', `const p = { ios: '${SQ}', android: '//android.widget.Button' };`, `const p = { ios: '${PREFIX}${SC}', android: '//android.widget.Button' };`],
  ['.js', '$("//XCUIElementTypeButton[@name=\\"OK\\"]")', '$("-ios class chain:**/XCUIElementTypeButton[`name == \\"OK\\"`]")'],
  ['.ts', '$(`//XCUIElementTypeButton[@name="${name}"]`)', '$(`-ios class chain:**/XCUIElementTypeButton[\\`name == "${name}"\\`]`)'],
  ['.ts', '$(`//XCUIElementTypeCell[.//XCUIElementTypeButton[@name="${name}"]]`)', '$(`-ios class chain:**/XCUIElementTypeCell[$type == "XCUIElementTypeButton" AND name == "${name}"$]`)'],
  ['.js', "$('//XCUIElementTypeButton[@name=\"' + name + '\"]')", "$('-ios class chain:**/XCUIElementTypeButton[`name == \"' + name + '\"`]')"],
  ['.js', '$(`//XCUIElementTypeStaticText[@name="a\nb"]`)', '$(`-ios class chain:**/XCUIElementTypeStaticText[\\`name == "a\\\\nb"\\`]`)'],
  // the whole argument, though more code follows the string
  ['.py', 'driver.find_element(AppiumBy.XPATH, "//XCUIElementTypeButton[@name=\'%s\']" % names["a"].x)', 'driver.find_element(AppiumBy.IOS_CLASS_CHAIN, "**/XCUIElementTypeButton[`name == \'%s\'`]" % names["a"].x)'],
  ['.py', `L = AppiumBy.XPATH, "${DQ}"  # it's (a\nM = 1 + 2`, `L = AppiumBy.IOS_CLASS_CHAIN, "${DC}"  # it's (a\nM = 1 + 2`],
  ['.rb', `driver.find_element :xpath, '${SQ}' if visible\nx = 1`, `driver.find_element :class_chain, '${SC}' if visible\nx = 1`],
  // not the argument of an XPath call: a function body, another key
  ['.js', `it('xpath', async () => $('${SQ}'));`, `it('xpath', async () => $('${PREFIX}${SC}'));`],
  ['.js', `const L = { a: By.xpath(x), ios: '${SQ}' };`, `const L = { a: By.xpath(x), ios: '${PREFIX}${SC}' };`],
  // the cheap condition goes first, unless it takes its format argument with it
  ['.js', '$(\'//XCUIElementTypeButton[contains(@name,"a") and @label="b"]\')', '$(\'-ios class chain:**/XCUIElementTypeButton[`label == "b" AND name CONTAINS "a"`]\')'],
  ['.java', 'd.findElement(AppiumBy.xpath(String.format("//XCUIElementTypeButton[contains(@name,\'%s\') and @label=\'%s\']", a, b)));', 'd.findElement(AppiumBy.iOSClassChain(String.format("**/XCUIElementTypeButton[`name CONTAINS \'%s\' AND label == \'%s\'`]", a, b)));'],
]) {
  test(`rewrites ${ext} ${source.replace(/\n/g, '⏎').slice(0, 110)}`, () => {
    const r = scan(ext, source);
    assert.strictEqual(r.output, output);
    assert.strictEqual(r.records.filter(x => x.edit).length, 1);
    assert.ok(r.records.every(x => !x.locator?.startsWith('-')), 'the locator has no prefix');
  });
}

test('edit shows the new literal and the call', () => {
  assert.deepStrictEqual(scan('.java', `\ndriver.findElement(AppiumBy.xpath("${DQ}"));`, { file: 'A.java' }).records, [{
    file: 'A.java', line: 2, xpath: DQ, status: 'exact', strategy: '-ios class chain', locator: DC, warnings: [], call: 'findElement',
    edit: { string: `"${DC}"`, call: { from: 'AppiumBy.xpath', to: 'AppiumBy.iOSClassChain' } },
  }]);
  assert.deepStrictEqual(scan('.js', `$('${SQ}')`).records[0].edit, { string: `'${PREFIX}${SC}'` });
});

// --- left alone, with the reason ---

for (const [ext, source, ...want] of [
  // no form for class chain in the client
  ['.java', `@FindBy(xpath = "${DQ}")\nWebElement e;`, 'exact call-not-supported'],
  ['.java', `@FindBy(how = How.XPATH, using = "${DQ}")\nWebElement e;`, 'exact call-not-supported'],
  ['.java', `driver.findElementByXPath("${DQ}");`, 'exact call-not-supported'],
  ['.java', `org.openqa.selenium.By.xpath("${DQ}");`, 'exact call-not-supported'],
  ['.py', `driver.find_element_by_xpath('${SQ}')`, 'exact call-not-supported'],
  ['.py', `self.tap("xpath", '${SQ}')`, 'exact call-not-supported'],
  ['.cs', `[FindsByIOSUIAutomation(XPath = "${DQ}")]\nprivate IWebElement e;`, 'exact call-not-supported'],
  ['.cs', `[FindsBy(How = How.XPath, Using = "${DQ}")]\nprivate IWebElement e;`, 'exact call-not-supported'],
  ['.cs', `driver.FindElement(AppiumBy.XPath("${DQ}"));`, 'exact call-not-supported'],
  ['.rb', `xpath('${SQ}')`, 'exact call-not-supported'],
  ['.rb', `foo(xpath: '${SQ}')`, 'exact call-not-supported'],
  ['.js', `I.click({ xpath: '${SQ}' });`, 'exact call-not-supported'],
  ['.js', `driver.findElement(By.xpath('${SQ}'));`, 'exact call-not-supported'],
  ['.php', `$driver->findElement(WebDriverBy::xpath('${SQ}'));`, 'exact client-not-supported'],
  // no call around the string
  ['.java', `static final String LOC = "${DQ}";\ndriver.findElement(AppiumBy.xpath(LOC));`, 'exact no-call'],
  ['.kt', `const val LOC = "${DQ}"`, 'exact no-call'],
  ['.cs', `const string Loc = "${DQ}";`, 'exact no-call'],
  ['.py', `LOC = '${SQ}'`, 'exact no-call'],
  ['.rb', `LOC = '${SQ}'`, 'exact no-call'],
  ['.php', `$loc = '${SQ}';`, 'exact no-call'],
  ['.json', `{ "ok": "${DQ}" }`, 'exact no-call'],
  ['.yml', `ok: "${DQ}"\n`, 'exact no-call'],
  ['.properties', `ok="${DQ}"\n`, 'exact no-call'],
  ['.swift', `driver.findElement(AppiumBy.xpath("${DQ}"))`, 'exact no-call'],
  // an XPath call that closed earlier on the line is not the call of the next string
  ['.java', `driver.findElement(By.xpath("//a")); String loc = "${DQ}";`, 'exact no-call'],
  // JS/TS: the name is an XPath somewhere else in the file
  ['.js', `const X = '${SQ}';\nI.click(By.xpath(X));`, 'exact no-call'],
  ['.js', `const L = { ok: '${SQ}' };\ndriver.findElement('xpath', L.ok);`, 'exact no-call'],
  ['.js', `const L = { ok: '${SQ}' };\nI.click({ xpath: L.ok });`, 'exact no-call'],
  ['.js', `const xpath = '${SQ}';\nI.click({ xpath });`, 'exact no-call'],
  ['.ts', 'const cell = (n: string) => `//XCUIElementTypeCell[@name="${n}"]`;\nBy.xpath(cell("a"));', 'exact no-call'],
  ['.js', `class P { get ok() { return '${SQ}'; } tap() { return By.xpath(this.ok); } }`, 'exact no-call'],
  ['.js', `const x = ios ? '${SQ}' : '//android.widget.Button';\nBy.xpath(x);`, 'exact no-call', 'ignored other-platform'],
  // the string is one of several in the argument: the call cannot change for all of them
  ['.py', `driver.find_element(AppiumBy.XPATH, "${DQ}" if new else "${DQ}")`, 'exact call-not-supported', 'exact no-call'],
  ['.py', `L = (AppiumBy.XPATH, "${DQ}" or other)`, 'exact call-not-supported'],
  ['.py', `L = (AppiumBy.XPATH, "//XCUIElementTypeButton[@name='%s']" % n if n else other)`, 'exact call-not-supported'],
  ['.py', `L = (\n    AppiumBy.XPATH,\n    "${DQ}"\n    if new\n    else other)`, 'exact call-not-supported'],
  ['.rb', `driver.find_element(:xpath, '${SQ}' || other)`, 'exact call-not-supported'],
  ['.kt', `driver.findElement(AppiumBy.xpath("${DQ}".takeIf { a } ?: other))`, 'exact call-not-supported'],
  ['.js', `driver.findElement('xpath', '${SQ}' || other);`, 'exact call-not-supported'],
  // JS/TS: inside an XPath call, not first in it
  ['.js', `driver.findElement('xpath', a ? '${SQ}' : '${SQ}');`, 'exact call-not-supported', 'exact call-not-supported'],
  ['.js', `By.xpath(a ? '${SQ}' : '${SQ}');`, 'exact call-not-supported', 'exact call-not-supported'],
  ['.js', `By.xpath(custom || '${SQ}');`, 'exact call-not-supported'],
  ['.js', `By.xpath(pick(a, '${SQ}'));`, 'exact call-not-supported'],
  ['.js', `I.click({ xpath: a ? '${SQ}' : '${SQ}' });`, 'exact call-not-supported', 'exact call-not-supported'],
  // a runtime value as a whole condition: a position, or anything else
  ['.java', `driver.findElement(AppiumBy.xpath("${DQ}[" + i + "]"));`, 'unsupported unreadable-string'],
  ['.java', `driver.findElement(AppiumBy.xpath(String.format("${DQ}[%d]", i)));`, 'unsupported unreadable-string'],
  ['.py', `driver.find_element(AppiumBy.XPATH, f"${DQ}[{i}]")`, 'unsupported unreadable-string'],
  ['.js', '$(`//XCUIElementTypeButton[@name="OK" and ${cond}]`)', 'unsupported unreadable-string'],
  // joined after the format call
  ['.java', `By.xpath(String.format("//XCUIElementTypeCell[@name='%s']", a) + "//XCUIElementTypeButton");`, 'unsupported unreadable-string', 'unsupported unreadable-string'],
  // joined with other text
  ['.js', "const cell = '//XCUIElementTypeCell[@name=\"a\"]';\n$(cell + '//XCUIElementTypeButton');", 'exact no-call', 'unsupported unreadable-string'],
  ['.ts', 'const cell = \'//XCUIElementTypeCell[@name="a"]\';\n$(`${cell}//XCUIElementTypeButton`);', 'exact no-call'],
  ['.js', '$(cell + "//XCUIElementTypeButton")', 'unsupported unreadable-string'],
  ['.js', '$(cell.concat("//XCUIElementTypeButton"))', 'unsupported unreadable-string'],
  ['.py', `X = (AppiumBy.XPATH, "${DQ}"\n     "//XCUIElementTypeImage")`, 'unsupported unreadable-string', 'unsupported unreadable-string'],
  ['.kt', `AppiumBy.xpath("""${DQ}""")`, 'unsupported unreadable-string'],
  ['.java', '// By.xpath("//XCUIElementTypeButton[@name=\'a\n//   b\']")', 'unsupported unreadable-string'],
  // the class chain takes the format arguments in another order, or one of them twice
  ['.js', '$(format("//XCUIElementTypeCell[.//XCUIElementTypeButton[@name=\'%s\']][@label=\'%s\']", a, b))', 'exact string-not-writable'],
  ['.js', '$(format("//XCUIElementTypeCell[text()=\'%s\']", a))', 'close string-not-writable'],
  // not for this tool
  ['.js', '$("//android.widget.Button")', 'ignored other-platform'],
  ['.js', `const p = { android: '${SQ}' };`, 'ignored other-platform'],
  ['.java', '@AndroidFindBy(xpath = "//*[@text=\'OK\']")\nWebElement e;', 'ignored other-platform'],
  ['.java', `By.xpath("${PREFIX}${DC}")`, 'ignored already-converted'],
  ['.js', `$('${PREFIX}${SC}')`],
  ['.js', 'const url = "//cdn.example.com/x.js";'],
  ['.java', 'String s = "//XCUIElementTypeCell/following-sibling::XCUIElementTypeCell";', 'unsupported no-equivalent'],
]) {
  test(`leaves ${ext} ${source.replace(/\n/g, '⏎').slice(0, 110)}`, () => {
    for (const loose of [false, true]) {
      const r = scan(ext, source, { loose });
      assert.strictEqual(r.output, source);
      assert.deepStrictEqual(outcomes(r.records), want);
    }
  });
}

// --- close ---

test('close is written with loose only, and needs-loose comes last', () => {
  const js = "$$('(//XCUIElementTypeButton)[2]')", java = 'String s = "(//XCUIElementTypeButton)[2]";';
  assert.deepStrictEqual(outcomes(scan('.js', js).records), ['close needs-loose']);
  assert.strictEqual(scan('.js', js).output, js);
  assert.strictEqual(scan('.js', js, { loose: true }).output, `$$('${PREFIX}**/XCUIElementTypeButton[2]')`);
  assert.deepStrictEqual(outcomes(scan('.java', java).records), ['close no-call']);
});

test('//X[1] is exact in a call that uses the first element', () => {
  for (const [ext, source, status] of [
    ['.js', "$('//XCUIElementTypeButton[1]')", 'exact'],
    ['.js', "$$('//XCUIElementTypeButton[1]')", 'close'],
    ['.js', "const a = '//XCUIElementTypeButton[1]'", 'close'],
    ['.js', "$('//XCUIElementTypeButton[2]')", 'close'],
    ['.java', '@iOSXCUITFindBy(xpath = "//XCUIElementTypeButton[1]")\nprivate WebElement e;', 'exact'],
    ['.java', '@iOSXCUITFindBy(xpath = "//XCUIElementTypeButton[1]")\nprivate List<WebElement> e;', 'close'],
  ]) assert.strictEqual(scan(ext, source).records[0].status, status, source);
});

// --- the platform key ---

// The key is a real key: not a comment above the locator; in YAML, the key on the line or the nearest parent by
// indentation, not any `android:` higher up the file.
const B = '"//XCUIElementTypeButton"';
for (const [name, ext, text, android, ios] of [
  ['js line comment', '.js', `// android: separate file\nconst b = ${B}\n`, 0, 1],
  ['ts block comment', '.ts', `/**\n * android: not supported\n */\nexport const b = ${B};\n`, 0, 1],
  ['py hash comment', '.py', `class Login:\n    # android: see android_login.py\n    BUTTON = ${B}\n`, 0, 1],
  ['js key on the line above still counts', '.js', `const p = {\n  android:\n    ${B}\n}`, 1, 0],
  ['js ios key on the line above', '.js', `const p = {\n  ios:\n    ${B}\n}`, 0, 1],
  ['js ternary under the key', '.js', `const p = { android: c ? 'x' : ${B}, ios: ${B} };`, 1, 1],
  ['yaml sibling block above', '.yml', `android:\n  login: login_btn\nlogin_ios: ${B}\n`, 0, 1],
  ['yaml ios block after android block', '.yaml', `android:\n  login: login_btn\nios:\n  login: ${B}\n`, 0, 1],
  ['yaml every value under android', '.yml', `login:\n  android:\n    a: "//*[@text='x']"\n    b: "//*[@text='y']"\n  ios:\n    a: ${B}\n`, 2, 1],
  ['yaml key on the line', '.yml', `login:\n  android: "//*[@text='x']"\n  ios: ${B}\n`, 1, 1],
  ['yaml flow mapping', '.yml', `login: { android: "//*[@text='x']", ios: ${B} }\n`, 1, 1],
  ['yaml list item under android', '.yml', `android:\n  - "//*[@text='x']"\n  - "//*[@text='y']"\nios:\n  - ${B}\n`, 2, 1],
  // a block sequence may sit at its key's indentation: `- ` there is the key's child
  ['yaml compact list under android', '.yml', `android:\n- '//*[@name="Login"]'\nios:\n- ${B}\n`, 1, 1],
  ['yaml compact list of maps under android', '.yml', `android:\n- login: '//*[@name="Login"]'\n  back: '//*[@name="Back"]'\nios:\n- login: ${B}\n`, 2, 1],
  ['yaml compact list item is not a parent', '.yml', `pages:\n- android\n- name: ${B}\n`, 0, 1],
  // an apostrophe in a comment does not pair with a quote below it
  ['js apostrophe in a comment, quoted key', '.js', `const L = {\n  // it's\n  'android': '//*[@name="Login"]',\n  ios: ${B},\n};`, 1, 1],
  ['py apostrophe in a comment, quoted key', '.py', `L = {\n  # doesn't exist\n  'android': '//*[@name="Login"]',\n  'ios': ${B},\n}`, 1, 1],
  ['js apostrophe in a comment, ternary', '.js', `const L = {\n  // it's\n  android: c ? 'x' : '//*[@name="Login"]',\n  ios: ${B},\n};`, 1, 1],
  ['js apostrophe in a block comment', '.js', `const L = {\n  /* it's, ok */\n  'android': '//*[@name="Login"]',\n};`, 1, 0],
  ['js comment marker inside a string', '.js', `const L = { url: 'http://x', android: '//*[@name="Login"]' };`, 1, 0],
  // an Android id on the line above is a value, not a key (Phase 7, eliasnogueira)
  ['java android id on the line above', '.java', `@AndroidFindBy(id = "android:id/message")\n@iOSXCUITFindBy(xpath = ${B})\nWebElement e;`, 0, 1],
  ['js android. inside a value', '.js', `$('//XCUIElementTypeButton[@name="my.android.helper"]')`, 0, 1],
]) {
  test(`platform key: ${name}`, () => {
    const { records } = scan(ext, text);
    const n = status => records.filter(r => (r.status === 'ignored') === status).length;
    assert.deepStrictEqual([n(true), n(false)], [android, ios]);
  });
}

// When each list item walked back over all the siblings above it, 16000 items took 25 s; the time grows ~4x for 4x
// the items, not ~16x.
test('a long YAML list is linear', () => {
  const time = n => {
    let list = 'root:\n';
    for (let i = 0; i < n; i++) list += `  - '//XCUIElementTypeButton[@name="b${i}"]'\n`;
    const started = process.hrtime.bigint();
    assert.strictEqual(scan('.yml', list).records.length, n);
    return Number(process.hrtime.bigint() - started);
  };
  const small = time(4000);
  assert.ok(time(16000) / small < 10);
});

test('the core has no file system and no console', () => {
  const core = fs.readFileSync(path.join(__dirname, '../lib/scantext.js'), 'utf8').replace(/\/\/[^\n]*/g, '');
  assert.ok(!/require\(['"](?:node:)?(?:fs|path)['"]\)|console\./.test(core));
});

// --- files ---

test('a folder: relative paths, the summary, and nothing written in preview', t => {
  const { root, read } = folder(t, {
    'pages/a.js': `$('${SQ}');\n$$('(${SQ})[2]');\n$('//*[@name="a"]/following-sibling::*');`,
    'A.java': `String s = "${DQ}";`,
    'notes.md': `$('${SQ}')`,
    'node_modules/x/b.js': `$('${SQ}')`,
  });
  const report = scanPath(root);
  assert.deepStrictEqual(checkReport(report), []);
  assert.deepStrictEqual(report.summary, { exact: 2, close: 1, unsupported: 1, ignored: 0, edits: 1, blocked: 2 });
  assert.strictEqual(report.files, 2);
  assert.deepStrictEqual(report.records.map(r => `${r.file}:${r.line}`), ['A.java:1', 'pages/a.js:1', 'pages/a.js:2', 'pages/a.js:3']);
  assert.ok(read('pages/a.js').startsWith(`$('${SQ}')`));

  const written = scanPath(root, { write: true });
  assert.deepStrictEqual(written.records, report.records);
  assert.strictEqual(read('pages/a.js'), `$('${PREFIX}${SC}');\n$$('(${SQ})[2]');\n$('//*[@name="a"]/following-sibling::*');`);
  assert.strictEqual(read('node_modules/x/b.js'), `$('${SQ}')`);
  assert.strictEqual(scanPath(root, { write: true }).summary.edits, 0);
});

test('a constant used as an XPath, or joined, in another file', t => {
  const { root, read } = folder(t, {
    'locators.js': `export const L = {\n  ok: '${SQ}',\n  cell: '//XCUIElementTypeCell[@name="a"]',\n  free: '${SQ}',\n};\n`,
    'page.js': "import { L } from './locators';\nBy.xpath(L.ok);\n$(L.cell + '//XCUIElementTypeButton');\n$(L.free);\n",
  });
  const { records } = scanPath(root, { write: true });
  assert.deepStrictEqual(outcomes(records), ['exact no-call', 'exact no-call', 'exact edit', 'unsupported unreadable-string']);
  assert.strictEqual(read('locators.js').split(PREFIX).length, 2);
});

test('one file, with its mode kept and no temporary file left', t => {
  const { root, read } = folder(t, { 'a.js': `$('${SQ}')`, 'b.js': `$('${SQ}')` });
  fs.chmodSync(path.join(root, 'a.js'), 0o666);
  const report = scanPath(path.join(root, 'a.js'), { write: true });
  assert.deepStrictEqual([report.files, report.records[0].file], [1, 'a.js']);
  assert.strictEqual(read('a.js'), `$('${PREFIX}${SC}')`);
  assert.strictEqual(read('b.js'), `$('${SQ}')`);
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(path.join(root, 'a.js')).mode & 0o777, 0o666);
  assert.deepStrictEqual(fs.readdirSync(root).sort(), ['a.js', 'b.js']);
});

test('a file that is not UTF-8 is an error and stays as it is; a BOM is fine', t => {
  const { root, read } = folder(t, { 'bom.js': `\uFEFF$('${SQ}')` });
  const latin = Buffer.concat([Buffer.from(`// caf`), Buffer.from([0xe9]), Buffer.from(`\n$('${SQ}')`)]);
  fs.writeFileSync(path.join(root, 'latin.js'), latin);
  const report = scanPath(root, { write: true });
  assert.deepStrictEqual(checkReport(report), []);
  assert.deepStrictEqual(report.errors.map(e => e.file), ['latin.js']);
  assert.ok(fs.readFileSync(path.join(root, 'latin.js')).equals(latin));
  assert.strictEqual(read('bom.js'), `\uFEFF$('${PREFIX}${SC}')`);
});

test('links are not followed, a folder that cannot be read is reported', t => {
  const outside = folder(t, { 'x.js': `$('${SQ}')` });
  const { root } = folder(t, { 'a.js': '' });
  fs.symlinkSync(outside.root, path.join(root, 'link'), 'junction');
  assert.strictEqual(scanPath(root, { write: true }).records.length, 0);
  assert.strictEqual(outside.read('x.js'), `$('${SQ}')`);
  const errors = [];
  walkDir(path.join(root, 'missing'), () => {}, (p, error) => errors.push(error));
  assert.match(errors[0], /^cannot read directory/);
});
