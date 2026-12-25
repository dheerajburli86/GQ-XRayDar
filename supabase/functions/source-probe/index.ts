// SBI Mutual Fund's public month-end portfolio file (all schemes). SBI's site does not answer the TA server's network, so the server asks for the file here.
// Takes only a year and a month, returns only that one public file, writes nothing.
const LIST = "https://www.sbimf.com/ajaxcall/CMS/GetSchemePortfolioSheets", UA = { "user-agent": "Mozilla/5.0 (compatible; GQ-XRayDar)", accept: "*/*" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
Deno.serve(async (req) => {
  const q = await req.json().catch(() => ({})), y = +q.year, m = String(q.month);
  if (!(y >= 2024 && y <= 2100) || !MONTHS.includes(m)) return new Response("year and month, please", { status: 400 });
  const l = await fetch(LIST, { method: "POST", headers: { ...UA, "content-type": "application/json" }, body: JSON.stringify({ FundId: 0, PSYear: String(y), PSMonth: m, PSFrequency: "Monthly" }), signal: AbortSignal.timeout(40000) });
  const url = /https:\/\/www\.sbimf\.com\/docs\/default-source\/scheme-portfolios\/all-schemes-monthly-portfolio[^"'\s]*?\.xlsx[^"'\s]*/i.exec(await l.text())?.[0];
  if (!url || !url.toLowerCase().includes(`${m.toLowerCase()}-${y}`)) return new Response("no file for this month", { status: 404 });
  const f = await fetch(url.replace(/&amp;/g, "&"), { headers: UA, signal: AbortSignal.timeout(60000) });
  return new Response(f.body, { status: f.status, headers: { "content-type": "application/octet-stream", "x-file": url } });
});
