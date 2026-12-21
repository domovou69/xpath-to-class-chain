// Explicit XPath strategies around a locator string (audit RC-S1, RC-S2), and what
// they become.
//
// When a string is passed to a call that names the XPath strategy — `AppiumBy.xpath("…")`,
// `(By.XPATH, '…')`, `@iOSXCUITFindBy(xpath = "…")` — a rewritten string alone finds
// nothing at runtime. So the call and the string are rewritten together where the client
// has a class chain strategy (rewriteStrategy); otherwise the file is left alone.
//
// Markers are per language and taken from the client sources, not guessed:
//   JVM     Selenium By.xpath; java-client AppiumBy / MobileBy (both extend By);
//           xpath() on @iOSXCUITFindBy, @iOSXCUITBy, @AndroidFindBy, @FindBy;
//           @FindBy(how = How.XPATH, using = …); Selenium 3 findElement(s)ByXPath
//   Python  By.XPATH = "xpath"; AppiumBy / MobileBy (subclasses of By);
//           find_element(by, value); Selenium 3 find_element(s)_by_xpath
//   C#      By.XPath (AppiumBy and MobileBy extend By); AppiumDriver.FindElement(string by,
//           string value); XPath = … on the dotnet-client 4.x FindsBy* attributes;
//           [FindsBy(How = How.XPath, Using = …)]; Selenium 3 FindElement(s)ByXPath
//   Ruby    find_element(:xpath, …) / find_element(xpath: …) (SearchContext
//           FINDERS); appium_lib helpers xpath / xpaths
//   JS/TS   CodeceptJS strict locator { xpath: … }; WebdriverIO
//           findElement(s)(using, value); selenium-webdriver By.xpath
//   PHP     php-webdriver WebDriverBy::xpath
// Data/config files and Swift/Objective-C have no call around the string, so
// nothing there is treated as a strategy.
//
// Each pattern is anchored at the end of the text that precedes the opening
// quote, so only the call the string is an argument of counts — an XPath call
// that closed earlier on the same line does not. `\s` spans newlines, so a
// marker on the previous line (multi-line calls, annotations) is found too.
// Group `m` is the marker: the text that is replaced.

// Annotation / attribute arguments up to `<key> =`; quoted strings are skipped
// whole so a `(` or `)` inside an earlier argument value does not end the match.
const ARGS = String.raw`(?:[^()"']|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')*?`;

// The XPath strategy passed as a string: find_element("xpath", …).
const XPATH_STRING = String.raw`(?<m>(?<q>['"])xpath\k<q>)\s*,\s*`;

