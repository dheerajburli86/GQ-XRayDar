// VENDORED SNAPSHOT (2026-12-04) of heatmap-dashboard/src/utils/usFinxray.js. Do not edit by hand; copy again.
// US stocks in the India tile's format (owner, 2026-12-04): the same
// FinXray-style sector vocabulary India uses (IT, Bank, Pharma, Auto, Oil &
// Gas, Realty ...), with a business-level industry under each sector.
//
// Source of truth for each stock is its per-symbol industry label in
// src/industryMap.js (the US tile's existing raw evidence). Every label maps
// to exactly one [sector, industry] pair below; a stock with no label falls
// back on its GICS industry group (GICS_GROUP_TO_FX). Nothing is guessed from
// the company name.
//
// India-only sectors (PSU Bank, PSE, Pvt. Bank) have no US counterpart and
// are not used.

export const US_FX_SECTORS = [
  "IT", "Digital", "Internet & E-Comm", "Bank", "Financial Services", "Capital Markets",
  "Pharma", "Healthcare", "Auto", "Oil & Gas", "Energy", "Metal", "Chemicals", "FMCG",
  "Consumer Durables", "Realty", "Infra", "Mfg.", "Media", "Defence", "Transport & Logistics",
  "Services Sector",
];

// industryMap label -> [sector, industry]
export const US_LABEL_TO_FX = {
  "Packaged software": ["IT", "IT - Software"],
  "Information technology services": ["IT", "IT - Services"],
  "Data processing services": ["IT", "IT - Services"],
  "Semiconductors": ["IT", "Semiconductors"],
  "Semiconductor Equipment & Materials": ["IT", "Semiconductor Equipment"],
  "Electronic production equipment": ["IT", "Semiconductor Equipment"],
  "Computer processing hardware": ["IT", "IT - Hardware"],
  "Computer peripherals": ["IT", "IT - Hardware"],
  "Computer communications": ["IT", "IT - Hardware"],
  "Electronic components": ["IT", "Electronic Components"],
  "Electronic equipment/Instruments": ["IT", "Electronic Equipment & Instruments"],
  "Electronics distributors": ["IT", "Technology Distribution"],
  "Office equipment/Supplies": ["IT", "IT - Hardware"],
  "Consulting Services": ["IT", "IT - Services"],

  "Internet software/Services": ["Digital", "Internet Platforms"],
  "Telecommunications equipment": ["Digital", "Telecom - Equipment & Devices"],
  "Wireless telecommunications": ["Digital", "Telecom - Services"],
  "Major telecommunications": ["Digital", "Telecom - Services"],
  "Specialty telecommunications": ["Digital", "Telecom - Services"],

  "Internet retail": ["Internet & E-Comm", "E-Commerce"],
  "Catalog/Specialty distribution": ["Internet & E-Comm", "E-Commerce"],

  "Major banks": ["Bank", "Major Banks"],
  "Regional banks": ["Bank", "Regional Banks"],
  "Savings banks": ["Bank", "Savings Banks"],

  "Finance/Rental/Leasing": ["Financial Services", "Finance & Leasing"],
  "Financial conglomerates": ["Financial Services", "Financial Conglomerates"],
  "Property/Casualty insurance": ["Financial Services", "Insurance - Property & Casualty"],
  "Multi-line insurance": ["Financial Services", "Insurance - Multi-line"],
  "Life/Health insurance": ["Financial Services", "Insurance - Life & Health"],
  "Specialty insurance": ["Financial Services", "Insurance - Specialty"],
  "Insurance brokers/Services": ["Financial Services", "Insurance Brokers"],
  "Shell Companies": ["Financial Services", "Shell Companies (SPACs)"],

  "Investment managers": ["Capital Markets", "Asset Management"],
  "Investment banks/Brokers": ["Capital Markets", "Investment Banks & Brokers"],
  "Investment trusts": ["Capital Markets", "Investment Trusts & Funds"],
  "Financial publishing/Services": ["Capital Markets", "Exchanges & Financial Data"],

  "Pharmaceuticals: major": ["Pharma", "Pharmaceuticals"],
  "Pharmaceuticals: other": ["Pharma", "Pharmaceuticals"],
  "Pharmaceuticals": ["Pharma", "Pharmaceuticals"],
  "Biotechnology": ["Pharma", "Biotechnology"],

  "Medical specialties": ["Healthcare", "Medical Devices & Equipment"],
  "Medical/Nursing services": ["Healthcare", "Healthcare Services"],
  "Hospital/Nursing management": ["Healthcare", "Hospitals"],
  "Managed health care": ["Healthcare", "Managed Care"],
  "Medical distributors": ["Healthcare", "Healthcare Distribution"],
  "Services to the health industry": ["Healthcare", "Healthcare Services"],
  "Drugstore chains": ["Healthcare", "Pharmacy Retail"],

  "Motor vehicles": ["Auto", "Automobiles"],
  "Auto parts: OEM": ["Auto", "Auto Components"],
  "Automotive aftermarket": ["Auto", "Auto Components"],
  "Auto & Truck Dealerships": ["Auto", "Auto Dealers"],
  "Trucks/Construction/Farm machinery": ["Auto", "Commercial, Construction & Farm Vehicles"],

  "Integrated oil": ["Oil & Gas", "Integrated Oil & Gas"],
  "Oil & gas production": ["Oil & Gas", "Oil & Gas Exploration & Production"],
  "Oil refining/Marketing": ["Oil & Gas", "Refining & Marketing"],
  "Oil & gas pipelines": ["Oil & Gas", "Pipelines & Midstream"],
  "Oilfield services/Equipment": ["Oil & Gas", "Oilfield Services"],
  "Contract drilling": ["Oil & Gas", "Oilfield Services"],
  "Gas distributors": ["Oil & Gas", "Gas Distribution"],

  "Electric utilities": ["Energy", "Power - Utilities"],
  "Alternative power generation": ["Energy", "Power - Renewables"],
  "Water utilities": ["Energy", "Water Utilities"],
  "Coal": ["Energy", "Coal"],
  "Uranium": ["Energy", "Uranium"],

  "Steel": ["Metal", "Steel"],
  "Aluminum": ["Metal", "Aluminium"],
  "Other metals/Minerals": ["Metal", "Metals & Mining"],
  "Precious metals": ["Metal", "Precious Metals"],
  "Gold": ["Metal", "Precious Metals"],
  "Silver": ["Metal", "Precious Metals"],
  "Metal fabrication": ["Metal", "Metal Fabrication"],

  "Chemicals: specialty": ["Chemicals", "Specialty Chemicals"],
  "Chemicals: major diversified": ["Chemicals", "Diversified Chemicals"],
  "Chemicals: agricultural": ["Chemicals", "Fertilizers & Agrochemicals"],
  "Industrial specialties": ["Chemicals", "Specialty Chemicals"],

  "Food: specialty/candy": ["FMCG", "Food Products"],
  "Food: major diversified": ["FMCG", "Food Products"],
  "Food: meat/fish/dairy": ["FMCG", "Food Products"],
  "Agricultural commodities/Milling": ["FMCG", "Agricultural Products"],
  "Beverages: non-alcoholic": ["FMCG", "Beverages"],
  "Beverages: alcoholic": ["FMCG", "Beverages"],
  "Household/Personal care": ["FMCG", "Household & Personal Products"],
  "Tobacco": ["FMCG", "Tobacco"],
  "Consumer sundries": ["FMCG", "Household & Personal Products"],
  "Food retail": ["FMCG", "Food & Staples Retail"],
  "Food distributors": ["FMCG", "Food Distribution"],
  "Discount stores": ["FMCG", "Food & Staples Retail"],

  "Apparel/Footwear": ["Consumer Durables", "Apparel, Footwear & Luxury"],
  "Electronics/Appliances": ["Consumer Durables", "Electronics & Appliances"],
  "Home furnishings": ["Consumer Durables", "Home Furnishings"],
  "Recreational products": ["Consumer Durables", "Leisure Products"],
  "Textiles": ["Consumer Durables", "Textiles"],
  "Other consumer specialties": ["Consumer Durables", "Consumer Specialties"],

  "Real estate investment trusts": ["Realty", "REITs"],
  "Real estate development": ["Realty", "Real Estate Development"],
  "Real Estate Services": ["Realty", "Real Estate Services"],
  "Homebuilding": ["Realty", "Homebuilding"],

  "Engineering & construction": ["Infra", "Construction & Engineering"],
  "Building products": ["Infra", "Building Products"],
  "Construction materials": ["Infra", "Construction Materials"],
  "Environmental services": ["Infra", "Environmental Services"],

  "Industrial machinery": ["Mfg.", "Industrial Machinery"],
  "Electrical products": ["Mfg.", "Electrical Equipment"],
  "Miscellaneous manufacturing": ["Mfg.", "Diversified Manufacturing"],
  "Industrial conglomerates": ["Mfg.", "Industrial Conglomerates"],
  "Tools & hardware": ["Mfg.", "Tools & Hardware"],
  "Containers/Packaging": ["Mfg.", "Containers & Packaging"],
  "Pulp & paper": ["Mfg.", "Paper & Forest Products"],
  "Forest products": ["Mfg.", "Paper & Forest Products"],
  "Wholesale distributors": ["Mfg.", "Trading & Distribution"],

  "Movies/Entertainment": ["Media", "Entertainment"],
  "Entertainment": ["Media", "Entertainment"],
  "Cable/Satellite TV": ["Media", "Cable & Satellite"],
  "Broadcasting": ["Media", "Broadcasting"],
  "Media conglomerates": ["Media", "Media Conglomerates"],
  "Publishing: newspapers": ["Media", "Publishing"],
  "Publishing: books/magazines": ["Media", "Publishing"],
  "Advertising/Marketing services": ["Media", "Advertising & Marketing"],
  "Commercial printing/Forms": ["Media", "Printing & Publication"],

  "Aerospace & defense": ["Defence", "Aerospace & Defence"],

  "Marine shipping": ["Transport & Logistics", "Shipping"],
  "Air freight/Couriers": ["Transport & Logistics", "Air Freight & Logistics"],
  "Airlines": ["Transport & Logistics", "Airlines"],
  "Trucking": ["Transport & Logistics", "Trucking"],
  "Railroads": ["Transport & Logistics", "Railroads"],
  "Other transportation": ["Transport & Logistics", "Transport Services"],

  "Miscellaneous commercial services": ["Services Sector", "Commercial Services & Supplies"],
  "Other consumer services": ["Services Sector", "Consumer Services"],
  "Personnel services": ["Services Sector", "Staffing & Professional Services"],
  "Restaurants": ["Services Sector", "Restaurants"],
  "Hotels/Resorts/Cruise lines": ["Services Sector", "Hotels, Resorts & Cruise Lines"],
  "Casinos/Gaming": ["Services Sector", "Casinos & Gaming"],
  "Specialty stores": ["Services Sector", "Retailing"],
  "Apparel/Footwear retail": ["Services Sector", "Retailing"],
  "Home improvement chains": ["Services Sector", "Retailing"],
  "Department stores": ["Services Sector", "Retailing"],
  "Electronics/Appliance stores": ["Services Sector", "Retailing"],
  "Miscellaneous": ["Services Sector", "Diversified"],
};

