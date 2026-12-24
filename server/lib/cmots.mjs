// CMOTS (India company data: statements, shareholding, fund holdings). Their public guide still names http://apis.cmots.com,
// but that address no longer answers (24 Dec 2026: "invalid hostname"); every customer now gets an address of its own in the
// welcome mail. So the address and the token are settings of this server (CMOTS_BASE_URL, CMOTS_TOKEN), never typed into a page
// and never sent to the browser, and this module can only call that one CMOTS address. Until the list of endpoints is here,
// it can say whether it is connected and show what any one endpoint returns.
import { HttpError } from "./http.mjs";
const HOST = /(^|\.)(cmots\.com|apidatafeed\.com)$/i;

export function createCmots({ env = process.env, fetchImpl = fetch } = {}) {
  const base = (() => { try { const u = new URL(String(env.CMOTS_BASE_URL || "").trim()); return /^https?:$/.test(u.protocol) && HOST.test(u.hostname) ? u : null; } catch { return null; } })();
  const token = String(env.CMOTS_TOKEN || "").trim();
  const status = () => ({ address: !!base, token: !!token, ready: !!(base && token), problem: env.CMOTS_BASE_URL && !base ? "CMOTS_BASE_URL is not a cmots.com or apidatafeed.com address" : null });

  /** One endpoint, both ways CMOTS documents to send the token: as a Bearer header, else as ?apikey= . */
  async function get(path) {
    if (!base || !token) throw new HttpError(503, "CMOTS is not set up: CMOTS_BASE_URL and CMOTS_TOKEN are missing on ta-server.");
    const u = new URL(String(path || "").replace(/^\/+/, ""), base.href.endsWith("/") ? base.href : `${base.href}/`);
    if (u.host !== base.host) throw new HttpError(400, "Only paths on the CMOTS address are allowed.");
    const call = async (url, headers) => {
      const r = await fetchImpl(url, { headers: { accept: "application/json", ...headers }, redirect: "error", signal: AbortSignal.timeout(20_000) });
      const text = (await r.text()).slice(0, 2_000_000); let json = null; try { json = JSON.parse(text); } catch { /* xml, html or csv */ }
      return { status: r.status, type: r.headers.get("content-type") || "", json, text };
    };
    let how = "header", a = await call(u, { authorization: `Bearer ${token}` });
    if (a.status === 401 || a.status === 403 || a.status === 400) { const v = new URL(u); v.searchParams.set("apikey", token); if (!v.searchParams.has("responsetype")) v.searchParams.set("responsetype", "json"); const b = await call(v, {}); if (b.status === 200) { a = b; how = "apikey"; } }
    return { ...a, how };
  }
  /** What an endpoint returns: how many rows, the names of the fields and the first rows. The token is cut out of anything shown. */
  async function look(path) {
    let r; try { r = await get(path); } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(502, `CMOTS did not answer: ${String(e.message).replaceAll(token, "***")}`); }
    const list = Array.isArray(r.json) ? r.json : r.json && Object.values(r.json).find(Array.isArray);
    return { status: r.status, sentAs: r.how, type: r.type, rows: list?.length ?? null, fields: list?.[0] && typeof list[0] === "object" ? Object.keys(list[0]) : [], sample: JSON.stringify(list ? list.slice(0, 3) : r.json ?? r.text.slice(0, 800), null, 1).replaceAll(token, "***").slice(0, 4000) };
  }
  return { status, get, look };
}
