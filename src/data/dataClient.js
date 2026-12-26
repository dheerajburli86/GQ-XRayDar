// The one place that opens a connection to the market data. With VITE_API_URL it goes through our backend, which checks the login and holds the
// database key; otherwise straight to Supabase with the public key.
import { createClient } from "@supabase/supabase-js";
import { API_URL, token } from "../lib/server.js";

const env = import.meta.env;
export const DATA_ON = !!(API_URL || (env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY));

const memberFetch = async (url, opts = {}) => {
  const headers = new Headers(opts.headers), t = await token();
  headers.delete("apikey"); headers.delete("authorization");
  if (t) headers.set("authorization", `Bearer ${t}`);
  return fetch(url, { ...opts, headers });
};

export const dataClient = () => (API_URL
  ? createClient(`${API_URL}/data`, "member", { auth: { persistSession: false, autoRefreshToken: false, storageKey: "gqta-data" }, global: { fetch: memberFetch } })
  : createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } }));