// GICS industry group -> [sector, industry], for a stock with no label.
export const GICS_GROUP_TO_FX = {
  "Energy": ["Oil & Gas", "Oil & Gas"],
  "Materials": ["Chemicals", "Materials"],
  "Capital Goods": ["Mfg.", "Capital Goods"],
  "Commercial and Professional Services": ["Services Sector", "Commercial Services & Supplies"],
  "Transportation": ["Transport & Logistics", "Transport Services"],
  "Automobiles and Components": ["Auto", "Automobiles"],
  "Consumer Durables and Apparel": ["Consumer Durables", "Consumer Durables"],
  "Consumer Services": ["Services Sector", "Consumer Services"],
  "Consumer Discretionary Distribution and Retail": ["Services Sector", "Retailing"],
  "Consumer Staples Distribution and Retail": ["FMCG", "Food & Staples Retail"],
  "Food, Beverage, and Tobacco": ["FMCG", "Food Products"],
  "Household and Personal Products": ["FMCG", "Household & Personal Products"],
  "Health Care Equipment and Services": ["Healthcare", "Healthcare Services"],
  "Pharmaceuticals, Biotechnology, and Life Sciences": ["Pharma", "Pharmaceuticals"],
  "Banks": ["Bank", "Regional Banks"],
  "Financial Services": ["Financial Services", "Financial Services"],
  "Insurance": ["Financial Services", "Insurance - Multi-line"],
  "Software and Services": ["IT", "IT - Software"],
  "Technology Hardware and Equipment": ["IT", "IT - Hardware"],
  "Semiconductors and Semiconductor Equipment": ["IT", "Semiconductors"],
  "Telecommunication Services": ["Digital", "Telecom - Services"],
  "Media and Entertainment": ["Media", "Entertainment"],
  "Utilities": ["Energy", "Power - Utilities"],
  "Equity Real Estate Investment Trusts (REITs)": ["Realty", "REITs"],
  "Real Estate Management and Development": ["Realty", "Real Estate Development"],
};

/** A US stock row (already GICS-tagged) -> { fxSector, fxIndustry, fxSource }. */
export function usFinxray(row, labelMap) {
  const label = labelMap?.[row.symbol] ?? labelMap?.[String(row.symbol || "").replace(/-/g, ".")];
  const byLabel = label ? US_LABEL_TO_FX[label] : null;
  if (byLabel) return { fxSector: byLabel[0], fxIndustry: byLabel[1], fxSource: "label" };
  const byGics = GICS_GROUP_TO_FX[row.gicsIndustry];
  if (byGics) return { fxSector: byGics[0], fxIndustry: byGics[1], fxSource: "gics" };
  return { fxSector: null, fxIndustry: null, fxSource: null };
}
