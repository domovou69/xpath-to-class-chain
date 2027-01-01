---
title: "Do you still need an XPath converter? With Claude 5.6, maybe not"
published: true
description: "I gave LLMs 678 Appium XPath locators to turn into iOS class chains. Claude 5.6 came close to my converter. For a one-off migration with a check, that may be enough."
tags: ios, appium, testing, ai
# cover_image: upload in the dev.to editor
---

<!--
Numbers, all scored as in article 2 (a wrong or invalid chain earns 0):
audit/coverage-report.md, "Claude 5.6 at effort medium" (R / S v1, time, cost), "Other models through
OpenRouter (pilot)" (R / S v1, cost) and Phase 4 (Haiku 5.5 medium, plain).
Wrong or invalid, real / edge: audit/llm/scores/rescored-56/{opus56,sonnet56}-medium-1.json,
audit/llm/scores/{haiku-medium-1,deepseek41-high-c100,deepseek41-low-c100,glm53-low-c100,qwen4-high-c100,
gemma4-low-c100}.json.
Chart: img/llm-chart-generations.png (audit/llm/chart-generations.py); dev.to does not take relative
paths, so upload it in the editor and replace the path.
-->

## TL;DR

- My converter still scores higher and wrote no wrong chain.
- Opus 5.6 wrote **no wrong chain on 563 real locators**. Sonnet 5.6 wrote 2 invalid ones.
- For a one-off migration, a model plus a check of the chains may be enough.

---

I wrote [xpath-to-class-chain](https://github.com/domovou69/xpath-to-class-chain), a tool that turns Appium XPath locators into iOS class chain locators. Last time [I compared it with Claude](https://dev.to/mikhail_yesipchuk/xpath-to-ios-class-chain-can-claude-do-it-instead-of-a-converter-17m9), the converter was clearly the better choice. Newer models are out, so I ran the test again.

## The test

- 678 locators: 563 real ones from test suites and 115 hand-made hard cases.
- A plain request: convert each one, or skip it and say why. No rules, no hints.
- An emulator built from WebDriverAgent's code runs each XPath and its chain on generated screens and compares what they find.

## Results

**Real** and **Hard** are scores out of 100: an exact chain is a full point, a documented approximation is half, a skip or a wrong chain is zero. **Wrong** counts chains that find other elements or that WebDriverAgent rejects, as real / hard.

| Model | Real | Hard | Wrong |
| --- | --- | --- | --- |
| **Converter** | **96.0** | **93.6** | **0 / 0** |
| Claude Opus 5.6 | 95.4 | 88.6 | 0 / 3 |
| Claude Sonnet 5.6 | 95.1 | 85.9 | 2 / 5 |
| Claude Haiku 5.5 | 94.1 | 63.6 | 0 / 4 |
| DeepSeek V4.1 Flash | 95.4 | 63.4 | 1 / 9 |
| GLM-5.3 | 91.1 | 53.6 | 8 / 14 |
| Qwen4 35B | 76.5 | 37.1 | 22 / 7 |
| Gemma 4 31B | 55.8 | 22.9 | 149 / 38 |

Claude 5.6 and Haiku 5.5 ran at effort `medium`. The four non-Claude models ran through OpenRouter in chunks of 100 locators, so compare them only roughly. For DeepSeek, GLM and Qwen4 the table shows the effort level with fewer wrong chains; the other one had 9, 83 and 60 wrong chains on real locators.

- **Claude 5.6 is close.** The whole list took Opus 5.6 about 6 minutes and $1.94, Sonnet 5.6 about 4 minutes and $0.95 (API price).
- **Small does not always mean weak.** Qwen4 and Gemma 4 fell far behind, but Haiku 5.5 and DeepSeek V4.1 Flash reached 94–95 on real locators. Their gap is in the hard cases.

How fast this changed, by Claude generation (the line is the score on hard cases; 4.6 and 5 ran at effort `low`):

![Opus and Sonnet 4.6, 5, 5.5 and 5.6 against the converter: score on hard cases, with a table of real locators, time and cost](img/llm-chart-generations.png)

## So, do you need it?

**For a one-off migration, maybe not.** Give the model your list, then check every chain on its screen before you replace the XPath. A wrong chain looks like a normal locator, and it can tap the wrong button or just show up as "element not found".

**The converter still makes sense** when you want the same answer every time, no cost, code that never leaves your machine, or a run over a whole test folder in seconds:

```bash
npx xpath-to-class-chain ./tests            # preview
npx xpath-to-class-chain ./tests --write    # save the exact ones
npx xpath-to-class-chain ./tests --write --loose   # also the close ones
```

## Limits

- One run per model. A few points between two models mean nothing.
- The converter and its data were public before these runs, so the models may have seen some answers in training.
- The judge is an emulator, not a real device.

---

_[Mikhail Yesipchuk](https://www.linkedin.com/in/mikhail-yesipchuk/), SDET/Senior QA Automation Engineer. Would you trust a model to migrate your locators? Tell me on [LinkedIn](https://www.linkedin.com/in/mikhail-yesipchuk/) or open an issue on [GitHub](https://github.com/domovou69/xpath-to-class-chain/issues)._
