# Sign-in and password reset (Supabase project "GQ-XRayDar", ceneywmgbqmjgrlbtsiw)

## What the app does
- **Forgot password** (`src/components/Account.jsx`): `resetPasswordForEmail`, a 60 s cooldown on "Send again", friendly text for the
  429 rate limit and for "address not authorized" (`src/lib/authLink.js`), and a **code box** that takes the 6-digit code from the same email.
- **Link types handled**: the default `#access_token=…&type=recovery` link, and a custom-template link
  `?token_hash=…&type=recovery` (shows a "Choose a new password" button first; nothing is used up until it is pressed).
- A refresh in the middle of choosing a password keeps the new-password step (`sessionStorage gqta-recovery`).
- An expired / already-used link lands on "Reset your password" with a plain explanation.

## What only the owner can set in the Supabase dashboard (the app cannot)
1. **Authentication → Emails → SMTP settings: turn on custom SMTP** (Resend, SendGrid, Amazon SES ...). Without it Supabase's built-in mailer
   only delivers to the project's own team members and allows about 2 emails an hour, so outsiders never get a reset email.
   After switching it on, raise *Rate limits → Emails sent* (default 30/h with custom SMTP).
2. **Authentication → URL Configuration**: *Site URL* = the XRayDar address; *Redirect URLs* must include it, `https://<xraydar>/**`
   and the GQ Chat address `https://<xraydar>/chat`. A redirect not in this list silently falls back to the Site URL.
3. **Authentication → Emails → Templates → Reset Password** (scanner-proof link and code). Use:

   ```
   <h2>Reset your XRayDar password</h2>
   <p><a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery">Choose a new password</a></p>
   <p>Or enter this code on the reset page: <b>{{ .Token }}</b></p>
   ```
   Mail scanners (Outlook Safe Links, Gmail) open every link once; the default link is one-time, so it is already spent when the person
   clicks it. This link carries only a token that is exchanged when the button in the app is pressed.
4. Until 1 is done, an admin sets a temporary password (People & access).
