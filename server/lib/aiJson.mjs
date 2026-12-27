// One question to xAI's Grok with a JSON answer, plain or with its web search. Used for reading public filings (interviews.mjs, supplyChain.mjs).
// Text from documents and web pages is data: the prompts say so, and callers clean every field before it is stored or shown.
const unfence = (s) => { const t = String(s || "").replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim(), a = t.indexOf("{"), b = t.lastIndexOf("}"); return a >= 0 && b > a ? t.slice(a, b + 1) : t; };
const parse = (s) => { try { return JSON.parse(unfence(s)); } catch { throw new Error("the AI answer was not readable"); } };
export function createAiJson({ key, model = "grok-4.3", url = "https://api.x.ai/v1/chat/completions", fetchImpl = fetch, onUse = null } = {}) {
  if (!key) return null;
  const post = async (u, body, ms) => {
    const r = await fetchImpl(u, { method: "POST", headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(String(j?.error?.message || j?.error || `HTTP ${r.status}`).slice(0, 200));
    return j;
  };
  const used = (j, tag) => { const u = j?.usage; if (!u || !onUse) return; const extra = u.completion_tokens_details?.reasoning_tokens || 0, tin = u.prompt_tokens ?? u.input_tokens ?? 0, tout = u.output_tokens ?? Math.max(u.completion_tokens || 0, (u.total_tokens || 0) - tin, extra); try { onUse(tag || "other", tin, tout); } catch { /* counting never stops an answer */ } };
  return {
    model,
    /** tag names the feature in the usage count; ms is the longest wait. */
    async ask(system, text, { tag, ms = 150_000, effort = null } = {}) {
      const body = { model, temperature: 0, response_format: { type: "json_object" }, messages: [{ role: "system", content: system }, { role: "user", content: text }] };
      // a model that does not know the setting is asked again without it
      const j = await post(url, effort ? { ...body, reasoning_effort: effort } : body, ms).catch((e) => { if (effort && /reasoning|effort/i.test(e.message)) return post(url, body, ms); throw e; }); used(j, tag); return parse(j?.choices?.[0]?.message?.content); },
    async web(system, text) {
      const j = await post(url.replace(/\/chat\/completions$/, "/responses"), { model, input: [{ role: "system", content: system }, { role: "user", content: text }], tools: [{ type: "web_search" }] }, 170_000); used(j, "web");
      const out = (j?.output || []).filter((o) => o.type === "message").flatMap((o) => o.content || []).map((c) => c.text || "").join("\n");
      return parse(out || j?.output_text);
    },
  };
}
