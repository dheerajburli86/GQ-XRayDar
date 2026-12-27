// One line-icon set for the whole app (Lucide), keyed by menu key, instead of a mix of symbols and emoji that looked
// different on every device. A key with no icon of its own falls back to its page's, then to the symbol in nav.js.
import {
  FileSearch, Cable, Mic, House, Radar, Microscope, Layers, ListFilter, Telescope, Landmark, ChartNoAxesCombined, LayoutGrid, Wallet, ListChecks, BriefcaseBusiness, BookOpenCheck, FlaskConical,
  Building2, Hexagon, Network, Boxes, ArrowLeftRight, Weight, Trophy, SquarePlus, PiggyBank, Upload, Database, Newspaper, FolderTree, RefreshCw, History, Grid3x3, PieChart,
  ArrowDownUp, Activity, Sigma, Tv, ChartCandlestick, AudioLines, Spline, ChartLine, LayoutDashboard, Clock, Grid2x2, SquareFunction, Star, FileText, CalendarDays, FolderOpen,
  Sparkles, FlaskRound, Info, Bell, SquareCheck, NotebookPen, MessagesSquare, Radio, Settings, ShieldCheck, Sprout, TrendingUp, Fingerprint, FileChartColumn, Zap, SlidersHorizontal,
  Columns3, Waves, Blocks, Scale, CalendarClock, Siren, ScanSearch, Search, Repeat, Milestone, Combine, IndianRupee, Globe, GraduationCap, Table2, PanelsTopLeft,
} from "lucide-react";
import { TelegramIcon } from "./TelegramIcon.jsx";

const ICONS = {
  home: House, learn: GraduationCap, market: Radar, analysis: Microscope, stocks: Microscope, stock: Microscope, "analysis?view=fa": FileChartColumn, "analysis?view=ta": ChartCandlestick, "analysis?view=tf": Columns3,
  weinstein: Milestone, sectorfund: Building2, sectors: PieChart, dhome: Layers, dchain: Table2, dfut: Repeat, dvol: Waves, dstrat: Blocks, drisk: Scale, dexpiry: CalendarClock, dunusual: Siren,
  dscreen: ScanSearch, dresearch: FlaskConical, scanners: ListFilter, screener: SlidersHorizontal, signals: Zap, early: Sprout, rs: TrendingUp, imbeti: Fingerprint, grir: PanelsTopLeft, funnel: Telescope,
  macro: Landmark, mktmacro: ChartNoAxesCombined, heatmap: LayoutGrid, portfolio: Wallet, watchlists: ListChecks, pms: BriefcaseBusiness, pmsledger: BookOpenCheck, paper: FlaskConical,
  idx: Hexagon, "idx?t=ex": Landmark, "idx?t=gq": Hexagon, indices: Network, indexsets: Boxes, ewcw: ArrowLeftRight, ww: Weight, etfperf: Trophy, myindex: SquarePlus, dmf: PiggyBank, histimport: Upload, dmacro: Database,
  briefs: Newspaper, explorer: FolderTree, rotation: RefreshCw, timemachine: History, glocom: Grid3x3, gport: Combine, rsgloloc: ArrowDownUp, breadth: Activity, breadthan: Sigma, newstv: Tv, xasset: Globe,
  chart: ChartCandlestick, "screens/RSIACC": AudioLines, "screens/RSCACC": AudioLines, "screens/RSIMMA": Spline, "screens/RSCMMA": Spline, brp: ChartLine, tiles: Grid2x2, orb: Clock, workspace: LayoutDashboard, indicators: SquareFunction,
  scores: Star, research: FileText, results: CalendarDays, filings: FolderOpen, interviews: Mic, supply: Network, aireads: FileSearch, metrics: Sigma, findco: Search, assistant: Sparkles, backtest: FlaskRound, method: Info, alerts: Bell, tasks: SquareCheck, notes: NotebookPen,
  community: MessagesSquare, finxray: Radio, connect: Cable, settings: Settings, data: Database, admin: ShieldCheck, rupee: IndianRupee,
};
/** Market codes instead of flag emoji (Windows does not draw flags). */
const CODE = [[/m=C:India|m=India|cat=india/, "IN"], [/m=C:United States|m=US|cat=us/, "US"], [/m=G(lobal)?$|cat=global/, "GL"]];

export function NavIcon({ k, size = 17, fallback = null }) {
  const key = String(k || "");
  if (key === "telegram") return <TelegramIcon size={size} />;
  const code = CODE.find(([rx]) => rx.test(key));
  if (code) return <span className="mkt-code" aria-hidden>{code[1]}</span>;
  const I = ICONS[key] || ICONS[key.split("?")[0]];
  return I ? <I size={size} strokeWidth={1.75} aria-hidden /> : fallback;
}
