# OP-13 — Subjects for the code emails (EML-001)

Paste in Supabase → Authentication → Emails → Templates → **Magic Link** and **Confirm signup**, field "Subject heading".

## Recommended (works without any templating)

```
Meal Planner – verification code
```

Use this for both templates. It is plain text, so it cannot break and needs nothing from the user's metadata.

## Optional: subject with the code / per language

I could not confirm offline that the Supabase subject field runs Go templates the way the body does. Treat it as **unverified**:

- If it does, these work:
  - `Meal Planner · {{ .Token }}` (the same for every language: the code is the useful part)
  - a per-language subject, using the same conditional as the body, e.g.
    `{{ if eq .Data.lang "ro" }}Codul tău Meal Planner{{ else if eq .Data.lang "de" }}Dein Meal-Planner-Code{{ else }}Your Meal Planner code{{ end }}`
- If it does not, the variable is shown as literal text (`{{ .Token }}` in the subject line).

How to check before going live: save the subject with `{{ .Token }}` in it, request a code from the preview site, and open the message in the Mailtrap Email Sandbox inbox. If the subject shows the 6 digits, templating works and a localized subject is possible. If it shows the braces, go back to the plain fallback above.

**Until that check is done, the subject is the same English line for every user.** Only the body is localized.
