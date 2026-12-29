// What stands around a string in the source: is it the whole locator, and where does its value go.
//
//   maskComments(content, hash)          the text with its comments blank, at the same offsets
//   restOfArgument(code, end, lang, …)   what follows the string in the same argument
//   enclosingXpathCall(…)                the XPath call a JS/TS string is a deeper part of
//   nameOf(code, start)                  the name a JS/TS string is known by
//   usedNames(content)                   the names a JS/TS file uses as an XPath, or joins with more text
//
// `code` is the masked text. Nothing here parses the language: the checks look at a bounded piece of text and, where they
// cannot tell, let the scanner leave the file alone.
'use strict';
const { findXpathStrategy } = require('./strategy');

// How far from the string to look, in characters. A name can be far: the function or the list around the string is long.
const REACH = 1000;
const NAME_REACH = 20000;

const isQuote = c => c === '"' || c === "'" || c === '`';

// Index of the quote that closes the one at `open`, or -1. Only a backtick string spans lines.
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

// `#…` when `hash`, else `//…` and `/* … */`. Strings are skipped whole, so `//` in 'http://x' is not a comment. A ' or "
// with no closing quote on its line is plain text, and so are the slashes of a regex: /^https?:\/\//, /[/*]/.
function maskComments(content, hash) {
  let masked = '', copied = 0;
  const lastBlockEnd = content.lastIndexOf('*/');
  for (let i = 0; i < content.length; i++) {
    const c = content[i];
    if (isQuote(c)) {
      const close = closingQuote(content, i);
      if (close > 0) i = close;
      continue;
    }
    const next = content[i + 1];
    if (hash ? c !== '#' : c !== '/' || (next !== '/' && next !== '*')) continue;
    if (!hash && content[i - 1] === '\\') continue;
    const block = !hash && next === '*';
    if (block && lastBlockEnd < i + 2) continue;
    let end = content.indexOf(block ? '*/' : '\n', block ? i + 2 : i);
    end = end < 0 ? content.length : block ? end + 2 : end;
    masked += content.slice(copied, i) + content.slice(i, end).replace(/[^\n]/g, ' ');
    copied = end;
    i = end - 1;
  }
  return masked + content.slice(copied);
}

// What follows the string in the same argument, up to the `,` or the bracket that ends it: '' when the string is the whole
// argument, else the text with strings and brackets emptied: `if new else ""`. `strategy.format`: the string is inside a
// format call, which is left first: String.format("…", a) + "…".
function restOfArgument(code, end, lang, strategy) {
  let { format } = strategy;
  // Python: LOC = AppiumBy.XPATH, "…" with no bracket around it ends with the line
  const lineEnds = lang === 'ruby' || (lang === 'python' && !inBrackets(code, strategy.start));
  let rest = '', depth = 0;
  for (let i = end; i < Math.min(code.length, end + 3 * REACH); i++) {
    const c = code[i];
    const outside = !depth && !format;
    if (isQuote(c)) {
      const close = closingQuote(code, i);
      if (close > 0) i = close;
      if (outside) rest += '""';
    } else if ('([{'.includes(c)) {
      if (outside) rest += c;
      depth++;
    } else if (')]}'.includes(c)) {
      if (depth) { if (!--depth && !format) rest += c; }
      else if (format) format = false;
      else break;
    } else if (!outside) continue;
    else if (c === ',' || c === ';') break;
    // a Ruby line that starts with an operator goes on with the expression
    else if (c === '\n' && lineEnds && !(lang === 'ruby' && /^\s*[|&.]/.test(code.slice(i, i + 200)))) break;
    else rest += c;
  }
  // Ruby: in `find_element :xpath, '…' if visible` the condition is about the statement
  return (lang === 'ruby' ? rest.replace(/\s(?:if|unless|while|until|do|then|rescue|and|or)\b[^]*$/, '') : rest).trim();
}

// The string is still the whole locator: "…" % name, "…".format(name), Ruby "…".freeze, Kotlin "…"!!, TypeScript "…" as T
const SAME_LOCATOR = /^(?:%\s*(?:\w{0,2}""|[\w.]*(?:(?:\(\)|\[\]|\{\})[\w.]*)*)|(?:\s*\.\s*(?!concat\b)\w+(?:\s*\(\))?)+|!!|as\s+\w+)?$/;
// … or a piece of a longer one: "…" % name + "/…", "…" "/…"
const MORE_TEXT = /^\w{0,2}""|\+/;

