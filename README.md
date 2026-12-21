# xpath-to-class-chain

[![CI](https://github.com/domovou69/xpath-to-class-chain/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/domovou69/xpath-to-class-chain/actions/workflows/test.yml)
[![npm](https://img.shields.io/npm/v/xpath-to-class-chain)](https://www.npmjs.com/package/xpath-to-class-chain)

Converts Appium XPath locators in your iOS tests to `-ios class chain` selectors, and refuses to convert the ones that have no exact class chain.

## Checked with

- Appium 4.0.1 / appium-xcuitest-driver 13.8.0 / WebDriverAgent 17.1.4 (2026-11-26)
- Appium 3.9.0 / appium-xcuitest-driver 12.22.8 / WebDriverAgent 16.17.7 (2026-11-01, the Sauce Labs stack)
- simulator iPhone 17 (iOS 27.0, Xcode 27.2) / real device iPhone 13 Pro Max (iOS 26.6, Appium 3.8.0)

Older versions were not checked. A quarterly [upstream watch](audit/upstream/README.md) follows the Sauce Labs Appium
image and opens an issue when its Appium, driver or WebDriverAgent changes a file the converter depends on.

## Try it

Nothing to install. The bare command only previews; review the diff, then add `--write`.

```bash
npx xpath-to-class-chain ./tests            # preview
npx xpath-to-class-chain ./tests --write    # save the exact ones
npx xpath-to-class-chain ./tests --write --loose   # also the close ones
npx xpath-to-class-chain ./tests --json     # the report as JSON
```

Point `./tests` at the folder with your Appium/XCUITest code (JS/TS, Java, Kotlin, Python, Ruby, C#, PHP, JSON, YAML…). Requires Node.js 24 or newer; no dependencies.

Or try single XPaths in the [playground](https://domovou69.github.io/xpath-to-class-chain/), in the browser.

```text
LoginPage.java
  12  exact, would change
    - AppiumBy.xpath  //XCUIElementTypeStaticText[@name='Order total']
    + AppiumBy.iOSClassChain  "**/XCUIElementTypeStaticText[`name == 'Order total'`]"

cart.spec.ts
  7  exact, would change
    - //*[contains(@type,"XCUIElementTypeButton") and contains(@label,"Add to cart")]
    + '-ios class chain:**/XCUIElementTypeButton[`label CONTAINS "Add to cart"`]'
  9  close, not changed
    (//XCUIElementTypeButton[@name="product.addToCart"])[2]
    class chain: **/XCUIElementTypeButton[`name == "product.addToCart"`][2]
    warning: grouped position: WDA counts class chain matches breadth-first, XPath in document order, …
    needs-loose: close: the class chain can differ from the XPath; add --loose to write it
  11  unsupported
    //*[@name="Total:"]/following-sibling::*[1]
    reason: following-sibling axis has no class chain form
```

## What it does

- **exact**: the class chain finds the same elements. These are written; every chain is validated first.
- **close**: it can find something else, such as a position `//X[2]` or `(//X)[n]`. The warning says what; written only with `--loose`.
- **unsupported**: sibling, parent and following axes, unions of different paths, `normalize-space()`, numeric comparison on text, and more. The reason says why.
- **ignored**: Android locators.
- **Changes the call with the string** in Java, Kotlin, Groovy, Python, Ruby and C#: `AppiumBy.xpath("…")` becomes `AppiumBy.iOSClassChain("…")`. In JS/TS a WebdriverIO selector gets the `-ios class chain:` prefix.
- **Leaves alone, with the class chain in the report,** a string whose strategy is chosen somewhere else: a Java constant, a JSON or YAML value, a JS constant passed to `By.xpath(X)`.
- **Optimizes** the chain: merges predicates, folds `concat()`, turns `lower-case(@label)="ok"` into `label ==[c] "ok"`.

## Results

Checked on 1502 locators (1387 from 23 real test suites in 7 languages, 115 edge cases) against WebDriverAgent's own code, then on an iOS simulator and an iPhone.

- **0 wrong chains.** 85 % of the real locators have a class chain, and the converter gets the maximum score on them.
- **Faster lookups:** class chain is 22–29 % faster than XPath at 100–2000 elements in the tree. Exception: `visible` on the last step can be much slower as a chain.

Full numbers, the LLM comparison and charts: [docs/results.md](docs/results.md).

## Use it as a library

```js
const { convert } = require("xpath-to-class-chain");

const { status, locator } = convert('//XCUIElementTypeButton[@name="a" and @enabled="true"]');
// status === 'exact'
// locator === '**/XCUIElementTypeButton[`name == "a" AND enabled == true`]'
```

Install globally to run it without `npx`: `npm install -g xpath-to-class-chain`.

## Documentation

- [Reference](docs/reference.md): flags, statuses, what converts to what, the optimizer, the JSON report, device findings, library API, the Claude Code skill, tests
- [Clients](docs/clients.md): the calls that are rewritten, per client
- [Results](docs/results.md): scores by source, LLM comparison, lookup speed, versions checked
- [Audit](audit/README.md): how correctness was proven, with all data and scripts
- [Workflow](docs/workflow.md): how the project is kept correct when Appium, the driver or WDA change, what each check proves, where the rules live
- [Articles](docs/articles/README.md): two dev.to articles on the checks and on Claude against the converter

## License

MIT
