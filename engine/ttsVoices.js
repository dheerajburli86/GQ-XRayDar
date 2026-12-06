// Spoken numbers and the voice catalogue for the GQ Agent's read-aloud (shared by the browser and the TA server).

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function under1000(n) {
  const out = [];
  if (n >= 100) { out.push(ONES[Math.floor(n / 100)], "hundred"); n %= 100; }
  if (n >= 20) { out.push(TENS[Math.floor(n / 10)] + (n % 10 ? " " + ONES[n % 10] : "")); }
  else if (n > 0 || !out.length) out.push(ONES[n]);
  return out.join(" ");
}
/** A whole number in words. indian = lakh / crore grouping (India), else thousand / million / billion. */
export function intWords(n, indian = false) {
  n = Math.floor(Math.abs(n));
  if (n < 1000) return under1000(n);
  const parts = [];
  const take = (unit, name) => { if (n >= unit) { parts.push(`${intWords(Math.floor(n / unit), indian)} ${name}`); n %= unit; } };
  if (indian) { take(1e7, "crore"); take(1e5, "lakh"); take(1e3, "thousand"); }
  else { take(1e12, "trillion"); take(1e9, "billion"); take(1e6, "million"); take(1e3, "thousand"); }
  if (n > 0) parts.push(under1000(n));
  return parts.join(" ");
}
/** "1,444.50" -> "one thousand four hundred forty four point five". Decimals are read digit by digit. */
export function numberWords(s, indian = false) {
  const t = String(s).replace(/,/g, "");
  const neg = /^[-−]/.test(t);
  const [i, d = ""] = t.replace(/^[-−+]/, "").split(".");
  if (!/^\d+$/.test(i || "0")) return s;
  const big = i.length > 15 ? i.split("").map((c) => ONES[+c]).join(" ") : intWords(+i, indian);
  const frac = d.replace(/0+$/, "");
  return `${neg ? "minus " : ""}${big}${frac ? " point " + frac.split("").map((c) => ONES[+c]).join(" ") : ""}`;
}
const yearWords = (y) => { y = +y; if (y >= 2000 && y < 2010) return intWords(y); const a = Math.floor(y / 100), b = y % 100; return y >= 1100 && y < 2100 ? `${intWords(a)} ${b === 0 ? "hundred" : b < 10 ? "oh " + ONES[b] : intWords(b)}` : intWords(y); };

const SUFFIX = { k: "thousand", K: "thousand", M: "million", mn: "million", B: "billion", bn: "billion", T: "trillion", L: "lakh", lakh: "lakh", lakhs: "lakh", Cr: "crore", cr: "crore", crore: "crore", crores: "crore" };
const CUR = { "₹": "rupees", "$": "dollars", "€": "euros", "£": "pounds", "¥": "yen" };

/** Every number in a sentence said in words, so a voice reads 1,444 as "one thousand four hundred forty four". */
export function speakNumbers(text, { indian = false } = {}) {
  let s = String(text || "");
  // ISO dates: 2026-12-04 -> 4 December twenty twenty six
  s = s.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m, y, mo, d) => (+mo >= 1 && +mo <= 12 ? `${intWords(+d)} ${MONTHS[+mo - 1]} ${yearWords(y)}` : m));
  s = s.replace(/±\s?/g, " plus or minus ");
  // money with an optional size word: ₹1.2 L Cr, $39.50B, ₹5,000 crore
  s = s.replace(/([₹$€£¥])\s?([-−]?\d[\d,]*(?:\.\d+)?)\s?(lakh crore|L Cr|lakhs?|crores?|Cr|cr|bn|mn|[kKMBTL])?(?![\p{L}\d])/gu, (m, c, n, suf) => {
    const word = suf === "lakh crore" || suf === "L Cr" ? "lakh crore" : suf ? SUFFIX[suf] : "";
    return `${numberWords(n, indian || c === "₹")}${word ? " " + word : ""} ${CUR[c]}`;
  });
  // percentages and plain numbers (not part of a ticker like UN027 or a period like 3M)
  s = s.replace(/(?<![\p{L}\d.])([-−]?\d[\d,]*(?:\.\d+)?)\s?(%|percent)?(?![\p{L}\d])/gu, (m, n, pct) => {
    const plain = n.replace(/[,−-]/g, "");
    const w = /^(1[89]|20)\d\d$/.test(plain) && !pct && !n.includes(",") ? yearWords(plain) : numberWords(n, indian);
    return `${w}${pct ? " percent" : ""}`;
  });
  return s.replace(/\s{2,}/g, " ").trim();
}