const JVM = [
  /(?<m>\b(?:AppiumBy|MobileBy|By)\.xpath\s*\(|\bfindElements?ByXPath\s*\()\s*$/,
  new RegExp(String.raw`(?<m>@[\w.]+\s*\(${ARGS}\bxpath\s*=)\s*$`),
  /(?<m>\bHow\.XPATH\s*,\s*using\s*=)\s*$/,
];

const PATTERNS = {
  java: JVM,
  kotlin: JVM,
  groovy: JVM,
  python: [
    /(?<m>\b(?:AppiumBy|MobileBy|By)\.XPATH)\s*,\s*(?:value\s*=\s*)?$/,
    new RegExp(`${XPATH_STRING}(?:value\\s*=\\s*)?$`),
    /(?<m>\bfind_elements?_by_xpath\s*\()\s*$/,
  ],
  csharp: [
    /(?<m>\b(?:AppiumBy|MobileBy|By)\.XPath\s*\(|\bFindElements?ByXPath\s*\()\s*$/,
    new RegExp(`${XPATH_STRING}$`),
    new RegExp(String.raw`(?<m>\b[\w.]+\s*\(${ARGS}\bXPath\s*=)\s*$`),
    /(?<m>\bHow\.XPath\s*,\s*Using\s*=)\s*$/,
  ],
  ruby: [
    /(?<m>:xpath)\s*(?:,|=>)\s*$/,
    /(?<m>(?<![\w:])xpath:)\s*$/,
    new RegExp(`${XPATH_STRING}$`),
    /(?<m>(?<![\w:])xpaths?(?:\s*\(|(?=\s)))\s*$/,
  ],
  js: [
    /(?<m>(?<![\w$])(?<q>['"]?)xpath\k<q>\s*:)\s*$/,
    new RegExp(`${XPATH_STRING}$`),
    /(?<m>\bBy\.xpath\s*\()\s*$/,
  ],
  php: [
    /(?<m>\bWebDriverBy::xpath\s*\()\s*$/,
  ],
};

const { LANGUAGE_BY_EXTENSION } = require('./literal');

// `d`: match indices, so the marker can be rewritten in place.
for (const list of new Set(Object.values(PATTERNS))) {
  list.forEach((re, i) => { list[i] = new RegExp(re.source, `${re.flags}d`); });
}

// What may stand between the strategy and the opening quote: a format call
// (String.format("…%s…", x)) and a string prefix (Python f"" / r"", C# $"" / @"").
const FORMAT_CALL = /String\.format\s*\(\s*$/;
const WRAPPER = {
  java: FORMAT_CALL, kotlin: FORMAT_CALL, groovy: FORMAT_CALL,
  python: /(?<![\w])[rRfFbBuU]{1,2}$/,
  csharp: /(?:[Ss]tring\.Format\s*\(\s*)?(?:\$@|@\$|\$|@)?$/,
};

// How far back from the opening quote a marker may start. Covers a marker a
// few lines up in a formatted call; a longer prefix only costs regex time.
const LOOKBACK = 400;

// Returns { marker, start, end, format } when the string starting at `offset` (its opening quote) is
// passed to an explicit XPath strategy, else null. `marker` is the text shown in reports
// ("AppiumBy.xpath("), start/end its place in `content`; `format`: a format call stands between it and the string.
function findXpathStrategy(content, offset, ext) {
  const lang = LANGUAGE_BY_EXTENSION[ext];
  const patterns = PATTERNS[lang];
  if (!patterns) return null;
  const base = Math.max(0, offset - LOOKBACK);
  let prefix = content.slice(base, offset);
  const whole = prefix;
  if (WRAPPER[lang]) prefix = prefix.replace(WRAPPER[lang], '');
  const format = whole.slice(prefix.length).includes('(');
  for (const re of patterns) {
    const m = re.exec(prefix);
    if (m) {
      const [start, end] = m.indices.groups.m;
      return { marker: m.groups.m.replace(/\s+/g, ' ').replace(/\( /g, '('), start: base + start, end: base + end, format };
    }
  }
  return null;
}

const STRATEGY = '-ios class chain';

// Does the file have the name of the Appium class: an import of it, or a use of it without its package
const JAVA_CLASS = name => new RegExp(String.raw`^[ \t]*import\s+io\.appium\.java_client\.(?:${name}|\*)(?!\s+as\b|[\w.])`, 'm');
const PYTHON_CLASS = name => new RegExp(String.raw`^from\s+[\w.]+\s+import\s+(?:\([^)]*?|[^\n(]*?)\b${name}\b(?!\s+as\b)`, 'm');
const DOTNET_APPIUM = /^\s*using\s+OpenQA\.Selenium\.Appium\s*;/m;

// The strategy at `strategy` (findXpathStrategy) rewritten for class chain → { text }, or { why } when this call has no
// such form. `known`: the string is an argument of findElement(s) or of an expected condition.
// Read in the sources of the released clients on 2026-12-21 (docs/clients.md):
//   java-client 11.1.0     AppiumBy.iOSClassChain, iOSClassChain on @iOSXCUITFindBy and @iOSXCUITBy; 8.6.0 also MobileBy
//   Python 6.7.12          AppiumBy.IOS_CLASS_CHAIN = '-ios class chain' (1.3.0: MobileBy)
//   ruby_lib_core 14.5.1   :class_chain in APPIUM_EXTRA_FINDERS
//   .NET 9.1.0             MobileBy.IosClassChain; the page object attributes have none
//   WebdriverIO 10.2.0     findElement('-ios class chain', …)
// Plain Selenium `By` has no class chain, so By.xpath becomes the Appium class: the short name when the file imports it,
// else the full name (Java, C#) or the strategy string (Python), so the file still compiles.
function rewriteStrategy(strategy, ext, content, known) {
  const lang = LANGUAGE_BY_EXTENSION[ext];
  const text = content.slice(strategy.start, strategy.end);
  const none = { why: `${strategy.marker} has no class chain form` };
  let m;
  if ((m = /^(['"])xpath\1$/.exec(text))) {
    if (!known && !(lang === 'python' && /[^\w)\]\s]\s*[([]\s*$/.test(content.slice(Math.max(0, strategy.start - 100), strategy.start)))) {
      return { why: 'the code that reads the strategy name "xpath" is not known' };
    }
    return { text: `${m[1]}${lang === 'ruby' ? 'class_chain' : STRATEGY}${m[1]}` };
  }
  m = /^(AppiumBy|MobileBy|By)\b/.exec(text);
  const cls = m && m[1];
  // org.openqa.selenium.By.xpath(…): the package name in front would stay
  if (cls === 'By' && content[strategy.start - 1] === '.') return none;
  if (lang === 'java' || lang === 'kotlin' || lang === 'groovy') {
    if (cls) {
      const to = cls !== 'By' ? cls : ['AppiumBy', 'MobileBy'].find(name => JAVA_CLASS(name).test(content)) || 'io.appium.java_client.AppiumBy';
      return { text: text.replace(/^\w+\.xpath/, `${to}.iOSClassChain`) };
    }
    if (/^@(?:[\w.]+\.)?(?:iOSXCUITFindBy|iOSXCUITBy)\s*\(/.test(text)) return { text: text.replace(/\bxpath(\s*=)$/, 'iOSClassChain$1') };
    return none;
  }
  if (lang === 'python' && cls) {
    const to = cls !== 'By' ? cls : ['AppiumBy', 'MobileBy'].find(name => PYTHON_CLASS(name).test(content));
    return { text: to ? `${to}.IOS_CLASS_CHAIN` : `'${STRATEGY}'` };
  }
  if (lang === 'csharp' && (cls === 'MobileBy' || cls === 'By')) {
    const to = cls === 'MobileBy' || DOTNET_APPIUM.test(content) ? 'MobileBy' : 'OpenQA.Selenium.Appium.MobileBy';
    return { text: text.replace(/^\w+\.XPath/, `${to}.IosClassChain`) };
  }
  // `:xpath, '…'` is a pair for find_element; a hash may be read by any code
  if (lang === 'ruby' && text === ':xpath' && (known || /^\s*,/.test(content.slice(strategy.end)))) return { text: ':class_chain' };
  if (lang === 'ruby' && text === 'xpath:' && known) return { text: 'class_chain:' };
  return none;
}

module.exports = { STRATEGY, findXpathStrategy, rewriteStrategy };
