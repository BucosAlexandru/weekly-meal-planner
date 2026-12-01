# SEC-003: emailul scos din URL-uri + testul accesului Premium (staged)

- **Ce se schimbă:** `api/check-access.js` primește `POST {email, session_id}`; `app.js` și `content.js` trimit emailul în body; Cypress `08-user-flows` interceptează POST și verifică lipsa emailului din URL.
- **Compatibilitate:** `GET /api/check-access?email=` rămâne acceptat **o singură versiune**, pentru taburile care au încărcat vechiul `app.js` înainte de deploy (`vercel.json` servește `/js/*` cu `must-revalidate`, deci fereastra e scurtă). Cât timp e acceptat, un client vechi poate încă pune emailul în URL.
- **Pasul următor, după o săptămână de la deploy:** task SEC-003b (de înregistrat la nevoie), care scoate ramura GET-cu-email și răspunde 405 pentru `GET ?email=`. `GET ?session_id=` rămâne, fiindcă e un id Stripe, nu o dată personală.
- **Teste:** `tests/security/premium-access.test.mjs` 7/7; pe codul actual 6 din 7 pică.
