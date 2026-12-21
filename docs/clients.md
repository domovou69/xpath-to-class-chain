# Clients: the calls the scanner reads and writes

Read in the sources of the released clients on 2026-12-21, at their tags. Rewriting lives in
[lib/strategy.js](../lib/strategy.js), the list of calls that use one element in [lib/call.js](../lib/call.js).

| Client | Checked | Class chain |
| --- | --- | --- |
| java-client (Java, Kotlin, Groovy) | 11.1.0, 8.6.0 | `AppiumBy.iOSClassChain(String)`; `iOSClassChain` on `@iOSXCUITFindBy` and `@iOSXCUITBy`; `MobileBy.iOSClassChain` in 8.6.0 |
| Appium-Python-Client | 6.7.12, 1.3.0 | `AppiumBy.IOS_CLASS_CHAIN` (1.3.0: `MobileBy`), the string `'-ios class chain'` |
| ruby_lib_core | 14.5.1 | `:class_chain` in `APPIUM_EXTRA_FINDERS` |
| .NET | 9.1.0, 4.4.5 | `MobileBy.IosClassChain(string)`, the string `"-ios class chain"`; the page object attributes have none |
| WebdriverIO | 10.2.0 | the prefix `-ios class chain:` in the selector; `findElement('-ios class chain', …)` |
| php-client | 0.3.0 | none: reported only |

## What is rewritten

| Source | Result |
| --- | --- |
| Java: `AppiumBy.xpath(…)`, `MobileBy.xpath(…)` | `AppiumBy.iOSClassChain(…)`, `MobileBy.iOSClassChain(…)` |
| Java: `By.xpath(…)` | the class the file imports, else `io.appium.java_client.AppiumBy.iOSClassChain(…)` |
| `@iOSXCUITFindBy(xpath = …)`, `@iOSXCUITBy(xpath = …)` | `iOSClassChain = …` |
| Python: `AppiumBy.XPATH`, `MobileBy.XPATH` | `AppiumBy.IOS_CLASS_CHAIN`, `MobileBy.IOS_CLASS_CHAIN` |
| Python: `By.XPATH` | the class the file imports, else the string `'-ios class chain'` |
| C#: `MobileBy.XPath(…)`, `By.XPath(…)` | `MobileBy.IosClassChain(…)`; with its namespace when the file does not use `OpenQA.Selenium.Appium` |
| Ruby: `:xpath, "…"`; `xpath:` in `find_element(s)` | `:class_chain`, `class_chain:` |
| `"xpath"` in `findElement(s)` of any client, in a Python pair `("xpath", "…")` | the strategy string |
| JS/TS: a string with no call | the prefix `-ios class chain:` |

No class chain form, so reported: `@FindBy`, `How.XPATH`, `findElementByXPath`, `find_element_by_xpath`, the C# attributes,
appium_lib `xpath(…)`, CodeceptJS `{ xpath: … }`, selenium-webdriver `By.xpath`.
