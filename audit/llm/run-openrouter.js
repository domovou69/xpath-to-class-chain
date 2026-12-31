// The plain request of Phase 4 to non-Claude models through the OpenRouter API, in chunks (no tools, no files).
// Usage: OPENROUTER_API_KEY=… node run-openrouter.js <model|all> [chunks: all or 1,2] [size=100]
// EFFORT=high (default) or low, RULES=v4, v5 or short adds a rules prompt. Writes out/<model>-[<rules>-]<effort>-chunks/chunk-N.json (a done chunk is skipped) and, when every chunk is done, the merged
// out/<model>-[<rules>-]<effort>-c<size>.json, which score.js reads. Stops before a request once BUDGET dollars (default 3) are spent.
const fs = require('fs'), path = require('path');
const MODELS = { qwen4: 'qwen/qwen4-35b-a3b', gemma4: 'google/gemma-4-31b-it', glm53: 'z-ai/glm-5.3', deepseek41: 'deepseek/deepseek-v4.1-flash-1214' };
const EFFORT = process.env.EFFORT || 'high'; // none of these models has `medium`; gemma4 has only on / off
const ATTEMPTS = 3, MAX_TOKENS = EFFORT === 'low' ? 32768 : 65536, TIMEOUT_MIN = 20, BUDGET = +(process.env.BUDGET || 3);
const URL_ = process.env.OPENROUTER_URL || 'https://openrouter.ai/api/v1/chat/completions';
const OUT = process.env.OUT_DIR || path.join(__dirname, 'out');
const KEY = process.env.OPENROUTER_API_KEY;
const RULES = process.env.RULES || ''; // '' = the plain request, v4, v5 or short = prompt-<name>.md
const TAG = (RULES ? `${RULES}-` : '') + EFFORT;
const [modelArg, chunksArg = 'all', sizeArg = '100'] = process.argv.slice(2);
if (!KEY || !(modelArg === 'all' || MODELS[modelArg])) { console.error(`usage: OPENROUTER_API_KEY=… node run-openrouter.js <${Object.keys(MODELS).join('|')}|all> [all|1,2] [size]`); process.exit(2); }
const size = +sizeArg, input = JSON.parse(fs.readFileSync(path.join(__dirname, 'input.json'), 'utf8')), nChunks = Math.ceil(input.length / size);
const dirOf = model => path.join(OUT, `${model}-${TAG}-chunks`), fileOf = (model, n) => path.join(dirOf(model), `chunk-${n}.json`);
const read = f => fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sum = (a, f) => a.reduce((s, x) => s + (f(x) || 0), 0);
const spent = () => sum(fs.existsSync(OUT) ? fs.readdirSync(OUT).filter(d => /-chunks$/.test(d) && MODELS[d.split('-')[0]]).flatMap(d => fs.readdirSync(path.join(OUT, d)).filter(f => /^chunk-\d+\.json$/.test(f)).map(f => read(path.join(OUT, d, f)))) : [], r => r.costUsd); // every run together

