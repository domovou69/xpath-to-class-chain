# Report contract

One result format for the three converters: xpath-to-class-chain (iOS), xpath-to-uiselector and
xpath-to-android-class-chain. This folder is the source; the other two repositories carry a copy. Change it here first,
then copy the whole folder.

| File | What it is |
|---|---|
| [report.schema.json](report.schema.json) | JSON Schema of the `--json` report; `$defs/convertResult` is what `convert()` returns |
| [examples.json](examples.json) | reports and results the schema must accept, and ones it must reject |
| [cases.json](cases.json) | small sources with the status and code every converter must give |

## Status: what happened to the locator

| Status | Meaning | Comes with |
|---|---|---|
| `exact` | the new locator finds the same elements | `strategy`, `locator`, empty `warnings` |
| `close` | it can find something else; `warnings` say what | `strategy`, `locator`, `warnings` |
| `unsupported` | no new locator | `reason` |
| `ignored` | not a locator for this tool; left out of percentages | `reason` |

`locator` is the plain value: no `-ios class chain:` or `android=` prefix, no source escaping. A value known only at run
time stays as written in the source.

`convert()` also returns `findElement` with `exact` and `close`: true when the first element is still the right one.
A scanner that sees a single-element call can then report `exact`.

## `edit` or `blocked`: what happens to the code

Every `exact` and `close` record has exactly one of them.

- `edit`: the file is changed in `write` mode, and would be in `preview`. `string` is the new literal with its quotes;
  `call` is present when the strategy call changes too.
- `blocked`: the file is left alone; `locator` is ready to be put in by hand.

`needs-loose` is given only when nothing else blocks the record, so `--loose` is sure to write it.

## Codes

Codes are stable, messages are not.

| Field | Code | Meaning |
|---|---|---|
| `reason`, unsupported | `no-equivalent` | the target language cannot express it, or this was not proven |
| | `invalid-xpath` | not a valid XPath |
| | `check-failed` | the converter's own check rejected its output |
| | `unreadable-string` | the value cannot be read from the source: joined with a variable, an unknown escape |
| `reason`, ignored | `other-platform` | an iOS locator for an Android tool, or the reverse |
| | `not-xpath` | not an XPath |
| | `already-converted` | already in the target language |
| `blocked` | `no-call` | no strategy call around the string: a constant, a data file |
| | `call-not-supported` | this call has no form for the new strategy, such as `@FindBy(xpath = …)` |
| | `client-not-supported` | the tool does not rewrite this language or client |
| | `string-not-writable` | the new locator cannot be written in this string |
| | `needs-loose` | the locator is `close` and `--loose` is off |

## Summary

`exact + close + unsupported + ignored` is the number of records; `edits + blocked` equals `exact + close`.
Converted: `(exact + close) / (records - ignored)`. Rewritten: `edits / (records - ignored)`.

## Command line

`<tool> <file-or-folder> [--write] [--loose] [--json] [--help] [--version]`

- By default only `exact` is written; `--loose` also writes `close`. It never replaces an exact result with a wider one.
- `--json` prints the report to stdout.
- Exit code: 0 done, 1 wrong arguments, 2 some files could not be read or written.
- xpath-to-uiselector also has `--appium3`; such flags are listed in `options`.

A change that breaks a reader of the report raises `format`.
