// The team's six groups for the feature list (24 Dec 2026). Built and confident = live: there is no separate "in review" group.
export const FEATURE_GROUPS = [
  { id: "live", label: "Done and live" },
  { id: "part", label: "Partly done" },
  { id: "partPaid", label: "Partly done: paid data source missing" },
  { id: "wip", label: "Work in progress" },
  { id: "paid", label: "Not done: paid data source missing" },
  { id: "public", label: "Not done: public data not added yet" },
];
export function featureGroup(f) {
  if (["Live", "Done", "In review"].includes(f.status)) return "live";
  if (f.status === "Work in progress") return "wip";
  if (f.status === "In progress") return f.needsPaid ? "partPaid" : "part";
  return f.status === "Blocked" || f.needsPaid ? "paid" : "public";
}
export const featureCounts = (list) => FEATURE_GROUPS.map((g) => ({ ...g, n: list.filter((f) => featureGroup(f) === g.id).length }));
