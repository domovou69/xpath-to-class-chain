# Reference

Everything about using xpath-to-class-chain beyond the [README](../README.md): commands, flags, what it converts and skips, the report format, device findings, library use and the Claude Code skill.

## Installation

**Run once without installing** (fetches from the npm registry on the fly):

```bash
npx xpath-to-class-chain ./tests/e2e --write
pnpm dlx xpath-to-class-chain ./tests/e2e --write
yarn dlx xpath-to-class-chain ./tests/e2e --write
```

**Install globally** (then run `xpath-to-class-chain` from anywhere):

```bash
npm install -g xpath-to-class-chain
xpath-to-class-chain ./tests/e2e
```

---

## Command line

```
xpath-to-class-chain <file-or-folder> [--write] [--loose] [--json]
```

| Flag | What it does |
| --- | --- |
| none | shows what would change, writes nothing; only exact locators would be changed |
| `--write` | saves the changes in place; there is no undo, so run it on a clean git tree and read the diff |
| `--loose` | also changes the close locators |
| `--json` | prints the report as JSON, to stdout |
| `--help`, `--version` | the usage, the version |

One file or folder at a time. Exit code: 0 done, 1 wrong arguments (nothing was scanned), 2 some files could not be read or
written (the others are done, the report names the failed ones). The preview is exactly what `--write` would save.

**Files read**

- Rewritten: `.java`, `.kt`, `.kts`, `.groovy`, `.py`, `.rb`, `.cs`, and JavaScript / TypeScript (`.js`, `.mjs`, `.cjs`, `.jsx`,
  `.ts`, `.mts`, `.cts`, `.tsx`).
- Only reported: `.php`, `.swift`, `.m` and data files (`.json`, `.yaml`, `.yml`, `.xml`, `.feature`, `.properties`, `.txt`).
- Folders never entered: `node_modules`, `.git`, `dist`, `build`, `.next`, `coverage`, `.cache`.
- Symbolic links and Windows junctions inside a folder are not followed: a link can point anywhere on disk, and `--write`
  would then change files outside the folder you named.
- A file that is not valid UTF-8 is not touched and is listed under "not processed". Writing it back would damage all of it.

---

## What is rewritten

The strategy call and the string change together: `AppiumBy.xpath("…")` becomes `AppiumBy.iOSClassChain("…")`. A JS/TS string
with no strategy call is a WebdriverIO or CodeceptJS selector and gets the prefix: `$('-ios class chain:**/…')`. The calls of
each client are in [clients.md](clients.md).

| Status | Meaning | With `--write` |
| --- | --- | --- |
| `exact` | the class chain finds the same elements | rewritten |
| `close` | it can find something else, the warning says what | rewritten with `--loose`; without it `needs-loose` |
| `unsupported` | no class chain finds the same elements; the reason says why | left alone |
| `ignored` | not an iOS XPath locator, such as an Android one | left alone; not counted in the percentages |

An exact or close locator that is not rewritten has one `blocked` code:

| Code | Why |
| --- | --- |
| `needs-loose` | the locator is close and `--loose` is off; given only when nothing else blocks it |
| `no-call` | no strategy call around the string: a constant in Java, a data file. In JS/TS: the constant is passed to an XPath call (`By.xpath(X)`, `{ xpath: X }`) or joined with more text (`$(X + '//…')`), in this file or another one of the folder |
| `call-not-supported` | the call has no class chain form: `@FindBy(xpath = …)`, `findElementByXPath`, `{ xpath: '…' }`, selenium-webdriver `By.xpath` |
| `client-not-supported` | the PHP client has no class chain |
| `string-not-writable` | the class chain needs `%s` or `{}` in another order or twice, or does not fit this kind of string |

The status is about the call: `//XCUIElementTypeButton[1]` is exact inside `findElement(…)` or `$(…)`, and close inside
`findElements(…)`, in a constant, or in a call the tool does not know.

Runtime values in the string (`${x}`, `%s`, `{0}`, `{x}` in f-strings, `#{x}`, `" + x + "`) are kept. A string joined with a
value outside it, a Java text block and a Kotlin raw string are `unsupported`, code `unreadable-string`.

The tool knows only the names it can see: a JS/TS constant that code outside the scanned folder uses as an XPath is rewritten.
Point the tool at the whole test project. Names are not told apart by file: if one of two constants called `save` is passed to
`By.xpath`, both are left alone.

