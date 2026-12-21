// Zero-dependency test runner: `node xpath-to-class-chain.test.js`
// Exit code is non-zero on any failure. Cases use synthetic, app-neutral data
// and cover the documented iOS Class Chain / NSPredicate conversion rules.
// Add a row and re-run.
// The scanner, the command line and the report are tested in test/.
const { convert, validateAndFixClassChain, optimizeClassChain } = require('./xpath-to-class-chain');
const { tokenizeXpath } = require('./lib/converter');
const { isLikelyIosLocator } = require('./lib/scantext');
const { checkChain, collapseWildcardTypes } = require('./lib/validator');
const { walk, topLevelIndexes, OUTSIDE, DELIMITER, INSIDE } = require('./lib/lexer');

const CC = '-ios class chain:'; // prefix shorthand to keep rows readable
// The rows hold text as it is written in a source file, and (but for OPTIMIZE_CASES) the chain before the optimizer.
const run = (xpath, opts) => convert(xpath, { source: true, optimize: false, ...opts });
const chainOf = r => (r.locator === undefined ? null : CC + r.locator);

// =====================================================================
// CONVERT_CASES — XPath that SHOULD convert. `expect` is the full locator.
// =====================================================================
const CONVERT_CASES = [
  // --- element type + single attribute (name / label / value) ---
  ['//XCUIElementTypeButton[@name="Submit"]', `${CC}**/XCUIElementTypeButton[\`name == "Submit"\`]`],
  ['//XCUIElementTypeButton[@label="Cancel"]', `${CC}**/XCUIElementTypeButton[\`label == "Cancel"\`]`],
  ['//XCUIElementTypeTextView[@value="Sample text value."]', `${CC}**/XCUIElementTypeTextView[\`value == "Sample text value."\`]`],

  // --- wildcard element (*) ---
  ['//*[@label="Continue"]', `${CC}**/*[\`label == "Continue"\`]`],
  ['//*[@value="Total"]', `${CC}**/*[\`value == "Total"\`]`],

  // --- text() node function: maps to label OR value ---
  ['//XCUIElementTypeButton[text()="Submit"]', `${CC}**/XCUIElementTypeButton[\`label == "Submit" OR value == "Submit"\`]`],
  ['//XCUIElementTypeCell[contains(text(), "Save")]', `${CC}**/XCUIElementTypeCell[\`label CONTAINS "Save" OR value CONTAINS "Save"\`]`],
  ['//XCUIElementTypeStaticText[starts-with(text(), "Nav")]', `${CC}**/XCUIElementTypeStaticText[\`label BEGINSWITH "Nav" OR value BEGINSWITH "Nav"\`]`],
  ['(//*[text()="Submit"])[1]', `${CC}**/*[\`label == "Submit" OR value == "Submit"\`][1]`],

  // --- string functions: contains / starts-with / ends-with ---
  ['//*[contains(@name, "alpha")]', `${CC}**/*[\`name CONTAINS "alpha"\`]`],
  ['//XCUIElementTypeButton[contains(@label,"Save")]', `${CC}**/XCUIElementTypeButton[\`label CONTAINS "Save"\`]`],
  ['//XCUIElementTypeStaticText[starts-with(@label, "Welcome")]', `${CC}**/XCUIElementTypeStaticText[\`label BEGINSWITH "Welcome"\`]`],
  ['//XCUIElementTypeStaticText[ends-with(@label, "done")]', `${CC}**/XCUIElementTypeStaticText[\`label ENDSWITH "done"\`]`],
  // whitespace before '(' + single-quoted value
  ["//XCUIElementTypeStaticText[contains (@name, 'hello world.')]", `${CC}**/XCUIElementTypeStaticText[\`name CONTAINS 'hello world.'\`]`],

  // --- B5: concat() of string literals folds into one literal ---
  ['//*[@label=concat("a","b")]', `${CC}**/*[\`label == "ab"\`]`], // C09
  [`//XCUIElementTypeButton[@name=concat('a', "b", 'c')]`, `${CC}**/XCUIElementTypeButton[\`name == "abc"\`]`],
  [`//*[@label=concat('say "', 'hi"')]`, `${CC}**/*[\`label == 'say "hi"'\`]`],
  [`//*[@label=concat("it's", " a]b\`c")]`, `${CC}**/*[\`label == "it's a]b\`\`c"\`]`],
  ['//*[@label=concat("a", "")]', `${CC}**/*[\`label == "a"\`]`],
  ['//*[@label!=concat("a","b")]', `${CC}**/*[\`label != nil AND label != "ab"\`]`],
  ['//*[contains(@label, concat("a","b"))]', `${CC}**/*[\`label CONTAINS "ab"\`]`],
  ['//*[@label=concat("Hi ","${name}")]', `${CC}**/*[\`label == "Hi \${name}"\`]`],
  ['//*[@label="concat(\'a\',\'b\')"]', `${CC}**/*[\`label == "concat('a','b')"\`]`], // text, not a call
  ['//XCUIElementTypeCell[.//XCUIElementTypeButton[@name=concat("a","b")]]', `${CC}**/XCUIElementTypeCell[$type == "XCUIElementTypeButton" AND name == "ab"$]`],

  // --- B1 literals: quote, ] and backtick inside a value ---
  [`//*[@label='a"b']`, `${CC}**/*[\`label == 'a"b'\`]`],                      // G03
  [`//*[contains(@label,"a]b")]`, `${CC}**/*[\`label CONTAINS "a]b"\`]`],       // G14
  ['//*[@label="a`b"]', `${CC}**/*[\`label == "a\`\`b"\`]`],                   // G04: a backtick is doubled
  [`//XCUIElementTypeButton[@name="a]" and @label='b"c']`, `${CC}**/XCUIElementTypeButton[\`name == "a]" AND label == 'b"c'\`]`],

  // --- B2 not(): NOT (…) ---
  ['//XCUIElementTypeButton[not(@name="a")]', `${CC}**/XCUIElementTypeButton[\`NOT (name == "a")\`]`], // D07
  ['//*[contains(@label,"a") and not(contains(@label,"b"))]', `${CC}**/*[\`label CONTAINS "a" AND NOT (label CONTAINS "b")\`]`], // D08
  ['//*[contains(@label, "s") and not (contains(@label, "s"))]', `${CC}**/*[\`label CONTAINS "s" AND NOT (label CONTAINS "s")\`]`], // L458
  ['//*[not(@name)]', `${CC}**/*[\`NOT (name != nil)\`]`],
  ['//*[not(@name="a" or @label="b")]', `${CC}**/*[\`NOT (name == "a" OR label == "b")\`]`],
  ['//*[@label="not(x"]', `${CC}**/*[\`label == "not(x"\`]`],                  // text, not a function

  // --- B3 unions of single //Type[…] steps: one predicate joined with OR ---
  ['//XCUIElementTypeButton[@name="a"] | //XCUIElementTypeButton[@name="b"]', `${CC}**/XCUIElementTypeButton[\`name == "a" OR name == "b"\`]`], // X04
  ['//XCUIElementTypeButton[@name="a"] | //XCUIElementTypeStaticText[@name="b"]', `${CC}**/*[\`(type == "XCUIElementTypeButton" AND name == "a") OR (type == "XCUIElementTypeStaticText" AND name == "b")\`]`], // X05
  ['//*[@name="Alpha one"] | //*[@name="Beta.two"]', `${CC}**/*[\`name == "Alpha one" OR name == "Beta.two"\`]`], // L355
  ['//*[@name="Item ${n}, more" and @accessible="true"]|//*[@name="Short ${n}" and @accessible="true"]', `${CC}**/*[\`(name == "Item \${n}, more" AND accessible == true) OR (name == "Short \${n}" AND accessible == true)\`]`], // L455
  [`//*[@label="\${n} \${n == 1 ? 'item' : 'items'}"] | //*[@label="Total: \${n}"]`, `${CC}**/*[\`label == "\${n} \${n == 1 ? 'item' : 'items'}" OR label == "Total: \${n}"\`]`], // L461
  ['//*[@label="a | //b"] | //*[@name="c|d"]', `${CC}**/*[\`label == "a | //b" OR name == "c|d"\`]`], // '|' inside a value is text
  // a `*` operand names no type
  ['//*[@name="a"] | //XCUIElementTypeButton[@name="b"]', `${CC}**/*[\`name == "a" OR (type == "XCUIElementTypeButton" AND name == "b")\`]`],
  ['//XCUIElementTypeAny[@name="a"] | //XCUIElementTypeAny[@label="b"]', `${CC}**/*[\`name == "a" OR label == "b"\`]`],
  // an operand with OR keeps its group inside the AND
  ['//XCUIElementTypeStaticText[@name="a"] | //XCUIElementTypeButton[@name="a" or @label="x"]', `${CC}**/*[\`(type == "XCUIElementTypeStaticText" AND name == "a") OR (type == "XCUIElementTypeButton" AND (name == "a" OR label == "x"))\`]`],
  // three operands (and more) use the same form
  ['//XCUIElementTypeButton[@name="a"] | //XCUIElementTypeButton[@name="b"] | //XCUIElementTypeStaticText[@label="c"]', `${CC}**/*[\`(type == "XCUIElementTypeButton" AND name == "a") OR (type == "XCUIElementTypeButton" AND name == "b") OR (type == "XCUIElementTypeStaticText" AND label == "c")\`]`],
  // operands without conditions: the type tests alone; one of them matches the whole step
  ['//XCUIElementTypeButton | //XCUIElementTypeStaticText', `${CC}**/*[\`type == "XCUIElementTypeButton" OR type == "XCUIElementTypeStaticText"\`]`],
  ['//XCUIElementTypeButton | //XCUIElementTypeButton[@name="x"]', `${CC}**/XCUIElementTypeButton`],

  // --- B3 self::Type inside a `*` step's predicate: type == "Type" ---
  ['//*[self::XCUIElementTypeButton or self::XCUIElementTypeStaticText]', `${CC}**/*[\`type == "XCUIElementTypeButton" OR type == "XCUIElementTypeStaticText"\`]`], // X07
  ['//*[self::XCUIElementTypeStaticText or self::XCUIElementTypeTextView]', `${CC}**/*[\`type == "XCUIElementTypeStaticText" OR type == "XCUIElementTypeTextView"\`]`],
  ['//*[@name="c" or self::XCUIElementTypeCell]', `${CC}**/*[\`name == "c" OR type == "XCUIElementTypeCell"\`]`],
  ['//*[self::XCUIElementTypeButton and @name="x"]', `${CC}**/XCUIElementTypeButton[\`name == "x"\`]`], // validator collapses the single type
  ['//XCUIElementTypeButton[@name="self::x"]', `${CC}**/XCUIElementTypeButton[\`name == "self::x"\`]`], // text, not an axis

  // --- boolean logic AND / OR ---
  ['//XCUIElementTypeButton[@name="Screen.primaryButton" and @label="Submit"]', `${CC}**/XCUIElementTypeButton[\`name == "Screen.primaryButton" AND label == "Submit"\`]`],
  ['//XCUIElementTypeButton[@label="Option A" or @label="Option B"]', `${CC}**/XCUIElementTypeButton[\`label == "Option A" OR label == "Option B"\`]`],
  // mixed AND/OR — converted verbatim; NSPredicate AND binds tighter than OR
  ['//*[@name="A" and @label="B" or @name="C"]', `${CC}**/*[\`name == "A" AND label == "B" OR name == "C"\`]`],

  // --- @type optimization: contains(@type,"X") collapses into the native element ---
  ['//*[contains(@type,"XCUIElementTypeButton") and contains(@label,"Submit")]', `${CC}**/XCUIElementTypeButton[\`label CONTAINS "Submit"\`]`],
  ['//*[contains(@type,"XCUIElementTypeStaticText") and contains(@name,"Item ID:")]', `${CC}**/XCUIElementTypeStaticText[\`name CONTAINS "Item ID:"\`]`],
  // type-only predicate drops the brackets entirely
  ['//*[contains(@type,"XCUIElementTypeOther")]', `${CC}**/XCUIElementTypeOther`],

  // --- boolean attributes: true/false unquoted ---
  ['//XCUIElementTypeButton[contains(@label, "Confirm") and @enabled="true"]', `${CC}**/XCUIElementTypeButton[\`label CONTAINS "Confirm" AND enabled == true\`]`],
  ['//*[@name="Widget.actionButton" and @enabled="false"]', `${CC}**/*[\`name == "Widget.actionButton" AND enabled == false\`]`],

  // --- grouped XPath: (//inner)[n] and bare (//inner) ---
  // bare parens without index — semantically identical to the unwrapped XPath
  ['(//XCUIElementTypeStaticText[@label="Not available"])', `${CC}**/XCUIElementTypeStaticText[\`label == "Not available"\`]`],
  ['(//XCUIElementTypeImage[@name="right_arrow"])', `${CC}**/XCUIElementTypeImage[\`name == "right_arrow"\`]`],
  // literal integer index — the outer [n] selects the n-th global result
  ['(//XCUIElementTypeButton[@name="Widget.backButton"])[1]', `${CC}**/XCUIElementTypeButton[\`name == "Widget.backButton"\`][1]`],
  ['(//XCUIElementTypeButton[@name="Widget.backButton"])[3]', `${CC}**/XCUIElementTypeButton[\`name == "Widget.backButton"\`][3]`],
  ['(//XCUIElementTypeOther[@name="unselected, radio button"])[1]', `${CC}**/XCUIElementTypeOther[\`name == "unselected, radio button"\`][1]`],
  ['(//XCUIElementTypeOther[@name="unselected, radio button"])[2]', `${CC}**/XCUIElementTypeOther[\`name == "unselected, radio button"\`][2]`],
  // template-expression index — passed through as-is so the JS runtime evaluates
  // it inside the template literal; the class chain engine then uses the resolved number
  ['(//XCUIElementTypeOther[@name="unselected, radio button"])[${option + 1}]', `${CC}**/XCUIElementTypeOther[\`name == "unselected, radio button"\`][${'${option + 1}'}]`],

  // inner ends with a child index AND outer provides a position index —
  // Strategy A (outer [1]): drop it; driver.findElement() returns first match
  ['(//XCUIElementTypeStaticText/child::XCUIElementTypeStaticText[1])[1]', `${CC}**/XCUIElementTypeStaticText/XCUIElementTypeStaticText[1]`],
  ['(//XCUIElementTypeStaticText/child::XCUIElementTypeStaticText[2])[1]', `${CC}**/XCUIElementTypeStaticText/XCUIElementTypeStaticText[2]`],
  // Strategy B (outer [n>1] or template): move outer index to the parent element.
  // Valid for flat list/table patterns where each parent has one child at position n.
  // e.g. row[${t}]/2nd-child  ≡  (all rows' 2nd children)[${t}] when rows are flat siblings
  ['(//*[contains(@name, "Balance,")]/child::*[2])[${transaction}]', `${CC}**/*[\`name CONTAINS "Balance,"\`][${'${transaction}'}]/*[2]`],
  // outer [last()] / [last()-n] → [-1] / [-(n+1)]: counted from the end of the same
  // match list (RC-D1 applies, as for [n]; C1 on device: E05, E06, L270–L272)
  ['(//XCUIElementTypeButton)[last()]', `${CC}**/XCUIElementTypeButton[-1]`],
  ['(//XCUIElementTypeButton)[last()-1]', `${CC}**/XCUIElementTypeButton[-2]`],
  ['(//XCUIElementTypeButton)[ last() - 2 ]', `${CC}**/XCUIElementTypeButton[-3]`],
  ['(//XCUIElementTypeStaticText[@name="icon"])[last()]', `${CC}**/XCUIElementTypeStaticText[\`name == "icon"\`][-1]`],
  ['(//XCUIElementTypeOther[contains(@label, "a")]/XCUIElementTypeStaticText)[last()]', `${CC}**/XCUIElementTypeOther[\`label CONTAINS "a"\`]/XCUIElementTypeStaticText[-1]`],

  // --- true/false on a NON-boolean attr stays a quoted string: a label whose
  //     literal text is "true" must NOT be coerced to the boolean `== true` ---
  ['//XCUIElementTypeStaticText[@name="true"]', `${CC}**/XCUIElementTypeStaticText[\`name == "true"\`]`],
  ['//XCUIElementTypeStaticText[@label="false"]', `${CC}**/XCUIElementTypeStaticText[\`label == "false"\`]`],
  // …but a real boolean attr is still coerced to the unquoted form
  ['//XCUIElementTypeButton[@selected="true"]', `${CC}**/XCUIElementTypeButton[\`selected == true\`]`],

  // --- template-literal interpolation preserved; boolean attrs are intentionally
  //     unquoted (NSPredicate wants `enabled == true`, so `${isActive}` -> bool) ---
  ['//*[@label="Save" and @enabled="${isActive}"]', `${CC}**/*[\`label == "Save" AND enabled == ${'${isActive}'}\`]`],

  // --- child:: navigation (normalized to '/') + descendant chains ---
  ['//*[contains(@name, "alpha")]/child::XCUIElementTypeStaticText[@name="Title"]', `${CC}**/*[\`name CONTAINS "alpha"\`]/XCUIElementTypeStaticText[\`name == "Title"\`]`],
  ['//XCUIElementTypeButton[@name="Widget.field"]/XCUIElementTypeButton', `${CC}**/XCUIElementTypeButton[\`name == "Widget.field"\`]/XCUIElementTypeButton`],
  ['//XCUIElementTypeOther[contains(@label, "Animation block")]/XCUIElementTypeStaticText', `${CC}**/XCUIElementTypeOther[\`label CONTAINS "Animation block"\`]/XCUIElementTypeStaticText`],

  // --- indexes & multiple brackets ---
  ['//XCUIElementTypeTextField[1]', `${CC}**/XCUIElementTypeTextField[1]`],
  // predicate + trailing index — index stays its own bracket
  ['//XCUIElementTypeButton[contains(@name, "Widget.backButton")][1]', `${CC}**/XCUIElementTypeButton[\`name CONTAINS "Widget.backButton"\`][1]`],
  // two attribute predicates merge into ONE with AND
  ['//XCUIElementTypeButton[@name="ok"][@label="OK"]', `${CC}**/XCUIElementTypeButton[\`name == "ok" AND label == "OK"\`]`],
  // merge + index together
  ['//XCUIElementTypeCell[@name="1"][@label="2"][3]', `${CC}**/XCUIElementTypeCell[\`name == "1" AND label == "2"\`][3]`],

  // --- tricky literals that must NOT trip the parser/validator ---
  ['//XCUIElementTypeCell[@name="a/b"]', `${CC}**/XCUIElementTypeCell[\`name == "a/b"\`]`], // slash inside value
  ['//XCUIElementTypeOther[contains(@name, "Widget.item(1")]', `${CC}**/XCUIElementTypeOther[\`name CONTAINS "Widget.item(1"\`]`], // unbalanced '(' inside value
  ['//XCUIElementTypeStaticText[contains(@label, "£")]', `${CC}**/XCUIElementTypeStaticText[\`label CONTAINS "£"\`]`], // currency / unicode
  ['//XCUIElementTypeStaticText[@name="Line one\nLine two"]', `${CC}**/XCUIElementTypeStaticText[\`name == "Line one\\nLine two"\`]`], // newline in value: escaped for NSPredicate (RC4)
  // a literal '|' inside a quoted value is NOT a union — must still convert
  ['//XCUIElementTypeStaticText[@label="a|b"]', `${CC}**/XCUIElementTypeStaticText[\`label == "a|b"\`]`],
  // apostrophe inside a double-quoted value must not break the regex match
  ['//XCUIElementTypeButton[contains(@label, "it\'s fine")]', `${CC}**/XCUIElementTypeButton[\`label CONTAINS "it\'s fine"\`]`],
  ['//XCUIElementTypeButton[@label="Don\'t Allow"]', `${CC}**/XCUIElementTypeButton[\`label == "Don\'t Allow"\`]`],

  // axis-like / function-like / android-like text INSIDE a quoted value must NOT
  // trigger a structural skip — gates look at syntax, not attribute-value text
  ['//XCUIElementTypeStaticText[@label="parent::root info"]', `${CC}**/XCUIElementTypeStaticText[\`label == "parent::root info"\`]`],
  ['//XCUIElementTypeStaticText[@name="my.android.helper"]', `${CC}**/XCUIElementTypeStaticText[\`name == "my.android.helper"\`]`],
  ['//XCUIElementTypeStaticText[@label="following-sibling node"]', `${CC}**/XCUIElementTypeStaticText[\`label == "following-sibling node"\`]`],
  ['//XCUIElementTypeStaticText[@value="count(items) total"]', `${CC}**/XCUIElementTypeStaticText[\`value == "count(items) total"\`]`],

  // --- audit regressions (audit/coverage-report.md; ids from audit/coverage-cases.json) ---
  // RC1: `//` after a step needs its own '/' separator: `A/**/B`, never `A**/B` (WDA rejects it)
  ['//XCUIElementTypeCell//XCUIElementTypeButton', `${CC}**/XCUIElementTypeCell/**/XCUIElementTypeButton`], // A09
  ['//XCUIElementTypeCell/descendant::XCUIElementTypeButton', `${CC}**/XCUIElementTypeCell/**/XCUIElementTypeButton`], // A06
  ['//XCUIElementTypeCell[@name="a"]//XCUIElementTypeButton[@label="b"]', `${CC}**/XCUIElementTypeCell[\`name == "a"\`]/**/XCUIElementTypeButton[\`label == "b"\`]`], // A10
  ['//*[contains(@label, "Row 1")]//*[contains(@label, "Win")]', `${CC}**/*[\`label CONTAINS "Row 1"\`]/**/*[\`label CONTAINS "Win"\`]`], // L483, L484
  // RC9: an absolute path starts at the Application root; the chain is evaluated from it, so the root step is dropped
  ['/XCUIElementTypeApplication/XCUIElementTypeWindow/XCUIElementTypeButton', `${CC}XCUIElementTypeWindow/XCUIElementTypeButton`], // A07
  ['/XCUIElementTypeApplication/XCUIElementTypeWindow[1]/XCUIElementTypeOther[1]/XCUIElementTypeButton[2]', `${CC}XCUIElementTypeWindow[1]/XCUIElementTypeOther[1]/XCUIElementTypeButton[2]`], // A08
  ['/XCUIElementTypeApplication//XCUIElementTypeButton[@name="x"]', `${CC}**/XCUIElementTypeButton[\`name == "x"\`]`],
  // //XCUIElementTypeApplication/… is the same root: **/XCUIElementTypeApplication never matches it (Phase 7)
  ['//XCUIElementTypeApplication/XCUIElementTypeWindow[1]/XCUIElementTypeOther', `${CC}XCUIElementTypeWindow[1]/XCUIElementTypeOther`],
  ['//XCUIElementTypeApplication[1]/XCUIElementTypeWindow[1]/XCUIElementTypeButton[2]', `${CC}XCUIElementTypeWindow[1]/XCUIElementTypeButton[2]`],
  ['//XCUIElementTypeApplication//XCUIElementTypeButton', `${CC}**/XCUIElementTypeButton`],
  ['/*/XCUIElementTypeWindow', `${CC}XCUIElementTypeWindow`],
  // RC2: contains()/starts-with() on a boolean attribute compares the "true"/"false" text
  ['//XCUIElementTypeButton[contains(@enabled,"false")]', `${CC}**/XCUIElementTypeButton[\`enabled == false\`]`], // B18
  ['//*[contains(@name,"n") and contains(@enabled,"false")]', `${CC}**/*[\`name CONTAINS "n" AND enabled == false\`]`], // L278, L520
  ['//*[starts-with(@visible,"true")]', `${CC}**/*[\`visible == true\`]`],
  // RC10: a `.` step is the same element
  ['//XCUIElementTypeCell/./XCUIElementTypeButton', `${CC}**/XCUIElementTypeCell/XCUIElementTypeButton`], // A11
  // B4: a leading `.//` searches below the context node, as `**/` does
  ['.//XCUIElementTypeButton[@name="a"]', `${CC}**/XCUIElementTypeButton[\`name == "a"\`]`], // A12
  ['.//*', `${CC}**/*`],
  ['.//XCUIElementTypeCell/./XCUIElementTypeButton', `${CC}**/XCUIElementTypeCell/XCUIElementTypeButton`],
  ['.//XCUIElementTypeCell//XCUIElementTypeButton', `${CC}**/XCUIElementTypeCell/**/XCUIElementTypeButton`],
  ['(.//XCUIElementTypeButton[@name="a"])[2]', `${CC}**/XCUIElementTypeButton[\`name == "a"\`][2]`],
  ['//XCUIElementTypeCell//./XCUIElementTypeButton', `${CC}**/XCUIElementTypeCell/**/XCUIElementTypeButton`],
  ['//XCUIElementTypeCell/.//XCUIElementTypeButton', `${CC}**/XCUIElementTypeCell/**/XCUIElementTypeButton`],
  ['//XCUIElementTypeCell/.', `${CC}**/XCUIElementTypeCell`],
  // RC11: a type test collapses into a step only when exactly one WDA type matches
  ['//*[contains(@type,"XCUIElementTypeText")]', `${CC}**/*[\`type CONTAINS "XCUIElementTypeText"\`]`], // C10
  ['//*[@type="XCUIElementTypeButton" or @name="x"]', `${CC}**/*[\`type == "XCUIElementTypeButton" OR name == "x"\`]`],
  ['//XCUIElementTypeAny[@name="a"]', `${CC}**/*[\`name == "a"\`]`], // A04: WDA treats XCUIElementTypeAny as `*` in XPath too
  // RC12: `@` inside a value is text
  ['//*[@label="$5 and @x"]', `${CC}**/*[\`label == "$5 and @x"\`]`], // G13
  ['//*[@label="a @b=c"]', `${CC}**/*[\`label == "a @b=c"\`]`],
  // RC13: XPath `=` is literal, and so is NSPredicate `==`; `*` is not a wildcard in either
  ['//*[@name="a*b"]', `${CC}**/*[\`name == "a*b"\`]`], // G07
  ['//*[@name="abc*"]', `${CC}**/*[\`name == "abc*"\`]`],
  ['//*[@name!="abc*"]', `${CC}**/*[\`name != nil AND name != "abc*"\`]`],
  // RC3: page-source attributes map to what WDA evaluates in a chain
  ['//XCUIElementTypeButton[@x>60]', `${CC}**/XCUIElementTypeButton[\`rect.x > 60\`]`], // B04
  ['//*[@width="100" and @height>=44]', `${CC}**/*[\`rect.width == 100 AND rect.height >= 44\`]`],
  // RC14: numbers compare as numbers
  ['//*[@index="1"]', `${CC}**/*[\`index == 1\`]`], // B11
  ['//*[@index!=0]', `${CC}**/*[\`index != 0\`]`],
  // B16: `@attr=true()` is true whenever the attribute exists; WDA always writes these
  ['//XCUIElementTypeButton[@enabled=true()]', `${CC}**/XCUIElementTypeButton`], // B16
  ['//XCUIElementTypeButton[@visible != false()]', `${CC}**/XCUIElementTypeButton`],
  ['//XCUIElementTypeButton[@accessible=true()][@name="a"]', `${CC}**/XCUIElementTypeButton[\`name == "a"\`]`],
  ['(//XCUIElementTypeButton[@enabled=true()])[2]', `${CC}**/XCUIElementTypeButton[2]`],
  // an XPath `!=` needs the attribute to exist; NSPredicate's would also match nil
  ['//XCUIElementTypeButton[@label!="a"]', `${CC}**/XCUIElementTypeButton[\`label != nil AND label != "a"\`]`], // B02
  // attribute existence
  ['//XCUIElementTypeButton[@name]', `${CC}**/XCUIElementTypeButton[\`name != nil\`]`], // B10
  ['//*[@name and @label="x"]', `${CC}**/*[\`name != nil AND label == "x"\`]`],
  // RC4: NSPredicate decodes backslash escapes, so `\` and control characters are escaped
  ['//*[@label="a\nb"]', `${CC}**/*[\`label == "a\\nb"\`]`], // G05: a real newline
  ['//*[@label="C:\\dir"]', `${CC}**/*[\`label == "C:\\\\dir"\`]`], // G12: a real backslash
  ['//*[@label="a\tb"]', `${CC}**/*[\`label == "a\\tb"\`]`],
  ['//*[contains(@label,"a\\b")]', `${CC}**/*[\`label CONTAINS "a\\\\b"\`]`],
  // host-literal escapes (raw source text from the scanner) are left as they are
  ["//*[@label=\"Don\\'t\"]", `${CC}**/*[\`label == "Don\\'t"\`]`],
  ['//*[@label="caf\\u00e9"]', `${CC}**/*[\`label == "caf\\u00e9"\`]`],
  // type collapse also works on JSON-escaped quotes (raw .json / .java source)
  ['//*[contains(@type,\\"XCUIElementTypeButton\\") and contains(@label,\\"Nozod\\")]', `${CC}**/XCUIElementTypeButton[\`label CONTAINS \\"Nozod\\"\`]`],
  // `@attr = v` inside a quoted value is data: it is neither rewritten nor checked
  ['//XCUIElementTypeButton[contains(@label,"email @name=\'y\' ok")]', `${CC}**/XCUIElementTypeButton[\`label CONTAINS "email @name='y' ok"\`]`],
  ['//XCUIElementTypeButton[contains(@label,"user @foo=\'x\'")]', `${CC}**/XCUIElementTypeButton[\`label CONTAINS "user @foo='x'"\`]`],
  ['//*[@name="a" and contains(@label,\'x @value="1" y\')]', `${CC}**/*[\`name == "a" AND label CONTAINS 'x @value="1" y'\`]`],
  ['//*[starts-with(@label,"a @enabled=\'true\'")]', `${CC}**/*[\`label BEGINSWITH "a @enabled='true'"\`]`],
  ['//*[contains(@label,\\"a @name=\'y\'\\")]', `${CC}**/*[\`label CONTAINS \\"a @name='y'\\"\`]`], // JSON-escaped quotes
  // RC7: predicates joined with AND keep each OR group intact
  ['//*[@name="a" or @label="b"][@value="c"]', `${CC}**/*[\`(name == "a" OR label == "b") AND value == "c"\`]`], // D06
  ['//*[@name="a" or @name="b"][@label="c" or @label="d"]', `${CC}**/*[\`(name == "a" OR name == "b") AND (label == "c" OR label == "d")\`]`], // D12
  ['//XCUIElementTypeButton[contains(text(),"a") and @enabled="true"]', `${CC}**/XCUIElementTypeButton[\`(label CONTAINS "a" OR value CONTAINS "a") AND enabled == true\`]`],
  // RC8: a descendant path in a predicate becomes a `$…$` descendant predicate, not a filter on the outer element
  ['//XCUIElementTypeCell[.//XCUIElementTypeButton[@name="x"]]', `${CC}**/XCUIElementTypeCell[$type == "XCUIElementTypeButton" AND name == "x"$]`], // F01
  ['//XCUIElementTypeTable/XCUIElementTypeCell[.//XCUIElementTypeStaticText[@label="x"]]/XCUIElementTypeButton', `${CC}**/XCUIElementTypeTable/XCUIElementTypeCell[$type == "XCUIElementTypeStaticText" AND label == "x"$]/XCUIElementTypeButton`], // F07
  ['//XCUIElementTypeCell[@name="a"][.//XCUIElementTypeButton]', `${CC}**/XCUIElementTypeCell[\`name == "a"\`][$type == "XCUIElementTypeButton"$]`], // F08
  ['//XCUIElementTypeCell[.//XCUIElementTypeButton[@name="x" or @label="y"]][2]', `${CC}**/XCUIElementTypeCell[$type == "XCUIElementTypeButton" AND (name == "x" OR label == "y")$][2]`],
  // C2 c2-axes: `[descendant::T]` is `[.//T]`; `//T1[cond]/ancestor::T2` is `//T2[.//T1[cond]]` (types named and different)
  ['//XCUIElementTypeCell[descendant::XCUIElementTypeButton]', `${CC}**/XCUIElementTypeCell[$type == "XCUIElementTypeButton"$]`], // F04
  ['//XCUIElementTypeCell[ descendant::XCUIElementTypeButton[@name="x"]]', `${CC}**/XCUIElementTypeCell[$type == "XCUIElementTypeButton" AND name == "x"$]`],
  ['//XCUIElementTypeCell[@label="[descendant::x"]', `${CC}**/XCUIElementTypeCell[\`label == "[descendant::x"\`]`],
  ['//XCUIElementTypeButton[@name="x"]/ancestor::XCUIElementTypeCell', `${CC}**/XCUIElementTypeCell[$type == "XCUIElementTypeButton" AND name == "x"$]`], // R01
  ['//XCUIElementTypeButton/ancestor::XCUIElementTypeCell', `${CC}**/XCUIElementTypeCell[$type == "XCUIElementTypeButton"$]`],
  ['//XCUIElementTypeButton[@name="x" or @label="y"]/ancestor::XCUIElementTypeCell', `${CC}**/XCUIElementTypeCell[$type == "XCUIElementTypeButton" AND (name == "x" OR label == "y")$]`],
  ['(//XCUIElementTypeButton[@name="x"]/ancestor::XCUIElementTypeCell)[2]', `${CC}**/XCUIElementTypeCell[$type == "XCUIElementTypeButton" AND name == "x"$][2]`],
  ['//XCUIElementTypeButton[@name="ancestor::x"]', `${CC}**/XCUIElementTypeButton[\`name == "ancestor::x"\`]`],
  // Phase 7 stage 3 (device): only an empty contains() / starts-with() needle is skipped
  ['//XCUIElementTypeButton[ends-with(@label, "")]', `${CC}**/XCUIElementTypeButton[\`label ENDSWITH ""\`]`],
  ['//XCUIElementTypeButton[contains(@name, " ")]', `${CC}**/XCUIElementTypeButton[\`name CONTAINS " "\`]`],
  // Phase 7 P2: function text inside a string value stays a value
  [`//*[@name='contains(@a,"b")']`, `${CC}**/*[\`name == 'contains(@a,"b")'\`]`],
  [`//*[@label="starts-with(@x,'y')"]`, `${CC}**/*[\`label == "starts-with(@x,'y')"\`]`],
  [`//*[@value="text()='a'"]`, `${CC}**/*[\`value == "text()='a'"\`]`],
  [`//*[contains(@name,"contains(@a,'b')")]`, `${CC}**/*[\`name CONTAINS "contains(@a,'b')"\`]`],
  [`//*[@name="ends-with(@a,'b')" and contains(@label,"c")]`, `${CC}**/*[\`name == "ends-with(@a,'b')" AND label CONTAINS "c"\`]`],
  // C2 c2-functions: matches() without metacharacters is a substring test; any other
  // pattern keeps XPath's search semantics: `.` not dot-all, `$` before a final \n (C1, device)
  ['//*[matches(@name,"b")]', `${CC}**/*[\`name CONTAINS "b"\`]`], // H03
  ['//*[matches(@name,"ab","i")]', `${CC}**/*[\`name CONTAINS[c] "ab"\`]`], // H04
  ['//*[matches(@name,"^a.c$")]', `${CC}**/*[\`name MATCHES "(?s:.*)(?-s:^a.c$)(?s:.*)"\`]`], // H02
  ['//*[matches(@name,"^a.c$","i")]', `${CC}**/*[\`name MATCHES "(?i)(?s:.*)(?-s:^a.c$)(?s:.*)"\`]`],
  ['//*[matches( @label , \'[ab]c\' )]', `${CC}**/*[\`label MATCHES '(?s:.*)(?-s:[ab]c)(?s:.*)'\`]`],
  ['//*[matches(@name,"(a|x)b")]', `${CC}**/*[\`name MATCHES "(?s:.*)(?-s:(a|x)b)(?s:.*)"\`]`],
  ['//*[matches(@name,"a\\.c")]', `${CC}**/*[\`name MATCHES "(?s:.*)(?-s:a\\\\.c)(?s:.*)"\`]`], // NSPredicate decodes \\ to \
  ['//*[matches(@name,"a\\\\c")]', `${CC}**/*[\`name MATCHES "(?s:.*)(?-s:a\\\\\\\\c)(?s:.*)"\`]`],
  [`//*[matches(@name,'a"b')]`, `${CC}**/*[\`name CONTAINS 'a"b'\`]`],
  [`//*[matches(@name,'a".b')]`, `${CC}**/*[\`name MATCHES '(?s:.*)(?-s:a".b)(?s:.*)'\`]`],
  ['//*[matches(@name,"a]b|c")]', `${CC}**/*[\`name MATCHES "(?s:.*)(?-s:a]b|c)(?s:.*)"\`]`],
  ['//*[matches(@name,"a`.")]', `${CC}**/*[\`name MATCHES "(?s:.*)(?-s:a\`\`.)(?s:.*)"\`]`],
  ['//*[matches(@name,"é")]', `${CC}**/*[\`name CONTAINS "é"\`]`],
  ['//*[matches(@name,"é","i")]', `${CC}**/*[\`name MATCHES "(?i)(?s:.*)(?-s:é)(?s:.*)"\`]`], // [c] only for ASCII
  ['//XCUIElementTypeButton[not(matches(@name,"b"))]', `${CC}**/XCUIElementTypeButton[\`NOT (name CONTAINS "b")\`]`],
  ['//XCUIElementTypeButton[matches(@name,"^x") or @label="y"]', `${CC}**/XCUIElementTypeButton[\`name MATCHES "(?s:.*)(?-s:^x)(?s:.*)" OR label == "y"\`]`],
  ['//XCUIElementTypeCell[.//XCUIElementTypeButton[matches(@name,"^a")]]', `${CC}**/XCUIElementTypeCell[$type == "XCUIElementTypeButton" AND name MATCHES "(?s:.*)(?-s:^a)(?s:.*)"$]`],
  ['//*[@name="matches(@name,\'x\')"]', `${CC}**/*[\`name == "matches(@name,'x')"\`]`],
  // lower-case / upper-case / translate with an ASCII literal → [c] (C1, device)
  ['//*[lower-case(@label)="ab"]', `${CC}**/*[\`label ==[c] "ab"\`]`], // H05
  ['//*[lower-case(@label) = "a-1"]', `${CC}**/*[\`label ==[c] "a-1"\`]`],
  ['//*[contains(upper-case(@label),"AB")]', `${CC}**/*[\`label CONTAINS[c] "AB"\`]`], // H06
  ['//*[contains(translate(@label,"ABCDEFGHIJKLMNOPQRSTUVWXYZ","abcdefghijklmnopqrstuvwxyz"),"ab")]', `${CC}**/*[\`label CONTAINS[c] "ab"\`]`], // C08
  ["//*[contains(translate(@name, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), 'ab')]", `${CC}**/*[\`name CONTAINS[c] 'ab'\`]`],
  ['//XCUIElementTypeButton[lower-case(@label)="ab" and matches(@name,"b")]', `${CC}**/XCUIElementTypeButton[\`label ==[c] "ab" AND name CONTAINS "b"\`]`],
  ['//XCUIElementTypeButton[not(lower-case(@label)="ab")]', `${CC}**/XCUIElementTypeButton[\`NOT (label ==[c] "ab")\`]`],
];

