// Type declarations for xpath-to-class-chain. The shapes are those of contract/report.schema.json in the repository.

/**
 * exact: the class chain finds the same elements; close: it can find something else, `warnings` say what;
 * unsupported: no class chain; ignored: not a locator for this tool.
 */
export type Status = 'exact' | 'close' | 'unsupported' | 'ignored';

/** Codes are stable, messages are not. */
export interface Reason<Code extends string> {
  code: Code;
  message: string;
}

interface WithLocator {
  strategy: '-ios class chain';
  /** The class chain, with no `-ios class chain:` prefix and no source escaping. */
  locator: string;
  /** Empty for exact. */
  warnings: string[];
}

export type Converted = (WithLocator & { status: 'exact' }) | (WithLocator & { status: 'close' });

export interface Unsupported {
  status: 'unsupported';
  reason: Reason<'no-equivalent' | 'invalid-xpath' | 'check-failed' | 'unreadable-string'>;
  /** How to rewrite the locator by hand. */
  hint?: string;
}

export interface Ignored {
  status: 'ignored';
  reason: Reason<'other-platform' | 'not-xpath' | 'already-converted'>;
  hint?: string;
}

export type ConvertResult =
  | (Converted & {
      /** The first element is still the right one, so the locator is exact in a findElement call. */
      findElement: boolean;
    })
  | Unsupported
  | Ignored;

export interface ConvertOptions {
  /**
   * Run the optimizer: merges sibling predicates, drops a type test the step already names, simplifies one-value `IN`
   * sets and puts cheap AND conditions first. The elements found stay the same. Default: true, as in the scanner.
   */
  optimize?: boolean;
  /**
   * The XPath is text cut out of a source file: its escapes (`\\"`, `\\u2022`) are kept for the host language. Default:
   * false, the plain value, where a backslash is a character.
   */
  source?: boolean;
}

/** Convert one iOS XPath to a class chain. */
export function convert(xpath: string, opts?: ConvertOptions): ConvertResult;

export interface ValidateResult {
  valid: boolean;
  /** The repaired `-ios class chain:` string when `valid`, otherwise `null`. */
  fixedLocator: string | null;
  /** Diagnostic message on failure, otherwise `null`. */
  reason: string | null;
}

/** Check and repair an existing `-ios class chain:` string. The scanner does not do this. */
export function validateAndFixClassChain(classChain: string): ValidateResult;

/** The same with the optimizer, until the chain no longer changes. */
export function optimizeClassChain(classChain: string): ValidateResult;

export interface Edit {
  /** The new literal with its quotes. */
  string: string;
  /** Present when the strategy call changes too. */
  call?: { from: string; to: string };
}

export type Blocked = Reason<'no-call' | 'call-not-supported' | 'client-not-supported' | 'string-not-writable' | 'needs-loose'>;

export interface RecordBase {
  /** Path relative to the scan root, with `/` separators on every platform. */
  file: string;
  /** From 1. */
  line: number;
  /** The locator as written in the file. */
  xpath: string;
}

/** One locator found in a file. An exact or close one has either `edit` or `blocked`. */
export type ScanRecord = RecordBase & (
  | (Converted & {
      /** The search the locator is used in (`findElement`, `find_elements`, `$`), when known. */
      call?: string;
    } & ({ edit: Edit; blocked?: undefined } | { blocked: Blocked; edit?: undefined }))
  | Unsupported
  | Ignored
);

export interface ScanOptions {
  /** Also change close locators; by default only exact ones are changed. */
  loose?: boolean;
}

/** Scan one source text. `ext` is the file extension with the dot; `output` is the text after the changes. */
export function scanText(content: string, ext: string, opts?: ScanOptions & { file?: string }): { records: ScanRecord[]; output: string };

export interface Report {
  format: 1;
  tool: 'xpath-to-class-chain';
  version: string;
  mode: 'preview' | 'write';
  options: { loose: boolean };
  /** Files read. */
  files: number;
  summary: { exact: number; close: number; unsupported: number; ignored: number; edits: number; blocked: number };
  records: ScanRecord[];
  /** Files and folders that could not be read or written; the CLI exits 2. */
  errors: { file: string; error: string }[];
}

/** Scan a file or a folder. Writes nothing unless `write` is true. */
export function scanPath(path: string, opts?: ScanOptions & { write?: boolean }): Report;
