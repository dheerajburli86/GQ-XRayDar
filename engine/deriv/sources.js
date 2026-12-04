// Derivatives data adapters. One adapter per exchange / feed; each says what it
// covers and what it needs. Connected: NSE end-of-day files and the live Kite feed (NSE F&O, BSE F&O, MCX,
// currency). The rest are listed so the gap is visible and the slot for each is defined.

export const DERIV_SOURCES = [
  { key: "nse_eod", name: "NSE F&O end-of-day files", status: "connected",
    covers: ["Index and stock futures and options, every listed expiry and strike", "Settlement, close, OI, change in OI, volume, lot size", "Participant-wise OI (FII / DII / Pro / Client)", "F&O ban list and market-wide position limits"],
    timing: "After the exchange publishes the day's files (about 18:00-20:00 IST)" },
  { key: "live_fo", name: "Live F&O stream (Zerodha Kite, dedicated app)", status: "connected",
    covers: ["Every listed future and option on NSE F&O, BSE F&O, MCX and NSE / BSE currency (about 100,000 contracts)", "Live chain with bid / ask, bid / ask IV, OI, OI change and volume", "Five-level depth, time and sales with aggressor side, footprint and net aggressor volume (streamed contracts)", "Large prints, blocks and sweeps; live unusual volume / OI", "Minute series of PCR, OI and ATM IV; minute / daily candles with OI from Kite history"],
    timing: "Streams 9,000 contracts (spots, every future, options nearest the money) on three WebSockets; every other contract re-quoted in rounds of a few minutes" },
  { key: "nse_span", name: "NSE SPAN risk-parameter files", status: "not connected", needs: "Daily SPAN files and a SPAN calculator.", unlocks: ["Exchange-accurate SPAN + exposure margin and spread benefits"] },
  { key: "bse_fo", name: "BSE derivatives (SENSEX, BANKEX, SENSEX50)", status: "connected", covers: ["Live through Kite; each session stored at the close by the live feed"] },
  { key: "mcx", name: "MCX commodity futures and options", status: "connected", covers: ["Live through Kite (crude oil, natural gas, gold, silver, base metals and more); sessions stored by the live feed"] },
  { key: "nse_cds", name: "NSE and BSE currency derivatives", status: "connected", covers: ["Live through Kite (USDINR, EURINR, GBPINR, JPYINR and cross pairs); sessions stored by the live feed"] },
  { key: "intl", name: "CME, Eurex, CBOE, SGX, ICE", status: "not connected", needs: "Vendor data licences per exchange; subject to local rules." },
  { key: "macro_calendar", name: "Macro and policy calendar (RBI, Fed, budget, data releases)", status: "not connected", needs: "A calendar feed; until then events can be added by hand on the Catalyst calendar." },
];
