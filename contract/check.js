// Checks a report or a convert() result against report.schema.json, and what a schema cannot say: the summary, and when
// `close` is written. No dependencies, so the folder works in every repository as it is.
//
//   checkReport(report) → [problem]     checkResult(result) → [problem]     an empty list: it is right
'use strict';

const { isDeepStrictEqual } = require('node:util');
const schema = require('./report.schema.json');

const typeOf = v => (Array.isArray(v) ? 'array' : v === null ? 'null' : Number.isInteger(v) ? 'integer' : typeof v);
const isObject = v => typeOf(v) === 'object';
const count = (list, of) => list.filter(of).length;

// Only the keywords the schema uses; an unknown one throws, so it cannot be silently skipped.
const KEYWORDS = {
  $schema: () => [], $id: () => [], $defs: () => [], title: () => [], description: () => [],
  then: () => [], else: () => [], // read by `if`
  $ref: (ref, v, at) => validate(schema.$defs[ref.replace('#/$defs/', '')], v, at),
  type: (type, v, at) => (typeOf(v) === type ? [] : [`${at}: ${typeOf(v)}, expected ${type}`]),
  const: (value, v, at) => (isDeepStrictEqual(v, value) ? [] : [`${at}: expected ${value}`]),
  enum: (list, v, at) => (list.includes(v) ? [] : [`${at}: ${JSON.stringify(v)} is not one of ${list.join(', ')}`]),
  pattern: (re, v, at) => (typeof v !== 'string' || new RegExp(re, 'u').test(v) ? [] : [`${at}: does not match ${re}`]),
  minLength: (n, v, at) => (typeof v !== 'string' || v.length >= n ? [] : [`${at}: too short`]),
  minimum: (n, v, at) => (typeof v !== 'number' || v >= n ? [] : [`${at}: less than ${n}`]),
  minItems: (n, v, at) => (!Array.isArray(v) || v.length >= n ? [] : [`${at}: fewer than ${n} items`]),
  maxItems: (n, v, at) => (!Array.isArray(v) || v.length <= n ? [] : [`${at}: more than ${n} items`]),
  items: (s, v, at) => (Array.isArray(v) ? v.flatMap((x, i) => validate(s, x, `${at}[${i}]`)) : []),
  required: (keys, v, at) => (isObject(v) ? keys.filter(k => !Object.hasOwn(v, k)).map(k => `${at}: no ${k}`) : []),
  properties: (props, v, at) => (isObject(v) ? Object.keys(props).filter(k => Object.hasOwn(v, k)).flatMap(k => validate(props[k], v[k], `${at}.${k}`)) : []),
  additionalProperties: (s, v, at, all) => (isObject(v)
    ? Object.keys(v).filter(k => !Object.hasOwn(all.properties || {}, k)).flatMap(k => validate(s, v[k], `${at}.${k}`)) : []),
  oneOf: (list, v, at) => {
    const n = count(list, s => !validate(s, v, at).length);
    return n === 1 ? [] : [`${at}: fits ${n} of ${list.length} forms, expected one${v?.status ? ` (status ${v.status})` : ''}`];
  },
  if: (s, v, at, all) => validate((validate(s, v, at).length ? all.else : all.then) ?? true, v, at),
};

function validate(s, v, at) {
  if (s === true) return [];
  if (s === false) return [`${at}: must not be here`];
  return Object.entries(s).flatMap(([keyword, value]) => {
    if (!KEYWORDS[keyword]) throw new Error(`contract/check.js does not know the keyword ${keyword}`);
    return KEYWORDS[keyword](value, v, at, s);
  });
}

function checkReport(report) {
  const problems = validate(schema, report, 'report');
  if (problems.length) return problems;
  const { records, summary, options } = report;
  const expected = {
    ...Object.fromEntries(['exact', 'close', 'unsupported', 'ignored'].map(s => [s, count(records, r => r.status === s)])),
    edits: count(records, r => r.edit), blocked: count(records, r => r.blocked),
  };
  for (const [k, n] of Object.entries(expected)) if (summary[k] !== n) problems.push(`report.summary.${k}: ${summary[k]}, the records have ${n}`);
  records.forEach((r, i) => {
    if (r.status === 'close' && r.edit && !options.loose) problems.push(`report.records[${i}]: close is written without --loose`);
    if (r.blocked?.code === 'needs-loose' && (options.loose || r.status !== 'close')) problems.push(`report.records[${i}]: needs-loose is for close without --loose`);
  });
  return problems;
}

const checkResult = result => validate(schema.$defs.convertResult, result, 'result');

module.exports = { checkReport, checkResult };