// Goes back from `start` over strings and closed brackets: the offsets of what stands around the string, `(` `[` `{` of the
// brackets it is in included.
function* outward(code, start, reach) {
  const stop = Math.max(0, start - reach);
  let depth = 0;
  for (let i = start - 1; i >= stop; i--) {
    const c = code[i];
    if (isQuote(c)) {
      let open = i - 1;
      while (open >= stop && !(code[open] === c && code[open - 1] !== '\\') && (c === '`' || code[open] !== '\n')) open--;
      if (code[open] === c && open >= stop) i = open; // else an apostrophe
    } else if (')]}'.includes(c)) depth++;
    else if (!depth) yield i;
    else if ('([{'.includes(c)) depth--;
  }
  return stop === 0;
}

function inBrackets(code, start) {
  for (const i of outward(code, start, REACH)) if ('([{'.includes(code[i])) return true;
  return false;
}

const isArrow = (code, i) => code[i] === '=' && code[i + 1] === '>';
const isAssignment = (code, i) => code[i] === '=' && !/[=!<>]/.test(code[i - 1]) && !/[=>]/.test(code[i + 1]);

// By.xpath(a ? '//…' : '//…'), findElement('xpath', x || '//…'), { xpath: pick('//…') } → the strategy call, else null.
// A function body, an assignment, $(…) and an earlier argument are borders: it('xpath', () => $('//…')) is not one.
function enclosingXpathCall(content, code, start, ext) {
  let argument = true; // still in the argument that holds the string, on this level
  for (const i of outward(code, start, REACH)) {
    const c = code[i];
    if (c === ';' || isArrow(code, i) || isAssignment(code, i)) return null;
    if (argument && (c === ':' || c === ',' || c === '(')) {
      const strategy = findXpathStrategy(content, i + 1, ext);
      if (strategy) return strategy;
      if (c === ',') argument = false;
    }
    if (!'([{'.includes(c)) continue;
    const before = code.slice(Math.max(0, i - 50), i);
    if (c === '(' ? /\$\s*$/.test(before) : c === '{' && /(?:=>|\))\s*$/.test(before)) return null;
    argument = true;
  }
  return null;
}

