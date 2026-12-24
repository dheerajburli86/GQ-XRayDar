// One shared list of sub-industry names for India, the US and every other market (tracker 18.22). The three sources use about 700 labels of their own;
// each is placed by the first rule its words match. The label is judged, not the company. The source's own name stays beside it. Pure.
export const SUB_INDUSTRY_VERSION = 1;
const R = [
  ["Shell and Blank-Check Companies", /blank.?check|shell compan/i],
  ["Crypto and Digital Assets", /crypto|stablecoin/i],
  // property before banks and services
  ["Mortgage REITs", /mortgage reit/i], ["REITs", /\breits?\b|real estate investment trust|net lease|shopping centers|office properties|^apartments$|single-family rental|self-storage|manufactured housing|senior housing|specialty properties|^logistics & industrial$|cell towers/i],
  ["Real Estate Developers", /residential, commercial projects|real estate.*(develop|diversified)|real estate development|homebuilding|^homebuilding/i], ["Real Estate Services", /real estate.*service|property information/i],
  // finance
  ["Insurance Brokers", /insurance (brokers?|brokerage|distributors)|title, warranty/i], ["Life Insurance", /life.*(insurance|annuity)|insurance - life|life\/health|^life, annuity/i], ["General Insurance and Reinsurance", /insurance|reinsurance|p&c|health insurers|property\/casualty/i],
  ["Exchanges and Market Data", /exchange(s| and data)|stock exchanges|depositor|ratings|credit bureau|financial publishing|trading venues/i],
  ["Payments and Fintech", /payment|card networks|fintech|bnpl|core processing|neobank/i],
  ["Banks", /\bbanks?\b(?!er)|savings banks|commercial banking|diversified \/ commercial/i],
  ["Brokers and Investment Banks", /broker|investment bank|capital market|wealth management/i], ["Asset Managers", /asset manage|investment managers|custody|financial products distributor/i],
  ["Consumer and Specialty Lenders", /nbfc|finance\/rental|housing finance|microfinance|credit services|consumer lenders|mortgage origination|financial institution/i],
  ["Holding and Investment Companies", /holding|investment (company|trusts?)|conglomerate|^diversified$|other financial services|diversified financials|^other$/i],
  // health
  ["Biotechnology", /biotech|vaccines|genetic medicines/i], ["Life Science Tools and Contract Research", /contract research|bioprocess|analytical instruments|healthcare research|genomic|services to the health/i],
  ["Diagnostics and Laboratories", /diagnostic(?!s$)|diagnostics$|clinical lab/i], ["Medical Distribution and Pharmacies", /medical.*distribut|pharma(cy|&| & medical).*(distribut|retail|benefit)|drugstore|pharmacy/i],
  ["Medical Devices and Supplies", /medical (specialties|equipment|devices|consumables)|- devices|devices|surgical|orthoped|neurovascular|vision, dental|imaging equipment|medtech/i],
  ["Hospitals and Care Services", /\bhospitals?\b|care facilities|healthcare service|nursing|senior care|dialysis|wellness|healthcare it/i], ["Animal Health", /animal health/i], ["Pharmaceuticals", /pharma|drug manufacturers|drug-delivery/i],
  // technology
  ["Semiconductor Equipment and Materials", /wafer|electronic production equipment|semiconductor manuf|osat|process materials|metrology|vacuum components/i], ["Semiconductors", /semiconductor|\bics?\b|gpu\/cpu|processors|nand|foundry(?! &? ?casting)|programmable logic|cpu maker/i],
  ["Video Games", /gaming & multimedia|video games/i], ["Internet Platforms", /internet|online|web based|social network|search &|e-retail|e-commerce|marketplace|ride-hailing|digital entertainment/i],
  ["Software", /software|enterprise applications|cybersecurity|observability|cloud platform|data analytics|cpaas/i], ["IT Services and Outsourcing", /it (services|enabled|consult)|information technology services|data processing|government it|bpo|domains, hosting|ai cloud|payroll & hr/i],
  ["Computer Hardware and Storage", /computer|data storage hardware|servers|pcs? &|quantum|office equipment|business equipment|consumer devices|wearables/i],
  ["Telecom Equipment", /telecom.*(equipment|infrastructure)|communication equipment|switching|networking|mission-critical comm|satellite comm/i], ["Telecom Services", /telecom|wireless|cable, pay|connectivity$/i],
  ["Electronic Components and Instruments", /electronic (components|equipment)|pcbs|connectors|photonic|optical|sensing|contract electronics|data capture|electronics distributors|it & electronics/i],
  // media and leisure
  ["Advertising and Marketing", /advertis|agency holding|ad-tech/i], ["Publishing and Printing", /publish|print(ing|ed)? (&|media|inks)|commercial printing|news &|print media/i], ["Broadcasting and Cable", /broadcast|cable|satellite tv|electronic media/i],
  ["Film, Music and Entertainment", /film|movies|entertainment|music|streaming|live events|media/i], ["Casinos and Betting", /casino|betting|gambling/i], ["Hotels, Travel and Cruises", /hotel|lodging|resorts|cruise|travel/i], ["Restaurants", /restaurant|casual dining/i],
  ["Leisure Products", /leisure|recreation|sporting|toys|amusement/i], ["Education", /education|e-learning/i],
  // transport and vehicles
  ["Airlines", /airline/i], ["Airports, Ports and Toll Roads", /airport|port (&|and)? ?services|toll|infrastructure operations|dredging/i], ["Shipping", /shipping|oil storage & transp/i], ["Railways and Rail Equipment", /rail/i],
  ["Logistics and Trucking", /logistic|courier|freight|trucking|road transport|transport related|other transportation|parcel|storage facilities/i],
  ["Vehicle Dealers", /dealer|vehicle auction/i], ["Tyres and Rubber", /tyres|^rubber/i], ["Auto Parts", /auto (components|parts)|automotive aftermarket|powertrain|trading - auto/i],
  ["Trucks, Tractors and Construction Machinery", /commercial vehicles|\btractors|trucks|farm (equipment|machinery)|construction (vehicles|& agri)|heavy trucks/i], ["Cars and Two-Wheelers", /passenger cars|motor vehicles|automobile|vehicle (oems|makers)|wheelers|auto - manuf|cycles/i],
  ["Aerospace and Defence", /aerospace|defen[cs]e|aircraft|ship ?building|space launch/i],
  // energy and utilities
  ["Oil and Gas Services", /oilfield|oil equipment|drilling|offshore/i], ["Oil Refining and Fuel Retail", /refin(er|ing)|lubricants/i], ["Gas Distribution and Pipelines", /gas (distribut|transmission|&? ?energy)|pipelines|lpg|lng|trading - gas/i], ["Oil and Gas Producers", /oil|e&p|integrated majors|mineral, royalty/i],
  ["Coal and Uranium", /coal|uranium/i], ["Solar and Renewable Power", /renewable|solar|alternative power/i], ["Water Utilities", /water/i], ["Power Utilities", /power (gen|trading|distrib|- trans|producers)|electric (util|&)|electric utilities|utilities|merchant power/i],
  // materials
  ["Gold, Silver and Precious Metals", /gold|precious|silver/i], ["Aluminium, Copper and Other Metals", /alumin|copper|zinc|other metals|diversified metals|trading - metals|specialty alloys|lithium|mining|industrial minerals|trading - minerals|industrial materials|ferro/i],
  ["Steel and Iron", /steel|\biron\b|castings/i], ["Cement and Building Materials", /cement|construction materials|ceramic|granite|sanitary|plywood|building (products|envelope)|laminates|refractor/i], ["Glass", /glass/i],
  ["Fertilisers and Crop Chemicals", /fertili[sz]er|agrochem|pesticide|chemicals: agri|agricultural inputs/i], ["Paints and Coatings", /paint/i], ["Industrial Gases", /industrial gases/i], ["Chemicals", /chemical|petrochem|dyes|carbon black|explosives/i],
  ["Packaging", /packaging/i], ["Paper and Forest Products", /paper|forest|timber|pulp/i], ["Plastic Products", /plastic/i],
  // industrials
  ["Waste and Environmental Services", /waste|environment|pollution/i], ["Engineering and Construction", /engineering (&|and) ?(construction|technical)|civil construction|contractors/i], ["Security Services", /security/i],
  ["Electrical Equipment", /electrical|cables - |power (equipment|&)|power & thermal|hvac/i], ["Industrial Distribution and Trading", /distribut|wholesale|trading/i],
  ["Industrial Machinery", /machinery|compressor|flow, motion|automation|elevators|tools|abrasives|precision instruments|industrial (products|specialties|equipment|- spec)|other industrial|metal (fabrication|products)|diversified (industrial )?manufacturing|miscellaneous manufacturing|robotics/i],
  ["Business and Staffing Services", /commercial services|business services|consult|staff|personnel|uniform|rental|testing, inspection|advisory|records/i],
  // consumer
  ["Alcohol", /alcoholic(?<!non-alcoholic)|breweries|beer|spirits/i], ["Soft Drinks, Tea and Coffee", /beverage|tea &|bottlers/i], ["Tobacco", /tobacco|cigarette/i], ["Farm Products and Sugar", /agri|sugar|animal feed|oilseed|edible oil/i],
  ["Food Products", /food(?! retail| distrib)|dairy|meat|seafood|protein|confection|fmcg/i], ["Food Retail", /food retail|supermarket|grocery|foodservice/i],
  ["Household and Personal Care", /household(?! appl)|personal care|beauty|hygiene|consumer sundries|diversified consumer|houseware|stationary/i],
  ["Jewellery, Watches and Luxury", /jewel|luxury/i], ["Clothing, Footwear and Textiles", /apparel|textile|garment|footwear|leather|jute|athletic|brands/i], ["Home Appliances and Electronics", /appliance|consumer electronics|electronics\/appl/i], ["Furniture and Home Goods", /furni|home (&|furnish)|mattress/i],
  ["Retail", /retail|stores|home improvement|department|merchandise|specialty stores/i], ["Consumer Services", /consumer services|personal services|death-care|other consumer|printing/i],
];
// labels whose words would send them to the wrong place
const EXACT = { "Investment Banks & Brokers": "Brokers and Investment Banks", "Investment banks/Brokers": "Brokers and Investment Banks", "Stockbroking & Allied": "Brokers and Investment Banks", "Edible Oil": "Farm Products and Sugar", "Agribusiness & Oilseed/Grain Processing": "Farm Products and Sugar", "Cables - Electricals": "Electrical Equipment",
  "Electrical, Mechanical & Utility Contractors": "Engineering and Construction", "Freight Forwarding & Brokerage": "Logistics and Trucking", "FMCG - Personal Care": "Household and Personal Care", "Consumer Devices & Ecosystem": "Home Appliances and Electronics", "Wearables & Navigation Devices": "Home Appliances and Electronics", "Integrated Resorts & Online Betting": "Casinos and Betting",
  "Research & Advisory": "Business and Staffing Services", "Precious-Metals Royalty & Streaming": "Gold, Silver and Precious Metals", "Electrical & Power Distribution Equipment": "Electrical Equipment", "Power Generation & On-Site Power Equipment": "Electrical Equipment", "Industrial & Electrical MRO Distribution": "Industrial Distribution and Trading",
  "TV Broadcasting & Software Production": "Broadcasting and Cable", "FMCG - Food & Beverages": "Food Products", "Engineering, Design & EDA": "Software", "Drilling Contractors": "Oil and Gas Services", "Eyewear & Ophthalmic Products": "Medical Devices and Supplies", "Seeds & Crop Genetics": "Fertilisers and Crop Chemicals" };
const memo = new Map();
export function commonSubIndustry(label) {
  const s = String(label || "").trim(); if (!s) return null;
  if (!memo.has(s)) memo.set(s, EXACT[s] || R.find(([, re]) => re.test(s))?.[0] || null);
  return memo.get(s);
}
export const COMMON_SUB_INDUSTRIES = R.map(([n]) => n);