### Warnings

| Warning | What to check |
| --- | --- |
| position `[n]` | XPath counts inside each parent and can find several elements; the class chain counts over all matches and finds one. No warning where every step has one parent: `/XCUIElementTypeApplication/XCUIElementTypeWindow[1]/XCUIElementTypeOther[2]` |
| grouped position | `(//X)[n]`: the class chain counts breadth-first, XPath in document order. The element can differ when matches sit at different depths |
| `text()` | WebDriverAgent has no text nodes, so the XPath finds nothing; the class chain tests `label` and `value` |
| `@selected`, `@focused` | not in the page source, so the XPath does not see it; the class chain reads it from the element |

---

## JSON

`--json` prints the report of [contract/report.schema.json](../contract/report.schema.json); the rules in words are in
[contract/README.md](../contract/README.md). The three converters (this one, xpath-to-uiselector,
xpath-to-android-class-chain) give the same format.

```json
{
  "format": 1,
  "tool": "xpath-to-class-chain",
  "version": "2.0.0",
  "mode": "preview",
  "options": { "loose": false },
  "files": 2,
  "summary": { "exact": 1, "close": 1, "unsupported": 1, "ignored": 0, "edits": 1, "blocked": 1 },
  "records": [
    {
      "file": "pages/LoginPage.java",
      "line": 12,
      "xpath": "//XCUIElementTypeButton[@name='OK']",
      "status": "exact",
      "strategy": "-ios class chain",
      "locator": "**/XCUIElementTypeButton[`name == 'OK'`]",
      "warnings": [],
      "call": "findElement",
      "edit": {
        "string": "\"**/XCUIElementTypeButton[`name == 'OK'`]\"",
        "call": { "from": "AppiumBy.xpath", "to": "AppiumBy.iOSClassChain" }
      }
    },
    {
      "file": "cart/cart.spec.ts",
      "line": 7,
      "xpath": "(//XCUIElementTypeButton)[2]",
      "status": "close",
      "strategy": "-ios class chain",
      "locator": "**/XCUIElementTypeButton[2]",
      "warnings": ["grouped position: WDA counts class chain matches breadth-first, …"],
      "call": "$",
      "blocked": { "code": "needs-loose", "message": "close: the class chain can differ from the XPath; add --loose to write it" }
    },
    {
      "file": "cart/cart.spec.ts",
      "line": 9,
      "xpath": "//*[@name='Total']/following-sibling::*",
      "status": "unsupported",
      "reason": { "code": "no-equivalent", "message": "following-sibling axis has no class chain form" }
    }
  ],
  "errors": []
}
```

`locator` is the plain class chain, with no prefix and no source escaping. `xpath` is the string as written in the source.

| `reason.code` | Meaning |
| --- | --- |
| `no-equivalent` | a class chain cannot express it, or this was not proven |
| `invalid-xpath` | not a valid XPath |
| `check-failed` | the converter's own check rejected the chain |
| `unreadable-string` | the value cannot be read from the source |
| `other-platform` | ignored: an Android class, an `android:` key, an `@AndroidFindBy` |
| `already-converted` | ignored: a class chain inside an XPath call. It finds nothing: change the call |
| `not-xpath` | ignored: not an XPath (`convert()` only) |

---

## The optimizer

The optimizer always runs — in both the preview and `--write` paths, so the preview never disagrees with the result. Six rules run together inside an idempotent loop until the chain stops changing. Every rule keeps the set of matched elements; a rewrite that would change it is not an optimization and is not applied. (These are the rules that actually ship — [docs/optimization-rules.md](optimization-rules.md) records the wider 14-rule research spec and marks which of those are deliberately not implemented.)