// =====================================================================
// SKIP_CASES — input that must be left UNCHANGED (not convertible / bad usage).
// =====================================================================
const SKIP_CASES = [
  // axes a Class Chain cannot express (only downward child/descendant is allowed)
  ['//XCUIElementTypeCell/following-sibling::XCUIElementTypeButton', 'following-sibling'],
  ['//*[@name="X"]/preceding-sibling::*[1]', 'preceding-sibling'],
  ['//XCUIElementTypeButton[contains(@name, "alpha")]/parent::XCUIElementTypeOther/XCUIElementTypeScrollView', 'parent::'],
  ['//*[contains(@name, "Header")]/parent::*[1]/following-sibling::*[2]', 'parent + sibling'],
  ['//*[@label="x"]/following::*[1]', 'following::'],
  ['//XCUIElementTypeOther[@name="x"]/following-sibling::XCUIElementTypeOther/XCUIElementTypeLink', 'following-sibling chain'],
  // self:: is a type test only inside a `*` step's predicate, for a WDA type, outside not()
  ['//XCUIElementTypeButton[self::XCUIElementTypeStaticText]', 'self:: on a named step'],
  ['//self::XCUIElementTypeButton', 'self:: as a step'],
  ['//XCUIElementTypeButton/self::XCUIElementTypeButton', 'self:: as a later step'],
  ['//*[self::*]', 'self::*'],
  ['//*[self::node()]', 'self::node()'],
  ['//*[self::XCUIElementTypeLabel]', 'self:: of a non-WDA type'],
  ['//*[self::XCUIElementTypeAny]', 'self:: of XCUIElementTypeAny'],
  ['//*[not(self::XCUIElementTypeButton)]', 'self:: under not(): //* also returns the Application root'],
  ['//XCUIElementTypeCell[.//*[self::XCUIElementTypeButton]]', 'self:: inside a path predicate'],
  ['//*[descendant-or-self::XCUIElementTypeButton]', 'descendant-or-self::'],

  // incomplete or broken source pieces (Phase 7, GitHub corpus)
  ['//XCUIElementTypeOther[3]//XCUIElementTypeScrollView/', 'trailing / (Python "…/" "Next/…" concatenation)'],
  ['//XCUIElementTypeWebView/XCUIElementTypeOther/', 'trailing / after a child step'],
  ['//XCUIElementTypeOther[@name=\\"test-Error\r\n\t// message\\"]/child::XCUIElementTypeStaticText', 'raw line break inside a source-escaped value'],

  // XPath functions with no Class Chain equivalent
  ['//*[last()]', 'last()'],
  // grouped outer last(): only [last()] and [last()-n] with n ≥ 1 convert
  ['(//XCUIElementTypeButton)[last()+1]', 'grouped outer last()+1'],
  ['(//XCUIElementTypeButton)[last()-0]', 'grouped outer last()-0'],
  ['(//XCUIElementTypeButton)[last()-${n}]', 'grouped outer last() minus an expression'],
  ['(//XCUIElementTypeButton)[last()][1]', 'grouped outer last() plus another bracket'],
  ['(//XCUIElementTypeCell/XCUIElementTypeButton[2])[last()]', 'grouped outer last() over an inner index'],
  ['(//XCUIElementTypeButton[@name="a"] | //XCUIElementTypeButton[@name="b"])[last()]', 'grouped union with last()'],
  ['//*[contains(@name, "Item")]/following-sibling::*[1][position() <= 15]', 'position()'],
  // not() converts to NOT (…), but only around conditions that have a chain form
  ['//*[not(./XCUIElementTypeButton)]', 'not() around a path'],
  ['//*[not(@foo="v")]', 'not() around a non-WDA attribute'],
  ['//*[not(position()=1)]', 'not() around position()'],
  // a backtick outside a quoted value is a class-chain predicate, not XPath
  ['//*[`label == "a"`]', 'backtick predicate'],
  ['//*[@label="a" and `x`]', 'backtick outside a value'],
  ['//XCUIElementTypeStaticText[@name="First field"]/following-sibling::XCUIElementTypeStaticText[1]', 'sibling'],

  // unions — must skip regardless of whitespace around '|'
  ['//*[@a="1"] | //*[@b="2"]', 'union | (space-padded)'],
  ['//*[@a="1"]|//*[@b="2"]', 'union | (no space)'],
  ['//*[@a="1"] |//*[@b="2"]', 'union | (space before only)'],
  ['//*[@a="1"]| //*[@b="2"]', 'union | (space after only)'],
  // B3: a union converts only when every operand is a single //Type step with plain conditions
  ['//XCUIElementTypeButton[1] | //XCUIElementTypeButton[@name="b"]', 'union operand with an index'],
  ['//XCUIElementTypeButton[@name="a"][2] | //XCUIElementTypeButton[@name="b"]', 'union operand with a filter and an index'],
  ['//XCUIElementTypeCell[.//XCUIElementTypeButton] | //XCUIElementTypeCell[@name="b"]', 'union operand with a descendant predicate'],
  ['//*[@name="a"] | //*[not(//*[@name="c"])]', 'union operand with a nested path'],
  ['//XCUIElementTypeCell/XCUIElementTypeButton | //XCUIElementTypeButton', 'union of different depths'],
  ['//XCUIElementTypeCell//XCUIElementTypeButton | //XCUIElementTypeButton', 'union with a two-step operand'],
  ['/XCUIElementTypeApplication/XCUIElementTypeButton | //XCUIElementTypeButton', 'union with an absolute operand'],
  ['//*[@name="a" and position()=1] | //*[@name="b"]', 'union with position()'],
  ['//*[@name="a"] | //XCUIElementTypeLabel', 'union with a non-WDA type'],
  ['//*[@name="a"] | //*[@name="b"]/following-sibling::*', 'union with an axis'],
  ['(//XCUIElementTypeButton[@name="a"] | //XCUIElementTypeButton[@name="b"])', 'grouped union without an index'],

  // android selector
  ['//android.widget.TextView', 'android.'],

  // masking must not hide a GENUINE structural axis/android that lives outside
  // the quotes, even when a quoted value also carries misleading text
  ['//XCUIElementTypeStaticText[@label="plain"]/following-sibling::XCUIElementTypeButton', 'real axis + benign value'],
  ['//android.widget.TextView[@text="parent::x"]', 'real android + axis-like value'],

  // grouping + unsupported inner content — union inside parens propagates SKIPPED_UNSUPPORTED_LOGIC
  ['(//XCUIElementTypeButton[@name="x"] | //XCUIElementTypeButton[@name="y"])[1]', 'grouped union'],

  // grouped outer [n>1] when the inner chain reduces to just **/Type[m] with no
  // named parent to attach the outer index to. Strategy B (move index to parent)
  // needs a concrete parent element; ** alone is not a valid attachment point.
  // e.g. (//Type[1])[2] → inner = **/Type[1], parentChain = ** → skip.
  ['(//XCUIElementTypeStaticText[1])[2]', 'grouped outer [n>1] + inner has no parent segment'],

  // already a Class Chain fragment mislabelled as XPath
  ['//XCUIElementTypeButton[`label == "Done"`]', 'backtick fragment'],

  // not an XPath at all
  ['', 'empty string'],
  ['Some plain string', 'plain text'],
  ['-ios class chain:**/XCUIElementTypeButton[`name == "x"`]', 'already a class chain'],

  // --- audit regressions ---
  // RC1: a grouped outer index cannot attach to a `**` step
  ['(//XCUIElementTypeCell//XCUIElementTypeButton[2])[3]', 'RC1: grouped outer index would land on **'],
  // RC9: absolute paths the chain cannot express
  ['/XCUIElementTypeApplication', 'RC9: selects the application element itself'],
  ['/XCUIElementTypeWindow/XCUIElementTypeButton', 'RC9: the root element is always the Application'],
  ['/XCUIElementTypeApplication[@name="App"]/XCUIElementTypeWindow', 'RC9: predicate on the root step'],
  ['//XCUIElementTypeApplication[@name="App"]/XCUIElementTypeWindow', 'predicate on the root step, relative form'],
  ['//XCUIElementTypeApplication', 'relative form of the application element itself'],
  // RC6: leftover XPath inside the backtick block must fail validation, not ship as "success"
  ['//XCUIElementTypeButton[contains(., "a")]', 'RC6: contains(.) (C05)'],
  // B5: concat() folds only when every argument is a plain literal; the rest still fails RC6
  ['//*[@label=concat(@name,"x")]', 'B5: concat with an attribute argument'],
  ['//*[@label=concat("a",1)]', 'B5: concat with a number argument'],
  ['//*[@label=concat("a",lower-case("B"))]', 'B5: concat with a nested function'],
  ['//*[@label=concat("a",.//x)]', 'B5: concat with a path argument'],
  ['//*[@label=concat("a")]', 'B5: concat with one argument'],
  ['//*[@label=concat()]', 'B5: concat with no arguments'],
  [`//*[@label=concat('a"', "b'")]`, 'B5: folded text holds both quote kinds'],
  ['//*[@label=concat("$","{x}")]', 'B5: ${…} only exists after the join'],
  ['//*[@label=concat("${a","}")]', 'B5: ${…} split across arguments'],
  ['//*[@label=concat(\\"a\\",\\"b\\")]', 'B5: escaped quotes from JSON / Java source'],
  ['//*[@label=concat("a\\","b")]', 'B5: backslash inside an argument'],
  ['//*[@label=concat("a","b"]', 'B5: concat never closed'],
  ['//XCUIElementTypeCell[XCUIElementTypeButton]', 'RC6: child-existence test (F02)'],
  // RC8: nested paths the chain cannot express
  ['//XCUIElementTypeCell[./XCUIElementTypeButton[@name="x"]]', 'RC8: child-existence test (F05)'],
  ['//*[tokenize(@label," ")[2]="b"]', 'RC8: nested index inside a function (H08)'],
  ['//XCUIElementTypeCell[.//XCUIElementTypeButton[@name="x"] and @name="a"]', 'RC8: descendant path mixed with a filter'],
  ['//XCUIElementTypeCell[.//XCUIElementTypeButton[.//XCUIElementTypeImage]]', 'RC8: nested descendant predicates'],
  ['//XCUIElementTypeCell[.//*]', 'RC8: any descendant'],
  // RC-D2: XCTest's containingPredicate ($…$) also tests the element itself, so the
  // chain is exact only when both steps name a type and the types differ
  ['//XCUIElementTypeCell[.//*[@name="x"]]', 'RC-D2: any descendant could be the Cell itself (F03)'],
  ['//XCUIElementTypeCell[.//XCUIElementTypeAny[@name="x"]]', 'RC-D2: XCUIElementTypeAny descendant'],
  ['//*[.//XCUIElementTypeButton[@name="x"]]', 'RC-D2: the Button itself would match'],
  ['//XCUIElementTypeAny[.//XCUIElementTypeButton]', 'RC-D2: XCUIElementTypeAny step'],
  ['//XCUIElementTypeCell[.//XCUIElementTypeCell[@name="x"]]', 'RC-D2: same type outside and inside'],
  ['(//*[.//XCUIElementTypeButton[@name="x"]])[2]', 'RC-D2: grouped'],
  // RC2: any other value on a boolean attribute has no NSPredicate form
  ['//XCUIElementTypeButton[contains(@enabled,"rue")]', 'RC2: partial text of a boolean'],
  // RC10: the parent step has no class chain form
  ['//XCUIElementTypeButton/..', 'RC10: parent step (R02)'],
  ['//XCUIElementTypeCell/../XCUIElementTypeButton', 'RC10: parent step mid-path'],
  // RC11: WDA maps an unknown type name to Other; in XPath it matches nothing
  ['//XCUIElementTypeLabel[@name="a"]', 'RC11: not an iOS element type (A13)'],
  // RC3: not an attribute WDA knows; the chain would raise FBUnknownAttributeException
  ['//XCUIElementTypeStaticText[@text="a"]', 'RC3: @text (B13)'],
  ['//XCUIElementTypeStaticText[contains(@text, "a")]', 'RC3: @text in a function (L306)'],
  ['//*[contains(@x, "1")]', 'RC3: string function on a number'],
  // RC14: comparisons with no safe NSPredicate form
  ['//*[@value<5]', 'RC14: text below a number (non-numeric text reads as 0)'],
  ['//XCUIElementTypeButton[@value>5]', 'RC-D3: doubleValue reads "10abc" as 10 (B03)'],
  ['//XCUIElementTypeSlider[@value>="0.5"]', 'RC-D3: >= on text'],
  ['//*[@label>0]', 'RC-D3: > 0 on text'],
  ['//*[@index="a"]', 'RC14: index against text'],
  ['//*[@value=5]', 'RC14: text equal to a number'],
  ['//*[@enabled>0]', 'RC14: ordering a boolean'],
  // B16: true() / false() test that the attribute exists
  ['//XCUIElementTypeButton[@enabled=false()]', 'B16: never matches, WDA always writes @enabled'],
  ['//XCUIElementTypeButton[@visible!=true()]', 'B16: never matches'],
  ['//XCUIElementTypeButton[@selected=true()]', 'B16: @selected is not in the page source'],
  ['//XCUIElementTypeButton[@hittable=true()]', 'B16: @hittable only when the query names it'],
  ['//XCUIElementTypeButton[@enabled=true() and @name="a"]', 'B16: inside a larger predicate'],
  ['//XCUIElementTypeButton[not(@enabled=true())]', 'B16: under not()'],
  // RC15: XPath filters after the per-parent index; the chain cannot
  ['//XCUIElementTypeCell[2][@name="a"]', 'RC15: index before a filter (E12)'],
  // B4: only a leading `.//` converts; any other relative start is left alone
  ['./XCUIElementTypeButton', 'B4: ./ child of the context node'],
  ['./XCUIElementTypeCell//XCUIElementTypeButton', 'B4: ./ then //'],
  ['.', 'B4: the context node itself'],
  ['.//', 'B4: nothing after .//'],
  ['.///XCUIElementTypeButton', 'B4: three slashes'],
  ['..//XCUIElementTypeButton', 'B4: parent of the context node'],
  ['.//XCUIElementTypeCell/..', 'B4: parent step after .//'],
  ['.//XCUIElementTypeCell//.', 'B4: trailing //. after .//'],
  ['.//XCUIElementTypeButton | .//XCUIElementTypeCell', 'B4: union of relative paths'],
  ['.//XCUIElementTypeButton | //XCUIElementTypeCell', 'B4: union mixing relative and absolute'],
  ['.//XCUIElementTypeLabel[@name="a"]', 'B4: non-iOS type after .//'],
  ['.//XCUIElementTypeStaticText[@text="a"]', 'B4: unknown attribute after .//'],
];

