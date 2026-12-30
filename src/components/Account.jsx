// Sign-in gate and the signed-in account. Anyone may create an account (owner, 2026-11-24): email + password.
// Accounts are created by the TA server already confirmed (no confirmation email), then the browser signs in.
import { LegalLinks } from "./PrivacySettings.jsx";
import { clearAccountData } from "../lib/storage.js";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { CHAT_ONLY, SS_CHAT, CHAT_NAME } from "../lib/chatOnly.js";
import { readRecoveryLink, resetErrorText } from "../lib/authLink.js";
import { auth, LOGIN_REQUIRED, SERVER_ON, api, startSync, flushSync } from "../lib/server.js";
import { rememberSession, savedAccounts, switchTo, addAnotherAccount, forgetAccount, takePrefillEmail, setAccountName } from "../lib/accounts.js";
import { Ic } from "./Ic.jsx";
const MIN_PW = SS_CHAT ? 4 : 8; // GQ Chat, the separate app: any 4 characters (Sir, 30 Dec 2026)

/** Changes of the last seconds go to the account before it is left; never waits more than 4 seconds. */
const sendWaiting = () => Promise.race([flushSync(), new Promise((r) => setTimeout(r, 4000))]).catch(() => {});
const Ctx = createContext({ session: null, me: null, serverOn: false });

// How this page was opened, read ONCE at import, before supabase-js (detectSessionInUrl) cleans the address:
//   #access_token=...&type=recovery      the implicit link from the default email template
//   ?token_hash=...&type=recovery        a link from a custom template (the scanner-proof one, see docs/AUTH.md)
// A refresh in the middle of choosing a password must not skip that step, so the state is kept for the tab.
const RECOVERY_KEY = "gqta-recovery";
const LINK_AT_LOAD = readRecoveryLink();
const flagRecovery = (on) => { try { on ? sessionStorage.setItem(RECOVERY_KEY, "1") : sessionStorage.removeItem(RECOVERY_KEY); } catch { /* private mode */ } };
const flaggedRecovery = () => { try { return sessionStorage.getItem(RECOVERY_KEY) === "1"; } catch { return false; } };
if (LINK_AT_LOAD.implicit) flagRecovery(true);

const SIGNED_IN_HERE = (() => { try { return !!localStorage.getItem("gqta-auth"); } catch { return false; } })();

export const useAccount = () => useContext(Ctx);