1. **`XCUIElementTypeAny` → `*`**. Normalises the verbose API name to the idiomatic wildcard symbol.
2. **`IN {"single"}` → `==`**. A one-item set degrades to a hash lookup anyway; `==` is clearer and avoids the set-iteration path.
3. **`**/`deduplication**.`**/**/`is equivalent to`\*\*/`; the second recursive scan adds no filtering but does add overhead.
4. **Merge sibling predicate blocks**. Adjacent `[\`a\`][\`b\`]`on the same step can be misread by the engine as an index. They are merged into`[\`a AND b\`]`; a block with `OR`keeps its parentheses,`[\`a OR b\`][\`c\`]`→`[\`(a OR b) AND c\`]`. Numeric index brackets like `[2]` are never merged.
5. **Strip redundant `type ==` from concrete-typed nodes**. XCTest pre-filters by node type before evaluating the predicate, so `XCUIElementTypeButton[\`type == "XCUIElementTypeButton" AND name == "OK"\`]`→`XCUIElementTypeButton[\`name == "OK"\`]`. (The wildcard case `\*[\`type == "X"\`]`→`X` is handled by the validator in all modes.)
6. **AND condition cost reordering**. Compound AND predicates short-circuit on the first false condition. Conditions are sorted cheapest-first: `==`/`!=` → `BEGINSWITH` → `ENDSWITH` → `CONTAINS` → `LIKE` → `MATCHES`.

**Removed rules.** Two earlier rules changed which elements a chain matches and were removed (coverage audit, Phase 5 B4):

- _Strip `XCUIElementTypeOther` / `XCUIElementTypeWindow` steps without a predicate._ `**/XCUIElementTypeWindow/XCUIElementTypeOther/XCUIElementTypeButton` → `**/XCUIElementTypeButton` also matched buttons outside any `Other`, and `/XCUIElementTypeOther/` → `/**/` matched elements at any depth.
- _Move `visible == 1` from intermediate steps to the final step._ The visibility of a container and of an element inside it are independent: a visible cell can hold a button that is not visible, and the reverse.

**Idempotency**. The validator and optimizer re-run until the output is stable. Matters when one rewrite _unlocks_ another — e.g.:

```
//*[contains(@type,"XCUIElementTypeButton") and contains(@name,"ab") and @enabled="true"]
  → validator type-collapse: XCUIElementTypeButton[`name CONTAINS "ab" AND enabled == true`]
  → cost reordering:         XCUIElementTypeButton[`enabled == true AND name CONTAINS "ab"`]
  → stable, returned
```

The type collapse fires only when exactly one WDA element type matches the test and the clause is ANDed with the rest: `type CONTAINS "XCUIElementTypeText"` (TextField and TextView) or a type test under `OR` stays a predicate.

---

## What gets converted