// =====================================================================
// LINT_CASES — validateAndFixClassChain on EXISTING chains (the "fix" path).
// { chain, valid, fixed? }  — fixed defaults to chain when omitted.
// =====================================================================
const LINT_CASES = [
  { chain: `${CC}**/XCUIElementTypeButton[\`label == "Done"\`]`, valid: true },
  { chain: `${CC}**/XCUIElementTypeButton[\`name == "x"\`][1]`, valid: true },
  // case-insensitive CONTAINS[c] modifier must survive untouched
  { chain: `${CC}**/XCUIElementTypeButton[\`name == "Widget.primaryButton" AND label CONTAINS[c] "okay"\`]`, valid: true },

  // --- audit RC6: what WDA rejects must fail; valid NSPredicate must not be flagged (both checked in mini-WDA) ---
  { chain: `${CC}**/*[\`name\`]`, valid: false },                       // no comparison
  { chain: `${CC}**/*[\`1\`]`, valid: false },                          // index inside a backtick block

  // --- B1: a quote, ] or doubled backtick inside a literal is text; real imbalance still fails ---
  { chain: `${CC}**/*[\`label == 'a"b'\`]`, valid: true },
  { chain: `${CC}**/*[\`label CONTAINS "a]b"\`]`, valid: true },
  { chain: `${CC}**/*[\`label == "a\`\`b"\`]`, valid: true },
  { chain: `${CC}**/*[\`label == "a\`]`, valid: false },                  // unclosed literal
  { chain: `${CC}**/*[\`label == 'a"\`]`, valid: false },                 // ' opened, never closed
  { chain: `${CC}**/*[\`label == "a"\`][1`, valid: false },               // missing ]
  { chain: `${CC}**/*[\`label == "a"\`]]`, valid: false },                // extra ]
  { chain: `${CC}**/*[\`matches(name, "a")\`]`, valid: false },         // XPath function
  { chain: `${CC}**/XCUIElementTypeCell[\`name == "a" AND .//XCUIElementTypeButton\`]`, valid: false }, // XPath path
  { chain: `${CC}**/*[name == "a"]`, valid: false },                      // predicate without backticks
  { chain: `${CC}**/*[\`NOT (name == "a")\`]`, valid: true },
  { chain: `${CC}**/*[\`name CONTAINS ("a")\`]`, valid: true },
  { chain: `${CC}**/*[\`label.length > 3 AND rect.x >= 0\`]`, valid: true },
  { chain: `${CC}**/*[\`name IN {"a","b"}\`]`, valid: true },
  { chain: `${CC}**/*[$name == "a"$]`, valid: true },
  { chain: `${CC}**/*[\`name == "f(x) a/b"\`][-1]`, valid: true },  // syntax inside a string is just text
  // --- audit RC11/RC12/RC13 ---
  { chain: `${CC}**/*[\`label == "$5 and @x"\`]`, valid: true },                   // `@` in a value stays
  { chain: `${CC}**/XCUIElementTypeButton[\`name == "abc*"\`]`, valid: true },       // `==` with `*` is a literal match
  { chain: `${CC}**/*[\`type CONTAINS "XCUIElementTypeText"\`]`, valid: true },      // TextField and TextView both match: no collapse
  { chain: `${CC}**/*[\`type == "XCUIElementTypeButton" OR name == "x"\`]`, valid: true }, // OR: dropping the type clause would widen it
  { chain: `${CC}**/*[\`type == "XCUIElementTypeLabel"\`]`, valid: true },         // unknown type name: WDA would read the step as Other
  { chain: `${CC}**/*[\`type BEGINSWITH "XCUIElementTypeButton" AND name == "x"\`]`, valid: true, fixed: `${CC}**/XCUIElementTypeButton[\`name == "x"\`]` },  // --- escaped backticks (a chain inside a JS template literal) are checked and healed like plain ones ---
  { chain: `${CC}**/XCUIElementTypeButton[\\\`name == "a"\\\`]`, valid: true },
  { chain: `${CC}**/XCUIElementTypeButton[\\\`name == \\"a\\"\\\`][1]`, valid: true },   // JSON-escaped quotes inside
  { chain: `${CC}**/XCUIElementTypeButton[\\\`name == "a]b"\\\`]`, valid: true },        // a bracket in a value is text
  { chain: `${CC}**/XCUIElementTypeButton[\\\`name == "a[b" AND label == 'c]'\\\`][1]`, valid: true },
  { chain: `${CC}**/XCUIElementTypeButton[\\\`name == "a"\\\`]]`, valid: false },        // extra ]
  { chain: `${CC}**/*[\\\`name\\\`]`, valid: false },                                     // no comparison
  { chain: `${CC}**/*[\\\`matches(name, "a")\\\`]`, valid: false },                      // XPath function
  { chain: `${CC}**/XCUIElementTypeButton[\\\`contains(@name, "a")\\\`]`, valid: true, fixed: `${CC}**/XCUIElementTypeButton[\\\`name CONTAINS "a"\\\`]` },
  { chain: `${CC}**/XCUIElementTypeButton[\\\`name == "a" or label == "b"\\\`]`, valid: true, fixed: `${CC}**/XCUIElementTypeButton[\\\`name == "a" OR label == "b"\\\`]` },
  // raw JSON text: \\` is an escaped backslash, then a plain backtick — the predicate is
  // still found and checked (and rejected), not skipped as it would be with no match
  { chain: `${CC}**/XCUIElementTypeButton[\\\\\`name == \\"a\\"\\\\\`]`, valid: false },
];

