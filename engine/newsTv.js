// News TV: broadcasters' own official YouTube channels (their live TV simulcasts and their clips), played in YouTube's
// embedded player. Nothing is re-streamed or stored: the server only works out which video is live now and lists the
// channel's recent uploads. Handles are checked by the server; one that does not resolve is reported, never guessed.

/** [handle, display name, region, segment]. Segments: business, general, hindi, regional, world, tech. */
// handle may be a list: the server tries each (as @handle, /c/ and /user/ names) until a page with a channel id answers.
const C = (handle, name, region, segment, lang = "English") => { const hs = [].concat(handle); return { key: hs[0].toLowerCase(), handle: hs[0], handles: hs, name, region, segment, lang }; };

export const NEWS_CHANNELS = [
  // India: business and markets
  C(["cnbctv18", "CNBC-TV18", "CNBCTV18Live", "cnbctv18india"], "CNBC-TV18", "India", "business"),
  C("CNBCAwaaz", "CNBC Awaaz", "India", "business", "Hindi"),
  C("ETNOW", "ET Now", "India", "business"),
  C("ETNowSwadesh", "ET Now Swadesh", "India", "business", "Hindi"),
  C("ZeeBusiness", "Zee Business", "India", "business", "Hindi"),
  C("NDTVProfitIndia", "NDTV Profit", "India", "business"),
  C("CNBCBajar", "CNBC Bajar", "India", "business", "Gujarati"),
  C("moneycontrol", "Moneycontrol", "India", "business"),
  C("BusinessToday", "Business Today", "India", "business"),
  // India: general news
  C("NDTV", "NDTV 24x7", "India", "general"),
  C("republicworld", "Republic TV", "India", "general"),
  C("IndiaToday", "India Today", "India", "general"),
  C("TimesNow", "Times Now", "India", "general"),
  C("CNNnews18", "CNN-News18", "India", "general"),
  C("WIONews", "WION", "India", "world"),
  C("MirrorNow", "Mirror Now", "India", "general"),
  C(["DDNewslive", "DDNews", "DDNewsOfficial", "ddnewsofficial1"], "DD News", "India", "general"),
  C("thehindu", "The Hindu", "India", "general"),
  // India: Hindi
  C("aajtak", "Aaj Tak", "India", "hindi", "Hindi"),
  C("ABPNEWS", "ABP News", "India", "hindi", "Hindi"),
  C("zeenews", "Zee News", "India", "hindi", "Hindi"),
  C("IndiaTV", "India TV", "India", "hindi", "Hindi"),
  C("News18India", "News18 India", "India", "hindi", "Hindi"),
  C("ndtvindia", "NDTV India", "India", "hindi", "Hindi"),
  C("RepublicBharat", "Republic Bharat", "India", "hindi", "Hindi"),
  C("TV9Bharatvarsh", "TV9 Bharatvarsh", "India", "hindi", "Hindi"),
  // India: regional
  C("abpmajhatv", "ABP Majha", "India", "regional", "Marathi"),
  C(["tv9marathi", "TV9MarathiLive", "tv9marathinews"], "TV9 Marathi", "India", "regional", "Marathi"),
  C("abpanandatv", "ABP Ananda", "India", "regional", "Bengali"),
  C("PuthiyathalaimuraiTV", "Puthiya Thalaimurai", "India", "regional", "Tamil"),
  C("asianetnews", "Asianet News", "India", "regional", "Malayalam"),
  C("tv9telugulive", "TV9 Telugu", "India", "regional", "Telugu"),
  C("tv9kannada", "TV9 Kannada", "India", "regional", "Kannada"),
  C(["tv9gujarati", "TV9GujaratiLive", "tv9gujaratinews"], "TV9 Gujarati", "India", "regional", "Gujarati"),
  // US: business and markets
  C("CNBC", "CNBC", "US", "business"),
  C("CNBCtelevision", "CNBC Television", "US", "business"),
  C("markets", "Bloomberg Television", "US", "business"),
  C("business", "Bloomberg Originals", "US", "business"),
  C("YahooFinance", "Yahoo Finance", "US", "business"),
  C("FoxBusiness", "Fox Business", "US", "business"),
  C("WSJNews", "Wall Street Journal", "US", "business"),
  C("Reuters", "Reuters", "World", "world"),
  C("FinancialTimes", "Financial Times", "UK", "business"),
  C("TheEconomist", "The Economist", "UK", "business"),
  C("BNNBloomberg", "BNN Bloomberg", "Canada", "business"),
  C("CNBCi", "CNBC International", "World", "business"),
  // US: general news
  C("ABCNews", "ABC News", "US", "general"),
  C("NBCNews", "NBC News", "US", "general"),
  C("CBSNews", "CBS News", "US", "general"),
  C("FoxNews", "Fox News", "US", "general"),
  C("CNN", "CNN", "US", "general"),
  C(["MSNBC", "msnow", "MSNOW"], "MSNBC", "US", "general"),
  C("LiveNOWFOX", "LiveNOW from FOX", "US", "general"),
  C("NewsNation", "NewsNation", "US", "general"),
  C("PBSNewsHour", "PBS NewsHour", "US", "general"),
  C("Newsmax", "Newsmax", "US", "general"),
  C(["weatherchannel", "TheWeatherChannel"], "The Weather Channel", "US", "general"),
  // Europe and UK
  C("SkyNews", "Sky News", "UK", "world"),
  C("BBCNews", "BBC News", "UK", "world"),
  C("GBNewsOnline", "GB News", "UK", "general"),
  C("Channel4News", "Channel 4 News", "UK", "general"),
  C("dwnews", "DW News", "Germany", "world"),
  C(["FRANCE24.English", "France24_en", "FRANCE24English", "france24english"], "France 24", "France", "world"),
  C("euronews", "Euronews", "Europe", "world"),
  C("TRTWorld", "TRT World", "Turkey", "world"),
  // Middle East and Africa
  C("aljazeeraenglish", "Al Jazeera English", "Qatar", "world"),
  C("AlArabiyaEnglish", "Al Arabiya English", "UAE", "world"),
  C(["i24NEWSEnglish", "i24NEWS_EN", "i24news"], "i24NEWS", "Israel", "world"),
  C("africanews", "Africanews", "Africa", "world"),
  C(["SABCNews", "SABCDigitalNews", "SABCNewsOnline"], "SABC News", "South Africa", "world"),
  C("eNCA", "eNCA", "South Africa", "world"),
  // Asia Pacific
  C(["CNA", "channelnewsasia", "CNAasia"], "CNA (Channel NewsAsia)", "Singapore", "world"),
  C("NHKWORLDJAPAN", "NHK World Japan", "Japan", "world"),
  C(["CGTNOfficial", "CGTN", "CGTNnews"], "CGTN", "China", "world"),
  C(["ArirangCoKrArirangTV", "arirangnews", "ArirangNews"], "Arirang News", "South Korea", "world"),
  C("abcnewsaustralia", "ABC News Australia", "Australia", "world"),
  C(["SkyNewsAustralia", "SkyNewsAust", "skynewsaustralia1"], "Sky News Australia", "Australia", "world"),
  C("GEONews", "Geo News", "Pakistan", "world", "Urdu"),
  // Americas
  C("CBCNews", "CBC News", "Canada", "world"),
  C("globalnews", "Global News", "Canada", "world"),
  C("CTVNews", "CTV News", "Canada", "world"),
  // Tech and crypto
  C("CNBCMakeIt", "CNBC Make It", "US", "tech"),
  C(["BloombergTechnology", "BloombergTech", "technology"], "Bloomberg Technology", "US", "tech"),
  C("CoinDesk", "CoinDesk", "World", "tech"),
];

