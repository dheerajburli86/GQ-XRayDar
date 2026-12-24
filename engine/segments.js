// Business lines of an Indian company's quarter from its own result file (NSE XBRL): revenue and profit before interest and tax per segment, Rs crore. Pure.
const val = (xml, tag, ctx) => { const m = xml.match(new RegExp(`<[\\w-]+:${tag}\\s[^>]*contextRef="${ctx}"[^>]*>([^<]*)<`)); return m ? m[1].trim() : null; };
const text = (s) => s && s.replace(/&amp;/g, "&").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&(?:quot|apos|lt|gt);/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
const cr = (s) => (s == null || s === "" || !Number.isFinite(+s) ? null : Math.round(+s / 1e5) / 100);
export function segmentsFromXbrl(xml) {
  const X = String(xml || ""), out = [];
  for (let i = 1; i <= 30; i++) {
    const c = `OneReportable${i}D`, name = text(val(X, "DescriptionOfReportableSegment", c)), revenue = cr(val(X, "SegmentRevenue", c)); if (!name || revenue == null) continue;
    let profit = null; for (let j = 1; j <= 30 && profit == null; j++) { const f = `OneReportableFinance${j}D`; if (text(val(X, "DescriptionOfReportableSegment", f)) === name) profit = cr(val(X, "SegmentProfitLossBeforeTaxAndFinanceCosts", f)); }
    if (!out.some((s) => s.name === name)) out.push({ name, revenue, profit });
  }
  const single = /single/i.test(val(X, "IsCompanyReportingMultisegmentOrSingleSegment", "OneD") || "");
  const between = cr(val(X, "InterSegmentRevenue", "OneD")), sum = out.reduce((s, x) => s + Math.max(0, x.revenue), 0);
  return { single: single && !out.length, segments: out.map((s) => ({ ...s, share: sum > 0 ? Math.max(0, s.revenue) / sum : null })).sort((a, b) => b.revenue - a.revenue), between };
}
