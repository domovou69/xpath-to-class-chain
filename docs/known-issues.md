# Known issues and ideas

Problems that were found and deliberately not fixed, sorted by priority. The rule for what gets fixed and what lands here is in the project `CLAUDE.md` ("Scope of fixes"). A row leaves this file when it is fixed or when it turns out to matter (a user report, a corpus hit, a silent wrong result).

- **P1** — silently wrong result (a broken or changed locator reported as exact, a file written wrongly) on realistic input. Never stays here: fix it.
- **P2** — wrong or confusing, but visible to the user (a poor reason, a surprising default), or a decision that is the maintainer's.
- **P3** — cosmetic, internal, or needs input that real code does not contain.

Each row is tracked as an issue on the project board (#N); the table is the index agents read.

Last reviewed: 2026-12-31.

| Priority | Title | Item | Seen in the corpus | Fix when |
|---|---|---|---|---|
| P3 | Vague skip reason for an unquoted `${id}` (#88) | `contains(@name, ${id})` with an unquoted interpolation is `unsupported` with the code `check-failed` ("Leftover XPath syntax") instead of a reason that names the interpolation. The result is right (a skip), only the text is vague. | no | When `rewriteStringFunctions` is touched |
| P3 | Quote and bracket scanners outside `lib/lexer.js` (#89) | Hand-written quote/bracket scanners that are not on `lib/lexer.js`: `callArguments`, `escapeStringLiterals`, `lastStructuralSlash`, `predicates.outsideQuotes`, `validator.blankBlockLiterals` / `hasUnclosedQuote`, `optimizer.parseChainSteps`. Some differ on purpose (they read finished chains or JSON/Java-escaped text). | no | Fix-on-touch: move a scanner onto the lexer only when a bug is found in it |
| P3 | `&&` and `and` rewritten to `AND` in a collapsed type test (#90) | `collapseWildcardTypes` rejoins the remaining clauses with ` AND `, so `&&` and lower-case `and` in them are rewritten to `AND` (same meaning in NSPredicate). | no | Never, unless a user needs the original spelling |
| P3 | XPath and chain list matches in another order on the Appium 4 stack | On the Appium 4 stack (driver 13.8.0, WDA 17.1.4) XPath matches come in document order, while the class chain stays breadth-first. On the Appium 3 stack (driver 12.22.8, WDA 16.17.7, the Sauce Labs image) both are breadth-first. For a non-unique locator that matches at different depths, `findElement` can return another element for the chain than for the XPath. The set of matches and the chains are unchanged. A chain cannot be ordered by document position: the axis steps added in WDA 17 would need it, but they exist only on the Appium 4 stack, and the chain must keep working on Appium 3. | Simulator: 8 of 246 cases (`//Cell/Button` with a nested cell). The harness does not model it (see `audit/harness/README.md`). | Only if users report it; then a warning or a note for non-unique locators, nothing in the chain. |
| P3 | Duplicate `Vertical scroll bar`: XPath finds both, chain one | The page source has two identical system scroll bars. On the Appium 4 stack (WDA 17.1.4) an XPath returns both; on the Appium 3 stack (WDA 16.17.7) it returned one; the chain returns one on both. | Simulator: L240, H03 (broad type tests such as `//*[contains(@type,"XCUIElementTypeOther")]`). Real tests rarely target scroll indicators. | Never, unless a user locates scroll bars. |
| P3 | A JS/TS constant used as an XPath outside the scanned folder | The scanner looks for `By.xpath(X)`, `{ xpath: X }`, `findElement('xpath', X)` and `X + '//…'` in all JS/TS files of the folder. A use in code it does not see, or through another name (`const a = L.ok; By.xpath(a)`), is missed, and the constant gets the prefix. | no | Only if users report it |
| P3 | Triple-quoted strings | A Java text block and a Kotlin or Groovy raw string are `unreadable-string`; with a `"` in the value they are not seen at all. | no | When `lib/literal.js` is next touched |
| P3 | A string that is only a part of the argument | `"//X[@name='{n}']".replace("{n}", name)` is rewritten with its call. That is right for a replaced value, wrong for code that changes the structure of the XPath afterwards. xpath-to-android-class-chain blocks such strings. | no | With the next change of `SAME_LOCATOR` in `lib/context.js` |
| P3 | `.//X` in an XPath call | The scanner picks up strings that start with `//`, `(//` or `/XCUIElementTypeApplication`; `By.xpath(".//X")` is not listed. `convert()` handles it. | not measured | Fix-on-touch |
| P2 | A JS/TS XPath string that reaches the XPath call through a helper, a loop or another library | `const byX = s => driver.findElement('xpath', s); byX('//…')`, `['//…'].map(x => By.xpath(x))`, `for (const x of ['//…'])` `X += '/…'`, `By.xpath(L[name])` with the key in a variable, and `xpath.select('//…', doc)` of the npm package `xpath`: the string has no name the scanner follows, so it gets the `-ios class chain:` prefix and finds nothing. The same goes for a string that is joined later: `` `${a ? '//…' : '//…'}[1]` `` and `'//…'.replace('%s', n) + '//…'`. 1.0.4 does the same. | not measured | With the next change of `usedNames` / `nameOf` in `lib/context.js`, or if users report it |
| P2 | `[.="OK"]` is copied into the chain | `//XCUIElementTypeButton[.="OK"]` is `exact` with ``**/XCUIElementTypeButton[`.="OK"`]``, which is not a valid predicate; it should be `unsupported`. 1.0.4 does the same. The page source of WDA has no text nodes, so the XPath finds nothing either: no working locator breaks. `contains(., "OK")` is already `unsupported`. | not measured | With the next change of `lib/predicates.js` |
| P3 | Scanner scenarios of 1.0.4 with no test of their own | They work (run by hand on 2026-12-21) but no test holds them: `@iOSXCUITFindBy(priority = 1, xpath = …)`, Ruby `:xpath => '…'` and `xpaths '…'`, C# `FindElementByXPath`, an absolute `/XCUIElementTypeApplication/…` path in a file, a grouped `(//X)` with no index, `-h`. | – | With the next change of `test/scanner.test.js` |
| P3 | `parent::` could be written as `/..` | The converter skips the parent axis. WDA's class chain parser accepts `/..`, and DeepSeek V4.1 used it for L296 (`//StaticText[@name="Vq1"]/parent::Other/ScrollView//Button[…]` → `**/Other/StaticText[…]/../ScrollView/**/Button[…]`). The harness says EQUAL, but the XPath matched nothing in all 200 trees, so this proves nothing yet. A skip today, not a wrong result. | L296; 5 locators use the parent axis | When a user asks, or with the next change of the axis code: first check it on trees where the XPath matches, then on a device |

## Not bugs

- `scanText` throws on non-string input on purpose; `convert` returns `ignored`, `validateAndFixClassChain` and `optimizeClassChain` return `valid: false`.
- An absolute path copied from Appium Inspector with a position after a step that has none (`…/XCUIElementTypeOther/XCUIElementTypeOther[2]`) is `close`. The audit marks 71 such locators CORRECT because its random trees gave every step one parent; with two parents the chain finds another element.

## Ideas

- Playground: a "paste source code" mode built on `scanText`.