| XPath                                                                                        | Class Chain                                                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `//XCUIElementTypeButton[@name="OK"]`                                                        | ``**/XCUIElementTypeButton[`name == "OK"`]``                                                                                                                                                                                                                            |
| `//*[contains(@label, "Save")]`                                                              | ``**/*[`label CONTAINS "Save"`]``                                                                                                                                                                                                                                       |
| `//XCUIElementTypeStaticText[starts-with(@label,"Welcome")]`                                 | ``**/XCUIElementTypeStaticText[`label BEGINSWITH "Welcome"`]``                                                                                                                                                                                                          |
| `//XCUIElementTypeButton[text()="OK"]`                                                       | ``**/XCUIElementTypeButton[`label == "OK" OR value == "OK"`]`` (`text()` maps to label OR value)                                                                                                                                                                        |
| `//*[contains(@type,"XCUIElementTypeOther")]`                                                | `**/XCUIElementTypeOther` (type-collapse)                                                                                                                                                                                                                               |
| `//XCUIElementTypeCell[@name="a"][@label="b"][3]`                                            | ``**/XCUIElementTypeCell[`name == "a" AND label == "b"`][3]`` (merge + index)                                                                                                                                                                                           |
| `//*[@name="a" or @label="b"][@value="c"]`                                                   | ``**/*[`(name == "a" OR label == "b") AND value == "c"`]`` (each `or` group keeps its parentheses)                                                                                                                                                                      |
| `//XCUIElementTypeCell[.//XCUIElementTypeButton[@name="x"]]`                                 | `**/XCUIElementTypeCell[$type == "XCUIElementTypeButton" AND name == "x"$]` (descendant predicate: a Cell that contains such a Button)                                                                                                                                  |
| `//XCUIElementTypeCell[descendant::XCUIElementTypeButton]`                                   | `**/XCUIElementTypeCell[$type == "XCUIElementTypeButton"$]` (`descendant::X` at the start of a predicate is `.//X`)                                                                                                                                                     |
| `//XCUIElementTypeButton[@name="x"]/ancestor::XCUIElementTypeCell`                           | `**/XCUIElementTypeCell[$type == "XCUIElementTypeButton" AND name == "x"$]` (every Cell that contains such a Button: `//Cell[.//Button[@name="x"]]`. Only a single `//Type[…]` step before `ancestor::` and a bare type after it)                                       |
| `//XCUIElementTypeCell[@name="a/b"]`                                                         | ``**/XCUIElementTypeCell[`name == "a/b"`]`` (slashes inside values are safe)                                                                                                                                                                                            |
| `//XCUIElementTypeButton[@name="abc*"]`                                                      | ``**/XCUIElementTypeButton[`name == "abc*"`]`` (`*` is a literal character in both languages)                                                                                                                                                                           |
| `//XCUIElementTypeButton[contains(@enabled,"false")]`                                        | ``**/XCUIElementTypeButton[`enabled == false`]`` (boolean attributes compare as booleans)                                                                                                                                                                               |
| `//XCUIElementTypeCell/./XCUIElementTypeButton`                                              | `**/XCUIElementTypeCell/XCUIElementTypeButton` (`.` steps dropped)                                                                                                                                                                                                      |
| `.//XCUIElementTypeButton[@name="a"]`                                                        | ``**/XCUIElementTypeButton[`name == "a"`]`` (a leading `.//` searches below the context node, as `**/` does; `./X` is not converted. Library only: the scanner picks up strings that start with `//` or `(//`)                                                  |
| `//XCUIElementTypeButton[@x>60]`, `//*[@index="1"]`                                          | ``**/XCUIElementTypeButton[`rect.x > 60`]``, ``**/*[`index == 1`]`` (`x`/`y`/`width`/`height` are `rect.*`; numbers compare as numbers)                                                                                                                                 |
| `//XCUIElementTypeButton[@enabled=true()]`                                                   | `**/XCUIElementTypeButton` (XPath compares `true()` with the attribute itself, which is true whenever it exists, even as `"false"`; WDA always writes `enabled`, `visible` and `accessible`, so the predicate filters nothing. Compare with `"true"` to test the value) |
| `//XCUIElementTypeButton[@label!="a"]`                                                       | ``**/XCUIElementTypeButton[`label != nil AND label != "a"`]`` (XPath `!=` needs the attribute to exist)                                                                                                                                                                 |
| `//XCUIElementTypeButton[@name]`                                                             | ``**/XCUIElementTypeButton[`name != nil`]``                                                                                                                                                                                                                             |
| `//*[@label="C:\dir"]`                                                                       | ``**/*[`label == "C:\\dir"`]`` (NSPredicate decodes `\`, so backslashes and newlines are escaped)                                                                                                                                                                       |
| `//*[@label=concat("a","b")]`                                                                | ``**/*[`label == "ab"`]`` (`concat()` of two or more string literals is folded into one; with an attribute, a number or a function argument it is skipped)                                                                                                              |
| `//*[matches(@name,"ok")]`, `//*[matches(@name,"ok","i")]`                                   | ``**/*[`name CONTAINS "ok"`]``, ``**/*[`name CONTAINS[c] "ok"`]`` (`matches()` searches the text; a pattern without regex metacharacters is a substring test)                                                                                                           |
| `//*[matches(@name,"^a.c$")]`                                                                | ``**/*[`name MATCHES "(?s:.*)(?-s:^a.c$)(?s:.*)"`]`` (any other pattern; `"i"` adds `(?i)`. A chain's `MATCHES` must match the whole text and its `.` also matches a newline, so the pattern is wrapped to search with XPath's `.` and `$`)                             |
| `//*[lower-case(@label)="ok"]`                                                               | ``**/*[`label ==[c] "ok"`]`` (ASCII literal only)                                                                                                                                                                                                                       |
| `//*[contains(upper-case(@label),"OK")]`, `contains(translate(@label,"ABC…Z","abc…z"),"ok")` | ``**/*[`label CONTAINS[c] "OK"`]``, `…CONTAINS[c] "ok"` (ASCII literal only; `translate` only with the full A–Z → a–z alphabets)                                                                                                                                        |
| `(//XCUIElementTypeButton[@name="OK"])`                                                      | ``**/XCUIElementTypeButton[`name == "OK"`]`` (outer parens stripped)                                                                                                                                                                                                    |
| `(//XCUIElementTypeButton[@name="OK"])[2]`                                                   | ``**/XCUIElementTypeButton[`name == "OK"`][2]`` (outer position index appended)                                                                                                                                                                                         |
| `(//XCUIElementTypeOther[@name="row"])[${index}]`                                            | ``**/XCUIElementTypeOther[`name == "row"`][${index}]`` (template expression preserved)                                                                                                                                                                                  |
| `(//XCUIElementTypeButton[@name="OK"])[last()]`                                              | ``**/XCUIElementTypeButton[`name == "OK"`][-1]`` (`[last()-n]` becomes `[-(n+1)]`; a chain counts negative positions from the end)                                                                                                                                      |

