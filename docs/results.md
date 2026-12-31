# Results

Measured on 676 real and hand-made XPath locators (562 from real test suites, 114 edge cases) against a WebDriverAgent-compatible oracle, and on a simulator and an iPhone. Full method and numbers: [`audit/coverage-report.md`](../audit/coverage-report.md).

**The converter on 1502 locators** (version 1.0.3): 1387 real locators from 23 test suites in 7 languages (one production suite and 22 GitHub projects) and 115 edge cases. The LLM comparison below was run earlier on the first 676 of them and is not rescored.

|                                       |                                                                                                            |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Real locators that have a class chain | 1180 of 1387 (85 %)                                                                                        |
| Score on real locators / edge cases   | 91.9 / 93.6 of 100, the maximum: positions like `(//X)[2]` only have an approximation (one production suite 96.0, 22 GitHub projects 89.1) |
| Wrong chains                          | 0                                                                                                          |
| Lookup time                           | class chain 22–29 % faster than XPath at 100–2000 elements in the tree; on small screens only milliseconds |
| LLMs (Claude 5.6, 5.5, 5, 4.x)        | none beat the converter on real locators (the 563 of the production suite); [5.6 runs](../audit/coverage-report.md#claude-56-at-effort-medium) |
| Checked with                          | Appium 4.0.1, appium-xcuitest-driver 13.8.0, WDA 17.1.4 (2026-11-26) and Appium 3.9.0, 12.22.8, 16.17.7 (2026-11-01) on an iOS 27.0 simulator; an iPhone with iOS 26.6 on Appium 3.8.0 / 12.16.0 / 16.14.1      |

Older versions were not checked: WDA's class chain and predicate handling may behave differently there. Before converting, check `visible` predicates and lookups of dozens of elements: they can be slower as a chain. The GitHub corpus, its fixes and the breakdown by source and language: [`audit/coverage-report.md`](../audit/coverage-report.md), "GitHub corpus (Phase 7)".

**Two ways to convert**

|                | This converter                                                                                        | An LLM with the rules prompt (prompt-v4)                                                                     |
| -------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Cost and speed | free, offline, seconds                                                                                | Opus at `low` effort, about $1.7 and 5 minutes for the whole list (one batch run)                            |
| How            | `npx xpath-to-class-chain ./tests`                                                                    | give the model [`audit/llm/prompt-v4-run.md`](../audit/llm/prompt-v4-run.md) and your locator list              |
| Wrong chains   | none                                                                                                  | none for Opus 5.5 and Sonnet 5.5; Haiku 5.5 sent 5                                                           |
| Best result    | **The converter is the maximum**: it converted 579 of 676 locators and skipped the rest with a reason | 560 of 676, i.e. 96.7 % of what the converter converted; nothing the converter misses was found by the model |

**Recommendation:** use the converter. It is free, deterministic, and no model scored higher on real locators or on edge cases. (A few models wrote a chain for up to four locators the converter skips; two of those cases failed on a device in another form, the others are not a general rule or were never seen to match.) Use an LLM only for the locators the converter skips on purpose, and check each chain it returns (with the harness in [`audit/harness`](../audit/harness) or on a device) before replacing the XPath: the model's answers were judged by an emulator, not by a device.

**Final results** (one run per model over all 678 locators; "plain" is a plain request to convert the locators, "with rules" adds the rules prompt `prompt-v4`; R and S defined below the table):

| Model | R | S | Converted vs converter | Wrong or invalid | Time, min | Output tokens (thinking) | Cost |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Converter (maximum)** | **96.0** | **93.6** | 100 % | 0 | — | — | free |
| Opus 5.5 low, plain | 95.1 | 81.9 | 96.7 % | 4 | 7.1 | 57k (14k) | $2.04 |
| Opus 5.5 low, with rules | 95.0 (−0.1) | 86.9 (+5.0) | 96.7 % (±0) | 0 (−4) | 5.1 (−2.0) | 45k (4k), −12k | $1.72 (−$0.32) |
| Sonnet 5.5 low, plain | 94.8 | 68.5 | 95.9 % | 7 | 5.2 | 58k (15k) | $1.03 |
| Sonnet 5.5 low, with rules | 95.0 (+0.2) | 84.7 (+16.2) | 96.4 % (+0.5) | 0 (−7) | 8.9 (+3.7) | 93k (32k), +35k | $1.58 (+$0.55) |
| Haiku 5.5 medium, plain | 94.1 | 63.6 | 93.8 % | 4 | 6.0 | 99k (45k) | $0.28 |
| Haiku 5.5 medium, with rules | 94.8 (+0.7) | 72.0 (+8.4) | 95.7 % (+1.9) | 5 (+1) | 5.7 (−0.3) | 102k (45k), +3k | $0.27 (−$0.01) |
| Sonnet 5 low, plain ¹ | 95.2 | 56.5 | 94.5 % | 12 | 21.8 | 140k (81k) | $2.27 |
| Sonnet 4.6 low, plain, in chunks ² | 89.1 | 48.9 | 86.5 % | 39 | 23.1 | ≈100k (51k) | $2.58 |
| Haiku 4.5 medium, plain ³ | 59.6 | 18.1 | 53.7 % | 59 | 6.0 | 44k (3k) | $0.61 |

In brackets on the "with rules" rows: the difference from the same model's "plain" row. For wrong chains, time, tokens and cost, a minus is better.

¹ Sonnet 5: took 21.8 min and 140k output tokens (81k thinking) against 5.2 min and 58k / 15k for Sonnet 5.5 in the same plain request.

² Sonnet 4.6: not the same conditions. It got seven separate runs of 100 locators (the other models get the whole file at once), because the single full-file run wrote nothing in 20 minutes and was stopped. Time and cost are the sum of the seven runs.

³ Haiku 4.5: in all three runs it wrote a Python converter instead of converting the locators itself. Only one run (shown) ran its script and returned all 678 answers; the other two answered 100 of 678 and none, and asked to run the script themselves.

**R** is the share of real-world locators that got a correct chain, out of those that have one (a documented approximation counts half; a skipped, wrong or invalid one counts 0). **S** is the same score on the 114 edge cases, weighted by group. Both are out of 100. "Converted vs the converter" counts usable chains against the 579 the converter produces. One run per model, so differences of about 3 points in S are noise. The converter's 96.0 and 93.6 are the ceiling of this scheme, not a shortfall: the locators it cannot convert exactly (grouped and per-parent positions, `(…/child::*[2])[n]`, nested matching containers) have no exact class chain, so a documented approximation earns half credit.

The same results as a chart: S against cost per run for the plain request (dots) and for the rules prompt (rings, joined to the same model by a dashed line).

![Quality vs cost, plain request and rules prompt](../audit/llm-chart-plain.svg)

Effort levels of the three 5.5 models on the plain request: a higher effort does not pay. Opus is flat from `low`, Sonnet gains most from `low` to `medium` and only 3.6 more at `max` for 4.6× the cost, Haiku is best at `medium`.

![Quality vs cost by effort level, plain request](../audit/llm-chart-efforts.svg)

**Other models (pilot, 2026-12-31).** The same plain request through OpenRouter, one run each, in chunks of 100 locators. The conditions differ from the Claude runs, so compare only roughly:

| Model | R | S | Converted vs converter | Wrong or invalid, real / edge | Cost |
| --- | --- | --- | --- | --- | --- |
| **Converter** | **96.0** | **93.6** | 100 % | 0 / 0 | free |
| DeepSeek V4.1 Flash high | 95.4 | 63.4 | 96.0 % | 1 / 9 | $0.03 |
| DeepSeek V4.1 Flash low | 95.4 | 70.8 | 97.1 % | 9 / 10 | $0.05 |
| GLM-5.3 low | 91.1 | 53.6 | 89.1 % | 8 / 14 | $0.20 |
| GLM-5.3 high | 75.2 | 50.8 | 75.1 % | 83 / 13 | $0.82 |
| Qwen4-35B-A3B high | 76.5 | 37.1 | 71.7 % | 22 / 7 | $0.03 |
| Qwen4-35B-A3B low | 64.5 | 23.8 | 58.5 % | 60 / 19 | $0.02 |
| Gemma 4 31B, reasoning on | 55.8 | 22.9 | 51.5 % | 149 / 38 | $0.03 |

DeepSeek is close to the converter on real locators, but every run sent wrong chains. The small open models (Qwen4, Gemma) are far behind. One bad chunk can move a score a lot, so do not read `high` against `low` as a trend. Details: [`audit/coverage-report.md`](../audit/coverage-report.md#other-models-through-openrouter-pilot).

The same two models with rules in the prompt, effort `high`, one run each:

| Model | Rules | R | S | Converted vs converter | Wrong or invalid, real / edge |
| --- | --- | --- | --- | --- | --- |
| Qwen4 | none | 76.5 | 37.1 | 71.7 % | 22 / 7 |
| Qwen4 | v4 | 87.0 | 68.9 | 88.4 % | 36 / 13 |
| Qwen4 | short | 93.6 | 49.2 | 91.4 % | 4 / 11 |
| Qwen4 | v5 | 73.9 | 72.8 | 77.0 % | 104 / 13 |
| DeepSeek | none | 95.4 | 63.4 | 96.0 % | 1 / 9 |
| DeepSeek | v4 | 95.3 | 76.2 | 96.9 % | 0 / 4 |
| DeepSeek | short | 95.3 | 61.8 | 94.6 % | 0 / 4 |
| DeepSeek | v5 | 95.2 | 85.2 | 97.1 % | 0 / 2 |

- **DeepSeek: use [v5](../audit/llm/prompt-v5-run.md).** With any of the rules it sent no wrong chain on real locators, and v5 gives the best score on edge cases.
- **Qwen4: no prompt makes it safe.** The [short rules](../audit/llm/prompt-short.md) were best on real locators; with the long ones it wrote whole chunks in a broken form.
- For Claude, v4 stays the tested prompt; v5 was not run on it. The rules of `short` and `v5` were written after seeing mistakes on these same locators, so their scores are somewhat optimistic.

**Lookup speed.** A class chain is faster than the XPath it replaces, and the gain grows with the page: on a simulator and an iPhone 13 Pro Max it saved 22–29 % per lookup at every size from 100 to 2000 elements in the tree, which is 25 ms at 100 elements on the simulator and 676 ms at 2000 on the iPhone. The chain was faster in all 240 timed lookups.

![Time per element lookup vs. elements in the tree, XPath and class chain, simulator and iPhone](../audit/scale-chart.svg)

Caveat: `visible` on the last step can be much slower as a chain; see [On the device](reference.md#on-the-device).

## WebdriverIO selector optimizer (offline)

`@wdio/appium-service` 10.2.0 has a BETA "Native Mobile Selector Performance Optimizer". During a test run it takes the element an XPath finds on the current page source and builds a new selector from that element's attributes (`~name`, a `type == …` predicate string or a class chain), unique on that one snapshot. If the new selector finds anything, the test gets its element, and the report proposes it as a replacement in the code. It is not a translation of the XPath. We ran its code offline on the device corpus and compared each suggestion with the XPath on all 8 saved LocatorLab screens in mini-WDA, and the converter's chain the same way. Method, classes and script: [`audit/wdio`](../audit/wdio).

414 cases where the XPath finds something on its own screen; "real locators" are the 131 from real test suites:

| Optimizer suggestion | All 414 | Real locators |
| --- | --- | --- |
| Same elements on all 8 screens | 175 (42 %) | 66 (50 %) |
| Same on its screen, different on another | 32 (8 %): 30 find nothing there (a loud failure), 2 find something else | 7 |
| Different on its own screen | 31 (7 %): 13 return another element, 10 return extra elements to `$$`, 8 find nothing (the service keeps the XPath) | 17: 6 / 7 / 4 |
| No suggestion: the XPath matched several elements (a warning only) | 148 (36 %) | 36 |
| No suggestion: its own XPath engine found nothing | 28 (7 %) | 5 |
| **Converter on the same cases** | 269 same everywhere (65 %), 67 documented approximations (positions, `last()`, text normalization), 78 skipped, 0 wrong | 96 / 22 / 13 / 0 |

With scoring v2 (correct 1, documented approximation 0.5, skip 0, wrong −1) on these cases the optimizer reaches 35 on real locators against the converter's 82, which is 40 % of the converter by the Q formula. These numbers are for this subset and are not comparable with R and S above.

Examples, each with a converter chain that finds the same elements as the XPath everywhere:

- `//*[@label="Leba" and @enabled="false"]` → `type == 'XCUIElementTypeButton' AND name == 'Leba'`. The screen has an enabled and a disabled "Leba"; `$` returns the enabled one. The optimizer adds state only as `== 'true'`, so it cannot describe a disabled element. Converter: `**/*[`label == "Leba" AND enabled == false`]`.
- `//XCUIElementTypeWindow/XCUIElementTypeOther/XCUIElementTypeButton[@name="Close"]` → `type == 'XCUIElementTypeButton' AND name == 'Close'`. The path is dropped; three "Close" buttons match and `$` returns another one.
- `…/XCUIElementTypeTable/XCUIElementTypeCell[2]/XCUIElementTypeButton` (from a GitHub suite) → `type == 'XCUIElementTypeButton' AND name == 'covered.open' AND label == 'Open'`. Every row has this button; the row index is lost and `$` returns another row's.
- `//XCUIElementTypeOther[contains(@label, "Bevef Daw")]` → `~Bevef Daw summary`. The suggestion is the full label of the one match on this screen; on the list screen the XPath finds three rows and the suggestion none.
- `//*[@name="…kesoZugop"]/following-sibling::*[1]/child::*[1]` → `~Kup`. On another screen the XPath finds nothing and `~Kup` finds a button (the converter skips this XPath).

In all 13 "another element" cases but one, the optimizer had marked its selector "may match multiple elements", and the service used it anyway without logging the warning.

**On the simulator and in a live run.** The 47 suggestions mini-WDA could not judge or that change the element (18 with `enabled == 'true'`, 6 with a raw newline, the 13 "another element", the 10 "extra elements") were run through Appium on the LocatorLab simulator: all 47 fall into the same class, so no number above changes. `enabled == 'true'` finds nothing on WDA either, and a raw newline is a predicate parse error that the driver turns into "nothing found". A minimal WebdriverIO 10.2.0 project with `trackSelectorPerformance` shows the effect in a real run (4 cases):

- With `strictSelectors: false`, `$` returns another element (WebdriverIO 9 has no strict `$`, and its 9.33.1 service replaces the element with the same code; not run live): the enabled "Leba" instead of the disabled one, the "Open" button of row 1 instead of row 2, another "Close". Nothing is logged above INFO, and the end-of-run report proposes the three selectors as replacements.
- With the 10.x default, `$` is strict, so the same three tests fail with a `StrictSelectorError` about a selector that is not in the test.
- `$$` is never strict: it silently gets the enabled twin as an extra element.
- Without `reportPath` the worker does not start, and the reason is only in the log files (webdriverio issue #16311); `reportPath` works around it.

Details: [`audit/wdio`](../audit/wdio#device-check).

**Limits.** The corpus was built to test the converter, so it is rich in positions, sibling axes and XPath 2.0 functions, and 126 cases are text-normalization probes on one screen; the real-locator column is the closer estimate. There are only 8 screens of one test app. The optimizer looks at one page-source snapshot during a run, not at a whole test suite, and a difference on another screen only matters once its suggestion is copied into the code, as its report proposes. The classes come from mini-WDA, which agrees with the simulator on 322 of 323 converter cases and on all 47 optimizer suggestions checked on the simulator; the other optimizer suggestions were not run on a device.

**What this state was checked on** (October 2026; re-check when any of it changes):

|                        | Version                                                                 |
| ---------------------- | ----------------------------------------------------------------------- |
| Appium                 | 3.8.0                                                                   |
| appium-xcuitest-driver | 12.16.0                                                                 |
| WebDriverAgent         | 16.14.1                                                                 |
| iOS                    | 27.0 simulator (iPhone 17) and iOS 26.6 iPhone 13 Pro Max; same results |
| Xcode                  | 27.0                                                                    |
| Node.js                | 20 or later (run on 24)                                                 |
| Models with rules      | `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`              |
