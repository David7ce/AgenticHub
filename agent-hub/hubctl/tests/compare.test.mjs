import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { compare, localModels, parseArgs, parseModel, providers } from "../commands/compare.mjs";

test("arguments: repeated models, prompt words and bad options", () => {
  const options = parseArgs(["why", "--model", "ollama:a", "-m", "ollama:b", "sky", "--json"]);
  assert.equal(options.prompt, "why sky");
  assert.deepEqual(options.models, ["ollama:a", "ollama:b"]);
  assert.equal(options.json, true);
  assert.throws(() => parseArgs(["x", "--nope"]), /unknown option/);
  assert.throws(() => parseArgs(["x", "--timeout", "soon"]), /timeout/);
});

test("model specs keep colons in the name and never bill without a key", () => {
  const table = providers({});
  assert.deepEqual(parseModel("ollama:qwen3:8b", table).model, "qwen3:8b");
  assert.throws(() => parseModel("qwen3", table), /provider:model/);
  assert.throws(() => parseModel("openrouter:some/model", table), /OPENROUTER_API_KEY/);
  assert.equal(providers({ OLLAMA_HOST: "0.0.0.0:1111" }).ollama.url, "http://127.0.0.1:1111/v1");
});

test("answers come back in the order asked, failures included, against a real server", async () => {
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.url === "/v1/models") return res.end(JSON.stringify({ data: [{ id: "good" }, { id: "bad" }] }));
      const { model } = JSON.parse(raw);
      if (model === "bad") {
        res.statusCode = 404;
        return res.end(JSON.stringify({ error: { message: "model not found" } }));
      }
      res.end(JSON.stringify({ choices: [{ message: { content: " hi " } }], usage: { completion_tokens: 2 } }));
    });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  try {
    const table = { ollama: { url: `http://127.0.0.1:${server.address().port}/v1`, local: true } };
    const models = await localModels(table);
    assert.deepEqual(models, ["ollama:good", "ollama:bad"]);
    const [good, bad] = await compare(models, "hello", { table, timeout: 5 });
    assert.equal(good.text, "hi");
    assert.equal(good.tokens, 2);
    assert.match(bad.error, /model not found/);
  } finally {
    server.close();
  }
});