// the Phase 4 prompt; only the file handling is replaced, because the API has no folder
function promptFor(part) {
  let p = fs.readFileSync(path.join(__dirname, 'prompt.md'), 'utf8');
  if (RULES) { // the same wrapper as make-run-prompt.js
    const w = p.split('\n\n'), rules = fs.readFileSync(path.join(__dirname, `prompt-${RULES}.md`), 'utf8').trim();
    p = [w[0], 'The rules below describe how to convert. Where they say to reply with a chain or "SKIP: <reason>", use the output format given after them.', `--- RULES ---\n${rules}\n--- END OF RULES ---`, ...w.slice(1)].join('\n\n');
  }
  for (const [from, to] of [
    ['`input.json` in the current folder has 678 XPath locators', `The JSON array at the end has ${part.length} XPath locators`],
    ['Write the result to `output.json` in the current folder: a JSON array', 'Answer with the result only, no other text: a JSON array'],
    [/ If the result is too large for one file.*?finish\./, ''],
  ]) { const next = p.replace(from, to); if (next === p) throw new Error(`prompt.md changed: ${from}`); p = next; }
  return `${p.trim()}\n\n${JSON.stringify(part, null, 1)}\n`;
}
function parse(text) {
  const a = text.indexOf('['), b = text.lastIndexOf(']');
  const v = JSON.parse(text.slice(a, b + 1));
  if (!Array.isArray(v)) throw new Error('not an array');
  return v;
}
async function request(model, part) {
  const res = await fetch(URL_, { method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MIN * 60e3), headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODELS[model], messages: [{ role: 'user', content: promptFor(part) }], reasoning: { effort: EFFORT }, max_tokens: MAX_TOKENS, usage: { include: true } }) });
  const body = await res.json().catch(() => ({}));
  const err = body.error || (body.choices && body.choices[0] && body.choices[0].error);
  if (!res.ok || err) throw Object.assign(new Error(`HTTP ${res.status} ${err ? err.message : ''}`.slice(0, 200)), { status: res.ok ? err.code : res.status });
  return body;
}
async function runChunk(model, n) {
  if ((read(fileOf(model, n)) || {}).valid) return true;
  const part = input.slice((n - 1) * size, n * size), t0 = Date.now(), tries = [];
  let rec = read(fileOf(model, n)) || { costUsd: 0 };
  const before = rec.costUsd;
  for (let t = 1; t <= ATTEMPTS; t++) {
    if (spent() >= BUDGET) { console.log(`BUDGET $${BUDGET} reached, stopped before ${model} chunk ${n}`); process.exit(3); }
    const s = Date.now(); let output = null, error = null, u = {}, info = {};
    try {
      const b = await request(model, part), c = b.choices[0]; u = b.usage || {};
      info = { provider: b.provider, served: b.model, finish: c.finish_reason, text: c.message.content };
      try { output = parse(c.message.content || ''); } catch (e) { error = `answer: ${e.message} (finish ${c.finish_reason})`; }
    } catch (e) {
      error = e.message;
      if ([400, 401, 402, 403, 404].includes(e.status)) { console.error(`${model} chunk ${n}: ${error}`); return false; }
    }
    const got = new Set((output || []).map(x => x && x.id)), missing = part.map(x => x.id).filter(i => !got.has(i));
    tries.push({ error, missing: missing.length, wallMs: Date.now() - s, costUsd: u.cost || 0, usage: { input: u.prompt_tokens || 0, output: u.completion_tokens || 0, thinking: (u.completion_tokens_details || {}).reasoning_tokens || 0 } });
    rec = { model, modelId: MODELS[model], effort: EFFORT, chunk: n, ids: part.length, valid: !error && !missing.length, error, missing, wallMs: Date.now() - t0, costUsd: before + sum(tries, x => x.costUsd), tries, ...info, output };
    if (rec.valid) delete rec.text;
    fs.mkdirSync(dirOf(model), { recursive: true }); { const f = fileOf(model, n); fs.writeFileSync(f + '.tmp', JSON.stringify(rec, null, 1) + '\n'); fs.renameSync(f + '.tmp', f); } // parallel runs read it
    console.log(`${model} ${TAG} chunk ${n}/${nChunks} try ${t}: ${rec.valid ? 'ok' : error || `missing ${missing.length}`} · ${((Date.now() - s) / 1e3).toFixed(0)} s · out ${u.completion_tokens || 0} · total $${spent().toFixed(3)}`);
    if (rec.valid) return true;
    if (t < ATTEMPTS) await sleep(+(process.env.RETRY_MS || 30e3) * t);
  }
  return false;
}
function merge(model) {
  const recs = Array.from({ length: nChunks }, (_, i) => read(fileOf(model, i + 1)));
  if (!recs.every(r => r && r.valid)) return console.log(`${model}: ${recs.filter(r => r && r.valid).length}/${nChunks} chunks valid, not merged`);
  const tries = recs.flatMap(r => r.tries), name = `${model}-${TAG}-c${size}.json`;
  fs.writeFileSync(path.join(OUT, name), JSON.stringify({ model, modelId: MODELS[model], effort: EFFORT, rules: RULES || null, run: `c${size}`, chunked: size, via: 'openrouter', wallMs: sum(recs, r => r.wallMs), error: null,
    cli: { total_cost_usd: sum(recs, r => r.costUsd), usage: { input_tokens: sum(tries, t => t.usage.input), output_tokens: sum(tries, t => t.usage.output), output_tokens_details: { thinking_tokens: sum(tries, t => t.usage.thinking) } } },
    chunks: recs.map(r => ({ chunk: r.chunk, provider: r.provider, served: r.served, wallMs: r.wallMs, costUsd: r.costUsd, tries: r.tries })),
    output: recs.flatMap(r => r.output) }, null, 1) + '\n');
  console.log(`merged ${name}: ${sum(recs, r => r.output.length)} entries, ${tries.length} requests`);
}
(async () => {
  const chunks = chunksArg === 'all' ? Array.from({ length: nChunks }, (_, i) => i + 1) : chunksArg.split(',').map(Number);
  for (const model of modelArg === 'all' ? Object.keys(MODELS) : [modelArg]) { for (const n of chunks) await runChunk(model, n); merge(model); }
})();
