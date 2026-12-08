# OP-13 — Verification-code email in 14 languages (staged by EML-001)

What the code does (EML-001): when a user asks for a 6-digit code (Pro recovery through `api/verify-access.js`, or data deletion through `api/delete-my-data.js`), the API sends the page language to Supabase Auth as user metadata `lang`. It takes the `lang` field from the JSON body, or else the `X-MP-Lang` header that `public/js/pro-recovery.js` sends. Allowed values: ro, en, es, fr, de, pt, ru, ar, zh, ja, hi, tr, it, ko. Anything else becomes `en`. The email templates below read that value as `.Data.lang` and choose the text block.

Nothing here changes Supabase by itself. These are owner steps in the dashboard.

## 1. Templates (Supabase → Authentication → Emails → Templates)

| Dashboard template | Subject | Body (switch the editor to source / HTML, paste the whole file) |
|---|---|---|
| **Magic Link** | see `subjects.md` (plain fallback: `Meal Planner – verification code`) | `magic-link.html` |
| **Confirm signup** | same subject | `confirm-signup.html` |

Both are needed. `signInWithOtp` sends **Confirm signup** the first time an email is used (the Auth user is new) and **Magic Link** after that. The two bodies are identical apart from the first comment line.

Body rules (checked by `tests/security/eml001-code-email-lang.test.mjs`): the code `{{ .Token }}` appears large and the same for everyone. There are no links and no images, and all styles are inline. One short block covers each of the 14 languages, and English is the `{{ else }}` branch. The Arabic block is `dir="rtl"`.

## 2. OTP settings (Authentication → Providers → Email, or Authentication → Settings, depending on the dashboard version)

- **Email OTP length:** `6`. The planner UI accepts exactly 6 digits.
- **Email OTP expiration:** `600` seconds (10 minutes) suggested. The text says "expires soon" and does not name a number, so any value works without editing the templates.

## 3. Custom SMTP for testing (Authentication → Emails → SMTP Settings → Enable custom SMTP)

Fill these from the **Mailtrap → Email Sandbox → your inbox → SMTP settings** page. Copy the values there; nothing here contains a credential:

| Supabase field | Value |
|---|---|
| Host | the sandbox SMTP host shown in Mailtrap |
| Port | one of the ports Mailtrap lists (587 or 2525 is typical) |
| Username | the inbox username from Mailtrap |
| Password | the inbox password from Mailtrap (stays in Supabase only: never in the repo, chat or `.env` files that get committed) |
| Sender email | suggestion: `no-reply@meal-planner.ro` (the sandbox accepts any sender; for real sending, use an address on a domain you have verified with the provider) |
| Sender name | suggestion: `Meal Planner` |

The sandbox only catches mail: nothing reaches real inboxes. For production, switch to a real sending provider later (a separate owner decision).

Test after pasting: request a code on the preview site with the page in, for example, Romanian, Arabic and Japanese, using a **new** test address for each language (see the limit below). Check in Mailtrap that the code, the language block and the RTL layout for Arabic are right.

## 4. Known limits

- **The first language sticks.** Supabase stores the metadata from the user's **first** code request (that is when the Auth user is created). A later request in another language still gets the first language. Example: someone asks first on the Romanian page and later on the German page, and still receives Romanian. Fixing this would need an admin update of the user metadata before each send, which is not part of EML-001.
- **Unknown or missing language → English.** This covers values outside the 14 codes, and Auth users created before this change who have no `lang`.
- **To check in the Mailtrap test:** for an older Auth user with no `lang` at all, confirm that the email still renders, with the English block. If Supabase shows a template error for that user instead, replace the first line of the conditional with `{{ $lang := "en" }}{{ with .Data.lang }}{{ $lang = . }}{{ end }}{{ if eq $lang "ro" }}` and use `$lang` in each `else if`.
- **Subject:** see `subjects.md`. Without confirmed subject templating, the subject is the same English line for everyone.
