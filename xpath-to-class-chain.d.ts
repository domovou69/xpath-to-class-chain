// Type declarations for xpath-to-class-chain.
// The package itself is plain CommonJS (no build step); these hand-written
// declarations describe the public surface re-exported from the entry file.

/** Outcome of a conversion / validation. Mirrors the frozen `STATUS` object. */
export type Status =
  | 'success'
  | 'skipped_not_xpath'
  | 'skipped_android'
  | 'skipped_xpath_strategy'
  | 'skipped_unknown_strategy'
  | 'skipped_unsupported_logic'
  | 'skipped_validation_failed'
  | 'skipped_no_change';

export interface ConvertOptions {
  /**
   * Run the optimizer pass instead of plain validation: merges sibling
   * predicates, drops a type test the step already names, simplifies one-value
   * `IN` sets and puts cheap AND conditions first (e.g. `label CONTAINS "x" AND
   * enabled == true` becomes `enabled == true AND label CONTAINS "x"`). It does
   * not change what `==` means: `name == "a*"` stays an exact match.
   * Default: `false`. The CLI always runs the optimizer; pass
   * `{ optimize: true }` to get the same output from the library.
   */
  optimize?: boolean;
}

export interface ConvertResult {
  /** The converted class chain on success, or the original input when skipped. */
  locator: string;
  status: Status;
  /** Why the input was skipped; set on every skip, absent on success. */
  reason?: string | null;
  /**
   * Set on a successful conversion that may still select a different element:
   * a grouped position `(//X)[n]`, which WDA counts breadth-first.
   */
  warning?: string;
}

export interface ValidateResult {
  valid: boolean;
  /** The healed `-ios class chain:` string when `valid`, otherwise `null`. */
  fixedLocator: string | null;
  /** Diagnostic message on failure, otherwise `null`. */
  reason: string | null;
}

/** Convert a single iOS XPath locator to an iOS Class Chain. */
export function convertXpathToClassChain(xpath: string, opts?: ConvertOptions): ConvertResult;

/** Validate and auto-heal an existing `-ios class chain:` string. */
export function validateAndFixClassChain(classChain: string): ValidateResult;

/** Apply all optimizer rules to an existing class chain until it stabilises. */
export function optimizeClassChain(chain: string): ValidateResult;

/** Split an XPath into separator/node tokens, respecting brackets and quotes. */
export function tokenizeXpath(xpath: string): string[];

/** Heuristic gate: does this raw string look like an iOS locator worth touching? */
export function isLikelyIosLocator(str: string): boolean;

export interface ParsedFlags {
  positionals: string[];
  /** Flags that are not recognised. Non-empty means the CLI should refuse to run. */
  unknown: string[];
  help: boolean;
  version: boolean;
  json: boolean;
  quiet: boolean;
  dryRun: boolean;
  optimize: boolean;
}

/** Parse CLI argv (without `node`/script) into the flag object the CLI uses. */
export function parseFlags(argv: string[]): ParsedFlags;

export interface ScanStats {
  filesScanned: number;
  locatorsFound: number;
  locatorsUpdated: number;
  /** Updated locators that carry a `warning` (grouped positions). */
  warnings: number;
  skipped: {
    android: number;
    /** Locators passed to an explicit XPath strategy (`AppiumBy.xpath(…)`, `(By.XPATH, …)`), left untouched. */
    xpathStrategy: number;
    /** Converted, but no strategy call around the string (outside JS/TS), left untouched. */
    unknownStrategy: number;
    validationFailed: number;
    unsupportedLogic: number;
    notXpath: number;
    noChangeNeeded: number;
  };
}

export interface ScanRecord {
  /** Path relative to the scan root, with `/` separators on every platform. */
  file: string;
  changed: boolean;
  /** The locator as found in the file. */
  old: string;
  /** The rewritten locator; present only when `changed`. */
  new?: string;
  status: Status;
  reason: string | null;
  /** The conversion's `warning`; present only when `changed` or with `classChain`. */
  warning?: string | null;
  /** The class chain that was not written, without the `-ios class chain:` prefix; present only on `skipped_unknown_strategy`. */
  classChain?: string;
}

/** One locator found by `scanText`: a `ScanRecord` without the file. */
export type ScanTextRecord = Omit<ScanRecord, 'file'>;

export interface ScanTextResult {
  /** The text with the converted locators; equal to the input when nothing changed. */
  content: string;
  /** One entry per locator found, in file order. Android locators are counted in `stats` only. */
  records: ScanTextRecord[];
  stats: ScanStats;
}

/**
 * The scanner's core, with no file system and no console: finds the locator literals in
 * `content` and converts them. `ext` ('.java', '.js', …) picks the XPath-strategy markers, so a
 * string passed to `AppiumBy.xpath(…)` is left alone and reported. `stats` is updated in place
 * (a fresh one by default).
 */
export function scanText(content: string, ext: string, opts?: ConvertOptions, stats?: ScanStats): ScanTextResult;

/** A zeroed `ScanStats`. */
export function makeStats(): ScanStats;

/** Calls `callback` with the path of every regular file under `dir`; symlinks are not followed. */
export function walkDir(dir: string, callback: (filePath: string) => void): void;

/**
 * Scan one file and, unless `opts.dryRun`, rewrite it in place (through a temporary file and a
 * rename). Appends to `records` and updates `stats`; prints a diff unless `opts.quiet`.
 */
export function processFile(
  filePath: string,
  opts: { dryRun?: boolean; quiet?: boolean; optimize?: boolean; rootDir?: string },
  records: ScanRecord[],
  stats: ScanStats,
): void;

export interface MainResult {
  stats: ScanStats;
  records: ScanRecord[];
}

/**
 * Scan `targetDir` and convert every locator found. Honours `opts.dryRun`;
 * exits the process on an unusable target directory.
 */
export function main(targetDir: string | undefined, opts: ParsedFlags): MainResult;

/**
 * Frozen map of status string constants. Keys are declared literally so a typo
 * such as `STATUS.SUCESS` is a compile error rather than `undefined`.
 */
export const STATUS: Readonly<{
  SUCCESS: 'success';
  SKIPPED_NOT_XPATH: 'skipped_not_xpath';
  SKIPPED_ANDROID: 'skipped_android';
  SKIPPED_XPATH_STRATEGY: 'skipped_xpath_strategy';
  SKIPPED_UNKNOWN_STRATEGY: 'skipped_unknown_strategy';
  SKIPPED_UNSUPPORTED_LOGIC: 'skipped_unsupported_logic';
  SKIPPED_VALIDATION_FAILED: 'skipped_validation_failed';
  SKIPPED_NO_CHANGE: 'skipped_no_change';
}>;
