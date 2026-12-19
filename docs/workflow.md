# Workflow

How the project is kept correct when Appium, the XCUITest driver or WebDriverAgent (WDA) change: six steps, two loops.
What the converter checks and how it was proven is in [audit/README.md](../audit/README.md).

```mermaid
flowchart LR
  W["1 Watch<br/>CI, quarterly"] --> A["2 Analyse<br/>Claude"]
  A --> C["3 Check<br/>mini-WDA, then simulator"]
  C --> R["4 Review<br/>fresh context"]
  R --> P["5 PR + merge<br/>maintainer"]
  P --> REL["6 Release<br/>npm"]
  C -- "fix loop" --> C
  R -. "backlog" .-> KI[("known-issues.md")]
  KI -. "fix on touch" .-> C
```

| Step | Who | Output |
| --- | --- | --- |
| 1 Watch | CI, Claude judges the changes | an issue when a change is important, or nothing |
| 2 Analyse | Claude, maintainer decides | which rules may have changed |
| 3 Check | Claude on a Mac and the simulator | verdicts per case; a fix and a new case when one is wrong |
| 4 Review | Claude in a fresh context | P1 fixed now; the rest in the backlog |
| 5 PR + merge | maintainer | merged PR, closed issue |
| 6 Release | maintainer publishes | npm version, tag, GitHub release |

## 1. Watch

```mermaid
flowchart LR
  T["Cron (7th of Jan/Apr/Jul/Oct)<br/>or manual run"] --> W{"Newest Sauce Labs image<br/>vs checked in upstream.json"}
  W -->|no watched file changed| S["Job summary only"]
  W -->|changed| C["Claude reads the patches"] -->|important or unsure| I["Issue 'upstream' + email"]
  C -->|not important| S
  W -->|failed| F["Failed job + email,<br/>rerun when the image is listed"]
```

- The target is the newest Sauce Labs real-device image, never npm `latest`: Appium and the xcuitest driver come from
  the image, WDA is the version that driver depends on. Today: Appium 4.0.1, driver 13.8.0, WDA 17.1.4 checked; the
  image was Appium 4.0.1, driver 13.7.0, WDA 17.1.3.
- Unlike the Android converter, an LLM judges the change here (Sonnet 5.5, effort `medium`, tools Read, Grep, Glob,
  Write). When it is unsure it must answer "important".
- Details: [audit/upstream/README.md](../audit/upstream/README.md).

## 2. Analyse

```mermaid
flowchart LR
  I["Issue"] --> R["Read the patches against<br/>the class chain rules"]
  R --> D{"A rule may have changed?"}
  D -->|no| U["Update versions"]
  D -->|yes| C["Go to 3 Check"]
```

- Updating versions means, in this order: `checked` in `audit/upstream.json`, then the "Checked with" list in the README,
  `docs/results.md` and `audit/harness/wda/VERSION`.
- There is no step yet that lists what a new release makes newly convertible and asks the maintainer to implement or
  defer it; the Android converter has one. It is planned as a separate change.

## 3. Check

```mermaid
flowchart LR
  G["Estimate + maintainer's yes"] --> M["mini-WDA: fetch WDA, build,<br/>selftest 43/43, run.sh"]
  M --> S["Simulator: audit/device,<br/>run.js --diff"]
  S --> V{"A verdict changed?"}
  V -->|no| OK["Pass"]
  V -->|yes| F["Fix converter + case"] --> M
```

- Two parts, in this order, neither optional ([CLAUDE.md](../CLAUDE.md), "Re-checking a new Appium / driver / WDA").
- mini-WDA compiles 12 WDA files and models the rest by hand, so only the simulator run sees a change in the modelled
  parts: a green harness never replaces it. The iPhone is added when the report says so.
- Afterwards stop what the run started: the Appium server and the WDA runner.

## 4. Review

```mermaid
flowchart LR
  R["One review round<br/>(/code-review, fresh context)"] -->|P1| F["Fix now"] --> P["PR"]
  R -->|P2, P3| K[("known-issues.md")]
  R -->|clean| P
```

- Fixed now only what gives a silently wrong result or a crash on input a real user could have. Everything else goes to
  [known-issues.md](known-issues.md).
- The fixes of a review are reviewed again only when one of them is P1.

## 5. PR and merge

One branch and one PR per change, from a fresh `main`. CI runs the unit tests and the playground check; the mini-WDA
harness runs on macOS (about 7 minutes) when `lib/`, the entry file or the audit data change. The maintainer reviews and
merges, then closes the upstream issue. A change to the converter redeploys the playground.

## 6. Release

Only when what the converter writes changed. A version PR, then the maintainer checks the version and runs
`npm publish`; Claude checks it with `npx` in a clean folder, tags it and creates the GitHub release. The README is the
npm page, so a README change reaches npm only with the next release.

## What each check proves

| Check | Where | Runs | What it proves |
| --- | --- | --- | --- |
| `npm test` | CI | every PR | the converter's rules, the scanner, the optimizer |
| Playground check | CI | every PR | the online converter gives the library's output |
| mini-WDA selftest | local | every WDA re-check | the compiled WDA parser agrees with WDA's own 43 parser tests |
| mini-WDA harness | CI (macOS) and local | a converter or audit change | the XPath and the class chain return the same elements on page sources built from the corpus and the spec cases, and no verdict changed against `audit/coverage-cases.json` |
| Simulator run | local | every Appium, driver or WDA re-check | the same on a real WDA: what mini-WDA models by hand (result order, snapshots, attribute reads) |
| iPhone run | local | when a report asks for it | the same on hardware |
| Scale benchmark | local | when timing is in question | lookup speed of the chain against the XPath |

The device screens (`audit/device/LocatorLab/Screens.swift`): `identity`, `functions`, `siblings`, `lists`, `states`,
`nesting`, `modal` and `c1` (values on which the two can disagree: newlines in identifiers, a no-break space, an emoji
label, `10abc`-like values, fractional frames), plus `scale` and `scale-deep` for timing. Every case runs on its
screen, so a screen is a place where cases match and a trap for the others.

## Where the rules live

| Rule | Place |
| --- | --- |
| Personal working rules (cost estimate, branch and PR, fix scope, language) | the maintainer's global `CLAUDE.md` |
| How a re-check is done, the task board | [CLAUDE.md](../CLAUDE.md) of this project |
| How to build and audit a converter, run the simulator, release to npm | claude-kit skills |
| Class chain rules the converter relies on | [.claude/skills/xpath-to-class-chain/references/class-chain-rules.md](../.claude/skills/xpath-to-class-chain/references/class-chain-rules.md) |
| Checked versions, watched files | [audit/upstream.json](../audit/upstream.json) |
| What Claude judges in CI | [audit/upstream/prompt.md](../audit/upstream/prompt.md) |
| Known bugs, deliberate omissions and why | [known-issues.md](known-issues.md) |
| Rules for people converting their own tests with the tool | [.claude/skills/xpath-to-class-chain/](../.claude/skills/xpath-to-class-chain/SKILL.md) |