export const SEGMENTS = [["business", "Business & markets"], ["general", "General news"], ["hindi", "Hindi"], ["regional", "Indian regional"], ["world", "World"], ["tech", "Tech & crypto"]];
export const REGION_GROUPS = { India: ["India"], US: ["US"], "Europe & UK": ["UK", "Germany", "France", "Europe", "Turkey"], "Middle East & Africa": ["Qatar", "UAE", "Israel", "Africa", "South Africa"], "Asia Pacific": ["Singapore", "Japan", "China", "South Korea", "Australia", "Pakistan"], "Americas": ["Canada"], Global: ["World"] };

const ID = /^UC[A-Za-z0-9_-]{22}$/;
/** The channel id on a channel page (handle page). */
export function parseChannelId(html) {
  const s = String(html || "");
  const m = s.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})"/) || s.match(/"externalId":"(UC[A-Za-z0-9_-]{22})"/) || s.match(/"channelId":"(UC[A-Za-z0-9_-]{22})"/) || s.match(/<meta itemprop="(?:channelId|identifier)" content="(UC[A-Za-z0-9_-]{22})"/);
  return m && ID.test(m[1]) ? m[1] : null;
}
/** The video live NOW on a channel's /live page, or null (an upcoming or ended stream is not live). */
export function parseLiveVideo(html) {
  const s = String(html || "").replace(/\\"/g, '"');
  const vd = s.match(/"videoDetails"\s*:\s*\{\s*"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"/);
  const m = vd || s.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})"/) || s.match(/<meta property="og:url" content="https:\/\/www\.youtube\.com\/watch\?v=([A-Za-z0-9_-]{11})"/);
  if (!m) return null;
  const live = /"isLive(?:Now)?"\s*:\s*true/.test(s);
  if (!live || /"isUpcoming"\s*:\s*true/.test(s) || /"isLiveNow"\s*:\s*false/.test(s)) return null;
  const t = s.match(/<meta name="title" content="([^"]*)"/) || s.match(/<meta property="og:title" content="([^"]*)"/) || s.match(/"videoDetails"\s*:\s*\{[^{}]*?"title"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  return { videoId: m[1], title: t ? decode(t[1]) : null };
}
const decode = (t) => t.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
/** The channel's video feed (YouTube's public Atom feed, newest 15). */
export function parseVideoFeed(xml) {
  const out = [];
  for (const b of String(xml || "").match(/<entry>[\s\S]*?<\/entry>/g) || []) {
    const id = b.match(/<yt:videoId>([A-Za-z0-9_-]{11})<\/yt:videoId>/)?.[1];
    if (!id) continue;
    const title = decode(b.match(/<title>([\s\S]*?)<\/title>/)?.[1] || "").trim();
    const published = b.match(/<published>([^<]+)<\/published>/)?.[1] || null;
    const views = +(b.match(/<media:statistics views="(\d+)"/)?.[1] || NaN);
    const description = decode(b.match(/<media:description>([\s\S]*?)<\/media:description>/)?.[1] || "").replace(/\s+/g, " ").trim().slice(0, 500) || null;
    out.push({ videoId: id, title, published, views: Number.isFinite(views) ? views : null, description });
  }
  return out;
}
/** Every upload of a channel as one playlist (YouTube's convention: UC... -> UU...). */
export const uploadsPlaylist = (channelId) => (channelId && ID.test(channelId) ? `UU${channelId.slice(2)}` : null);
export const embedUrl = (videoId, { autoplay = true, mute = false } = {}) => `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=${autoplay ? 1 : 0}&mute=${mute ? 1 : 0}&rel=0&modestbranding=1&playsinline=1`;
export const playlistEmbedUrl = (channelId) => `https://www.youtube-nocookie.com/embed/videoseries?list=${uploadsPlaylist(channelId)}&rel=0&modestbranding=1&playsinline=1`;
export const liveFallbackUrl = (channelId) => `https://www.youtube-nocookie.com/embed/live_stream?channel=${channelId}&autoplay=1&rel=0`;

/** Rank videos against a question: every word must appear in the title or description (else any word), newest first among equals. */
export function matchVideos(items, q, { limit = 25 } = {}) {
  const words = String(q || "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
  if (!words.length) return items.slice().sort((a, b) => String(b.published || "").localeCompare(String(a.published || ""))).slice(0, limit);
  const scored = items.map((it) => { const t = `${it.title || ""} ${it.description || ""} ${it.channel || ""}`.toLowerCase(); const hits = words.filter((w) => t.includes(w)).length; const inTitle = words.filter((w) => String(it.title || "").toLowerCase().includes(w)).length; return { it, hits, inTitle }; }).filter((x) => x.hits > 0);
  const all = scored.filter((x) => x.hits === words.length);
  const pool = all.length ? all : scored;
  return pool.sort((a, b) => b.hits - a.hits || b.inTitle - a.inTitle || String(b.it.published || "").localeCompare(String(a.it.published || ""))).slice(0, limit).map((x) => x.it);
}
export const watchUrl = (videoId) => `https://www.youtube.com/watch?v=${videoId}`;