export function AccountProvider({ children }) {
  const [session, setSession] = useState(undefined); // undefined = still checking
  const [me, setMe] = useState(null);
  const [meError, setMeError] = useState(null);
  const [recovering, setRecovering] = useState(() => LINK_AT_LOAD.implicit || flaggedRecovery());
  const [tokenHash, setTokenHash] = useState(LINK_AT_LOAD.tokenHash);

  useEffect(() => {
    if (!auth) { setSession(null); return; }
    auth.getSession().then(({ data }) => { setSession(data.session || null); if (data.session) rememberSession(data.session); });
    const { data } = auth.onAuthStateChange((e, s) => { if (e === "PASSWORD_RECOVERY") { flagRecovery(true); setRecovering(true); } if (s) rememberSession(s); setSession(s || null); });
    return () => data.subscription.unsubscribe();
  }, []);

  const refreshMe = useCallback(async () => {
    if (!SERVER_ON) return null;
    try { const m = await api("GET", "/api/me"); setMe(m); setMeError(null); return m; }
    catch (e) { setMeError(e.message); return null; }
  }, []);

  useEffect(() => {
    if (!SERVER_ON) return;
    if (LOGIN_REQUIRED && !session) { setMe(null); return; }
    let live = true, timer = null;
    const start = (tries) => refreshMe().then((m) => { if (!live) return; if (!m) { timer = setTimeout(() => start(Math.min(tries + 1, 4)), 5000 * 2 ** tries); } else { if (m.email && m.displayName) setAccountName(m.email, m.displayName); startSync(m.email || session?.user?.email).catch((e) => console.warn(`[sync] ${e.message}`)); } });
    start(0);
    return () => { live = false; clearTimeout(timer); };
  }, [session, refreshMe]);

  const signOut = async () => { await window.__beforeSignOut?.(); forgetAccount(session?.user?.email); await sendWaiting(); await auth?.signOut({ scope: "local" }); setMe(null); clearAccountData(); window.location.reload(); };
  const value = { session, me, meError, serverOn: SERVER_ON, refreshMe, signOut, email: session?.user?.email || me?.email || null };

  if (LOGIN_REQUIRED) {
    // Signed in here before: open straight away while the session is confirmed (a second or less). If it turns out to be over,
    // the sign-in screen takes over. Nothing private is on the opening page. Never signed in here: a blank moment, no message.
    if (session === undefined) return SIGNED_IN_HERE && !tokenHash && !recovering ? <Ctx.Provider value={value}>{children}</Ctx.Provider> : null;
    const finishRecovery = () => { flagRecovery(false); setRecovering(false); setTokenHash(null); history.replaceState(null, "", window.location.pathname); };
    // a custom-template link: nothing is used up until the person presses the button (mail scanners only fetch, they never click)
    if (tokenHash && !(session && recovering)) return <ConfirmLink tokenHash={tokenHash} onVerified={() => { flagRecovery(true); setRecovering(true); }} onCancel={finishRecovery} />;
    if (!session) return <SignIn />;
    if (recovering) return <NewPassword onDone={finishRecovery} />;
    if (SERVER_ON && meError && /disabled/i.test(meError)) return <Blocked text={meError} onSignOut={signOut} />;
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function Brand({ sub }) {
  return <div className="brand"><div className="logo">{SS_CHAT ? "GQ" : CHAT_ONLY ? "XR" : "GQ"}</div><div><div className="t1">{CHAT_ONLY ? CHAT_NAME : "GQ XRayDar"}</div><div className="t2">{sub}{CHAT_ONLY && !SS_CHAT && sub === "Create your account" ? " · free, no XRayDar needed" : ""}</div></div></div>;
}
function Blocked({ text, onSignOut }) {
  return <div className="loading-screen"><div className="box card stack" style={{ maxWidth: 420 }}><Brand sub="Account" /><div className="note warn">{text}</div><button className="btn" onClick={onSignOut}>Sign out</button></div></div>;
}

/** A reset link from the custom template: one press turns the token in the address into a session. */
function ConfirmLink({ tokenHash, onVerified, onCancel }) {
  const [err, setErr] = useState(null); const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr(null);
    const { error } = await auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
    setBusy(false);
    if (error) setErr(/expired|invalid|used/i.test(error.message) ? "This reset link has expired or was already used. Go back and ask for a new one." : error.message);
    else onVerified();
  };
  return (
    <div className="loading-screen"><div className="box card stack signin" style={{ maxWidth: 400, width: "100%" }}>
      <Brand sub="Reset your password" />
      <div className="small">Press the button to choose a new password for your account.</div>
      <button className="btn primary" onClick={go} disabled={busy}>{busy ? "Please wait…" : "Choose a new password"}</button>
      {err && <div className="note warn" role="alert">{err}</div>}
      <a className="small" href="#" onClick={(e) => { e.preventDefault(); onCancel(); }}>Back to sign in</a>
    </div></div>
  );
}

/** Shown after the reset link in the email is opened: choose a new password. */
function NewPassword({ onDone }) {
  const [pw, setPw] = useState(""); const [pw2, setPw2] = useState(""); const [err, setErr] = useState(null); const [busy, setBusy] = useState(false);
  const submit = async (ev) => {
    ev.preventDefault(); setErr(null);
    if (pw.length < 8) { setErr("Use a password of at least 8 characters."); return; }
    if (pw !== pw2) { setErr("The two passwords are different."); return; }
    setBusy(true);
    const { error } = await auth.updateUser({ password: pw });
    setBusy(false);
    if (error) setErr(/same.*different|different from the old/i.test(error.message) ? "Choose a password different from your old one." : /session|jwt|expired|missing/i.test(error.message) ? "This reset session has run out. Go back to sign in and ask for a new link." : error.message); else onDone();
  };
  return (
    <div className="loading-screen"><form className="box card stack signin" style={{ maxWidth: 400, width: "100%" }} onSubmit={submit}>
      <Brand sub="Choose a new password" />
      <label className="stack" style={{ gap: 4 }}><span className="small muted">New password (at least 8 characters)</span><input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
      <label className="stack" style={{ gap: 4 }}><span className="small muted">New password again</span><input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></label>
      <button className="btn primary" type="submit" disabled={busy}>{busy ? "Please wait…" : "Save new password"}</button>
      {err && <div className="note warn" role="alert">{err}</div>}
      <a className="small" href="#" onClick={async (e) => { e.preventDefault(); await auth.signOut({ scope: "local" }); onDone(); }}>Cancel and sign out</a>
    </form></div>
  );
}

/** Sign in / create account / forgot password. */
export function SignIn() {
  const [mode, setMode] = useState("in"); // in | up | forgot
  const [email, setEmail] = useState(() => takePrefillEmail());
  const [via, setVia] = useState("email"); // sign in / up with an email or a phone number
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [saved, setSaved] = useState(() => savedAccounts());
  const [name, setName] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [note, setNote] = useState(null);
  const [sentTo, setSentTo] = useState(null); // the address a reset email was just sent to: shows the code box
  const [code, setCode] = useState("");
  const [wait, setWait] = useState(0);
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait(wait - 1), 1000); return () => clearTimeout(t); }, [wait]);
  useEffect(() => { // a reset link that failed lands here with the reason in the address
    if (/error_code=otp_expired|error=access_denied/.test(window.location.hash)) {
      setMode("forgot"); setErr("That reset link has expired or was already used (email apps often open links once to scan them). Enter your email to get a fresh one, and open it straight away.");
      history.replaceState(null, "", window.location.pathname);
    }
  }, []);
  const go = (m) => { setMode(m); setErr(null); setNote(null); setSentTo(null); setCode(""); };
  const useCode = async () => { // the 6-digit code in the email (when the template carries it): works even when the link was used up by a scanner
    const c = code.replace(/\s/g, "");
    if (!/^\d{6,8}$/.test(c)) { setErr("Enter the code from the email (digits only)."); return; }
    setBusy(true); setErr(null);
    const { error } = await auth.verifyOtp({ email: sentTo, token: c, type: "recovery" });
    setBusy(false);
    if (error) setErr(/expired|invalid/i.test(error.message) ? "That code is wrong or has expired. Ask for a new email." : error.message);
    else flagRecovery(true); // PASSWORD_RECOVERY follows and shows the new-password step
  };

  const signIn = async (e, p) => {
    const { error } = await auth.signInWithPassword({ email: e.trim(), password: p });
    if (error) throw new Error(/invalid login/i.test(error.message) ? (SS_CHAT ? "Wrong name or password." : "Wrong email or password.") : error.message);
  };
  const submit = async (ev) => {
    ev?.preventDefault();
    if (busy) return;
    setErr(null); setNote(null);
    const e = email.trim();
    if (SS_CHAT) { // a username, an address (real or made up) and a password: nothing else
      setBusy(true);
      try {
        if ((mode === "up" ? !name.trim() : !e) || !password) throw new Error("Fill in your name and password.");
        if (mode === "up") {
          if (e && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) throw new Error("Leave the email empty, or write it like name@example.com. It can be made up.");
          await api("POST", "/api/auth/signup", { username: name.trim(), email: e, password });
        }
        await signIn(mode === "up" ? e || name.trim() : e, password);
      } catch (x) { setErr(x.message); } finally { setBusy(false); }
      return;
    }
    const byPhone = via === "phone" && mode !== "forgot";
    if (byPhone) { if (phone.replace(/\D/g, "").length < 8) { setErr("Enter your phone number with its country code, e.g. +91 98765 43210."); return; } }
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) { setErr("Enter a valid email address."); return; }
    setBusy(true);
    try {
      if (byPhone) {
        if (mode === "up") {
          if (name.trim().length < 2) throw new Error("Enter your name (at least 2 characters).");
          if (password.length < MIN_PW) throw new Error(`Use a password of at least ${MIN_PW} characters.`);
          if (password !== password2) throw new Error("The two passwords are different.");
          await api("POST", "/api/auth/signup", { phone: phone.trim(), password, name: name.trim() });
        }
        const t = await api("POST", "/api/auth/phone-login", { phone: phone.trim(), password });
        const { error } = await auth.setSession({ access_token: t.access_token, refresh_token: t.refresh_token });
        if (error) throw new Error(error.message);
      } else if (mode === "in") await signIn(e, password);
      else if (mode === "up") {
        if (name.trim().length < 2) throw new Error("Enter your name (at least 2 characters).");
        if (password.length < MIN_PW) throw new Error(`Use a password of at least ${MIN_PW} characters.`);
        if (password !== password2) throw new Error("The two passwords are different.");
        await api("POST", "/api/auth/signup", { email: e, password, name: name.trim() });
        await signIn(e, password);
      } else {
        if (wait > 0) return;
        const { error } = await auth.resetPasswordForEmail(e, { redirectTo: window.location.origin + window.location.pathname });
        if (error) { if (error.status === 429) setWait(60); throw new Error(resetErrorText(error)); }
        setWait(60); setSentTo(e);
        setNote(`If ${e} has an account, a reset email is on its way. Open the link in it straight away, on this device if you can. If it says the link was already used, type the code from the same email below. Nothing after a few minutes (check spam)? Ask an admin to set a temporary password.`);
      }
    } catch (x) { setErr(x.message); }
    finally { setBusy(false); }
  };

  return (
    <div className="loading-screen"><form className="box card stack signin" style={{ maxWidth: 400, width: "100%" }} onSubmit={submit}>
      <Brand sub={mode === "up" ? "Create your account" : mode === "forgot" ? "Reset your password" : "Sign in"} />
      {mode !== "forgot" && (
        <div className="seg" role="tablist">
          <button type="button" className={mode === "in" ? "on" : ""} onClick={() => go("in")}>Sign in</button>
          <button type="button" className={mode === "up" ? "on" : ""} onClick={() => go("up")}>Create account</button>
        </div>
      )}
      {mode === "in" && saved.length > 0 && (
        <div className="stack saved-accts" style={{ gap: 6 }}>
          <span className="small muted">Accounts on this device: one click, no password</span>
          {saved.map((a) => (
            <div key={a.email} className="row between saved-acct">
              <button type="button" className="btn" style={{ flex: 1, justifyContent: "flex-start" }} disabled={busy}
                onClick={async () => { setBusy(true); setErr(null); const ok = await switchTo(auth, a.email); if (!ok) { setBusy(false); setSaved(savedAccounts()); setEmail(a.email); setErr(`The saved session for ${a.email} has ended. Enter its password once to sign in again.`); } }}>
                <Ic n="user" /> <b>{a.name || a.email.split("@")[0]}</b> <span className="small muted">{/\.invalid$/.test(a.email) ? (SS_CHAT ? "" : "phone account") : a.email}</span></button>
              <button type="button" className="btn sm ghost" title="Remove this account from this device" onClick={() => { forgetAccount(a.email); setSaved(savedAccounts()); }}>✕</button>
            </div>))}
          <span className="small muted">Or sign in with another account:</span>
        </div>)}
      {mode === "up" && <label className="stack" style={{ gap: 4 }}><span className="small muted">{SS_CHAT ? "Your name" : "Your name (shown to other people)"}</span><input name="username" autoComplete={SS_CHAT ? "off" : "name"} autoCapitalize="none" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /></label>}
      {mode !== "forgot" && !SS_CHAT && (
        <div className="seg" role="tablist">
          <button type="button" className={via === "email" ? "on" : ""} onClick={() => { setVia("email"); setErr(null); }}>Email</button>
          <button type="button" className={via === "phone" ? "on" : ""} onClick={() => { setVia("phone"); setErr(null); }}>Phone number</button>
        </div>)}
      {via === "phone" && mode !== "forgot"
        ? <label className="stack" style={{ gap: 4 }}><span className="small muted">Phone number (with country code)</span><input type="tel" name="phone" autoComplete="username tel" inputMode="tel" placeholder="+91 98765 43210" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
        : <label className="stack" style={{ gap: 4 }}><span className="small muted">{!SS_CHAT ? "Email" : mode === "up" ? "Email (you can leave this empty)" : "Name or email"}</span><input type={SS_CHAT ? "text" : "email"} autoCapitalize="none" autoCorrect="off" spellCheck={false} name="email" autoComplete="username email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>}
      {mode !== "forgot" && <label className="stack" style={{ gap: 4 }}><span className="small muted">Password{mode === "up" ? ` (${MIN_PW} characters or more)` : ""}</span><input type={show ? "text" : "password"} name="password" autoComplete={mode === "up" ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} /></label>}
      {SS_CHAT && <label className="row small" style={{ gap: 6 }}><input type="checkbox" style={{ width: 18, minWidth: 18, height: 18, margin: 0 }} checked={show} onChange={(e) => setShow(e.target.checked)} />Show password</label>}
      {mode === "up" && !SS_CHAT && <label className="stack" style={{ gap: 4 }}><span className="small muted">Password again</span><input type="password" autoComplete="new-password" value={password2} onChange={(e) => setPassword2(e.target.value)} /></label>}
      <button className="btn primary" type="submit" disabled={busy || (mode === "forgot" && wait > 0)}>{busy ? "Please wait…" : mode === "in" ? "Sign in" : mode === "up" ? "Create account" : wait > 0 ? `Send again in ${wait}s` : sentTo ? "Send again" : "Send reset link"}</button>
      {err && <div className="note warn" role="alert">{err}</div>}
      {note && <div className="note">{note}</div>}
      {mode === "forgot" && sentTo && (
        <label className="stack" style={{ gap: 4 }}><span className="small muted">Code from the email (if it has one)</span>
          <div className="row"><input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} style={{ flex: 1 }} /><button type="button" className="btn sm" onClick={useCode} disabled={busy}>Use code</button></div></label>
      )}
      {mode === "up" && (SS_CHAT ? <div className="small muted">Keep the password safe: it cannot be sent to you again.</div> : <LegalLinks />)}
      {!SS_CHAT && <div className="row between small">
        {mode === "forgot" ? <a href="#" onClick={(e) => { e.preventDefault(); go("in"); }}>Back to sign in</a> : <a href="#" onClick={(e) => { e.preventDefault(); go("forgot"); }}>Forgot password?</a>}
      </div>}
    </form></div>
  );
}

