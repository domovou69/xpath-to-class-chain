# Use it from an AI agent

Let the agent run the converter instead of writing class chains itself. In the [comparison](results.md), every model given a plain request sent some wrong chains; the converter sent none and is free. Any agent that can run a shell command can do this, whatever model is behind it.

## Rules for the agent

Copy this into the `AGENTS.md`, `CLAUDE.md` or other rules file of your test project:

````markdown
## XPath to iOS class chain

Never write or edit an iOS class chain by hand. Use the converter (Node.js 24 or newer):

1. Preview, writes nothing: `npx -y xpath-to-class-chain <file-or-folder> --json`
2. Read `summary` and `records` in the output. For each record, by `status`:
   - `exact`: safe to apply.
   - `close`: can find another element. Show me the `warnings`; do not apply it unless I say so.
   - `unsupported`: keep the XPath. Tell me `reason.message`; do not invent a chain.
   - `ignored`: not an iOS XPath, leave it.
3. After I agree, on a clean git tree, apply the exact ones: the same command with `--write`.
4. A record with `blocked` is not written. Tell me `blocked.message`.
5. Show me the diff and run the tests.
````

Claude Code users can take the [skill](reference.md#claude-code-skill) instead: it also explains each skipped locator.

## In a script

Call the library, and send a model only what comes back as `unsupported`:

```js
const { convert } = require("xpath-to-class-chain");

const result = convert('//XCUIElementTypeButton[@name="OK"]');
if (result.status === "unsupported") console.log(result.reason.message); // keep the XPath, or ask a model and check its answer
else console.log(result.status, result.locator);
```

`validateAndFixClassChain` finds many broken chains, but not one that is valid and finds another element. Check a chain from a model on the screen before it replaces the XPath.

## No shell

In a chat that cannot run commands, use the [playground](https://domovou69.github.io/xpath-to-class-chain/) for single locators, or give the model a rules prompt with your list and check every chain it returns: [v4](../audit/llm/prompt-v4-run.md) for Claude, [v5](../audit/llm/prompt-v5-run.md) for DeepSeek. Small open models such as Qwen4-35B still break chains with every prompt we tried ([results](results.md)).
