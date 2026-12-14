/**
 * `hubctl compare` — the same prompt to several models, answers one after another.
 *
 * Models are `provider:model` over the OpenAI chat API. With no `--model`, every
 * model of the local servers answers, so nothing is ever billed by default:
 * OpenRouter is used only when named, with the key read from OPENROUTER_API_KEY
 * and never printed. Local models run one at a time (they share one GPU).
 */
import { bold } from "../common.mjs";

const USAGE = `usage: hubctl compare "prompt" [--model provider:model ...] [--timeout SECONDS] [--json]
       hubctl compare --list
providers: ollama, llamacpp, lmstudio (local), openrouter (paid, needs OPENROUTER_API_KEY)
`;

/** OLLAMA_HOST is how Ollama itself is pointed elsewhere; it may lack the scheme. */
function ollamaUrl(env) {
  const host = (env.OLLAMA_HOST ?? "127.0.0.1:11434").replace("0.0.0.0", "127.0.0.1");
  return `${/^https?:\/\//.test(host) ? host : `http://${host}`}/v1`.replace("//v1", "/v1");
}

export function providers(env = process.env) {
  return {
    ollama: { url: ollamaUrl(env), local: true },
    llamacpp: { url: "http://127.0.0.1:8080/v1", local: true },
    lmstudio: { url: "http://127.0.0.1:1234/v1", local: true },
    openrouter: { url: "https://openrouter.ai/api/v1", local: false, key: env.OPENROUTER_API_KEY },
  };
}

export function parseArgs(argv) {
  const options = { prompt: "", models: [], timeout: 300, json: false, list: false };
  const words = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") options.json = true;
    else if (arg === "--list") options.list = true;
    else if (arg === "--model" || arg === "-m") options.models.push(argv[(i += 1)] ?? "");
    else if (arg === "--timeout") options.timeout = Number(argv[(i += 1)]);
    else if (arg.startsWith("--")) throw new Error(`unknown option: ${arg}`);
    else words.push(arg);
  }
  options.prompt = words.join(" ").trim();
  if (!(options.timeout > 0)) throw new Error("--timeout needs a number of seconds");
  return options;
}

/** `ollama:qwen3:8b` is provider `ollama`, model `qwen3:8b`. */
export function parseModel(spec, table) {
  const at = spec.indexOf(":");
  const provider = spec.slice(0, at);
  const model = spec.slice(at + 1);
  if (at < 1 || !model || !Object.hasOwn(table, provider)) throw new Error(`not a provider:model: ${spec || "(empty)"}`);
  if (!table[provider].local && !table[provider].key) throw new Error("OPENROUTER_API_KEY is not set");
  return { spec, provider, model };
}

export async function localModels(table, fetcher = fetch) {
  const found = await Promise.all(
    Object.entries(table)
      .filter(([, p]) => p.local)
      .map(async ([name, p]) => {
        try {
          const response = await fetcher(`${p.url}/models`, { signal: AbortSignal.timeout(2000) });
          const body = await response.json();
          return (body.data ?? []).map((m) => `${name}:${m.id}`);
        } catch {
          return []; // that server is not running
        }
      }),
  );
  return found.flat();
}

export async function ask({ spec, provider, model }, prompt, { table, timeout, fetcher = fetch }) {
  const { url, key } = table[provider];
  const started = Date.now();
  const seconds = () => Number(((Date.now() - started) / 1000).toFixed(1));
  try {
    const response = await fetcher(`${url}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], stream: false }),
      signal: AbortSignal.timeout(timeout * 1000),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error?.message ?? body.error ?? `HTTP ${response.status}`);
    const text = body.choices?.[0]?.message?.content;
    if (!text) throw new Error("empty answer");
    return { model: spec, seconds: seconds(), tokens: body.usage?.completion_tokens ?? null, text: text.trim() };
  } catch (error) {
    return { model: spec, seconds: seconds(), error: String(error.message ?? error).slice(0, 300) };
  }
}

export async function compare(specs, prompt, context) {
  const chosen = specs.map((spec) => parseModel(spec, context.table));
  const answers = new Array(chosen.length);
  const remote = chosen.map(async (m, i) => {
    if (!context.table[m.provider].local) answers[i] = await ask(m, prompt, context);
  });
  for (const [i, m] of chosen.entries()) {
    if (context.table[m.provider].local) answers[i] = await ask(m, prompt, context);
  }
  await Promise.all(remote);
  return answers;
}

export async function runCompare(argv) {
  try {
    const options = parseArgs(argv);
    const table = providers();
    if (options.list) {
      const models = await localModels(table);
      process.stdout.write(models.length ? `${models.join("\n")}\n` : "no local model server is answering\n");
      return;
    }
    if (!options.prompt) {
      process.stderr.write(USAGE);
      process.exitCode = 1;
      return;
    }
    const specs = options.models.length ? options.models : await localModels(table);
    if (!specs.length) throw new Error("no local models found: start Ollama and `ollama pull <model>`, or pass --model");
    const answers = await compare(specs, options.prompt, { table, timeout: options.timeout });
    if (options.json) process.stdout.write(`${JSON.stringify(answers, null, 2)}\n`);
    else {
      for (const a of answers) {
        const tokens = a.tokens == null ? "" : `, ${a.tokens} tokens`;
        process.stdout.write(`${bold(a.model)}  (${a.seconds}s${tokens})\n${a.error ? `error: ${a.error}` : a.text}\n\n`);
      }
    }
    if (answers.every((a) => a.error)) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`hubctl compare: ${error.message}\n`);
    process.exitCode = 1;
  }
}