/** The account menu in the top bar: name, change name / password, sign out. */
export function AccountMenu() {
  const acct = useAccount();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState(null);
  if (!acct.session && !acct.me) return null;
  const label = acct.me?.displayName || (/\.invalid$/.test(acct.email || "") ? "" : acct.email?.split("@")[0]) || "Account";
  const saveName = async () => { try { await api("PATCH", "/api/me", { displayName: name }); await acct.refreshMe(); setMsg("Name saved."); } catch (e) { setMsg(e.message); } };
  const savePw = async () => {
    if (pw.length < MIN_PW) { setMsg(`Use at least ${MIN_PW} characters.`); return; }
    const { error } = await auth.updateUser({ password: pw });
    setMsg(error ? error.message : "Password changed."); if (!error) setPw("");
  };
  return (
    <span className="acct-menu">
      <button className="btn sm ghost" onClick={() => { setOpen(!open); setName(acct.me?.displayName || ""); setMsg(null); }} title={acct.email || ""}><Ic n="user" /> <span className="acct-name">{label}</span></button>
      {open && (
        <div className="acct-pop card stack" onMouseLeave={() => setOpen(false)}>
          <div className="small muted">{/\.invalid$/.test(acct.email || "") ? "Signed in with your phone number" : acct.email}{acct.me?.isAdmin ? " · admin" : ""}</div>
          <label className="stack" style={{ gap: 4 }}><span className="small muted">Name shown to others</span>
            <div className="row"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} style={{ flex: 1 }} /><button className="btn sm" onClick={saveName}>Save</button></div></label>
          {auth && <label className="stack" style={{ gap: 4 }}><span className="small muted">New password</span>
            <div className="row"><input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} style={{ flex: 1 }} /><button className="btn sm" onClick={savePw}>Change</button></div></label>}
          {!SS_CHAT && <div className="small muted">GQ Agent: {acct.me?.agentAccess?.enabled ? "on" : "off (an admin can switch it on)"}</div>}
          {msg && <div className="small">{msg}</div>}
          {acct.me?.isAdmin && !SS_CHAT && <div className="row" style={{ gap: 6 }} title="Internal tools, kept out of the menu"><span className="small muted">Admin:</span><a className="btn sm" href="#/data" onClick={() => setOpen(false)}>⛁ Data centre</a><a className="btn sm" href="#/admin" onClick={() => setOpen(false)}>⚿ People & access</a></div>}
          {acct.session && <SwitchAccounts current={acct.email} />}
          {acct.session && <button className="btn sm" onClick={acct.signOut} title="Signs this account out everywhere on this device; the other remembered accounts stay">Sign out</button>}
        </div>
      )}
    </span>
  );
}

/** Remembered accounts in the account menu: switch with one click, or add another (owner, 9 Dec 2026). */
function SwitchAccounts({ current }) {
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const others = savedAccounts().filter((a) => a.email !== String(current || "").toLowerCase());
  return (
    <div className="stack" style={{ gap: 4, borderTop: "1px solid var(--line)", paddingTop: 8 }}>
      <span className="small muted">Switch account</span>
      {others.map((a) => (
        <button key={a.email} className="btn sm" style={{ justifyContent: "flex-start" }} disabled={!!busy}
          onClick={async () => { setBusy(a.email); setMsg(null); await sendWaiting(); const ok = await switchTo(auth, a.email); if (!ok) { setBusy(null); setMsg(`${a.email} needs its password again.`); addAnotherAccount(a.email); } }}>
          {busy === a.email ? "Switching…" : <><Ic n="user" /> {a.name || a.email.split("@")[0]} <span className="small muted">{a.email}</span></>}</button>))}
      <button className="btn sm ghost" style={{ justifyContent: "flex-start" }} onClick={async () => { await sendWaiting(); addAnotherAccount(""); }}>＋ Add another account</button>
      {msg && <div className="small">{msg}</div>}
    </div>
  );
}
