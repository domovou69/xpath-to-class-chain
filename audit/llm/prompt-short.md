Convert each Appium XCUITest XPath into an iOS class chain that finds exactly
the same elements. Reply with the chain, or "SKIP: <reason>" if no exact chain
exists. A wrong chain costs more than a skip: when unsure, SKIP.

1. Every condition goes in backticks inside the brackets:
   **/XCUIElementTypeButton[`name == "OK"`]. Without them WDA rejects the chain.
2. Every step needs a type or *. //* is **/*, so //*[@name="a"] is
   **/*[`name == "a"`]. `//` between steps is /**/, `/` stays /.
3. Attributes lose the @: name, label, value, enabled, visible, accessible.
   Text in double quotes, booleans bare: enabled == true.
   @a!="v" is a != nil AND a != "v".
4. contains(), starts-with(), ends-with() are CONTAINS, BEGINSWITH, ENDSWITH.
   Join conditions with AND / OR; put parentheses around an OR next to an AND.
5. contains(@type,"XCUIElementTypeButton") is the step XCUIElementTypeButton,
   not a condition. A partial type name ("Button"): SKIP.
6. In text, write a line break as \n, never raw; " as \"; a backtick twice.
7. Positions start at 1 and come after the condition. (//X[p])[n] is
   **/X[`p`][n] and (//X)[last()] is **/X[-1]. Other uses of last() and
   position(): SKIP.
8. A class chain has no axes. SKIP following-sibling, preceding-sibling,
   parent, following, preceding and "..".
9. SKIP text(), normalize-space(), string-length() and < or > on text.
