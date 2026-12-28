// Shares and funds of the Indian exchanges trade in rupees whatever the master list says: eight stocks stood there as dollars (Saregama, Page
// Industries ...) and a portfolio valued them 93 times too high (28 Dec 2026).
export const tradesInRupees = (universe) => /^india_(stocks|etfs|indices)$/.test(universe || "");
/** A security as stored -> with rupees where it trades in rupees; anything else comes back as it is */
export const inHomeCurrency = (s) => (tradesInRupees(s?.universe) && s.currency !== "INR" ? { ...s, currency: "INR", currencyMajor: "INR", currencyDivisor: 1 } : s);
