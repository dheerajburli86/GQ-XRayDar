// A short ticker for a house index row (id `h:<index key>`): "CW|USD|C:India|S:Energy" -> "CW$ India Energy".
// The raw key read badly in every table (owner's screens show symbols first). LCL = the country's own currency.
export function houseSymbol(key) {
  const [fam, ccy, ...scope] = String(key).split("|");
  const parts = scope.map((p) => (p === "G" ? "Global" : p.replace(/^[A-Z]:/, ""))).filter(Boolean);
  return `${fam}${ccy === "USD" ? "$" : ""} ${parts.join(" ")}`.trim();
}