// =====================================================================
// DETECT_CASES — isLikelyIosLocator: the prefix-free scanner gate.
// [string, shouldMatch]
// =====================================================================
const DETECT_CASES = [
  // real iOS locators — detected with no ios:/android: prefix needed
  ['//XCUIElementTypeButton[@name="OK"]', true],
  ['//*[contains(@label, "Save")]', true],
  ['//XCUIElementTypeWebView', true], // element type, no predicate
  ['//XCUIElementTypeTextField[1]', true], // index-only predicate
  ['//android.widget.Button', true], // listed as ignored
  ['//cdn.example.com/Lib.js', false],

  // grouped XPath patterns — detected via the unwrapped core
  ['(//XCUIElementTypeButton[@name="OK"])[1]', true],
  ['(//XCUIElementTypeButton[@name="OK"])', true],
  ['(//XCUIElementTypeOther[@name="x"])[${option + 1}]', true],
  // outer [last()]: the group-close is the balancing paren, not the last ')' (Phase 7, PerfectoCode)
  ['(//XCUIElementTypeButton)[last()]', true],
  ['(//XCUIElementTypeStaticText[@label=\'Safari\'])[last()]', true],
  ['(//XCUIElementTypeButton)[last()-1]', true],
  ['(//XCUIElementTypeButton[@name="a)b"])[last()]', true],
  ['(//XCUIElementTypeButton[@name="OK"]', false], // group never closed
  // absolute paths from the page source root (Phase 7: dotnet/maui, Ruby page objects)
  ['/XCUIElementTypeApplication/XCUIElementTypeWindow/XCUIElementTypePopover', true],
  ['/XCUIElementTypeApplication[1]/XCUIElementTypeWindow//XCUIElementTypeButton[2]', true],
  ['/XCUIElementTypeWindow/XCUIElementTypeButton', false], // a path piece, not from the root
  ['/XCUIElementTypeApplicationFoo/x', false],

  // NOT locators — must be left alone even though they start with '//'
  ['//cdn.example.com/lib.js', false], // protocol-relative URL
  ['// just a comment lifted into a string', false],
  ['//foo/bar/baz', false], // path-like, no iOS signal
  ['#bottom_bar_tab_scanner', false], // android resource-id, no '//'
  ['//XCUIElementTypeButton[@name="OK"', false], // unbalanced bracket
  // brackets inside a quoted value are data, not predicate brackets
  ['//XCUIElementTypeButton[@name="a[b"]', true],
  ['//XCUIElementTypeButton[@label=\'x]\']', true],
  ['(//XCUIElementTypeCell[@name="[1]"])[2]', true],
  ['//XCUIElementTypeButton[@name="a]"', true], // malformed, but passed on: the converter reports it
  ["//*[contains(@text, 'Goto's New')]", true], // quotes do not pair: the plain count balances
];

