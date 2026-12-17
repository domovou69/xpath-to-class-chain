# Upstream schedule (Phase 6)

Once a quarter (the 7th of January, April, July and October), `.github/workflows/upstream-schedule.yml` checks whether the Appium and appium-xcuitest-driver of the newest Sauce Labs Appium image, or the WebDriverAgent that driver depends on, changed a file the converter depends on. When Claude judges a change important, the job opens an issue with the label `upstream`, and GitHub emails it. Nothing important means no email. A failure (token, API, no Sauce Labs image for this quarter yet, missing or invalid report) fails the job, and GitHub emails the failure.

## What it watches

[`audit/upstream.json`](../upstream.json) is the single source of truth:

- `checked`: the versions last verified on a device. The job always compares `checked` → the versions of the newest Sauce Labs image below, not npm `latest`. A target older than `checked` means no newer release.
- `saucelabs`: where the image list is read. Sauce Labs [Appium Versions](https://docs.saucelabs.com/mobile-apps/automated-testing/appium/appium-versions/) ("Real Device Appium Images") releases an image `appiumX-YYYY-MM` every quarter (January, April, July, October), each with the latest Appium and drivers of that moment. The job reads the source of that page in `saucelabs/sauce-docs` and takes the newest image (the higher Appium major when two share a date) and its `appium` and `appium-xcuitest-driver` versions. WebDriverAgent is the version that driver depends on (Sauce Labs does not list it). If a target version has no GitHub tag yet, the job compares against the newest tagged version instead.
- Why quarterly, on the 7th: the Sauce Labs image is the stack widely in use, and the image of the quarter is out by the 7th. If it is not listed yet, the job fails and GitHub emails it: run the workflow again ("Run workflow") once the page lists it. Change the schedule only if Sauce Labs changes theirs.
- `watch`: per component, the repository, the tag format and the watched files (`*` matches within one path segment; `match` keeps a file only when its patch matches the regex, used for the large `driver.ts` and `core.ts`).
  - WDA: the source lives in the [appium/appium-ios](https://github.com/appium/appium-ios) monorepo (`packages/webdriveragent`, tags `appium-webdriveragent@X.Y.Z`); `appium/WebDriverAgent` only holds pre-built downloads (last tag v16.15.3) and would always report "no newer release". The compare range counts the commits of all packages; the job keeps the ones that touch a watched file. The 12 files that mini-WDA compiles (`audit/harness/wda/fetch-wda.sh`), plus class chain and XPath lookup, find commands and the attribute getters.
  - Driver: `lib/commands/find.*`, `lib/commands/source.*`, the locator strategy list in `lib/driver.*`, `docs/reference/settings.md`.
  - Appium: `base-driver` find command and locator strategy validation (`core.*`).

## How it works

1. [`check.js`](check.js) (Node 20+, no dependencies) reads the newest Sauce Labs image and the WDA its driver depends on (npm), compares the git trees of both tags to find changed watched files, and collects the commits and patches. The compare API lists at most 300 files; for files beyond that, the patch is taken from each commit. It writes `out/upstream-meta.json` and, only when a watched file changed, `out/upstream-input.md`.
2. If there is input, Claude (`claude-sonnet-5-5`, effort `medium`, through `anthropics/claude-code-action` with the `CLAUDE_CODE_OAUTH_TOKEN` secret; tools Read, Grep, Glob, Write) follows [`prompt.md`](prompt.md) and writes `out/upstream-report.json`. When unsure, it must answer "important".
3. [`report.js`](report.js) validates the report, writes the job summary and, when important, creates the issue. It skips an issue when an open `upstream` issue already names the same latest versions. The issue names the model and effort.

## Where the results are

- Important: an issue with the label `upstream`, and GitHub's email about it.
- Every run: the job summary on the run page (Actions → Upstream schedule) with the verdict and the table, and the `out/` folder as the run artifact `upstream-schedule` (`upstream-report.json`, the input; GitHub keeps it 90 days).
- Failure: GitHub's email about the failed scheduled run.
- Nothing is committed to the repository.

If `checked` is not updated, the next quarter compares the same `checked` with the newer latest again, so an unhandled change is reported again. No second issue while an open one names the same latest versions; a newer release opens a new issue for the whole range.

## After an issue

Re-check in this order (the rule is in the project `CLAUDE.md`, "Re-checking a new Appium / driver / WDA"):

1. **mini-WDA.** `audit/harness/wda/fetch-wda.sh <version>` with the WDA the new driver bundles, `build.sh`, `node audit/harness/selftest.js` (43/43), `./audit/harness/run.sh` (must end with "no changes vs baseline"). Always for a new WDA major version, and whenever a mini-WDA file is listed as changed. If a patch no longer applies or a verdict changes, that is the finding.
2. **Simulator.** `audit/device` (the Appium 4 stack lives in `audit/device/appium4/`), compared with the previous results via `node run.js --diff`. Check the items marked "yes" (the iPhone if the report says so). Stop Appium and the WDA runner afterwards.
3. When the converter still behaves the same, update `checked` in `audit/upstream.json` first through a PR, then README "Checked with", `docs/results.md` and `audit/harness/wda/VERSION`. Close the issue.

## Test

Locally (no LLM):

```sh
GH_TOKEN=$(gh auth token) node audit/upstream/check.js                    # real versions
GH_TOKEN=$(gh auth token) node audit/upstream/check.js --wda-base 13.0.0  # an old base: many WDA changes
node audit/upstream/report.js --dry-run                                   # after writing out/upstream-report.json
```

In GitHub: Actions → Upstream schedule → Run workflow, with `wda_base`, `driver_base`, `appium_base` (override `checked`) and `dry_run` (print the issue body in the log instead of creating it). Or `gh workflow run upstream-schedule.yml -f wda_base=13.0.0 -f dry_run=true`.

Measured on 2026-10-17 (local CLI, same model and effort): the real pair (driver 12.16.0 → 12.18.1, only `settings.md` changed) took 25 s and $0.05, verdict not important; WDA 13.0.0 → 16.15.3 (9 files, 69 KB input) took 43 s and $0.21, verdict important.
