// Chooses the data source. Supabase when VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY
// are set (and VITE_DATA_SOURCE is not "demo"); otherwise the synthetic demo.
import { createDemoApi } from "./demoApi.js";
import { DATA_ON } from "./dataClient.js";
import { createSupabaseApi } from "./supabaseApi.js";

const env = import.meta.env;
export const DATA_SOURCE = env.VITE_DATA_SOURCE === "demo" || !DATA_ON ? "demo" : "supabase";

let instance = null;
const listeners = new Set();
export const onProgress = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

export function getApi() {
  if (instance) return instance;
  instance = DATA_SOURCE === "demo"
    ? createDemoApi((p) => listeners.forEach((f) => f(p)))
    : createSupabaseApi();
  return instance;
}