// =====================================================================
// OPTIMIZE_CASES — convert WITH { optimize: true }.
// `*` in a value is a literal character in both XPath `=` and NSPredicate
// `==`, so it stays `==` (audit RC13: rewriting to LIKE widened the match).
// =====================================================================
const OPTIMIZE_CASES = [
  // B5: the harness path; concat() of literals folds before the optimizer sees it
  {
    xpath: '//*[@label=concat("a","b")]',
    optimized: `${CC}**/*[\`label == "ab"\`]`,
  },
  {
    xpath: '//XCUIElementTypeButton[@name="abc*"]',
    optimized: `${CC}**/XCUIElementTypeButton[\`name == "abc*"\`]`,
  },
  {
    xpath: '//XCUIElementTypeStaticText[@label="*done"]',
    optimized: `${CC}**/XCUIElementTypeStaticText[\`label == "*done"\`]`,
  },
  // the optimizer reorders conditions cheapest-first: the boolean before the string
  {
    xpath: '//XCUIElementTypeButton[contains(@name,"login") and @enabled="true"]',
    optimized: `${CC}**/XCUIElementTypeButton[\`enabled == true AND name CONTAINS "login"\`]`,
  },
  // type-collapse (validator) on the same chain
  {
    xpath: '//*[contains(@type,"XCUIElementTypeButton") and @name="abc*"]',
    optimized: `${CC}**/XCUIElementTypeButton[\`name == "abc*"\`]`,
  },
  // B4: Other / Window steps without a predicate are kept; dropping them widened the match
  {
    xpath: '/XCUIElementTypeApplication/XCUIElementTypeWindow/XCUIElementTypeButton', // A07
    optimized: `${CC}XCUIElementTypeWindow/XCUIElementTypeButton`,
  },
  {
    xpath: '//XCUIElementTypeWindow/XCUIElementTypeOther/XCUIElementTypeButton[@name="a"]', // A14
    optimized: `${CC}**/XCUIElementTypeWindow/XCUIElementTypeOther/XCUIElementTypeButton[\`name == "a"\`]`,
  },
  {
    xpath: '//XCUIElementTypeOther/XCUIElementTypeButton[@name="a"]', // A15
    optimized: `${CC}**/XCUIElementTypeOther/XCUIElementTypeButton[\`name == "a"\`]`,
  },
  // B4: visible stays on the step it tests; a visible Cell can hold a Button that is not
  {
    xpath: '//XCUIElementTypeCell[@visible="true"]/XCUIElementTypeButton', // A16
    optimized: `${CC}**/XCUIElementTypeCell[\`visible == true\`]/XCUIElementTypeButton`,
  },
  {
    xpath: './/XCUIElementTypeButton[@name="a"]', // A12
    optimized: `${CC}**/XCUIElementTypeButton[\`name == "a"\`]`,
  },  // AND is split only at the top level: an AND inside not(...) or (...) stays in its group
  {
    xpath: '//XCUIElementTypeButton[not(contains(@name,"x") and @label="y") and @value="z"]',
    optimized: `${CC}**/XCUIElementTypeButton[\`value == "z" AND NOT (name CONTAINS "x" AND label == "y")\`]`,
  },
  {
    xpath: '//XCUIElementTypeButton[@enabled="true" and (contains(@name,"x") and @label="y")]',
    optimized: `${CC}**/XCUIElementTypeButton[\`enabled == true AND (name CONTAINS "x" AND label == "y")\`]`,
  },
  {
    xpath: '//XCUIElementTypeButton[(contains(@name,"x") and @label="y") or @value="z"]',
    optimized: `${CC}**/XCUIElementTypeButton[\`(name CONTAINS "x" AND label == "y") OR value == "z"\`]`,
  },
];

