// The search a locator is passed to. Some conversions differ from the XPath only in findElements (`findElement: true` in
// lib/converter.js), so the scanner reports them as exact in a call that uses the first element.
//
//   findCall(content, start) → { name, one }   start: the strategy marker, or the string when there is none
//     name  the call as written: findElement, find_elements, $, visibilityOfElementLocated; null when not known
//     one   only the first element is used, and the search starts from the driver
'use strict';

// findElement of the clients, $ of WebdriverIO, and the expected conditions of Selenium whose body calls findElement once
const ONE = new Set([
  'findElement', 'find_element', 'FindElement', '$',
  'presenceOfElementLocated', 'visibilityOfElementLocated', 'invisibilityOfElementLocated', 'elementToBeClickable',
  'elementToBeSelected', 'textToBePresentInElementLocated',
  'presence_of_element_located', 'visibility_of_element_located', 'invisibility_of_element_located',
  'element_to_be_clickable', 'element_located_to_be_selected', 'text_to_be_present_in_element',
]);
const MANY = new Set([
  'findElements', 'find_elements', 'FindElements', '$$',
  'presenceOfAllElementsLocatedBy', 'visibilityOfAllElementsLocatedBy', 'numberOfElementsToBe',
  'numberOfElementsToBeMoreThan', 'numberOfElementsToBeLessThan',
  'presence_of_all_elements_located', 'visibility_of_any_elements_located', 'visibility_of_all_elements_located',
]);
const SEARCH = /^(?:find_?elements?|\${1,2})$/i;

// The locator is the first argument: findElement(By.xpath(…, find_element(by=…, find_element :xpath, EC.…((By.XPATH, …
const CALL = /(?<![\w$])([\w$]+)(?:\s*\(\s*(?:by\s*=\s*)?\(?|[ \t]+)\s*$/;
// The search starts from the driver: driver.x, getDriver().x, this.driver.x, or a method of the page itself. Anything
// else can be an element, whose own subtree is searched.
const DRIVER = /(?:^|[^\w$.)\]?!])(?:(?:this|self|super|cls)\s*\.\s*)?$|(?:driver|browser|appium)\d*(?:\(\))?\s*[?!]{0,2}\.\s*$/i;

const STRING = String.raw`"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'`;
// The annotations from the marker on, then the declaration they stand on
const ANNOTATIONS = new RegExp(String.raw`^(?:@[\w.:]+(?:\s*\((?:[^()"']|${STRING}|\([^()]*\))*\))?\s*)+`);

function findCall(content, start) {
  if (content[start] === '@') return annotatedField(content, start);
  const m = CALL.exec(content.slice(Math.max(0, start - 200), start));
  const name = m && (ONE.has(m[1]) || MANY.has(m[1])) ? m[1] : null;
  if (!name) return { name: null, one: false };
  const before = content.slice(Math.max(0, start - 200), start).slice(0, m.index);
  return { name, one: ONE.has(name) && (!SEARCH.test(name) || DRIVER.test(before)) };
}

// @iOSXCUITFindBy on a field: one element or a list. Two of them on one field are searched one inside the other, and a
// Widget searches from its own element, so there the first element is not known to be the right one.
function annotatedField(content, start) {
  const unknown = { name: null, one: false };
  const m = ANNOTATIONS.exec(content.slice(start, start + 3000));
  if (!m || !/^@(?:[\w.]+\.)?iOSXCUITFindBy\b/.test(m[0])) return unknown;
  const field = /^[^;={(\n]*/.exec(content.slice(start + m[0].length))[0];
  if (/List\s*</.test(field)) return { name: 'findElements', one: false };
  if (!/Element\b/.test(field)) return unknown;
  const chained = (m[0].match(/@(?:[\w.]+\.)?iOSXCUITFindBy\s*\(/g) || []).length > 1
    || /@(?:[\w.]+\.)?iOSXCUITFindBy\s*\([^;{}]*$/.test(content.slice(Math.max(0, start - 1000), start));
  return { name: 'findElement', one: !chained && !/(?:\bextends\s+|:\s*)Widget\b/.test(content) };
}

module.exports = { findCall };
