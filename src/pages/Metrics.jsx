// Metric Builder: your own figure from company accounts (components/MetricBuilder.jsx, engine/metricBuilder.js).
import { PageHead } from "../components/ui.jsx";
import { MetricBuilder } from "../components/MetricBuilder.jsx";
export default function Metrics() { return <div className="page stack"><PageHead title="Metric Builder" sub="Make your own figure from the lines of the accounts, see it over the years for several companies, and rank a list by it." /><MetricBuilder /></div>; }