// Existing-class-chain cases: optimizeClassChain on chains already in the code.
const OPTIMIZE_CHAIN_CASES = [
  // the redundant type check goes at the top level; the AND inside NOT (...) is kept whole
  {
    input: `${CC}**/XCUIElementTypeButton[\`NOT (name CONTAINS "x" AND label == "y") AND type == "XCUIElementTypeButton"\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`NOT (name CONTAINS "x" AND label == "y")\`]`,
  },
  // a top-level OR, spelled `||` too, keeps the AND clauses in place: AND binds tighter
  {
    input: `${CC}**/XCUIElementTypeButton[\`name CONTAINS "a" || label == "b" AND value == "c"\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`name CONTAINS "a" || label == "b" AND value == "c"\`]`,
  },
  {
    input: `${CC}**/XCUIElementTypeButton[\`name CONTAINS "a" AND label == "b" || value == "c"\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`name CONTAINS "a" AND label == "b" || value == "c"\`]`,
  },
  // an OR inside a group or a value is not top level: the AND clauses are still sorted
  {
    input: `${CC}**/XCUIElementTypeButton[\`name CONTAINS "x" AND (label == "a" || label == "b")\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`(label == "a" || label == "b") AND name CONTAINS "x"\`]`,
  },
  {
    input: `${CC}**/XCUIElementTypeButton[\`name CONTAINS "x" AND label == "a OR b"\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`label == "a OR b" AND name CONTAINS "x"\`]`,
  },
  // an AND inside a value with an escaped quote, or inside \"…\" (JSON / Java), is not split
  {
    input: `${CC}**/XCUIElementTypeButton[\`name CONTAINS "say \\"hi AND bye\\"" AND label == "c"\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`label == "c" AND name CONTAINS "say \\"hi AND bye\\""\`]`,
  },
  {
    input: `${CC}**/XCUIElementTypeButton[\`name CONTAINS \\"a AND b\\" AND label == \\"c\\"\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`label == \\"c\\" AND name CONTAINS \\"a AND b\\"\`]`,
  },
  // the redundant type check goes from beside a group with OR, not beside a top-level OR
  {
    input: `${CC}**/XCUIElementTypeButton[\`type == "XCUIElementTypeButton" AND (name == "a" || label == "b")\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`(name == "a" || label == "b")\`]`,
  },
  {
    input: `${CC}**/XCUIElementTypeButton[\`type == "XCUIElementTypeButton" AND name == "a" || label == "b"\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`type == "XCUIElementTypeButton" AND name == "a" || label == "b"\`]`,
  },
  // `==` with `*` is a valid literal match — left alone
  {
    input: `${CC}**/XCUIElementTypeButton[\`name == "abc*"\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`name == "abc*"\`]`,
  },
  // LIKE written by the user is a no-op (fixed point reached immediately)
  {
    input: `${CC}**/XCUIElementTypeButton[\`name LIKE "abc*"\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`name LIKE "abc*"\`]`,
  },
  // No wildcards anywhere — optimizer leaves the chain untouched
  {
    input: `${CC}**/XCUIElementTypeButton[\`name == "Submit"\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`name == "Submit"\`]`,
  },

  // XCUIElementTypeAny → * normalization
  {
    input: `${CC}**/XCUIElementTypeAny[\`label == "Done"\`]`,
    fixed: `${CC}**/*[\`label == "Done"\`]`,
  },
  // XCUIElementTypeAny in a multi-step chain
  {
    input: `${CC}**/XCUIElementTypeCell/XCUIElementTypeAny[\`name == "x"\`]`,
    fixed: `${CC}**/XCUIElementTypeCell/*[\`name == "x"\`]`,
  },

  // Single-value IN set → == (hash comparison, same semantics, faster)
  {
    input: `${CC}**/XCUIElementTypeButton[\`label IN {"Submit"}\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`label == "Submit"\`]`,
  },

  // An ESCAPED backtick inside the predicate value — Appium's way of writing a
  // literal ` in an NSPredicate block. PREDICATE_REGEX must not treat it as the
  // end of the backtick block: when it did, this predicate matched NOTHING and
  // every optimizer rule routed through that regex silently skipped it.
  {
    input: `${CC}**/XCUIElementTypeCell[\`label IN {"a\\\`b"}\`]`,
    fixed: `${CC}**/XCUIElementTypeCell[\`label == "a\\\`b"\`]`,
  },
  // audit RC7 in the optimizer: AND binds tighter than OR, so merged OR blocks keep their parentheses
  {
    input: `${CC}**/*[\`name == "a" OR label == "b"\`][\`value == "c"\`]`,
    fixed: `${CC}**/*[\`(name == "a" OR label == "b") AND value == "c"\`]`,
  },
  // Multi-value IN stays untouched — semantics differ
  {
    input: `${CC}**/XCUIElementTypeButton[\`label IN {"Ok", "Okay"}\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`label IN {"Ok", "Okay"}\`]`,
  },

  // --- Rule 4: collapse **/**/ → **/ ---
  // Root double-star: **/**/ at the start collapses to **/
  {
    input: `${CC}**/**/XCUIElementTypeButton[\`name == "OK"\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`name == "OK"\`]`,
  },
  // Three consecutive **/ collapse to one
  {
    input: `${CC}**/**/**/XCUIElementTypeButton[\`name == "OK"\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`name == "OK"\`]`,
  },
  // Single **/ is untouched (no consecutive pair to collapse)
  {
    input: `${CC}**/XCUIElementTypeTable/XCUIElementTypeCell[\`name == "Row"\`]`,
    fixed: `${CC}**/XCUIElementTypeTable/XCUIElementTypeCell[\`name == "Row"\`]`,
  },

  // --- Removed rule 1 (B4): Other / Window steps without a predicate stay ---
  // `**/Window/Other/Button` also requires the Button to sit in an Other in a Window;
  // `**/Button` matched every Button (A14, seen on device in Phase 2).
  {
    input: `${CC}**/XCUIElementTypeWindow/XCUIElementTypeOther/XCUIElementTypeOther/XCUIElementTypeButton[\`name == "Submit"\`]`,
    fixed: `${CC}**/XCUIElementTypeWindow/XCUIElementTypeOther/XCUIElementTypeOther/XCUIElementTypeButton[\`name == "Submit"\`]`,
  },
  // `/Other/` is not `/**/`: a StaticText deeper in the Cell does not match
  {
    input: `${CC}**/XCUIElementTypeCell[\`name == "Account"\`]/XCUIElementTypeOther/XCUIElementTypeStaticText`,
    fixed: `${CC}**/XCUIElementTypeCell[\`name == "Account"\`]/XCUIElementTypeOther/XCUIElementTypeStaticText`,
  },
  {
    input: `${CC}XCUIElementTypeWindow/XCUIElementTypeButton`,
    fixed: `${CC}XCUIElementTypeWindow/XCUIElementTypeButton`,
  },
  {
    input: `${CC}**/XCUIElementTypeOther[\`name == "Container"\`]/XCUIElementTypeButton[\`label == "Go"\`]`,
    fixed: `${CC}**/XCUIElementTypeOther[\`name == "Container"\`]/XCUIElementTypeButton[\`label == "Go"\`]`,
  },
  {
    input: `${CC}**/XCUIElementTypeOther[\`name == "x"\`]`,
    fixed: `${CC}**/XCUIElementTypeOther[\`name == "x"\`]`,
  },

  // --- Rule 11: reorder AND conditions cheapest-first ---
  // CONTAINS (cost 4) moves after == (cost 1)
  {
    input: `${CC}**/XCUIElementTypeCell[\`label CONTAINS "due" AND name == "task_42"\`]`,
    fixed: `${CC}**/XCUIElementTypeCell[\`name == "task_42" AND label CONTAINS "due"\`]`,
  },
  // Already ordered — no change
  {
    input: `${CC}**/XCUIElementTypeCell[\`name == "x" AND label CONTAINS "y"\`]`,
    fixed: `${CC}**/XCUIElementTypeCell[\`name == "x" AND label CONTAINS "y"\`]`,
  },
  // OR predicate — left untouched (reordering across OR changes precedence)
  {
    input: `${CC}**/XCUIElementTypeCell[\`label CONTAINS "due" OR name == "x"\`]`,
    fixed: `${CC}**/XCUIElementTypeCell[\`label CONTAINS "due" OR name == "x"\`]`,
  },
  // Three conditions sorted: == (1) < BEGINSWITH (2) < CONTAINS (4)
  {
    input: `${CC}**/XCUIElementTypeCell[\`label CONTAINS "due" AND name == "id" AND title BEGINSWITH "Q"\`]`,
    fixed: `${CC}**/XCUIElementTypeCell[\`name == "id" AND title BEGINSWITH "Q" AND label CONTAINS "due"\`]`,
  },

  // --- Rule 8: strip redundant type == when chain node already specifies that type ---
  // type == leading — stripped
  {
    input: `${CC}**/XCUIElementTypeButton[\`type == "XCUIElementTypeButton" AND name == "OK"\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`name == "OK"\`]`,
  },
  // type == trailing — stripped
  {
    input: `${CC}**/XCUIElementTypeButton[\`name == "OK" AND type == "XCUIElementTypeButton"\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`name == "OK"\`]`,
  },
  // type == is the only condition — bracket removed entirely
  {
    input: `${CC}**/XCUIElementTypeButton[\`type == "XCUIElementTypeButton"\`]`,
    fixed: `${CC}**/XCUIElementTypeButton`,
  },
  // Different type in predicate — not touched (e.g. a deliberate cross-type check)
  {
    input: `${CC}**/XCUIElementTypeButton[\`type == "XCUIElementTypeStaticText" AND name == "OK"\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`type == "XCUIElementTypeStaticText" AND name == "OK"\`]`,
  },

  // --- Removed rule 7 (B4): visible stays on the step it tests ---
  // Visibility of an ancestor and of its descendant are independent (A16, seen on
  // device in Phase 2: the Cell is visible, its Button is not).
  {
    input: `${CC}**/XCUIElementTypeTable[\`visible == 1\`]/XCUIElementTypeCell/XCUIElementTypeButton[\`name == "Submit"\`]`,
    fixed: `${CC}**/XCUIElementTypeTable[\`visible == 1\`]/XCUIElementTypeCell/XCUIElementTypeButton[\`name == "Submit"\`]`,
  },
  {
    input: `${CC}**/XCUIElementTypeTable[\`visible == 1\`]/XCUIElementTypeButton`,
    fixed: `${CC}**/XCUIElementTypeTable[\`visible == 1\`]/XCUIElementTypeButton`,
  },
  {
    input: `${CC}**/XCUIElementTypeCell[\`visible == true\`]/XCUIElementTypeButton`,
    fixed: `${CC}**/XCUIElementTypeCell[\`visible == true\`]/XCUIElementTypeButton`,
  },
  // Other rules still work around it: merge and reorder on the intermediate step
  {
    input: `${CC}**/XCUIElementTypeCell[\`visible == 1\`][\`name CONTAINS "a"\`]/XCUIElementTypeButton[\`name == "a" OR label == "b"\`]`,
    fixed: `${CC}**/XCUIElementTypeCell[\`visible == 1 AND name CONTAINS "a"\`]/XCUIElementTypeButton[\`name == "a" OR label == "b"\`]`,
  },
  {
    input: `${CC}**/XCUIElementTypeButton[\`visible == 1 AND name == "OK"\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`visible == 1 AND name == "OK"\`]`,
  },

  // --- Rule 6: merge adjacent backtick predicate blocks on the same step ---
  // Two backtick blocks merged with AND (acceptance-criteria case)
  {
    input: `${CC}**/XCUIElementTypeCell[\`name == "x"\`][\`visible == 1\`]`,
    fixed: `${CC}**/XCUIElementTypeCell[\`name == "x" AND visible == 1\`]`,
  },
  // Three consecutive backtick blocks merged into one
  {
    input: `${CC}**/XCUIElementTypeCell[\`name == "x"\`][\`visible == 1\`][\`enabled == 1\`]`,
    fixed: `${CC}**/XCUIElementTypeCell[\`name == "x" AND visible == 1 AND enabled == 1\`]`,
  },
  // Backtick + numeric index — left unmerged (acceptance-criteria case)
  {
    input: `${CC}**/XCUIElementTypeCell[\`name == "x"\`][2]`,
    fixed: `${CC}**/XCUIElementTypeCell[\`name == "x"\`][2]`,
  },
  // Numeric index + backtick — left unmerged
  {
    input: `${CC}**/XCUIElementTypeCell[2][\`name == "x"\`]`,
    fixed: `${CC}**/XCUIElementTypeCell[2][\`name == "x"\`]`,
  },
  // Non-consecutive backtick blocks (index between them) — not merged across index
  {
    input: `${CC}**/XCUIElementTypeCell[\`name == "x"\`][2][\`visible == 1\`]`,
    fixed: `${CC}**/XCUIElementTypeCell[\`name == "x"\`][2][\`visible == 1\`]`,
  },
  // Single backtick predicate — no-op (fixed point)
  {
    input: `${CC}**/XCUIElementTypeCell[\`name == "x"\`]`,
    fixed: `${CC}**/XCUIElementTypeCell[\`name == "x"\`]`,
  },
  // Lone index bracket — no-op (fixed point)
  {
    input: `${CC}**/XCUIElementTypeCell[2]`,
    fixed: `${CC}**/XCUIElementTypeCell[2]`,
  },
  // Multi-step: only the step with two backtick blocks is merged
  {
    input: `${CC}**/XCUIElementTypeTable/XCUIElementTypeCell[\`name == "row"\`][\`visible == 1\`]`,
    fixed: `${CC}**/XCUIElementTypeTable/XCUIElementTypeCell[\`name == "row" AND visible == 1\`]`,
  },

  // --- `/**/` separator must survive every rule that re-parses the chain. ---
  // Regression: parseChainSteps consumed the `/` then broke on `**/`, emitting
  // an empty node that was discarded — so the `/` was silently dropped and
  // `Table/**/Cell` came back as `Table**/Cell`, still reported valid.
  {
    input: `${CC}**/XCUIElementTypeTable/**/XCUIElementTypeCell`,
    fixed: `${CC}**/XCUIElementTypeTable/**/XCUIElementTypeCell`,
  },
  // …and while mergeSiblingPredicates rewrites the same chain.
  {
    input: `${CC}**/XCUIElementTypeTable/**/XCUIElementTypeCell[\`a == "1"\`][\`b == "2"\`]`,
    fixed: `${CC}**/XCUIElementTypeTable/**/XCUIElementTypeCell[\`a == "1" AND b == "2"\`]`,
  },
  // …and while a predicate on the step before the gap is left in place.
  {
    input: `${CC}**/XCUIElementTypeTable[\`visible == 1\`]/**/XCUIElementTypeCell/XCUIElementTypeButton[\`name == "OK"\`]`,
    fixed: `${CC}**/XCUIElementTypeTable[\`visible == 1\`]/**/XCUIElementTypeCell/XCUIElementTypeButton[\`name == "OK"\`]`,
  },
  // Multiple gaps in one chain.
  {
    input: `${CC}**/XCUIElementTypeTable/**/XCUIElementTypeCell/**/XCUIElementTypeButton`,
    fixed: `${CC}**/XCUIElementTypeTable/**/XCUIElementTypeCell/**/XCUIElementTypeButton`,
  },

  // --- Rule 11 costs the operator, not the data. ---
  // Regression: `\bLIKE\b` was tested against the whole condition, so a value
  // containing the word LIKE was costed 5 and sorted last instead of first.
  {
    input: `${CC}**/XCUIElementTypeButton[\`name CONTAINS "z" AND label == "I LIKE it"\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`label == "I LIKE it" AND name CONTAINS "z"\`]`,
  },
  {
    input: `${CC}**/XCUIElementTypeButton[\`name MATCHES "^a" AND label == "we CONTAINS it"\`]`,
    fixed: `${CC}**/XCUIElementTypeButton[\`label == "we CONTAINS it" AND name MATCHES "^a"\`]`,
  },
];

// =====================================================================
// RUNNER
// =====================================================================
let passed = 0;
let failed = 0;
const fail = (msg) => { failed++; console.error(`❌ ${msg}`); };
const ok = () => { passed++; };

console.log('— CONVERT —');
for (const [xpath, expect] of CONVERT_CASES) {
  const r = run(xpath), { status } = r;
  const got = chainOf(r);
  if (got === expect) ok();
  else fail(`CONVERT ${xpath}\n     expected: ${expect}\n     got:      ${got}  (status: ${status})`);
}

console.log('— SKIP —');
for (const [xpath, why] of SKIP_CASES) {
  const r = run(xpath);
  // Every one says why.
  if (r.reason && r.reason.message && r.locator === undefined) ok();
  else fail(`SKIP (${why}) ${xpath}\n     expected: a reason and no locator\n     got:      ${JSON.stringify(r)}`);
}
for (const [xpath, why] of [
  ['//*[@name="x"]/following-sibling::*[1]', /^following-sibling axis has no class chain form$/],
  ['//XCUIElementTypeCell/parent::*', /^parent axis has no class chain form$/],
  ['//XCUIElementTypeCell/attribute::name', /^attribute axis has no class chain form$/],
  ['//XCUIElementTypeCell[count(*)>1]', /^count\(\) has no class chain form here$/],
  ['(//XCUIElementTypeCell[1])[last()]', /^grouped last\(\) over an inner index$/],
  ['(//*[@name="x"]/following-sibling::*)[2]', /^following-sibling axis/],
  ['(//XCUIElementTypeButton[2])[3]', /^grouped position over an inner index/],
  ['./XCUIElementTypeButton', /^not an absolute XPath/],
  // a step after a grouped (…)[n] is not a relative XPath: the reason names the group
  ['(//XCUIElementTypeCell)[1]/XCUIElementTypeButton', /^a path after a grouped \(…\)\[n\]/],
  ['(//XCUIElementTypeCell)[1]//XCUIElementTypeButton', /^a path after a grouped \(…\)\[n\]/],
  ['//android.widget.Button', /^Android class name/],
  ['//XCUIElementTypeButton[`name == "x"`]', /^backtick outside a quoted value/],
  ['//XCUIElementTypeButton[replace(@name, "a", "b")="c"]', /^Leftover XPath syntax detected \(XPath function replace\(\)\)/],
]) {
  const res = run(xpath);
  if (why.test(res.reason?.message || '')) ok();
  else fail(`SKIP REASON ${xpath}\n     expected: ${why}\n     got:      status=${res.status} reason=${res.reason?.message}`);
}

// RC-D3: a numeric comparison on text says why it is skipped.
for (const xpath of ['//XCUIElementTypeButton[@value>5]', '//XCUIElementTypeSlider[@value>="0.5"]']) {
  const res = run(xpath);
  if (/doubleValue reads "10abc" as 10/.test(res.reason?.message || '')) ok();
  else fail(`SKIP REASON ${xpath}\n     expected: the doubleValue reason\n     got:      status=${res.status} reason=${res.reason?.message}`);
}

