// The scanner's core, with no file system and no console: finds XPath locators in a piece of source text and rewrites
// them, the strategy of the call and the string together.
//
//   scanText(content, ext, opts) → { records, output }   output: the new text (the same text when nothing changes)
//   opts.loose     also change `close`; without it only `exact` is changed
//   opts.file      the name in the records
//   opts.usedNames names of JS/TS constants that other files use as an XPath or join with more text (usedNames below)
//
// A record is described in contract/README.md. `exact` is about the call: //X[1] is exact in findElement and close in
// findElements or in a call the scanner does not know (lib/call.js).
//
// A converted locator is written back only where the strategy goes with it:
//   - the string is passed to an XPath strategy call the client can switch to class chain: the call and the string are
//     rewritten together;
//   - a JS/TS string with no strategy call: WebdriverIO and CodeceptJS read the strategy from the string, so it is
//     written with the prefix, `-ios class chain:**/…`;
// otherwise the file is left alone and the record has `blocked` and the class chain.
const { convert } = require('./converter');
const { findCall } = require('./call');
const { STRATEGY, findXpathStrategy, rewriteStrategy } = require('./strategy');
const { LANGUAGE_BY_EXTENSION, literalKind, decodeLiteral, encodeLiteral } = require('./literal');
const { walk } = require('./lexer');

// A dotted class name as an XPath step: android.widget.Button. The last segment starts upper-case,
// which keeps host names and file names (//cdn.example.com/lib.js) out.
const CLASS_STEP = /(?:^|\/)(?:[A-Za-z_$][\w$]*\.)+[A-Z][\w$]*(?=$|[/[])/;

// Heuristic gate for the file scanner. A bare string can start with `//` for
// reasons that have nothing to do with iOS — protocol-relative URLs
// ("//cdn.example.com"), comments lifted into strings, etc. Since consumers may
// NOT prefix their locators with `ios:`, we no longer rely on that key; instead
// we confirm the string carries an actual iOS/XPath signal before touching it.
// This is only a pre-filter — deep correctness is still enforced later by
// convert().
function isLikelyIosLocator(str) {
  if (typeof str !== 'string') return false;
  // Strip outer grouping parens so `(//xpath)[n]` is treated the same as
  // `//xpath`. The group-close is the paren that balances the opening one,
  // skipping quoted values (e.g. [@name="a)b"]): lastIndexOf(')') would land
  // inside an outer `[last()]` and leave the brackets unbalanced.
  let core = str;
  if (str.startsWith('(//')) {
    const closeIdx = groupCloseIndex(str);
    if (closeIdx > 0) core = str.slice(1, closeIdx);
  }

  // An absolute path from the page source root (/XCUIElementTypeApplication/…)
  // converts too (Phase 7: dotnet/maui, Ruby page objects).
  if (str.startsWith('(/XCUIElementTypeApplication')) {
    const closeIdx = groupCloseIndex(str);
    if (closeIdx > 0) core = str.slice(1, closeIdx);
  }
  if (/^\/XCUIElementTypeApplication\b/.test(core)) core = '/' + core;

  if (!core.startsWith('//')) return false;

  // Must carry at least one iOS / XPath signal, not just two leading slashes.
  const hasIosSignal =
    /XCUIElementType[A-Za-z]+/.test(core) || // native element type
    CLASS_STEP.test(core) || // //android.widget.Button: listed as ignored
    /@(?:name|label|value|type|text|enabled|visible|accessible|selected|focused|hittable)\b/.test(core) || // known attrs
    /\b(?:contains|starts-with|ends-with)\s*\(/i.test(core) || // string functions
    /\[[^\]]*\]/.test(core); // any predicate at all (e.g. //Type[1])
  if (!hasIosSignal) return false;

  // Bracket balance check on the core only (outer [n] index excluded). Either count
  // may balance: without the brackets inside quoted values ([@name="a[b"]), or all of
  // them, for text whose quotes do not pair ('Goto's New'). What passes here and is
  // malformed is reported by the converter, not dropped without a record.
  const open = (core.match(/\[/g) || []).length;
  const close = (core.match(/\]/g) || []).length;
  return open === close || walk(core, () => false) === 0;
}

// Index of the `)` that closes the `(` at index 0, or -1. Quoted values are
// skipped whole, so parens inside them do not count.
function groupCloseIndex(str) {
  let depth = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '"' || ch === "'") {
      const end = str.indexOf(ch, i + 1);
      if (end < 0) return -1;
      i = end;
    } else if (ch === '(') depth++;
    else if (ch === ')' && --depth === 0) return i;
  }
  return -1;
}