// ---- voices -------------------------------------------------------------------------------------------------
export const ACCENTS = { "en-IN": "Indian English", "en-GB": "British English", "en-US": "American English", "en-AU": "Australian English", "en-IE": "Irish English",
  "en-ZA": "South African English", "en-CA": "Canadian English", "en-NZ": "New Zealand English", "en-SG": "Singapore English", "en-PH": "Philippine English",
  "en-KE": "Kenyan English", "en-NG": "Nigerian English", "en-HK": "Hong Kong English", "en-TZ": "Tanzanian English", "hi-IN": "Hindi" };
export const accentOf = (lang) => ACCENTS[lang] || ACCENTS[String(lang || "").replace("_", "-")] || lang;

/** Cloud voices (Microsoft Azure neural voices, read through the TA server). id = Azure voice name. */
export const CLOUD_VOICES = [
  ["en-IN-NeerjaNeural", "Neerja", "en-IN", "female"], ["en-IN-PrabhatNeural", "Prabhat", "en-IN", "male"],
  ["en-GB-SoniaNeural", "Sonia", "en-GB", "female"], ["en-GB-RyanNeural", "Ryan", "en-GB", "male"], ["en-GB-LibbyNeural", "Libby", "en-GB", "female"],
  ["en-US-JennyNeural", "Jenny", "en-US", "female"], ["en-US-GuyNeural", "Guy", "en-US", "male"], ["en-US-AriaNeural", "Aria", "en-US", "female"], ["en-US-DavisNeural", "Davis", "en-US", "male"],
  ["en-AU-NatashaNeural", "Natasha", "en-AU", "female"], ["en-AU-WilliamNeural", "William", "en-AU", "male"],
  ["en-IE-EmilyNeural", "Emily", "en-IE", "female"], ["en-IE-ConnorNeural", "Connor", "en-IE", "male"],
  ["en-ZA-LeahNeural", "Leah", "en-ZA", "female"], ["en-ZA-LukeNeural", "Luke", "en-ZA", "male"],
  ["en-CA-ClaraNeural", "Clara", "en-CA", "female"], ["en-CA-LiamNeural", "Liam", "en-CA", "male"],
  ["en-NZ-MollyNeural", "Molly", "en-NZ", "female"], ["en-NZ-MitchellNeural", "Mitchell", "en-NZ", "male"],
  ["en-SG-LunaNeural", "Luna", "en-SG", "female"], ["en-SG-WayneNeural", "Wayne", "en-SG", "male"],
  ["hi-IN-SwaraNeural", "Swara", "hi-IN", "female"], ["hi-IN-MadhurNeural", "Madhur", "hi-IN", "male"],
].map(([id, name, lang, gender]) => ({ id, name, lang, gender, accent: accentOf(lang) }));
export const cloudVoice = (id) => CLOUD_VOICES.find((v) => v.id === id) || null;

const FEMALE = /zira|jenny|aria|sonia|libby|neerja|natasha|heera|hazel|susan|catherine|female|samantha|karen|moira|tessa|veena|fiona|victoria|emily|clara|molly|luna|leah|swara|kalpana|linda|eva|sara|michelle|ava|emma|nancy|jane|ana\b|isla|maisie|kate|serena|allison|joanna|kendra|kimberly|salli|ivy|nicole|olivia|amy|raveena|aditi|kajal/i;
const MALE = /david|mark|guy|ryan|prabhat|ravi|william|\bmale\b|daniel|alex|fred|rishi|thomas|liam|mitchell|wayne|luke|connor|george|james|brian|christopher|eric|roger|steffan|andrew|davis|tony|madhur|hemant|matthew|justin|joey|russell|arthur|oliver/i;
/** Gender from a browser voice's name, when the name gives it away (the browser does not say). */
export const genderOf = (name) => (/\bfemale\b/i.test(name) ? "female" : /\bmale\b/i.test(name) ? "male" : FEMALE.test(name) ? "female" : MALE.test(name) ? "male" : null);