> **Positions are `close`.** In XPath, `//X[2]` means "every `X` that is the 2nd `X` child of its parent" and can match many elements. In a class chain, `**/X[2]` is the 2nd element of all matches. The two agree only where every step has one parent, as in a path from the application with a position on each step. `//X[1]` on the last step keeps the first element, so it is `exact` in `findElement`.
>
> A grouped position `(//X)[n]` converts to `**/X[n]`, and `(//X)[last()]` to `**/X[-1]`. XPath counts the matches in document order, while WDA counts a chain's matches breadth-first, so the two pick the same element only when all matches sit at the same depth (for example, the rows of one list). See [On the device](#on-the-device).
>
> An outer index after a path that continues past a child step, `(//X/child::*[2])[n]` or `(//Cell[@name="a"]/Button[2])[2]`, is moved onto the parent: `**/X[n]/*[2]`. A chain has no way to number the matches of the last step across all parents, so the chain picks the `n`-th matching parent and then its 2nd child. When the matches nest (`(//*[contains(@label,"a")]/child::*[contains(@label,"a")])[n]`), the breadth-first order also reorders them. These count as documented approximations (half credit) in R and S.

## What has no class chain

| Pattern                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Code                      |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| `following-sibling::`, `preceding-sibling::`, `parent::`, `following::`, `preceding::`, `ancestor-or-self::`, `descendant-or-self::`, `self::` (except a type test in a `*` step's predicate)                                                                                                                                                                                                                                                                                                                                                                                                       | `no-equivalent`           |
| `ancestor::` in any form but `//T1[…]/ancestor::T2`: a predicate or index on the ancestor step (`ancestor::XCUIElementTypeCell[1]` is the nearest one), a longer path before it, a path after it, `*` or the same type on both steps (the chain's `[$…$]` would also match the element itself), `ancestor::XCUIElementTypeApplication`, or a leading `.//` (it can climb to the context node and above)                                                                                                                                                                                             | `no-equivalent`           |
| `count()`, `last()` and `position()` inside a step, e.g. `//XCUIElementTypeButton[last()]` (per parent)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `no-equivalent`           |
| Element type that isn't `*` or one of WDA's `XCUIElementType*` names (e.g. `//Btn[...]`, `//XCUIElementTypeLabel[...]`) — WDA would read an unknown name as `Other`                                                                                                                                                                                                                                                                                                                                                                                                                                 | `no-equivalent`           |
| Parent step `..`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `no-equivalent`           |
| An attribute WDA does not have, e.g. `@text` — the XPath matches nothing and the chain would raise `FBUnknownAttributeException`                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `no-equivalent`           |
| A numeric comparison on text, e.g. `@value>5` or `@value<5`: `value.doubleValue` reads a numeric prefix (`"10abc"`, `"50%"` → 10, 50) and other text as 0, while XPath gives NaN unless the whole text is a number. Also `@value=5`, `@index="a"`, ordering a boolean                                                                                                                                                                                                                                                                                                                               | `no-equivalent`           |
| `true()` / `false()` other than a whole `[@enabled=true()]` (or `visible`, `accessible`): `[@enabled=false()]` never matches, `@selected` / `@hittable` / `@focused` are not always in the page source, and inside a larger predicate it would have to be dropped from it                                                                                                                                                                                                                                                                                                                           | `no-equivalent`           |
| `normalize-space()` and `string-length()`: a chain's `MATCHES` treats a no-break space as a space, and `.length` counts UTF-16 units where `string-length()` counts characters (`😀` is 2 and 1)                                                                                                                                                                                                                                                                                                                                                                                                    | `no-equivalent`           |
| `matches()` with a flag other than `i`, a literal space in the pattern (the chain's `MATCHES` would also match a no-break space), a pattern that matches the empty string (XPath reads a missing attribute as `""`), a pattern that is invalid, empty, built at runtime (`${…}`) or holds a host-language escape (`\$`, `\u…`), or a first argument other than a text `@attribute`                                                                                                                                                                                                                  | `no-equivalent`           |
| `lower-case()`, `upper-case()` and `translate()` in any form other than the three above, or with a non-ASCII literal (case mapping beyond ASCII is not checked), e.g. `upper-case(@label)="OK"`, `contains(lower-case(@label),"ok")`, `lower-case(@label)="äb"`                                                                                                                                                                                                                                                                                                                                     | `no-equivalent`           |
| Union `a \| b` of paths longer than one step, or with a position or a path predicate                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `no-equivalent`           |
| Grouped XPath with any other function outer index, e.g. `(//XCUIElementTypeButton[@name="x"])[position()<=2]` or `[last()+1]` — not a single position                                                                                                                                                                                                                                                                                                                                                                                                                                               | `no-equivalent`         |
| Grouped `(//XCUIElementTypeCell/XCUIElementTypeButton[2])[last()]` — the inner chain already ends with a position                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `no-equivalent`           |
| Grouped `(//XCUIElementTypeCell[2])[3]` where the inner chain ends with a positional index and has no named parent to anchor the outer position (parent reduces to `**`)                                                                                                                                                                                                                                                                                                                                                                                                                            | `no-equivalent`           |
| A path inside a predicate other than `.//Type[…]`: child existence `[./X]` / `[X]`, nested descendant paths, `[.//X[2]]`                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `no-equivalent`           |
| A descendant test that the element itself could pass: `//XCUIElementTypeCell[.//*[@name="x"]]`, `//*[.//XCUIElementTypeButton]`, `//XCUIElementTypeCell[.//XCUIElementTypeCell]`. A chain's `[$…$]` also tests the element itself, so `.//` is converted only when both steps name a type and the types differ                                                                                                                                                                                                                                                                                      | `no-equivalent`           |
| An index before a filter, `//XCUIElementTypeCell[2][@name="a"]` — XPath indexes each parent's children first; a chain filters first                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `no-equivalent`           |
| `//android.widget.*`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `other-platform`           |

The scanner also gates strings starting with `//` through `isLikelyIosLocator` — protocol-relative URLs (`//cdn.example.com/lib.js`), comments lifted into strings, and plain paths are left untouched even if they live inside a `'…'`/`"…"`/`` `…` `` literal.

---

## On the device

Checked on Appium 3.8.0, appium-xcuitest-driver 12.16.0 and WebDriverAgent 16.14.1, on an iOS 27.0 simulator and on an iPhone 13 Pro Max with iOS 26.6, which gave the same results. The simulator run was repeated on 2026-11-01 with Appium 3.9.0, driver 12.22.8 and WDA 16.17.7 (Xcode 27.2): all 209 cases whose XPath and chain did not change since then gave the same outcome. On 2026-11-26 it was repeated with Appium 4.0.1, driver 13.8.0 and WDA 17.1.4: all 246 chains and what they find are identical; only the XPath side changed (order, below). Details: [`audit/device/README.md`](../audit/device/README.md), "Appium 4 stack". The method and the results are in [`audit/coverage-report.md`](../audit/coverage-report.md) ("Device verification" and "Real device").

- **Grouped positions count breadth-first.** XCTest returns query matches breadth-first, for XPath lookups as well as for class chains (WDA up to 16.17.7; WDA 17.1.4 returns XPath matches in document order, see the next item). An XPath position `(//X)[n]` is still counted in document order. So `(//XCUIElementTypeButton)[2]` → `**/XCUIElementTypeButton[2]` can return a shallower button further down the screen. The same holds for `(//X)[last()]` → `**/X[-1]` and `(//X)[last()-1]` → `**/X[-2]`: they pick the last and second-to-last elements of the breadth-first list, not of the document-order one. No class chain counts in document order. These locators are `close`, with a warning; check each one on the screen it is used on. `findElement` without a position returns the same first element on both sides whenever the matched sets are equal.
- **`MATCHES`, `[c]`, `CONTAINS` and `BEGINSWITH` compare normalized text; `==` and XPath compare code points.** Checked on the simulator (iOS 27.0): `MATCHES` compares NFKC text and stays case-sensitive, so fullwidth letters (`Ｑ`), ligatures (`ﬁ`), circled digits (`①`), `ſ` and the Kelvin sign match their ASCII forms (not `ß`), and a chain's `MATCHES` treats a no-break space as a space. `[c]` does the same and folds case fully (`ß` = `ss`, `ſ` = `s`, Kelvin = `k`). `CONTAINS` and `BEGINSWITH` only treat canonically equivalent text as equal (Kelvin = `K`, decomposed `é` = `é`), and a pattern that ends in a base letter does not match that letter followed by a combining mark (`CONTAINS "Cafe"` misses a decomposed `Café`). So the `matches()`, `lower-case()`, `upper-case()` and `translate()` conversions above, and `contains()` / `starts-with()`, select the same elements as the XPath only when the text holds none of these characters; the `[c]` conversions are not ASCII-only on the device. Details: [`audit/coverage-report.md`](../audit/coverage-report.md) ("Device check (Phase 5, D0)").
- **On WDA 17 (Appium 4) an XPath and its chain can list the same matches in another order.** WDA 17.1.4 returns XPath results in document order; class chain results stay breadth-first. When a non-unique locator matches elements at different depths, `findElement` can return another element for the chain than for the XPath (8 of 246 simulator cases, e.g. `//XCUIElementTypeCell/XCUIElementTypeButton` on a list with a nested cell). The set of matches is the same, and the chains are unchanged. On WDA 16 (Appium 3, the Sauce Labs stack) both sides are breadth-first and agree. A locator that matches one element is not affected.
- **Selector errors look like "element not found".** appium-xcuitest-driver 12.16.0 (and 12.22.8, 13.8.0) catches the error WDA returns for an invalid XPath or class chain (`400 invalid selector`). `findElements` then returns `[]` and `findElement` fails with "no such element". A chain that does not parse therefore looks like a missing element in a test run. This is one reason the tool validates every chain it emits and skips what it cannot convert exactly.
- **`visible` on the final step can be much slower as a chain.** `**/XCUIElementTypeButton[\`visible == true\`]`took 12.6 s against 2.0 s for`//XCUIElementTypeButton[@visible='true']`on a screen where 32 buttons are visible, because WDA reads visibility for each candidate. Prefer a locator that does not depend on`visible`where lookup time matters. The optimizer leaves`visible` on the step it was written on: moving it to another step changes which elements match. Over all checked locators the chain was faster, ×1.11 (geometric mean).

## Sources

The rules come from what WebDriverAgent does, checked by running it: mini-WDA compiles WDA's own class chain, predicate and XPath code at a pinned tag ([`audit/harness/wda/fetch-wda.sh`](../audit/harness/wda/fetch-wda.sh)), and the cases above were run on a simulator and an iPhone. Where the documentation and the code differ, the code wins. The documentation, for reading:

- Class chain grammar: [Class Chain Queries Construction Rules](https://github.com/facebookarchive/WebDriverAgent/wiki/Class-Chain-Queries-Construction-Rules) (the original WDA wiki, archived and last edited in 2017; the driver docs still point to it, and the grammar is unchanged in the Appium fork). Not in it: position `[0]` (all matches) and the error for an unknown attribute.
- Locator strategies: [appium-xcuitest-driver, Locator Strategies](https://appium.github.io/appium-xcuitest-driver/latest/reference/locator-strategies/).
- Predicate operators and modifiers (`==`, `CONTAINS`, `MATCHES`, `[c]`, `[d]`, `IN`, `BETWEEN`): [iOS Predicate](https://appium.github.io/appium-xcuitest-driver/latest/reference/ios-predicate/).
- Attributes (`name`, `label`, `value`, `enabled`, `visible`, `index`, `rect`, …): [Element Attributes](https://appium.github.io/appium-xcuitest-driver/latest/reference/element-attributes/).
- The code: [`appium/appium-ios`](https://github.com/appium/appium-ios/tree/main/packages/webdriveragent), `packages/webdriveragent/WebDriverAgentLib/Utilities/FBClassChainQueryParser.m` and `NSPredicate+FBFormat.m` (WDA moved there from `appium/WebDriverAgent`, which now only holds pre-built downloads; the last tag there is v16.15.3).

## Library

```js
const { convert, scanText, scanPath, validateAndFixClassChain, optimizeClassChain } = require('xpath-to-class-chain');

convert('//XCUIElementTypeButton[@name="a" and @enabled="true"]');
// { status: 'exact', strategy: '-ios class chain',
//   locator: '**/XCUIElementTypeButton[`name == "a" AND enabled == true`]', warnings: [], findElement: true }

convert('//XCUIElementTypeCell/parent::*');
// { status: 'unsupported', reason: { code: 'no-equivalent', message: 'parent axis has no class chain form' } }

scanText(source, '.java', { loose: false, file: 'A.java' }); // { records, output }: no file system, no printing
scanPath('./tests', { write: false, loose: false });         // the report of --json
```

- `findElement`: the first element is still the right one, so the locator is exact in a `findElement` call.
- `convert(xpath, { optimize: false })` leaves out the optimizer. It is on by default, as in the scanner.
- `convert(xpath, { source: true })` takes text cut out of a source file, whose escapes stay for the host language. By
  default the XPath is the plain value.
- `validateAndFixClassChain(chain)` checks and repairs a class chain that is already in the code, `optimizeClassChain(chain)`
  also optimizes it. Both take and give the `-ios class chain:` prefix: `{ valid, fixedLocator, reason }`. The command line does
  not touch existing class chains.

---

## Claude Code skill

[`.claude/skills/xpath-to-class-chain/`](../.claude/skills/xpath-to-class-chain/SKILL.md) wraps the converter for Claude Code: it runs the converter first, then explains each skipped locator and suggests a fix that stays within class chain. Copy the folder to `~/.claude/skills/` and install the package to use it in another project.

---

## Tests

```bash
npm test
```

No dependencies.

- `xpath-to-class-chain.test.js`: tables of XPaths and class chains for `convert`, `validateAndFixClassChain` and
  `optimizeClassChain`; add a row to a table and run again.
- `test/scanner.test.js`: what the scanner rewrites, leaves alone and reports, per language; files and folders.
- `test/cli.test.js`: the command line, run as a process.
- `test/contract.test.js`: the examples and cases of [contract/](../contract/README.md), shared by the three converters. The
  folder is a copy; it is changed in xpath-to-android-class-chain first.

---

## Playground

[domovou69.github.io/xpath-to-class-chain](https://domovou69.github.io/xpath-to-class-chain/) converts XPath locators in the browser, one per line, and shows the status, the class chain, its warnings or the reason. An optimizer checkbox (on by default) turns the optimizer off with `{ optimize: false }`. Every chain is checked either way and tagged: `already optimal` when the optimizer changes nothing, `not optimized` (highlighted) when it would, `optimized` once the box is on.

The page runs the same `lib/` modules as the package. `site/build.js` wraps `predicates`, `elementTypes`, `validator`, `optimizer` and `converter` (no `fs`, no Node API) into one browser script, and nothing is copied into the repository. `site/` is not in the npm package. `node site/test.js` checks the built script and the page logic against `convert()` on every case of [`audit/coverage-cases.json`](../audit/coverage-cases.json), with and without the optimizer; it runs in CI on every pull request and before each deploy. The workflow `.github/workflows/pages.yml` deploys `main` to GitHub Pages.

---

## File layout

```
xpath-to-class-chain.js       ← command line and the public API
xpath-to-class-chain.test.js  ← converter tests; the rest is in test/
contract/                     ← the report format shared by the three converters (a copy)
site/                         ← GitHub Pages playground; not published
lib/
  lexer.js         ← walk / topLevelIndexes: the one scan that knows quotes and predicate brackets
  predicates.js    ← PREDICATE_REGEX + shared rewrites (rewriteStringFunctions, upperCaseLogicOps)
  validator.js     ← validateAndFixClassChain (repairs chains), checkChain (rewrites nothing; the converter's own output)
  optimizer.js     ← optimizeClassChain (`{ heal: false }` for the converter) + all optimizer rules
  converter.js     ← convert, tokenizeXpath
  literal.js       ← source string literals to values and back, per language
  strategy.js      ← the XPath call around a string and its class chain form
  call.js          ← which search the call is: findElement, findElements
  scantext.js      ← scanText, the scanner's core: no fs, no console
  scanner.js       ← scanPath: the file walk, reading and saving
```