// A lookup from a locator value's offset in `content` to its platform key (`android` / `ios`),
// or null. It is built once per file on the first call, so a lookup does not rescan the text
// above the locator. Comments are not keys: `// android: see other file` above a locator does
// not count, and an apostrophe in a comment does not pair with a quote below it.
// YAML: the key on the locator's line, else the nearest parent key by indentation, so an
// `android:` block higher up the file does not cover a later sibling. Other files: the last
// key on the same line before the string — this handles ternaries like
// `android: cond ? a : 'xpath'` and single-line objects like `{ android: 'val', ios: '//x' }`
// — scanning back to the nearest property boundary (comma / semicolon / closing brace or
// bracket) so `android:\n  \`locator\`` is found with the key on the preceding line.
function platformKeys(content, ext) {
  let lookup = null;
  return (offset) => {
    if (!lookup) {
      const code = maskComments(content, HASH_COMMENTS.has(ext));
      lookup = ext === '.yml' || ext === '.yaml' ? yamlPlatformKeys(code) : codePlatformKeys(code);
    }
    return lookup(offset);
  };
}

const HASH_COMMENTS = new Set(['.py', '.rb', '.yml', '.yaml', '.properties', '.feature']);

function codePlatformKeys(code) {
  return (offset) => {
    const lineStart = code.lastIndexOf('\n', offset - 1) + 1;
    let contextStart = lineStart > 0 ? lineStart - 1 : 0;
    while (contextStart > 0 && !/[,;}\]]/.test(code[contextStart])) contextStart--;
    if (contextStart > 0) contextStart++; // skip past the boundary char itself
    return lastKey(code.slice(contextStart, offset));
  };
}