// C2 c2-axes: the forms of `descendant::` / `ancestor::` with no `$…$` form say why.
for (const [xpath, why] of [
  ['//XCUIElementTypeCell[descendant::XCUIElementTypeCell]', /would also match the element itself/],
  ['//*[descendant::XCUIElementTypeButton]', /would also match the element itself/],
  ['//XCUIElementTypeCell[descendant::*]', /would also match the element itself/],
  ['//XCUIElementTypeCell[descendant::XCUIElementTypeButton[2]]', /path in predicate/],
  ['//XCUIElementTypeCell[descendant::XCUIElementTypeButton/XCUIElementTypeButton]', /path in predicate/],
  ['//XCUIElementTypeButton[@name="x"]/ancestor::XCUIElementTypeButton', /same type on both steps.*RC-D2/],
  ['//*[@name="x"]/ancestor::XCUIElementTypeCell', /RC-D2/],
  ['//XCUIElementTypeButton[@name="x"]/ancestor::*', /RC-D2/],
  ['//XCUIElementTypeButton[@name="x"]/ancestor::XCUIElementTypeAny', /RC-D2/],
  ['//XCUIElementTypeButton[@name="x"]/ancestor::XCUIElementTypeCell[1]', /ancestor:: step with a predicate, an index/], // R04
  ['//XCUIElementTypeButton[@name="x"]/ancestor::XCUIElementTypeCell[@name="c"]', /ancestor:: step with a predicate, an index/],
  ['//XCUIElementTypeButton/ancestor::XCUIElementTypeCell/XCUIElementTypeButton', /a further path/],
  ['//XCUIElementTypeButton[2]/ancestor::XCUIElementTypeCell', /ancestor:: step: path in predicate/],
  ['//XCUIElementTypeButton[@a="1"][@name="2"]/ancestor::XCUIElementTypeCell', /ancestor:: step: path in predicate/],
  ['//XCUIElementTypeTable//XCUIElementTypeButton/ancestor::XCUIElementTypeCell', /single \/\/Type step/],
  ['//XCUIElementTypeButton/ancestor::XCUIElementTypeApplication', /the root/],
  ['//XCUIElementTypeFoo/ancestor::XCUIElementTypeCell', /non-iOS element type/],
  ['.//XCUIElementTypeButton[@name="x"]/ancestor::XCUIElementTypeCell', /context node/],
]) {
  const res = run(xpath);
  if (why.test(res.reason?.message || '')) ok();
  else fail(`SKIP REASON ${xpath}\n     expected: skip, reason ${why}\n     got:      status=${res.status} locator=${res.locator} reason=${res.reason?.message}`);
}
// C2 c2-functions: forms with no exact chain, or not checked on the device, say why.
for (const [xpath, why] of [
  ['//*[normalize-space(@label)="a b"]', /normalize-space\(\).*no-break space/], // C06
  ['//XCUIElementTypeButton[string-length(@label)>3]', /string-length\(\).*UTF-16/], // C07
  ['//*[matches(@name,"a","s")]', /flags "s"/],
  ['//*[matches(@name,"a","im")]', /flags "im"/],
  ['//*[matches(@name,"a",$f)]', /flags .* not a plain literal/],
  ['//*[matches(@name,"a b")]', /literal space.*U\+00A0/],
  ['//*[matches(@name,"^a\tb")]', /literal space/],
  ['//*[matches(@name,"a(")]', /not a valid regular expression/],
  ['//*[matches(@name,"a*")]', /matches the empty string/],
  ['//*[matches(@name,"^$")]', /matches the empty string/],
  ['//*[matches(@name,"")]', /empty matches\(\) pattern/],
  ['//*[matches(@name,"${p}")]', /built at runtime/],
  ['//*[matches(@name,"a\\$")]', /host-language escape/],
  ['//*[matches(@name,\\"a\\")]', /not a plain string literal/],
  ['//*[matches(@name)]', /1 arguments/],
  ['//*[matches(@name,"a"]', /never closed/],
  ['//*[matches(text(),"a")]', /not a single @attribute/],
  ['//*[matches(.,"a")]', /not a single @attribute/],
  ['//*[matches(@enabled,"t")]', /@enabled is a boolean/],
  ['//*[matches(@x,"1")]', /@x is a number/],
  ['//*[matches(@text,"a")]', /@text is not a WDA attribute/],
  ['//*[lower-case(@label)="äb"]', /non-ASCII literal/],
  ['//*[lower-case(@label)="AB"]', /never gives "AB"/],
  ['//*[lower-case(@label)=""]', /empty/],
  // Phase 7 stage 3 (device): an empty needle is always true in XPath, never in NSPredicate
  ['//XCUIElementTypeCell[contains(@traits, "")]', /contains\(…, ""\) is always true/],
  ['//XCUIElementTypeButton[contains(@name, \'\')]', /CONTAINS "" never matches/],
  ['//XCUIElementTypeButton[starts-with(@value, "")]', /BEGINSWITH "" never matches/],
  ['//XCUIElementTypeTextField[contains(text(), "")]', /always true/],
  ['//*[@name="a" and contains(@label,\\"\\")]', /always true/],
  ['//*[lower-case(@label)!="ab"]', /lower-case\(\) other than/],
  ['//*[lower-case(@enabled)="true"]', /@enabled is a boolean/],
  ['//*[lower-case(@index)="1"]', /@index is a number/],
  ['//*[contains(upper-case(@label),"ab")]', /never gives "ab"/],
  ['//*[contains(upper-case(@label),"ÄB")]', /non-ASCII literal/],
  ['//*[contains(lower-case(@label),"ab")]', /not checked on the device/],
  ['//*[contains(translate(@label,"AB","ab"),"ab")]', /not checked on the device/],
  ['//*[contains(translate(@label,"ABCDEFGHIJKLMNOPQRSTUVWXYZ","abcdefghijklmnopqrstuvwxyz"),"AB")]', /never gives "AB"/],
  ['//*[upper-case(@label)="AB"]', /upper-case\(\) outside contains/],
  ['//*[translate(@label,"a","b")="b"]', /translate\(\) outside contains/],
  ['//XCUIElementTypeButton[not(normalize-space(@label)="a")]', /normalize-space/],
  ['//XCUIElementTypeButton[@name="a" or matches(@name,"a b")]', /literal space/],
  // WDA's class chain parser ends a $…$ block at any `$`, even inside a string literal
  ['//XCUIElementTypeCell[.//XCUIElementTypeButton[matches(@name,"a$")]]', /\$ inside a descendant predicate/],
  ['//XCUIElementTypeCell[.//XCUIElementTypeButton[@name="a$b"]]', /\$ inside a descendant predicate/],
  // an interpolation without quotes is not a value the chain can carry: `name != nil=${id}` was the result
  ['//*[@name=${id}]', /unquoted interpolation in a comparison/],
  ['//XCUIElementTypeButton[@label = ${text} and @enabled="true"]', /unquoted interpolation in a comparison/],
  ['//XCUIElementTypeButton[@name!=${id}]', /unquoted interpolation in a comparison/],
]) {
  const res = run(xpath);
  if (why.test(res.reason?.message || '')) ok();
  else fail(`SKIP REASON ${xpath}\n     expected: skip, reason ${why}\n     got:      status=${res.status} locator=${res.locator} reason=${res.reason?.message}`);
}
// A ${…} in a $…$ block is replaced by the host language before WDA parses the chain.
{
  const res = run('//XCUIElementTypeCell[.//XCUIElementTypeButton[@name="${n}"]]');
  if (chainOf(res) === `${CC}**/XCUIElementTypeCell[$type == "XCUIElementTypeButton" AND name == "\${n}"$]`) ok();
  else fail(`CONVERT \${…} in a descendant predicate\n     got: ${res.status} ${res.locator}`);
}
// Still skipped by the axis gates: ancestor-or-self::, descendant-or-self::, parent::, `..`.
for (const xpath of [
  '//XCUIElementTypeButton[@name="x"]/ancestor-or-self::XCUIElementTypeCell',
  '//XCUIElementTypeCell[descendant-or-self::XCUIElementTypeButton]',
  '//XCUIElementTypeCell[@name="a" and descendant::XCUIElementTypeButton]',
  '//XCUIElementTypeButton/parent::XCUIElementTypeCell', // R03
  '//XCUIElementTypeButton/..', // R02
]) {
  const res = run(xpath);
  if (res.reason && res.locator === undefined) ok();
  else fail(`SKIP ${xpath}\n     expected: skip+unchanged\n     got:      status=${res.status} locator=${res.locator}`);
}

// RC-D1: a grouped position is converted, but WDA counts class chain matches in
// XCTest query order (breadth-first) and XPath in document order. E01: `[n]` on a step
// counts inside each parent in XPath, over all matches in a chain. Both are `close`.
console.log('— WARNINGS —');
const APP = '/XCUIElementTypeApplication/XCUIElementTypeWindow';
// [xpath, warnings (one pattern each), findElement]
for (const [xpath, warnings, findElement] of [
  ['(//XCUIElementTypeButton)[2]', [/^grouped position/], false], // E02
  ['(.//XCUIElementTypeButton)[2]', [/^grouped position/], false],
  ['(//XCUIElementTypeOther[@name="row"])[${index}]', [/^grouped position/], false],
  ['(//XCUIElementTypeStaticText/child::XCUIElementTypeStaticText[2])[1]', [/^position \[n\]/, /^grouped position/], false], // outer [1] dropped
  ['(//*[contains(@name, "Balance,")]/child::*[2])[${transaction}]', [/^position \[n\]/, /^grouped position/], false], // outer index moved to the parent
  ['(//XCUIElementTypeButton)[last()]', [/^grouped position/], false], // E05
  ['(//XCUIElementTypeButton)[last()-1]', [/^grouped position/], false], // E06
  ['(//XCUIElementTypeButton[@name="OK"])', [], true],
  ['//XCUIElementTypeButton[@name="OK"]', [], true],
  // checked in mini-WDA on 400 random trees: the first element of the last step's [1] is the same, any other can differ
  ['//XCUIElementTypeButton[2]', [/^position \[n\]/], false], // E01
  ['//XCUIElementTypeButton[1]', [/^position \[n\]/], true],
  ['//XCUIElementTypeOther[@name="a"]/XCUIElementTypeButton[1]', [/^position \[n\]/], true],
  ['//XCUIElementTypeOther[1]/XCUIElementTypeButton', [/^position \[n\]/], false],
  ['//XCUIElementTypeOther[1]/XCUIElementTypeButton[1]', [/^position \[n\]/], false],
  // one parent at every step: both count the same elements
  [`${APP}[2]`, [], true],
  [`${APP}[1]/XCUIElementTypeOther[2]/XCUIElementTypeButton[@name="a"][1]`, [], true],
  [`/${APP}[1]/XCUIElementTypeOther[2]`, [], true],
  [`${APP}[1]/XCUIElementTypeOther/XCUIElementTypeOther[2]`, [/^position \[n\]/], false],
  [`${APP}[1]//XCUIElementTypeOther[2]`, [/^position \[n\]/], false],
  [`${APP}[0]`, [/^position \[n\]/], false], // XPath finds nothing, a chain's [0] is all matches
  // not in the page source, so the XPath finds nothing: B08, C03
  ['//XCUIElementTypeButton[@selected="true"]', [/^@selected is not in the page source/], false],
  ['//XCUIElementTypeButton[text()="a"]', [/^text\(\)/], false],
  ['//XCUIElementTypeButton[text()="a"][1]', [/^position \[n\]/, /^text\(\)/], false],
  ['//XCUIElementTypeButton[@label="text() @selected"]', [], true],
]) {
  const r = run(xpath);
  const want = warnings.length ? 'close' : 'exact';
  if (r.status === want && r.findElement === findElement && r.warnings.length === warnings.length && warnings.every((w, i) => w.test(r.warnings[i]))) ok();
  else fail(`WARNING ${xpath}\n     expected: ${want}, findElement ${findElement}, ${warnings.join(' ')}\n     got:      ${JSON.stringify(r)}`);
}

// A plain value (the default) has no escapes of a host language: a backslash is a character, whatever follows it.
console.log('— PLAIN VALUE —');
for (const [xpath, locator] of [
  ['//*[@name="C:\\"]', '**/*[`name == "C:\\\\"`]'],
  ['//*[@name="\\u0041"]', '**/*[`name == "\\\\u0041"`]'],
  ['//*[@name="C:\\dir"]', '**/*[`name == "C:\\\\dir"`]'],
  ['//*[@label="a\nb"]', '**/*[`label == "a\\nb"`]'],
]) {
  const r = convert(xpath);
  if (r.status === 'exact' && r.locator === locator) ok();
  else fail(`PLAIN ${xpath}\n     expected: ${locator}\n     got:      ${JSON.stringify(r)}`);
}
for (const [xpath, status, code] of [
  ['-ios class chain:**/XCUIElementTypeButton', 'ignored', 'already-converted'],
  ['//android.widget.Button', 'ignored', 'other-platform'],
  ['login_button', 'ignored', 'not-xpath'],
  ['//XCUIElementTypeButton[@name="a"', 'unsupported', 'invalid-xpath'],
  ['./XCUIElementTypeButton', 'unsupported', 'no-equivalent'],
  ['//XCUIElementTypeButton[replace(@name, "a", "b")="c"]', 'unsupported', 'check-failed'],
]) {
  const r = convert(xpath);
  if (r.status === status && r.reason.code === code) ok();
  else fail(`CODE ${xpath}\n     expected: ${status} ${code}\n     got:      ${JSON.stringify(r)}`);
}

console.log('— LINT —');
for (const { chain, valid, fixed } of LINT_CASES) {
  const res = validateAndFixClassChain(chain);
  const wantFixed = fixed === undefined ? chain : fixed;
  if (res.valid === valid && (!valid || res.fixedLocator === wantFixed)) ok();
  else fail(`LINT ${chain}\n     expected: valid=${valid} fixed=${wantFixed}\n     got:      valid=${res.valid} fixed=${res.fixedLocator} reason=${res.reason?.message}`);
}