const ASSIGNED = /(?<![\w$])([A-Za-z_$][\w$]*)\s*[?!]?(?::[\w$.<>[\]| \t]+)?\s*(?:\?\?|\|\||&&|\+)?$/;
const KEY = /(?:(['"])([^'"\n]+)\1|(?<![\w$])([A-Za-z_$][\w$]*))\s*$/;
const FUNCTION = /(?<![\w$])([\w$]+)\s*\([^()]*\)\s*(?::[\w$.<>[\]| \t]+)?$/;
const CALLED = /[\w$)\]]\s*$/;
const KEYWORD = /(?<![\w$.])(?:return|of|in|await|if|for|while|switch|catch)\s*$/;

// `const X = '//…'`, a class field, an object key, what a function or a getter returns; also through a ternary, a list and
// an arrow function: `X = a ? '//…' : '//…'`. null: no name, or the string is passed to a call first, `X = $('//…')`.
// undefined: too far to tell.
function nameOf(code, start) {
  let returned = false; // out of a `return`: only the function around it matters
  let item = false; // after a comma: only the bracket around it matters
  const around = outward(code, start, NAME_REACH);
  for (let step = around.next(); ; step = around.next()) {
    if (step.done) return step.value ? null : undefined;
    const i = step.value;
    const c = code[i];
    if (!/[{;([,=:n]/.test(c)) continue;
    const before = code.slice(Math.max(0, i - 200), i);
    if (c === '{') {
      const m = FUNCTION.exec(before);
      if (returned && (m ? KEYWORD.test(m[1]) : !/=>\s*$/.test(before))) continue; // if (…) {, else {
      if (!returned) return null;
      if (m && m[1] !== 'function') return m[1];
      returned = false; // X = () => {, X = function () {
    } else if (returned) continue;
    else if (c === ';') return null;
    else if (c === '(' || c === '[') {
      if (CALLED.test(before) && !KEYWORD.test(before)) return null;
      item = false;
    } else if (c === ',') item = true;
    else if (item) continue;
    else if (isAssignment(code, i)) return ASSIGNED.exec(before)?.[1] ?? null;
    else if (c === ':') {
      const m = KEY.exec(before);
      if (m && /(?:^|[{,])$/.test(before.slice(0, m.index).trimEnd())) return m[2] ?? m[3]; // else the `:` of a ternary
    } else if (c === 'n' && /(?<![\w$.])return$/.test(before.slice(-10) + c) && !/[\w$]/.test(code[i + 1])) returned = true;
  }
}

const NAME = /(?<![\w$])[A-Za-z_$][\w$]*/g;
const QUOTED_KEY = /\[\s*(['"`])([^'"`\n]+)\1\s*\]/g; // L['save']
const keysIn = text => [...text.matchAll(QUOTED_KEY)].map(m => m[2]);
const namesIn = text => [...(text.match(NAME) || []), ...keysIn(text)];

// The names inside `${…}`
function templateNames(content) {
  const names = [];
  for (let open = 0; (open = content.indexOf('${', open)) >= 0;) {
    const close = content.indexOf('}', open);
    if (close < 0) break;
    names.push(...namesIn(content.slice(open + 2, close)));
    open = close;
  }
  return names;
}

const XPATH_USE = /\bBy\.xpath\s*\(|(?<![\w$])(['"]?)xpath\1\s*:|(['"])xpath\2\s*,/g;
const CALLS = String.raw`(?:\([^()]*\)|\[[^[\]]*\])*`; // X(1), L['save'], X[0]
const PATH = String.raw`((?:[\w$]+\s*\.\s*)*)([A-Za-z_$][\w$]*)(${CALLS})`; // L.save(1): `L.`, `save`, `(1)`
// X + '//…', `${X}/…`, '(' + X + ')[2]', X + row(1). Not a message: 'tap ' + X, X + ' is shown'
const BASE_USE = new RegExp(String.raw`(?<![\w$])([A-Za-z_$][\w$]*)(${CALLS})\s*(?:\+\s*(?:['"\`]\s*\)?\s*[/[]|${PATH})|\}\s*\)?\s*[/[])`, 'g');
const JOINED_BEFORE = new RegExp(String.raw`(?<![\w$])([A-Za-z_$][\w$]*)(${CALLS})\s*\+(?![+=])`, 'g');
const JOINED_AFTER = new RegExp(String.raw`(?<!\+)\+\s*${PATH}`, 'g');

// xpath  names in the argument of By.xpath(…), { xpath: … }, findElement('xpath', …)
// base   names that are joined with the rest of a path, or with another name
// A string of such a name cannot take the prefix `-ios class chain:`.
function usedNames(content) {
  const xpath = new Set(), base = new Set();
  for (const m of content.matchAll(XPATH_USE)) {
    let depth = 0;
    const from = m.index + m[0].length;
    for (let i = from; i < Math.min(content.length, from + REACH); i++) {
      const c = content[i];
      if (isQuote(c)) {
        const close = closingQuote(content, i);
        if (close < 0) continue;
        if (c === '`') for (const name of templateNames(content.slice(i, close))) xpath.add(name);
        if (content[i - 1] === '[') xpath.add(content.slice(i + 1, close)); // L['save']
        i = close;
      } else if ('(['.includes(c)) depth++;
      else if (')]'.includes(c)) { if (!depth--) break; }
      else if ('{};'.includes(c) || (c === ',' && !depth) || isArrow(content, i)) break;
      else if (/[A-Za-z_$]/.test(c)) {
        const [name] = /^[\w$]+/.exec(content.slice(i, i + 100));
        xpath.add(name);
        i += name.length - 1;
      }
    }
  }
  if (/[{,]\s*xpath\s*[,}]/.test(content)) xpath.add('xpath'); // { xpath }
  for (const [, name, calls = '', , other, otherCalls = ''] of content.matchAll(BASE_USE)) {
    for (const n of [name, ...keysIn(calls), ...(other ? [other, ...keysIn(otherCalls)] : [])]) base.add(n);
  }
  return { xpath, base };
}

// The names a file joins with any text: `X + …`, `… + X`, `${…X…}`. In its own file a string is judged by these.
function joinedNames(content) {
  return new Set([
    ...[...content.matchAll(JOINED_BEFORE)].flatMap(m => [m[1], ...keysIn(m[2])]),
    ...[...content.matchAll(JOINED_AFTER)].flatMap(m => [...namesIn(m[1]), m[2], ...keysIn(m[3])]),
    ...templateNames(content),
  ]);
}

module.exports = { maskComments, restOfArgument, SAME_LOCATOR, MORE_TEXT, enclosingXpathCall, nameOf, usedNames, joinedNames };
