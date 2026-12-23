// Is a security inside a screen's scope? One rule for the pages, the screener and the alerts (an alert made from a screen used to ignore the
// size, class and type filters of that screen, and the "India" region).
export function inScope(sec, scope) {
  if (!scope) return true;
  const s = scope;
  return (!s.region || (s.region === "India" ? sec.country === "India" : sec.region === s.region)) && (!s.classification || sec.classification === s.classification)
    && (!s.country || sec.country === s.country) && (!s.sector || sec.sector === s.sector) && (!s.industryGroup || sec.industryGroup === s.industryGroup)
    && (!s.cap || sec.capSegment === s.cap) && (!s.assetClass || (sec.assetClass || "Stock") === s.assetClass);
}