// A key line, `key:` or `- key:`, the key optionally quoted.
const YAML_KEY = /^([ \t]*)(-[ \t]+)?(['"]?)([\w.-]+)\3[ \t]*:(?:\s|$)/;

// One pass over the lines with a stack of the open keys. A key opened at column c has rank 2c
// and a `- ` item at column c has rank 2c + 1, so a line's parents are the keys of a lower rank:
// a `- ` line at its key's indentation (a compact sequence, `android:\n- '//x'`) is the key's
// child, the next `- ` at that indentation is the item's sibling.
function yamlPlatformKeys(code) {
  const lineStarts = [];
  const parentKeys = []; // per line: the platform key of its nearest platform parent, or null
  const open = []; // { rank, platform }: platform is the key itself or inherited
  for (let start = 0; start <= code.length; ) {
    let end = code.indexOf('\n', start);
    if (end < 0) end = code.length;
    const line = code.slice(start, end);
    const indent = line.match(/^[ \t]*/)[0].length;
    const rank = 2 * indent + (/^-(?:[ \t]|$)/.test(line.slice(indent)) ? 1 : 0);
    let depth = open.length;
    while (depth > 0 && open[depth - 1].rank >= rank) depth--;
    const parent = depth > 0 ? open[depth - 1].platform : null;
    lineStarts.push(start);
    parentKeys.push(parent);
    const m = line.match(YAML_KEY);
    if (m) {
      open.length = depth;
      if (m[2]) open.push({ rank, platform: parent });
      const key = m[4];
      const platform = key === 'android' || key === 'ios' ? key : parent;
      open.push({ rank: 2 * (m[1].length + (m[2] || '').length), platform });
    }
    start = end + 1;
  }
  return (offset) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lastKey(code.slice(lineStarts[lo], offset)) || parentKeys[lo];
  };
}

// `content` with its comments blanked to spaces, line breaks kept so offsets still match:
// `#…` when `hash`, else `//…` and `/* … */`. Quoted strings are skipped whole, so `//` in
// 'http://x' is not a comment. A ' or " with no closing quote on its line is plain text
// (`title: Don't tap` in YAML).
function maskComments(content, hash) {
  let masked = '';
  let copied = 0;
  for (let i = 0; i < content.length; i++) {
    const c = content[i];
    if (c === '"' || c === "'" || c === '`') {
      const close = closingQuote(content, i);
      if (close > 0) i = close;
      continue;
    }
    const next = content[i + 1];
    if (hash ? c !== '#' : c !== '/' || (next !== '/' && next !== '*')) continue;
    let end = !hash && next === '*' ? content.indexOf('*/', i + 2) + 2 : content.indexOf('\n', i);
    if (end < 2) end = content.length; // no '*/' (-1 + 2) or no line break (-1)
    masked += content.slice(copied, i) + content.slice(i, end).replace(/[^\n]/g, ' ');
    copied = end;
    i = end - 1;
  }
  return masked + content.slice(copied);
}

// Index of the quote that closes the one at `open`, or -1. A backslash escapes the next
// character; only a backtick string spans lines.
function closingQuote(text, open) {
  const quote = text[open];
  for (let i = open + 1; i < text.length; i++) {
    const c = text[i];
    if (c === '\\') i++;
    else if (c === quote) return i;
    else if (c === '\n' && quote !== '`') return -1;
  }
  return -1;
}

// The last `android:` / `ios:` key in `text` (comments already blanked). String values are
// blanked first: `"android:id/message"` (an @AndroidFindBy id on the line above) is not a key.
// A quoted key (`'android':`) is followed by a colon and is kept.
function lastKey(text) {
  const bare = text.replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1(?!\s*:)/g, '""');
  const platformKeyRe = /(?<![a-zA-Z_$0-9])['"]?(android|ios)['"]?\s*:/g;
  let key = null;
  let pm;
  while ((pm = platformKeyRe.exec(bare)) !== null) key = pm[1];
  return key;
}

// A string prefix that changes how the literal reads: Python r"" / f"", C# @"" / $"".
function literalPrefix(content, start, lang) {
  const before = content.slice(Math.max(0, start - 3), start);
  const m = lang === 'python' ? /(?<![\w])([rRfFbBuU]{1,2})$/.exec(before)
    : lang === 'csharp' ? /(\$@|@\$|\$|@)$/.exec(before) : null;
  return m ? m[1] : '';
}

// `"…" + expr + "…"` after a literal: the pieces join into one locator, the expressions become runtime values. An
// expression is a name with member access, calls and indexes, no strings inside.
const EXPR = String.raw`[A-Za-z_$][\w$]*(?:\s*(?:\.\s*[A-Za-z_$][\w$]*|\([^()'"\`\n]*\)|\[[^\[\]'"\`\n]*\]))*`;
function concatenation(content, pos, quote) {
  const parts = [];
  const re = new RegExp(String.raw`^(\s*\+\s*${EXPR}\s*\+\s*)${quote}((?:\\.|(?!${quote})[^\\])*)${quote}`, 's');
  for (;;) {
    const m = re.exec(content.slice(pos, pos + 2000));
    if (!m) break;
    parts.push({ between: m[1], raw: m[2] });
    pos += m[0].length;
  }
  return parts.length ? { parts, end: pos } : null;
}

// The literal (or chain) is itself a piece of a longer value: an operand of `+`, an argument of concat(), or one of two
// adjacent literals (Python, Ruby).
const ADJACENT = {
  python: [/["']\s*(?:\\\r?\n\s*)?[rRfFbBuU]{0,2}$/, /^\s*(?:\\\r?\n\s*)?[rRfFbBuU]{0,2}["']/],
  ruby: [/["'][ \t]*(?:\\\r?\n\s*)?$/, /^[ \t]*(?:\\\r?\n\s*)?["']/],
};
function concatenated(content, start, end, lang) {
  const before = content.slice(Math.max(0, start - 60), start), after = content.slice(end, end + 60);
  if (/(?:(?<!\+)\+|\.\s*concat\s*\()\s*$/.test(before) || /^\s*(?:\+(?![+=])|\.\s*concat\s*\()/.test(after)) return true;
  const adjacent = ADJACENT[lang];
  return !!adjacent && !triple(content, start, end) && (adjacent[0].test(before) || adjacent[1].test(after));
}

const triple = (content, start, end) => {
  const two = content[start].repeat(2);
  return content.slice(start - 2, start) === two && content.slice(end, end + 2) === two;
};

// What follows the string in the same argument, up to the `,` or the bracket that ends it: '' when the string is the whole
// argument, else the text with strings and brackets emptied: ` if new else ""`. A format call around the string
// (`format`) is left first: String.format("…", a) + "…". `code`: comments are blank.
function restOfArgument(code, end, lang, format) {
  let rest = '', depth = 0, i = end;
  const limit = end + 3000;
  for (; i < code.length && i < limit; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === '`') {
      const close = closingQuote(code, i);
      if (close > 0) i = close;
      if (!depth && !format) rest += '""';
    } else if ('([{'.includes(c)) {
      if (!depth++ && !format) rest += c;
    } else if (')]}'.includes(c)) {
      if (depth) { if (!--depth && !format) rest += c; }
      else if (format) format = false; // out of the format call
      else break;
    } else if (depth || format) continue;
    else if (c === ',' || c === ';') break;
    // Python and Ruby end a statement with the line, unless the next line goes on with the expression
    else if (c === '\n' && (lang === 'python' || lang === 'ruby') && !/^\s*(?:(?:if|else|or|and)\b|[|&?.+%])/.test(code.slice(i, i + 200))) break;
    else rest += c;
  }
  // Ruby: find_element :xpath, '…' if visible: the condition is about the statement
  return (lang === 'ruby' ? rest.replace(/\s(?:if|unless|while|until|do)\b[\s\S]*$/, '') : rest).trim();
}

// The string is still the whole locator: "…" % name, "…".format(name), "…".replace("{n}", name), Kotlin "…"!!
const SAME_LOCATOR = /^(?:%\s*[\w.]*(?:(?:\(\)|\[\]|\{\})[\w.]*)*|(?:\s*\.\s*\w+\s*\(\))+|!!|as\s+\w+)?$/;

// A JS/TS string that is a part of an XPath call's argument: By.xpath(ios ? '//a' : '//b'), findElement('xpath', x || '//a'),
// { xpath: pick('//a') } → the call, else null. Goes back from the string to each place where a value starts. A function
// body, an assignment and an earlier argument are borders: test('xpath', () => $('//a')) is not an XPath call.
function enclosingXpathCall(content, code, start, ext) {
  const stop = Math.max(0, start - 1000);
  let argument = true; // still in the argument that holds the string, on this level
  for (let i = start - 1; i >= stop; i--) {
    const c = code[i];
    if (c === '"' || c === "'" || c === '`') {
      do i = code.lastIndexOf(c, i - 1); while (i > 0 && code[i - 1] === '\\');
      if (i < stop) return null;
    } else if (')]}'.includes(c)) {
      for (let depth = 1; depth && --i >= stop;) {
        if (')]}'.includes(code[i])) depth++;
        else if ('([{'.includes(code[i])) depth--;
      }
    } else if (c === ';') return null;
    else if (c === '=' && !/[=!<>]/.test(code[i - 1]) && code[i + 1] !== '=') return null; // `=` and `=>`
    else if (argument && (c === ':' || c === ',' || c === '(')) {
      const strategy = findXpathStrategy(content, i + 1, ext);
      if (strategy) return strategy;
      if (c === ',') argument = false;
    }
    if ('([{'.includes(c)) {
      if (c === '{' && /(?:=>|\))\s*$/.test(code.slice(Math.max(0, i - 50), i))) return null;
      argument = true;
    }
  }
  return null;
}

// The name a JS/TS string is known by: `const X =`, a class field, an object key, and what a function or a getter
// returns. A ternary counts too: `X = ios ? '//a' : '//b'`.
const NAMED = [
  /(?<![\w$/'"`\\.])([A-Za-z_$][\w$]*)['"]?\s*(?::\s*[\w$.<>[\]| ]+?\s*=|[:=])\s*(?:async\s+)?(?:(?:\([^()]*\)|[\w$]+)\s*(?::\s*[\w$<>]+\s*)?=>\s*\(?\s*)?(?:[^;{}()'"`,\n]*(?:\(\))?\s*\?\s*(?:(?:'[^'\n]*'|"[^"\n]*"|`[^`]*`)\s*:\s*)?)?$/,
  /(?<![\w$])([A-Za-z_$][\w$]*)\s*\([^()]*\)\s*(?::\s*[\w$<>]+\s*)?\{\s*return\s*\(?\s*$/,
];
const nameOf = (content, start) => {
  const before = content.slice(Math.max(0, start - 300), start);
  for (const re of NAMED) { const m = re.exec(before); if (m) return m[1]; }
  return null;
};

// Names that a JS/TS source hands to an XPath strategy, or joins with the rest of a path. A string of such a name cannot
// take the prefix: By.xpath('-ios class chain:…') finds nothing, and neither does '-ios class chain:…' + '//Button'.
const PATH = String.raw`(?:[\w$]+(?:\([^()]*\))?\s*\??\.\s*)*([A-Za-z_$][\w$]*)`;
const XPATH_USE = new RegExp(String.raw`(?:\bBy\.xpath\s*\(|(?<![\w$])['"]?xpath['"]?\s*:|(['"])xpath\1\s*,(?:\s*value\s*:)?)\s*${PATH}`, 'g');
const BASE_USE = new RegExp(String.raw`(?<![\w$.])${PATH}(?:\([^()]*\))?\s*(?:\+\s*['"\`]\s*[/[]|\}\s*[/[])`, 'g');
function usedNames(content) {
  const xpath = new Set([...content.matchAll(XPATH_USE)].map(m => m[2]));
  if (/[{,]\s*xpath\s*[,}]/.test(content)) xpath.add('xpath'); // { xpath }
  return { xpath, base: new Set([...content.matchAll(BASE_USE)].map(m => m[1])) };
}

// Is the name joined with other text in this file: `X + …`, `… + X`, `${…X…}`
function joined(content, name) {
  const id = `(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`;
  return new RegExp(String.raw`${id}(?:\([^()]*\))?\s*\+(?![+=])|(?<!\+)\+\s*(?:[\w$]+\s*\.\s*)*${id}|\$\{[^}]*${id}[^}]*\}`).test(content);
}

// %s and {} take the next argument each, so they must stay in the order of the source.
const NEXT_ARGUMENT = /^(?:%[^$]*|\{(?::[^}]*)?\})$/;
const sameArguments = (a, b, placeholders) => {
  const order = text => [...text].filter(ch => NEXT_ARGUMENT.test(placeholders.get(ch) ?? '')).join('');
  return order(a) === order(b);
};

function scanText(content, ext, opts = {}) {
  const lang = LANGUAGE_BY_EXTENSION[ext];
  const code = !!lang && lang !== 'json';
  const file = opts.file ?? `input${ext}`;
  const records = [], edits = [];
  const platformAt = platformKeys(content, ext);
  let own = null; // usedNames of this file, on first use
  let masked = null; // the text without comments, on first use
  const withoutComments = () => (masked ??= maskComments(content, HASH_COMMENTS.has(ext)));

  // Any quoted string whose content starts like a locator: `//` (XPath), `(//` (grouped XPath) or
  // `/XCUIElementTypeApplication` (absolute XPath), and `-ios class chain:`, which counts only inside an XPath call.
  // isLikelyIosLocator() is what keeps us from rewriting URLs and comments.
  //
  // `[^\\]` in the tail is load-bearing: with a bare `.`, both `\\.` and
  // `(?!\1).` match a backslash, so a run of backslashes in an unterminated
  // string backtracks exponentially and the scan hangs (~23s at 42 chars). The
  // `s` flag means it would scan to EOF looking for a close quote. Windows
  // paths in a .json/.properties file are enough to trigger it.
  const strictRegex = /(['"`])((?:\(\/\/|\/\/|\(?\/XCUIElementTypeApplication\b|-ios class chain:)(?:\\.|(?!\1)[^\\])*)\1/gs;

  let line = 1, counted = 0, m;
  while ((m = strictRegex.exec(content)) !== null) {
    const quote = m[1], start = m.index;
    let end = start + m[0].length;
    const strategy = findXpathStrategy(content, start, ext);
    const isChain = m[2].startsWith('-');
    if (isChain && !strategy) continue;
    const chain = isChain ? null : concatenation(content, end, quote);
    const pieces = [m[2], ...(chain ? chain.parts.map(p => p.raw) : [])];
    // The pre-filter sees the joined text with a stand-in for each runtime value.
    if (!isChain && !isLikelyIosLocator(pieces.join('x'))) continue;
    if (chain) {
      end = chain.end;
      strictRegex.lastIndex = end;
    }

    for (; counted < start; counted++) if (content[counted] === '\n') line++;
    const add = outcome => records.push({ file, line, xpath: content.slice(start + 1, end - 1), ...outcome });
    const none = (status, code_, message) => add({ status, reason: { code: code_, message } });

    if (isChain) {
      // possibly written by a version before 2.0
      none('ignored', 'already-converted', `a class chain in an XPath call, it finds nothing: ${strategy.marker}`);
      continue;
    }
    // Android locators: the value is under an `android:` key, in an Android annotation, or names android.* classes.
    const structure = pieces.join('x').replace(/\\(["'])/g, '$1').replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, '""');
    if (platformAt(start) === 'android' || structure.includes('android.') || /^@(?:[\w.]+\.)?Android/.test(strategy?.marker || '')) {
      none('ignored', 'other-platform', 'an Android locator');
      continue;
    }
    if (concatenated(content, start, end, lang)) {
      none('unsupported', 'unreadable-string', 'built by concatenation with a value outside the string literals');
      continue;
    }
    const rest = strategy ? restOfArgument(withoutComments(), end, lang, strategy.format) : '';
    if (rest.includes('+')) {
      none('unsupported', 'unreadable-string', 'joined with more text after the string is formatted');
      continue;
    }
    if (code && lang !== 'python' && triple(content, start, end)) {
      none('unsupported', 'unreadable-string', 'a text block is not read');
      continue;
    }

    const kind = literalKind(ext, quote, literalPrefix(content, start, lang), content.slice(end, end + 40));
    // a line break in a one-line string: commented-out code, wrapped
    const wrapped = kind.escapes === 'c' && quote !== '`' && !triple(content, start, end) && /[\r\n]/.test(pieces.join(''));
    const decoded = wrapped ? null : decode(pieces, chain, kind, quote);
    if (!decoded) {
      none('unsupported', 'unreadable-string', 'the string literal has a line break or an escape this tool does not read');
      continue;
    }
    const { value, placeholders } = decoded;
    // The converter knows a runtime value as `${…}`
    const text = [...value].map(ch => (placeholders.has(ch) ? `\${${ch}}` : ch)).join('');
    let result = convert(text);
    // the optimizer puts a cheap condition first, and its argument with it
    if (result.locator && !sameArguments(value, result.locator, placeholders)) result = convert(text, { optimize: false });
    const asWritten = text => [...text.replace(/\$\{(.)\}/gu, (all, ch) => (placeholders.has(ch) ? ch : all))].map(ch => placeholders.get(ch) ?? ch).join('');
    if (result.reason) {
      none(result.status, result.reason.code, asWritten(result.reason.message));
      continue;
    }
    const locator = result.locator.replace(/\$\{(.)\}/gu, (all, ch) => (placeholders.has(ch) ? ch : all));

    const call = findCall(content, strategy ? strategy.start : start);
    const warnings = call.one && result.findElement ? [] : result.warnings;
    const out = {
      status: warnings.length ? 'close' : 'exact',
      strategy: STRATEGY,
      locator: asWritten(result.locator),
      warnings,
      ...(call.name ? { call: call.name } : {}),
    };
    const blocked = (code_, message) => add({ ...out, blocked: { code: code_, message } });

    let written = locator, callText = null;
    if (strategy) {
      if (lang === 'php') { blocked('client-not-supported', 'the PHP client has no class chain'); continue; }
      const to = rewriteStrategy(strategy, ext, content, call.name !== null);
      if (to.why) { blocked('call-not-supported', to.why); continue; }
      if (!SAME_LOCATOR.test(rest)) { blocked('call-not-supported', `the string is only a part of the argument of ${strategy.marker}`); continue; }
      callText = to.text;
    } else if (lang === 'js') {
      const around = enclosingXpathCall(content, withoutComments(), start, ext);
      if (around) { blocked('call-not-supported', `the string is only a part of the argument of ${around.marker}`); continue; }
      const name = nameOf(content, start);
      if (name) {
        own ??= usedNames(content);
        if (own.xpath.has(name) || opts.usedNames?.xpath.has(name)) { blocked('no-call', `${name} is passed to an XPath call: change the strategy there`); continue; }
        if (joined(content, name) || opts.usedNames?.base.has(name)) { blocked('no-call', `${name} is joined with other text: a base path, not a whole selector`); continue; }
      }
      written = `${STRATEGY}:${locator}`;
    } else {
      blocked('no-call', code ? 'no XPath call around the string: change the strategy where the string is used' : 'a data file: change the strategy where the string is used');
      continue;
    }

    if (!sameArguments(value, locator, placeholders)) { blocked('string-not-writable', 'the class chain needs the format arguments in another order or more than once'); continue; }
    const encoded = encodeLiteral(written, kind, quote, placeholders);
    if (encoded === null) { blocked('string-not-writable', 'the class chain cannot be written in this kind of string'); continue; }
    // last, so that `needs-loose` is given only when nothing else blocks the record
    if (warnings.length && !opts.loose) { blocked('needs-loose', 'close: the class chain can differ from the XPath; add --loose to write it'); continue; }

    edits.push({ start: start + 1, end: end - 1, text: encoded });
    if (callText) edits.push({ start: strategy.start, end: strategy.end, text: callText });
    const callName = t => t.replace(/\s+/g, ' ').replace(/ ?\($/, '');
    add({ ...out, edit: { string: quote + encoded + quote, ...(callText ? { call: { from: callName(strategy.marker), to: callName(callText) } } : {}) } });
  }

  let output = content;
  for (const e of edits.sort((a, b) => b.start - a.start)) output = output.slice(0, e.start) + e.text + output.slice(e.end);
  return { records, output };
}

// The literal and the pieces of a concatenation → { value, placeholders }: the runtime value, with a placeholder
// character for each part known only then. null: an escape that is not read.
function decode(pieces, chain, kind, quote) {
  const first = decodeLiteral(pieces[0], kind, quote, pieces.join(''));
  if (!first) return null;
  const { placeholders, free } = first;
  let { value } = first;
  for (const part of chain ? chain.parts : []) {
    const piece = decodeLiteral(part.raw, kind, quote);
    if (!piece) return null;
    const hole = free();
    placeholders.set(hole, `${quote}${part.between}${quote}`);
    // Renamed in one pass: a fresh name may equal another of the piece's own.
    const rename = new Map();
    for (const [ch, text] of piece.placeholders) {
      const fresh = free();
      placeholders.set(fresh, text);
      rename.set(ch, fresh);
    }
    value += hole + [...piece.value].map(ch => rename.get(ch) ?? ch).join('');
  }
  return { value, placeholders };
}

module.exports = { isLikelyIosLocator, scanText, usedNames };
