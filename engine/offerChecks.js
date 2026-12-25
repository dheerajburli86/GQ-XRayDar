// Fixed-rule checks on an offer document (DRHP / RHP), read page by page. Each check looks for the words such documents use and gives the page, so a
// person can read it there. It says "worth reading" or "not found", never good or bad, and never that an issue should be bought or avoided. No AI.
export const OFFER_CHECKS_VERSION = 1;
const flat = (t) => String(t || "").replace(/\s+/g, " ");
/** [key, label, why it matters, pattern, page words that must also be there (optional)] */
const RULES = [
  ["ofs", "Money goes to selling shareholders", "In an offer for sale the company itself receives nothing from those shares.", /offer for sale (?:of|by|comprising|aggregating)[^.]{0,220}/i],
  ["fresh", "Money that comes to the company", "The fresh issue is the part the company can use.", /fresh issue (?:of|comprising|aggregating)[^.]{0,220}/i],
  ["loss", "Losses in past years", "A company that lost money may do so again.", /(?:have|has|had) (?:incurred|reported|experienced)[^.]{0,60}\b(?:net )?loss(?:es)?[^.]{0,200}/i],
  ["cash", "Negative operating cash flow", "Profit on paper without cash coming in needs a reason.", /negative (?:net )?cash flows?[^.]{0,220}/i],
  ["customers", "A few customers bring most of the sales", "Losing one of them would hurt.", /(?:top|largest)\s+(?:\w+\s+)?(?:\(?\d+\)?\s+)?customers?[^.]{0,260}(?:\d+(?:\.\d+)?\s*%)[^.]{0,120}/i],
  ["suppliers", "A few suppliers bring most of the material", "A break in supply would hurt.", /(?:top|largest)\s+(?:\w+\s+)?(?:\(?\d+\)?\s+)?suppliers?[^.]{0,260}(?:\d+(?:\.\d+)?\s*%)[^.]{0,120}/i],
  ["related", "Dealings with related parties", "Business with the owners' other companies should be on fair terms.", /related party transactions[^.]{0,260}/i],
  ["litigation", "Court cases and tax demands", "Open cases can cost money later.", /outstanding (?:litigation|legal proceedings|criminal proceedings)[^.]{0,260}/i],
  ["criminal", "Criminal cases named", "Cases against the company, its owners or directors.", /criminal (?:proceedings|cases?|complaints?)[^.]{0,220}/i],
  ["contingent", "Contingent liabilities", "Amounts that may have to be paid.", /contingent liabilit(?:y|ies)[^.]{0,260}/i],
  ["pledge", "Owners' shares pledged", "Pledged shares can be sold by the lender.", /(?:equity shares|shareholding)[^.]{0,120}\bpledged?\b[^.]{0,160}/i],
  ["auditor", "Auditor's remarks or a change of auditor", "Read what the auditor pointed out.", /(?:qualif(?:ied|ication)|adverse (?:remark|opinion)|emphasis of matter|change (?:in|of) (?:the |our )?(?:statutory )?auditors?)[^.]{0,240}/i],
  ["price", "Shares given recently at a lower price", "Shows what others paid shortly before.", /(?:price at which|average cost of acquisition|issued (?:any )?equity shares)[^.]{0,80}(?:lower than|one year|preceding)[^.]{0,200}/i],
  ["debtuse", "Money used to repay loans", "Repaying loans lowers interest but does not add capacity.", /(?:repayment|pre-?payment)[^.]{0,120}(?:borrowings|loans?)[^.]{0,200}/i],
  ["general", "Money for general corporate purposes", "The document does not say exactly what it is for.", /general corporate purposes[^.]{0,220}/i],
  ["delay", "Late filings or missed payments", "Delays in statutory dues or loan payments.", /(?:delays?|defaults?) in (?:the )?(?:payment|filing|repayment|deposit)[^.]{0,240}/i],
  ["licence", "Licences missing or about to end", "Work may stop without them.", /(?:approvals?|licen[cs]es?|registrations?)[^.]{0,100}(?:expired|not (?:yet )?(?:obtained|received|renewed)|pending)[^.]{0,200}/i],
];
export const looksLikeOffer = (pages) => { const t = flat((pages || []).slice(0, 12).join(" ")); return /red herring prospectus|draft prospectus|offer document|\bprospectus\b/i.test(t); };
/** pages -> [{ key, label, why, found, page, pages, text }] in the order above; `pages` = how many pages mention it */
export function offerChecks(pages) {
  const P = (pages || []).map(flat);
  return RULES.map(([key, label, why, re]) => {
    let best = null, n = 0;
    P.forEach((t, i) => { const m = re.exec(t); if (!m) return; n++; const s = m[0].trim(), score = (/\d/.test(s) ? 2 : 0) + (/%|₹|rs\.?|million|crore|lakh/i.test(s) ? 2 : 0) + (s.length > 80 ? 1 : 0) - (/\.{4,}|…{2,}/.test(s) ? 5 : 0); if (!best || score > best.score) best = { score, page: i + 1, text: s.slice(0, 420) }; });
    return { key, label, why, found: n > 0, page: best?.page ?? null, pages: n, text: best?.text ?? null };
  });
}