// checkChain judges the converter's own output: it rewrites nothing, so leftover XPath syntax
// is reported where validateAndFixClassChain would heal it (an existing chain in code).
console.log('— CHECK (no healing) —');
for (const [chain, valid, why] of [
  [`${CC}**/Cell[\`name == "a"\`]`, true],
  [`${CC}**/Cell[\`@name == "a"\`]`, false, /XPath attribute or path/],
  [`${CC}**/Cell[\`contains(name, "a")\`]`, false, /XPath function contains\(\)/],
  [`${CC}**/Cell[\`enabled == "true"\`]`, true],
  [`${CC}**/Cell[\`name == "a"`, false, /Unbalanced/],
]) {
  const res = checkChain(chain);
  if (res.valid !== valid) fail(`CHECK ${chain}\n     expected: valid=${valid}\n     got:      valid=${res.valid} reason=${res.reason}`);
  else if (valid && res.fixedLocator !== chain) fail(`CHECK ${chain}\n     expected: unchanged\n     got:      ${res.fixedLocator}`);
  else if (why && !why.test(res.reason || '')) fail(`CHECK ${chain}\n     expected reason: ${why}\n     got:             ${res.reason}`);
  else ok();
}
for (const [chain, want] of [
  [`${CC}**/*[\`type == "XCUIElementTypeButton" AND label == "a"\`]`, `${CC}**/XCUIElementTypeButton[\`label == "a"\`]`],
  [`**/*[\`type == "XCUIElementTypeButton"\`]`, '**/XCUIElementTypeButton'],
  [`${CC}**/*[\`type == "XCUIElementTypeButton" OR label == "a"\`]`, `${CC}**/*[\`type == "XCUIElementTypeButton" OR label == "a"\`]`],
  [`${CC}**/*[\`type CONTAINS "XCUIElementTypeText"\`]`, `${CC}**/*[\`type CONTAINS "XCUIElementTypeText"\`]`], // matches TextField and TextView too
  // a type test inside a quoted value is data: nothing is cut out of the string
  [`${CC}**/*[\`label == "a type == \\"XCUIElementTypeButton\\" b"\`]`, `${CC}**/*[\`label == "a type == \\"XCUIElementTypeButton\\" b"\`]`],
  [`${CC}**/*[\`label == "type == 'XCUIElementTypeButton'"\`]`, `${CC}**/*[\`label == "type == 'XCUIElementTypeButton'"\`]`],
  [`${CC}**/*[\`label == \\"type == 'XCUIElementTypeButton'\\"\`]`, `${CC}**/*[\`label == \\"type == 'XCUIElementTypeButton'\\"\`]`], // JSON-escaped quotes
  // the real type test after such a value still collapses
  [`${CC}**/*[\`label == 'type == "XCUIElementTypeButton"' AND type == "XCUIElementTypeButton"\`]`, `${CC}**/XCUIElementTypeButton[\`label == 'type == "XCUIElementTypeButton"'\`]`],
  [`${CC}**/*[\`label == "type == 'XCUIElementTypeCell'" AND type == "XCUIElementTypeButton"\`]`, `${CC}**/XCUIElementTypeButton[\`label == "type == 'XCUIElementTypeCell'"\`]`],
  // an OR right after a closing quote is still an OR: the type test stays
  [`${CC}**/*[\`name == "x"OR type == "XCUIElementTypeButton"\`]`, `${CC}**/*[\`name == "x"OR type == "XCUIElementTypeButton"\`]`],
  [`${CC}**/*[\`name == 'x'OR type == "XCUIElementTypeButton"\`]`, `${CC}**/*[\`name == 'x'OR type == "XCUIElementTypeButton"\`]`],
  [`${CC}**/*[\`type == "XCUIElementTypeButton"OR name == "x"\`]`, `${CC}**/*[\`type == "XCUIElementTypeButton"OR name == "x"\`]`],
  // && is AND: the type test moves out and no operator is left behind
  [`${CC}**/*[\`type == "XCUIElementTypeButton" && name == "a"\`]`, `${CC}**/XCUIElementTypeButton[\`name == "a"\`]`],
  [`${CC}**/*[\`name == "a" && type == "XCUIElementTypeButton"\`]`, `${CC}**/XCUIElementTypeButton[\`name == "a"\`]`],
  [`${CC}**/*[\`name == "a" && type == "XCUIElementTypeButton" && label == "b"\`]`, `${CC}**/XCUIElementTypeButton[\`name == "a" AND label == "b"\`]`],
  [`${CC}**/*[\`name == "a" AND type == "XCUIElementTypeButton" && label == "b"\`]`, `${CC}**/XCUIElementTypeButton[\`name == "a" AND label == "b"\`]`],
  [`${CC}**/*[\`type == "XCUIElementTypeButton" && name == "a && b"\`]`, `${CC}**/XCUIElementTypeButton[\`name == "a && b"\`]`],
  [`${CC}**/*[\`type == "XCUIElementTypeButton" && name == "a"\`]`.replace(/`/g, '\\`'), `${CC}**/XCUIElementTypeButton[\\\`name == "a"\\\`]`], // escaped backticks (JS template literal)
  [`${CC}**/*[\`type == "XCUIElementTypeButton" && name == "a" || label == "b"\`]`, `${CC}**/*[\`type == "XCUIElementTypeButton" && name == "a" || label == "b"\`]`], // a top-level || keeps the type test
]) {
  const got = collapseWildcardTypes(chain);
  if (got === want) ok();
  else fail(`COLLAPSE ${chain}\n     expected: ${want}\n     got:      ${got}`);
}
// healing an existing chain upper-cases lower-case keywords inside the backtick block too,
// as it already did inside `$…$`; text in quoted values is left as it is
for (const [chain, want] of [
  [`${CC}**/XCUIElementTypeButton[\`name == "a" and label contains "b"\`]`, `${CC}**/XCUIElementTypeButton[\`name == "a" AND label CONTAINS "b"\`]`],
  [`${CC}**/XCUIElementTypeButton[\`not (name beginswith "a")\`]`, `${CC}**/XCUIElementTypeButton[\`NOT (name BEGINSWITH "a")\`]`],
  [`${CC}**/XCUIElementTypeButton[\`label == "a and b" or name == 'c or d'\`]`, `${CC}**/XCUIElementTypeButton[\`label == "a and b" OR name == 'c or d'\`]`],
  [`${CC}**/XCUIElementTypeCell[$type == "XCUIElementTypeButton" and name == "x"$]`, `${CC}**/XCUIElementTypeCell[$type == "XCUIElementTypeButton" AND name == "x"$]`],
  // a `${…}` interpolation is code in the host language (Kotlin, JS): nothing in it changes
  [`${CC}**/XCUIElementTypeCell[\`name == \${ids.contains(x)} and label == "a"\`]`, `${CC}**/XCUIElementTypeCell[\`name == \${ids.contains(x)} AND label == "a"\`]`],
  [`${CC}**/XCUIElementTypeCell[\`name == \${i or 0}\`]`, `${CC}**/XCUIElementTypeCell[\`name == \${i or 0}\`]`],
  [`${CC}**/XCUIElementTypeCell[\`name == \${f({ a: "x" }) or b} and label == "c"\`]`, `${CC}**/XCUIElementTypeCell[\`name == \${f({ a: "x" }) or b} AND label == "c"\`]`], // nested braces
]) {
  const res = validateAndFixClassChain(chain);
  if (res.valid && res.fixedLocator === want) ok();
  else fail(`HEAL ${chain}\n     expected: ${want}\n     got:      ${res.fixedLocator}  (valid=${res.valid}, reason=${res.reason})`);
}
// Without healing the converter path keeps `heal: false` all the way through the optimizer.
{
  const legacy = `${CC}**/Cell[\`@name == "a"\`]`;
  const healed = optimizeClassChain(legacy);
  const strict = optimizeClassChain(legacy, { heal: false });
  if (healed.valid && !strict.valid) ok();
  else fail(`OPTIMIZE heal option\n     healed: ${JSON.stringify(healed)}\n     strict: ${JSON.stringify(strict)}`);
}

// lib/lexer.js: the one scan that knows quotes and predicate brackets.
console.log('— LEXER —');
for (const [text, ch, want] of [
  ['//A|//B', '|', [3]],
  ['//A[@l="a|b"]|//B', '|', [13]],        // a | inside a value is not top-level
  ['//A[.//B|.//C]', '|', []],             // nor one inside a predicate
  ["//A[@l='a/b']/B", '/', [0, 1, 13]],
  ['//A[`x/y`]/B', '/', [0, 1, 10]],        // a backtick quotes too
  ['//A[@l="a[1"]/B', '/', [0, 1, 13]],    // a [ inside a quote does not open a predicate
  ['//A]/B', '/', [0, 1]],                 // a stray ] leaves depth -1, so the later / is not top-level
]) {
  const got = topLevelIndexes(text, ch);
  if (JSON.stringify(got) === JSON.stringify(want)) ok();
  else fail(`LEXER topLevelIndexes(${JSON.stringify(text)}, ${ch})\n     expected: ${JSON.stringify(want)}\n     got:      ${JSON.stringify(got)}`);
}
{
  const kinds = [];
  walk('a"b"[c]', (c, i, depth, kind) => { kinds.push(`${c}${depth}${kind}`); });
  const want = ['a00', '"01', 'b02', '"01', '[00', 'c10', ']10'];
  if (JSON.stringify(kinds) === JSON.stringify(want)) ok();
  else fail(`LEXER walk kinds\n     expected: ${want}\n     got:      ${kinds}`);
  let seen = 0;
  walk('abc', () => ++seen === 2);
  if (seen === 2) ok(); else fail(`LEXER walk should stop when visit returns true, visited ${seen}`);
}

// walk: the depth it ends at, a stop, and the quote characters it is given.
for (const [name, got, want] of [
  ['balanced brackets end at 0', walk('[a][b]', () => false), 0],
  ['an open [ ends at 1', walk('[a', () => false), 1],
  ['a stray ] ends at -1', walk('a]', () => false), -1],
  ['a [ inside a quote is not counted', walk('"[" ', () => false), 0],
  ['stopping returns null', walk('abc', () => true), null],
  ['default quotes include the backtick', walk('`[`', () => false), 0],
  ['without the backtick it is plain text', walk('`[`', () => false, '"\''), 1],
]) {
  if (got === want) ok();
  else fail(`LEXER walk ${name}\n     expected: ${want}\n     got:      ${got}`);
}
// A lone backtick in a grouped locator must not hide the closing paren: the backtick gate
// still names it (convertXpath runs unwrapGrouped before that gate).
for (const x of ['(//XCUIElementTypeButton[@label="Taka`"])[1]', '(//XCUIElementTypeButt`on[@label="Taka"])[1]']) {
  const r = run(x);
  const quoted = x.includes('Taka`"');
  if (quoted ? r.locator : /^backtick outside a quoted value/.test(r.reason?.message || '')) ok();
  else fail(`GROUPED backtick ${x}\n     got: ${JSON.stringify(r)}`);
}

console.log('— TOKENIZER —');
const tokenChecks = [
  ['//Cell[@name="a/b"]/Text', ['//', 'Cell[@name="a/b"]', '/', 'Text']],
  ['//a/b//c', ['//', 'a', '/', 'b', '//', 'c']],
  ['//*[@name="x/y" and @label="p/q"]', ['//', '*[@name="x/y" and @label="p/q"]']],
];
for (const [input, expect] of tokenChecks) {
  const got = tokenizeXpath(input).filter(t => t.length > 0);
  if (JSON.stringify(got) === JSON.stringify(expect)) ok();
  else fail(`TOKENIZER ${input}\n     expected: ${JSON.stringify(expect)}\n     got:      ${JSON.stringify(got)}`);
}

console.log('— DETECT —');
for (const [str, shouldMatch] of DETECT_CASES) {
  const got = isLikelyIosLocator(str);
  if (got === shouldMatch) ok();
  else fail(`DETECT ${str}\n     expected: ${shouldMatch}\n     got:      ${got}`);
}

console.log('— NON-STRING INPUT —');
// a library caller may pass null / undefined / a number: a skip or false, never a TypeError
for (const v of [null, undefined, 42]) {
  const input = (name, fn, check) => {
    let got;
    try { got = fn(v); } catch (e) { got = `throws ${e.message}`; }
    if (check(got)) ok();
    else fail(`NON-STRING ${name}(${String(v)})\n     got: ${JSON.stringify(got)}`);
  };
  input('convert', convert, r => r && r.status === 'ignored' && r.reason.code === 'not-xpath' && /^not a string/.test(r.reason.message));
  input('validateAndFixClassChain', validateAndFixClassChain, r => r && r.valid === false && r.fixedLocator === null && /^not a string/.test(r.reason));
  input('optimizeClassChain', optimizeClassChain, r => r && r.valid === false && r.fixedLocator === null && /^not a string/.test(r.reason));
  input('isLikelyIosLocator', isLikelyIosLocator, r => r === false);
}

console.log('— OPTIMIZE: XPath path —');
for (const { xpath, optimized } of OPTIMIZE_CASES) {
  const opt = run(xpath, { optimize: true });
  if (chainOf(opt) === optimized) ok();
  else fail(`OPTIMIZE ${xpath}\n     expected: ${optimized}\n     got:      ${opt.locator}  (status: ${opt.status})`);
}

console.log('— OPTIMIZE: existing chain —');
for (const { input, fixed } of OPTIMIZE_CHAIN_CASES) {
  const res = optimizeClassChain(input);
  if (res.valid && res.fixedLocator === fixed) ok();
  else fail(`OPTIMIZE CHAIN ${input}\n     expected: ${fixed}\n     got:      ${res.fixedLocator}  (valid=${res.valid}, reason=${res.reason})`);
}

// =====================================================================
// REGEX SAFETY — both scanning regexes previously had two ways to match the
// same character, so a run of them backtracked exponentially and the scan hung
// on ordinary files. Each of these completed in ~20s+ before the fix.
// =====================================================================
console.log('— REGEX SAFETY —');
{
  const { join } = require('path');
  // Run each probe in a child process with a hard timeout. Backtracking that
  // has gone exponential does not return slowly — it does not return at all,
  // so an in-process timing assertion would hang the suite instead of failing
  // it. execFileSync throws on timeout, turning a hang into a clean failure.
  const { execFileSync } = require('child_process');
  const budgetMs = 5000;

  const probe = (label, script) => {
    try {
      execFileSync(process.execPath, ['-e', script], { timeout: budgetMs, stdio: 'pipe' });
      ok();
    } catch (e) {
      const why = e.killed || e.signal ? `did not finish within ${budgetMs}ms — catastrophic backtracking` : e.message;
      fail(`REGEX SAFETY ${label}: ${why}`);
    }
  };

  probe('PREDICATE_REGEX (200 backticks)', `
    const { PREDICATE_REGEX } = require(${JSON.stringify(join(__dirname, 'lib', 'predicates'))});
    ('[' + '\\u0060'.repeat(200)).match(new RegExp(PREDICATE_REGEX.source, 'g'));
  `);

  // an unclosed escaped-backtick block: quadratic (~17s here) if the plain-character
  // branch may take the backslash of a \\` opener
  probe('PREDICATE_REGEX (100000 unclosed escaped backticks)', `
    const { PREDICATE_REGEX } = require(${JSON.stringify(join(__dirname, 'lib', 'predicates'))});
    ('[' + '\\\\\\u0060a'.repeat(100000)).match(new RegExp(PREDICATE_REGEX.source, 'g'));
  `);

  probe('scanner strictRegex (200 backslashes)', `
    const { scanText } = require(${JSON.stringify(join(__dirname, 'lib', 'scantext'))});
    scanText('const l = "//XCUIElementTypeButton' + '\\\\'.repeat(200), '.js');
  `);
}

console.log(`\n${failed === 0 ? '✅' : '⚠️'} ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
