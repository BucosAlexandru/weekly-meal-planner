// public/js/pro-recovery.js
// REC-001 (OP-15, owner approval 2026-12-07, mockup v2-pro-recovery-2026-12-07):
// recover Pro on another device — email → 6-digit code → session.
//
// Talks ONLY to POST /api/verify-access (AC-003):
//   { step:'request', email }            → 200 { sent:true } for every address
//   { step:'confirm', email, code }      → 200 { active, found, until, verified, session }
//   { step:'refresh', refresh_token }    → 200 same shape, 401 invalid_session
//   errors: 400 invalid_email / invalid_code, 429 rate_limited (+retryAfterSec),
//           503 verification_unavailable, 500 database_error / internal_error.
//
// Rules (AC4): Pro is shown only from a verify-access answer with active:true
// (confirm, or the refresh of a stored session). The session is kept in this
// browser only, is sent nowhere but /api/verify-access and is never logged.
// No analytics events: neither the email nor the code leave this module except
// in the verify-access request body.
//
// Pure parts (strings, rendering, the controller) run in Node for the tests;
// mountProRecovery() is the only function that touches `document`.

export const PR_LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
export const SESSION_KEY = 'mp:proSession';
export const CODE_TIMES_KEY = 'mp:proCodeTimes';
export const RESEND_MS = 60 * 1000;
export const HOUR_MS = 60 * 60 * 1000;
export const MAX_CODES_PER_HOUR = 3;
export const ENDPOINT = '/api/verify-access';
export const LANG_HEADER = 'X-MP-Lang'; // EML-001: page language for the code email
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_RE = /^\d{6}$/;

// Every user-facing string of the feature, key → the 14 page languages.
export const PR_STRINGS = {
  link: {
    ro: 'Ai deja Pro? Recuperează-l pe acest dispozitiv',
    en: 'Already have Pro? Recover it on this device',
    es: '¿Ya tienes Pro? Recupéralo en este dispositivo',
    fr: 'Vous avez déjà Pro ? Récupérez-le sur cet appareil',
    de: 'Schon Pro? Auf diesem Gerät wiederherstellen',
    pt: 'Já tem Pro? Recupere neste dispositivo',
    ru: 'Уже есть Pro? Восстановите его на этом устройстве',
    ar: 'لديك Pro بالفعل؟ استعده على هذا الجهاز',
    zh: '已有 Pro？在此设备上恢复',
    ja: 'Pro をお持ちですか？この端末で復元',
    hi: 'पहले से Pro है? इसे इस डिवाइस पर वापस पाएँ',
    tr: "Zaten Pro'nuz var mı? Bu cihazda geri yükleyin",
    it: 'Hai già Pro? Recuperalo su questo dispositivo',
    ko: '이미 Pro가 있나요? 이 기기에서 복원하세요',
  },
  title: {
    ro: 'Recuperează Pro pe acest dispozitiv',
    en: 'Recover Pro on this device',
    es: 'Recupera Pro en este dispositivo',
    fr: 'Récupérer Pro sur cet appareil',
    de: 'Pro auf diesem Gerät wiederherstellen',
    pt: 'Recuperar o Pro neste dispositivo',
    ru: 'Восстановить Pro на этом устройстве',
    ar: 'استعادة Pro على هذا الجهاز',
    zh: '在此设备上恢复 Pro',
    ja: 'この端末で Pro を復元',
    hi: 'इस डिवाइस पर Pro वापस पाएँ',
    tr: "Pro'yu bu cihazda geri yükleyin",
    it: 'Recupera Pro su questo dispositivo',
    ko: '이 기기에서 Pro 복원',
  },
  step: {
    ro: 'Pasul {n} din 2',
    en: 'Step {n} of 2',
    es: 'Paso {n} de 2',
    fr: 'Étape {n} sur 2',
    de: 'Schritt {n} von 2',
    pt: 'Passo {n} de 2',
    ru: 'Шаг {n} из 2',
    ar: 'الخطوة {n} من 2',
    zh: '第 {n} 步，共 2 步',
    ja: 'ステップ {n}/2',
    hi: 'चरण {n} / 2',
    tr: 'Adım {n} / 2',
    it: 'Passo {n} di 2',
    ko: '{n}/2단계',
  },
  lead: {
    ro: 'Scrie emailul cu care ai plătit. Îți trimitem un cod din 6 cifre.',
    en: "Enter the email you paid with. We'll send you a 6-digit code.",
    es: 'Escribe el correo con el que pagaste. Te enviaremos un código de 6 dígitos.',
    fr: "Saisissez l'e-mail utilisé pour le paiement. Nous vous enverrons un code à 6 chiffres.",
    de: 'Gib die E-Mail-Adresse ein, mit der du bezahlt hast. Wir schicken dir einen 6-stelligen Code.',
    pt: 'Digite o e-mail com que você pagou. Enviaremos um código de 6 dígitos.',
    ru: 'Введите email, с которого вы оплачивали. Мы отправим 6-значный код.',
    ar: 'أدخل البريد الإلكتروني الذي دفعت به. سنرسل إليك رمزًا من 6 أرقام.',
    zh: '输入您付款时使用的邮箱。我们会发送一个 6 位验证码。',
    ja: 'お支払いに使ったメールアドレスを入力してください。6 桁のコードをお送りします。',
    hi: 'वह ईमेल लिखें जिससे आपने भुगतान किया था। हम आपको 6 अंकों का कोड भेजेंगे।',
    tr: 'Ödeme yaptığınız e-posta adresini girin. Size 6 haneli bir kod göndereceğiz.',
    it: "Inserisci l'email con cui hai pagato. Ti invieremo un codice di 6 cifre.",
    ko: '결제할 때 사용한 이메일을 입력하세요. 6자리 코드를 보내 드립니다.',
  },
  emailLabel: {
    ro: 'Emailul folosit la plată',
    en: 'Email you paid with',
    es: 'Correo con el que pagaste',
    fr: 'E-mail utilisé pour le paiement',
    de: 'E-Mail-Adresse der Zahlung',
    pt: 'E-mail usado no pagamento',
    ru: 'Email, указанный при оплате',
    ar: 'البريد الإلكتروني المستخدم في الدفع',
    zh: '付款时使用的邮箱',
    ja: 'お支払いに使ったメールアドレス',
    hi: 'भुगतान वाला ईमेल',
    tr: 'Ödemede kullanılan e-posta',
    it: 'Email usata per il pagamento',
    ko: '결제에 사용한 이메일',
  },
  send: {
    ro: 'Trimite codul',
    en: 'Send code',
    es: 'Enviar código',
    fr: 'Envoyer le code',
    de: 'Code senden',
    pt: 'Enviar código',
    ru: 'Отправить код',
    ar: 'إرسال الرمز',
    zh: '发送验证码',
    ja: 'コードを送信',
    hi: 'कोड भेजें',
    tr: 'Kodu gönder',
    it: 'Invia codice',
    ko: '코드 보내기',
  },
  sending: {
    ro: 'Se trimite…',
    en: 'Sending…',
    es: 'Enviando…',
    fr: 'Envoi…',
    de: 'Wird gesendet…',
    pt: 'Enviando…',
    ru: 'Отправляем…',
    ar: 'جارٍ الإرسال…',
    zh: '正在发送…',
    ja: '送信中…',
    hi: 'भेजा जा रहा है…',
    tr: 'Gönderiliyor…',
    it: 'Invio in corso…',
    ko: '보내는 중…',
  },
  privacy: {
    ro: 'Nu e nevoie de parolă sau de o plată nouă. Folosim emailul doar ca să trimitem codul.',
    en: 'No password and no new payment. We only use the email to send the code.',
    es: 'Sin contraseña ni nuevo pago. Solo usamos el correo para enviarte el código.',
    fr: "Ni mot de passe ni nouveau paiement. Nous utilisons l'e-mail uniquement pour envoyer le code.",
    de: 'Kein Passwort, keine neue Zahlung. Wir nutzen die E-Mail nur, um den Code zu senden.',
    pt: 'Sem senha e sem novo pagamento. Usamos o e-mail só para enviar o código.',
    ru: 'Без пароля и без новой оплаты. Email нужен только для отправки кода.',
    ar: 'بلا كلمة مرور وبلا دفع جديد. نستخدم البريد الإلكتروني فقط لإرسال الرمز.',
    zh: '无需密码，也无需再次付款。邮箱仅用于发送验证码。',
    ja: 'パスワードも新たなお支払いも不要です。メールアドレスはコードの送信にのみ使います。',
    hi: 'न पासवर्ड, न नया भुगतान। हम ईमेल का उपयोग केवल कोड भेजने के लिए करते हैं।',
    tr: 'Şifre ya da yeni ödeme gerekmez. E-postayı yalnızca kodu göndermek için kullanırız.',
    it: "Niente password né nuovo pagamento. Usiamo l'email solo per inviarti il codice.",
    ko: '비밀번호도, 새 결제도 필요 없습니다. 이메일은 코드 전송에만 사용합니다.',
  },
  badEmail: {
    ro: 'Adresa nu pare completă.',
    en: "That address doesn't look complete.",
    es: 'Esa dirección no parece completa.',
    fr: 'Cette adresse semble incomplète.',
    de: 'Diese Adresse scheint unvollständig zu sein.',
    pt: 'Esse endereço não parece completo.',
    ru: 'Адрес выглядит неполным.',
    ar: 'يبدو أن هذا العنوان غير مكتمل.',
    zh: '这个地址似乎不完整。',
    ja: 'アドレスが不完全なようです。',
    hi: 'यह पता अधूरा लगता है।',
    tr: 'Bu adres eksik görünüyor.',
    it: "L'indirizzo non sembra completo.",
    ko: '주소가 완전하지 않은 것 같습니다.',
  },
  sent: {
    ro: 'Dacă {email} are Pro, ți-am trimis un cod din 6 cifre. Verifică și Spam.',
    en: "If {email} has Pro, we've sent a 6-digit code. Check Spam too.",
    es: 'Si {email} tiene Pro, te hemos enviado un código de 6 dígitos. Revisa también el spam.',
    fr: 'Si {email} a Pro, nous vous avons envoyé un code à 6 chiffres. Vérifiez aussi les spams.',
    de: 'Falls {email} Pro hat, haben wir dir einen 6-stelligen Code geschickt. Sieh auch im Spam nach.',
    pt: 'Se {email} tiver Pro, enviamos um código de 6 dígitos. Confira também o spam.',
    ru: 'Если у {email} есть Pro, мы отправили 6-значный код. Проверьте и папку «Спам».',
    ar: 'إذا كان لدى {email} اشتراك Pro، فقد أرسلنا رمزًا من 6 أرقام. تحقّق من مجلد الرسائل غير المرغوب فيها أيضًا.',
    zh: '如果 {email} 拥有 Pro，我们已发送 6 位验证码。也请查看垃圾邮件。',
    ja: '{email} に Pro がある場合、6 桁のコードをお送りしました。迷惑メールフォルダもご確認ください。',
    hi: 'अगर {email} पर Pro है, तो हमने 6 अंकों का कोड भेज दिया है। स्पैम फ़ोल्डर भी देखें।',
    tr: '{email} adresinde Pro varsa 6 haneli bir kod gönderdik. Spam klasörünü de kontrol edin.',
    it: 'Se {email} ha Pro, ti abbiamo inviato un codice di 6 cifre. Controlla anche lo spam.',
    ko: '{email}에 Pro가 있다면 6자리 코드를 보냈습니다. 스팸함도 확인하세요.',
  },
  codeLabel: {
    ro: 'Codul din 6 cifre',
    en: '6-digit code',
    es: 'Código de 6 dígitos',
    fr: 'Code à 6 chiffres',
    de: '6-stelliger Code',
    pt: 'Código de 6 dígitos',
    ru: '6-значный код',
    ar: 'الرمز المكوّن من 6 أرقام',
    zh: '6 位验证码',
    ja: '6 桁のコード',
    hi: '6 अंकों का कोड',
    tr: '6 haneli kod',
    it: 'Codice di 6 cifre',
    ko: '6자리 코드',
  },
  confirm: {
    ro: 'Confirmă',
    en: 'Confirm',
    es: 'Confirmar',
    fr: 'Confirmer',
    de: 'Bestätigen',
    pt: 'Confirmar',
    ru: 'Подтвердить',
    ar: 'تأكيد',
    zh: '确认',
    ja: '確認',
    hi: 'पुष्टि करें',
    tr: 'Onayla',
    it: 'Conferma',
    ko: '확인',
  },
  checking: {
    ro: 'Se verifică…',
    en: 'Checking…',
    es: 'Comprobando…',
    fr: 'Vérification…',
    de: 'Wird geprüft…',
    pt: 'Verificando…',
    ru: 'Проверяем…',
    ar: 'جارٍ التحقق…',
    zh: '正在验证…',
    ja: '確認中…',
    hi: 'जाँच हो रही है…',
    tr: 'Kontrol ediliyor…',
    it: 'Verifica in corso…',
    ko: '확인 중…',
  },
  resendIn: {
    ro: 'Retrimite codul în {t}',
    en: 'Resend code in {t}',
    es: 'Reenviar código en {t}',
    fr: 'Renvoyer le code dans {t}',
    de: 'Code erneut senden in {t}',
    pt: 'Reenviar código em {t}',
    ru: 'Отправить код повторно через {t}',
    ar: 'إعادة إرسال الرمز بعد {t}',
    zh: '{t} 后可重新发送',
    ja: '{t} 後に再送信できます',
    hi: '{t} में कोड दोबारा भेजें',
    tr: 'Kodu {t} sonra yeniden gönder',
    it: 'Invia di nuovo il codice tra {t}',
    ko: '{t} 후 코드 재전송',
  },
  resend: {
    ro: 'Retrimite codul',
    en: 'Resend code',
    es: 'Reenviar código',
    fr: 'Renvoyer le code',
    de: 'Code erneut senden',
    pt: 'Reenviar código',
    ru: 'Отправить код повторно',
    ar: 'إعادة إرسال الرمز',
    zh: '重新发送验证码',
    ja: 'コードを再送信',
    hi: 'कोड दोबारा भेजें',
    tr: 'Kodu yeniden gönder',
    it: 'Invia di nuovo il codice',
    ko: '코드 재전송',
  },
  changeEmail: {
    ro: 'Schimbă emailul',
    en: 'Change email',
    es: 'Cambiar correo',
    fr: "Changer d'e-mail",
    de: 'E-Mail ändern',
    pt: 'Trocar e-mail',
    ru: 'Изменить email',
    ar: 'تغيير البريد الإلكتروني',
    zh: '更换邮箱',
    ja: 'メールアドレスを変更',
    hi: 'ईमेल बदलें',
    tr: 'E-postayı değiştir',
    it: 'Cambia email',
    ko: '이메일 변경',
  },
  noMail: {
    ro: 'Nu primești nimic în câteva minute? Poate ai plătit cu altă adresă — încearc-o pe aceea.',
    en: 'Nothing after a few minutes? You may have paid with another address — try that one.',
    es: '¿No llega nada en unos minutos? Puede que pagaras con otra dirección: prueba con esa.',
    fr: 'Rien après quelques minutes ? Vous avez peut-être payé avec une autre adresse : essayez celle-là.',
    de: 'Nach ein paar Minuten nichts angekommen? Vielleicht hast du mit einer anderen Adresse bezahlt – versuch es mit dieser.',
    pt: 'Nada depois de alguns minutos? Talvez você tenha pago com outro endereço — tente esse.',
    ru: 'Ничего не пришло за несколько минут? Возможно, вы платили с другого адреса — попробуйте его.',
    ar: 'لم يصلك شيء بعد بضع دقائق؟ ربما دفعت بعنوان آخر — جرّبه.',
    zh: '几分钟后仍未收到？您可能用了另一个地址付款，请试试那个地址。',
    ja: '数分たっても届きませんか？別のアドレスでお支払いされた可能性があります。そちらをお試しください。',
    hi: 'कुछ मिनट बाद भी कुछ नहीं आया? हो सकता है आपने किसी दूसरे पते से भुगतान किया हो — उसे आज़माएँ।',
    tr: 'Birkaç dakika geçti ve hiçbir şey gelmedi mi? Başka bir adresle ödeme yapmış olabilirsiniz — onu deneyin.',
    it: 'Nulla dopo qualche minuto? Forse hai pagato con un altro indirizzo: prova con quello.',
    ko: '몇 분이 지나도 오지 않나요? 다른 주소로 결제했을 수 있습니다. 그 주소로 시도해 보세요.',
  },
  hourLimit: {
    ro: 'Poți cere cel mult 3 coduri pe oră.',
    en: 'You can ask for up to 3 codes per hour.',
    es: 'Puedes pedir hasta 3 códigos por hora.',
    fr: "Vous pouvez demander jusqu'à 3 codes par heure.",
    de: 'Du kannst bis zu 3 Codes pro Stunde anfordern.',
    pt: 'Você pode pedir até 3 códigos por hora.',
    ru: 'Можно запросить не более 3 кодов в час.',
    ar: 'يمكنك طلب 3 رموز كحد أقصى في الساعة.',
    zh: '每小时最多可申请 3 个验证码。',
    ja: 'コードは 1 時間に最大 3 回まで請求できます。',
    hi: 'आप एक घंटे में अधिकतम 3 कोड माँग सकते हैं।',
    tr: 'Saatte en fazla 3 kod isteyebilirsiniz.',
    it: "Puoi richiedere al massimo 3 codici all'ora.",
    ko: '코드는 1시간에 최대 3개까지 요청할 수 있습니다.',
  },
  invalidCode: {
    ro: 'Codul nu e bun sau a expirat. Verifică cifrele ori cere unul nou.',
    en: 'That code is wrong or expired. Check the digits or get a new one.',
    es: 'El código es incorrecto o ha caducado. Revisa los dígitos o pide uno nuevo.',
    fr: 'Ce code est incorrect ou a expiré. Vérifiez les chiffres ou demandez-en un nouveau.',
    de: 'Der Code ist falsch oder abgelaufen. Prüfe die Ziffern oder fordere einen neuen an.',
    pt: 'O código está errado ou expirou. Confira os dígitos ou peça um novo.',
    ru: 'Код неверный или истёк. Проверьте цифры или запросите новый.',
    ar: 'الرمز غير صحيح أو منتهي الصلاحية. تحقّق من الأرقام أو اطلب رمزًا جديدًا.',
    zh: '验证码错误或已过期。请核对数字或重新获取。',
    ja: 'コードが間違っているか、期限切れです。数字を確認するか、新しいコードを請求してください。',
    hi: 'कोड गलत है या उसकी अवधि खत्म हो गई है। अंक जाँचें या नया कोड माँगें।',
    tr: 'Kod yanlış ya da süresi dolmuş. Rakamları kontrol edin veya yeni bir kod isteyin.',
    it: 'Il codice è errato o scaduto. Controlla le cifre o richiedine uno nuovo.',
    ko: '코드가 틀렸거나 만료되었습니다. 숫자를 확인하거나 새 코드를 요청하세요.',
  },
  newCode: {
    ro: 'Trimite un cod nou',
    en: 'Send a new code',
    es: 'Enviar un código nuevo',
    fr: 'Envoyer un nouveau code',
    de: 'Neuen Code senden',
    pt: 'Enviar um novo código',
    ru: 'Отправить новый код',
    ar: 'إرسال رمز جديد',
    zh: '发送新验证码',
    ja: '新しいコードを送信',
    hi: 'नया कोड भेजें',
    tr: 'Yeni kod gönder',
    it: 'Invia un nuovo codice',
    ko: '새 코드 보내기',
  },
  rateLimited: {
    ro: 'Prea multe încercări. Mai încearcă peste {min} min.',
    en: 'Too many attempts. Try again in {min} min.',
    es: 'Demasiados intentos. Vuelve a intentarlo en {min} min.',
    fr: 'Trop de tentatives. Réessayez dans {min} min.',
    de: 'Zu viele Versuche. Versuch es in {min} Min. erneut.',
    pt: 'Tentativas demais. Tente de novo em {min} min.',
    ru: 'Слишком много попыток. Повторите через {min} мин.',
    ar: 'محاولات كثيرة جدًا. حاول مرة أخرى بعد {min} دقيقة.',
    zh: '尝试次数过多。请在 {min} 分钟后重试。',
    ja: '試行回数が多すぎます。{min} 分後にもう一度お試しください。',
    hi: 'बहुत ज़्यादा प्रयास। {min} मिनट बाद फिर कोशिश करें।',
    tr: 'Çok fazla deneme. {min} dk sonra tekrar deneyin.',
    it: 'Troppi tentativi. Riprova tra {min} min.',
    ko: '시도 횟수가 너무 많습니다. {min}분 후에 다시 시도하세요.',
  },
  unavailable: {
    ro: 'Nu putem trimite coduri acum. Încearcă din nou în câteva minute. Abonamentul tău nu e afectat.',
    en: "We can't send codes right now. Try again in a few minutes. Your subscription isn't affected.",
    es: 'Ahora no podemos enviar códigos. Inténtalo de nuevo en unos minutos. Tu suscripción no se ve afectada.',
    fr: "Impossible d'envoyer des codes pour le moment. Réessayez dans quelques minutes. Votre abonnement n'est pas affecté.",
    de: 'Wir können gerade keine Codes senden. Versuch es in ein paar Minuten erneut. Dein Abo ist davon nicht betroffen.',
    pt: 'Não conseguimos enviar códigos agora. Tente de novo em alguns minutos. Sua assinatura não é afetada.',
    ru: 'Сейчас мы не можем отправлять коды. Повторите через несколько минут. Ваша подписка не затронута.',
    ar: 'لا يمكننا إرسال الرموز الآن. حاول مرة أخرى بعد بضع دقائق. اشتراكك لم يتأثر.',
    zh: '目前无法发送验证码。请几分钟后重试。您的订阅不受影响。',
    ja: '現在コードを送信できません。数分後にもう一度お試しください。ご契約には影響ありません。',
    hi: 'हम अभी कोड नहीं भेज पा रहे हैं। कुछ मिनट बाद फिर कोशिश करें। आपकी सदस्यता पर कोई असर नहीं पड़ा है।',
    tr: 'Şu anda kod gönderemiyoruz. Birkaç dakika sonra tekrar deneyin. Aboneliğiniz etkilenmez.',
    it: 'Al momento non possiamo inviare codici. Riprova tra qualche minuto. Il tuo abbonamento non è interessato.',
    ko: '지금은 코드를 보낼 수 없습니다. 몇 분 후에 다시 시도하세요. 구독에는 영향이 없습니다.',
  },
  retry: {
    ro: 'Încearcă din nou',
    en: 'Try again',
    es: 'Intentar de nuevo',
    fr: 'Réessayer',
    de: 'Erneut versuchen',
    pt: 'Tentar de novo',
    ru: 'Повторить',
    ar: 'حاول مرة أخرى',
    zh: '重试',
    ja: 'もう一度試す',
    hi: 'फिर कोशिश करें',
    tr: 'Tekrar dene',
    it: 'Riprova',
    ko: '다시 시도',
  },
  error: {
    ro: 'Ceva n-a mers. Încearcă din nou.',
    en: 'Something went wrong. Please try again.',
    es: 'Algo salió mal. Inténtalo de nuevo.',
    fr: "Une erreur s'est produite. Veuillez réessayer.",
    de: 'Etwas ist schiefgelaufen. Bitte versuch es erneut.',
    pt: 'Algo deu errado. Tente de novo.',
    ru: 'Что-то пошло не так. Попробуйте ещё раз.',
    ar: 'حدث خطأ ما. يُرجى المحاولة مرة أخرى.',
    zh: '出了点问题，请重试。',
    ja: '問題が発生しました。もう一度お試しください。',
    hi: 'कुछ गलत हो गया। कृपया फिर कोशिश करें।',
    tr: 'Bir sorun oluştu. Lütfen tekrar deneyin.',
    it: 'Qualcosa è andato storto. Riprova.',
    ko: '문제가 발생했습니다. 다시 시도해 주세요.',
  },
  restoring: {
    ro: 'Verificăm Pro pe acest dispozitiv…',
    en: 'Checking your Pro on this device…',
    es: 'Comprobando tu Pro en este dispositivo…',
    fr: 'Vérification de votre Pro sur cet appareil…',
    de: 'Pro auf diesem Gerät wird geprüft…',
    pt: 'Verificando seu Pro neste dispositivo…',
    ru: 'Проверяем ваш Pro на этом устройстве…',
    ar: 'جارٍ التحقق من Pro على هذا الجهاز…',
    zh: '正在检查此设备上的 Pro…',
    ja: 'この端末の Pro を確認中…',
    hi: 'इस डिवाइस पर आपका Pro जाँचा जा रहा है…',
    tr: "Bu cihazdaki Pro'nuz kontrol ediliyor…",
    it: 'Verifica del tuo Pro su questo dispositivo…',
    ko: '이 기기의 Pro를 확인하는 중…',
  },
  activeTitle: {
    ro: 'Pro e activ pe acest dispozitiv',
    en: 'Pro is active on this device',
    es: 'Pro está activo en este dispositivo',
    fr: 'Pro est actif sur cet appareil',
    de: 'Pro ist auf diesem Gerät aktiv',
    pt: 'O Pro está ativo neste dispositivo',
    ru: 'Pro активен на этом устройстве',
    ar: 'Pro مفعّل على هذا الجهاز',
    zh: 'Pro 已在此设备上启用',
    ja: 'この端末で Pro が有効です',
    hi: 'इस डिवाइस पर Pro सक्रिय है',
    tr: 'Pro bu cihazda etkin',
    it: 'Pro è attivo su questo dispositivo',
    ko: '이 기기에서 Pro가 활성화되었습니다',
  },
  validUntil: {
    ro: 'valabil până la {date}',
    en: 'valid until {date}',
    es: 'válido hasta el {date}',
    fr: "valable jusqu'au {date}",
    de: 'gültig bis {date}',
    pt: 'válido até {date}',
    ru: 'действует до {date}',
    ar: 'صالح حتى {date}',
    zh: '有效期至 {date}',
    ja: '{date} まで有効',
    hi: '{date} तक मान्य',
    tr: '{date} tarihine kadar geçerli',
    it: 'valido fino al {date}',
    ko: '{date}까지 유효',
  },
  lifetime: {
    ro: 'fără dată de expirare',
    en: 'no end date',
    es: 'sin fecha de fin',
    fr: 'sans date de fin',
    de: 'ohne Enddatum',
    pt: 'sem data de término',
    ru: 'бессрочно',
    ar: 'بلا تاريخ انتهاء',
    zh: '无到期日',
    ja: '期限なし',
    hi: 'कोई समाप्ति तिथि नहीं',
    tr: 'bitiş tarihi yok',
    it: 'senza scadenza',
    ko: '만료일 없음',
  },
  unlocked: {
    ro: 'PDF-ul complet cu 7 zile și meniul buget sunt deblocate.',
    en: 'The full 7-day PDF and the budget menu are unlocked.',
    es: 'El PDF completo de 7 días y el menú económico están desbloqueados.',
    fr: 'Le PDF complet sur 7 jours et le menu économique sont débloqués.',
    de: 'Das vollständige 7-Tage-PDF und das Sparmenü sind freigeschaltet.',
    pt: 'O PDF completo de 7 dias e o menu econômico estão desbloqueados.',
    ru: 'Полный PDF на 7 дней и бюджетное меню разблокированы.',
    ar: 'تم فتح ملف PDF الكامل لسبعة أيام وقائمة الميزانية.',
    zh: '完整的 7 天 PDF 和省钱菜单已解锁。',
    ja: '7 日分の完全版 PDF と節約メニューが利用できます。',
    hi: '7 दिनों का पूरा PDF और बजट मेनू अनलॉक हो गए हैं।',
    tr: '7 günlük tam PDF ve bütçe menüsünün kilidi açıldı.',
    it: 'Il PDF completo di 7 giorni e il menu economico sono sbloccati.',
    ko: '7일 전체 PDF와 알뜰 메뉴가 잠금 해제되었습니다.',
  },
  pdf: {
    ro: 'Generează PDF',
    en: 'Generate PDF',
    es: 'Generar PDF',
    fr: 'Générer le PDF',
    de: 'PDF erstellen',
    pt: 'Gerar PDF',
    ru: 'Создать PDF',
    ar: 'إنشاء PDF',
    zh: '生成 PDF',
    ja: 'PDF を作成',
    hi: 'PDF बनाएँ',
    tr: 'PDF oluştur',
    it: 'Genera PDF',
    ko: 'PDF 만들기',
  },
  manage: {
    ro: 'Gestionează abonamentul',
    en: 'Manage subscription',
    es: 'Gestionar suscripción',
    fr: "Gérer l'abonnement",
    de: 'Abo verwalten',
    pt: 'Gerenciar assinatura',
    ru: 'Управлять подпиской',
    ar: 'إدارة الاشتراك',
    zh: '管理订阅',
    ja: 'サブスクリプションを管理',
    hi: 'सदस्यता प्रबंधित करें',
    tr: 'Aboneliği yönet',
    it: 'Gestisci abbonamento',
    ko: '구독 관리',
  },
  signOut: {
    ro: 'Nu e dispozitivul tău? Ieși de pe acest dispozitiv',
    en: 'Not your device? Sign out on this device',
    es: '¿No es tu dispositivo? Cierra sesión en este dispositivo',
    fr: "Ce n'est pas votre appareil ? Se déconnecter de cet appareil",
    de: 'Nicht dein Gerät? Auf diesem Gerät abmelden',
    pt: 'Não é seu dispositivo? Sair deste dispositivo',
    ru: 'Не ваше устройство? Выйти на этом устройстве',
    ar: 'ليس جهازك؟ سجّل الخروج من هذا الجهاز',
    zh: '不是您的设备？在此设备上退出',
    ja: 'ご自身の端末ではありませんか？この端末でログアウト',
    hi: 'आपका डिवाइस नहीं है? इस डिवाइस से साइन आउट करें',
    tr: 'Sizin cihazınız değil mi? Bu cihazda oturumu kapatın',
    it: 'Non è il tuo dispositivo? Esci da questo dispositivo',
    ko: '내 기기가 아닌가요? 이 기기에서 로그아웃',
  },
  expiredTitle: {
    ro: 'Email confirmat, dar Pro a expirat pe {date}',
    en: 'Email confirmed, but Pro ended on {date}',
    es: 'Correo confirmado, pero Pro terminó el {date}',
    fr: 'E-mail confirmé, mais Pro a pris fin le {date}',
    de: 'E-Mail bestätigt, aber Pro ist am {date} abgelaufen',
    pt: 'E-mail confirmado, mas o Pro terminou em {date}',
    ru: 'Email подтверждён, но Pro закончился {date}',
    ar: 'تم تأكيد البريد الإلكتروني، لكن Pro انتهى في {date}',
    zh: '邮箱已确认，但 Pro 已于 {date} 到期',
    ja: 'メールは確認済みですが、Pro は {date} に終了しました',
    hi: 'ईमेल की पुष्टि हो गई, लेकिन Pro {date} को समाप्त हो गया',
    tr: 'E-posta onaylandı ancak Pro {date} tarihinde sona erdi',
    it: 'Email confermata, ma Pro è scaduto il {date}',
    ko: '이메일은 확인되었지만 Pro가 {date}에 종료되었습니다',
  },
  renew: {
    ro: 'Reînnoiește Pro',
    en: 'Renew Pro',
    es: 'Renovar Pro',
    fr: 'Renouveler Pro',
    de: 'Pro verlängern',
    pt: 'Renovar o Pro',
    ru: 'Продлить Pro',
    ar: 'تجديد Pro',
    zh: '续订 Pro',
    ja: 'Pro を更新',
    hi: 'Pro नवीनीकृत करें',
    tr: "Pro'yu yenile",
    it: 'Rinnova Pro',
    ko: 'Pro 갱신',
  },
  noProTitle: {
    ro: 'Email confirmat, dar fără Pro',
    en: 'Email confirmed, but no Pro found',
    es: 'Correo confirmado, pero sin Pro',
    fr: 'E-mail confirmé, mais aucun Pro',
    de: 'E-Mail bestätigt, aber kein Pro gefunden',
    pt: 'E-mail confirmado, mas sem Pro',
    ru: 'Email подтверждён, но Pro не найден',
    ar: 'تم تأكيد البريد الإلكتروني، لكن لا يوجد Pro',
    zh: '邮箱已确认，但未找到 Pro',
    ja: 'メールは確認済みですが、Pro が見つかりません',
    hi: 'ईमेल की पुष्टि हो गई, लेकिन Pro नहीं मिला',
    tr: 'E-posta onaylandı ancak Pro bulunamadı',
    it: 'Email confermata, ma nessun Pro',
    ko: '이메일은 확인되었지만 Pro가 없습니다',
  },
  noPro: {
    ro: 'Adresa aceasta nu are abonament Pro. Poate ai plătit cu altă adresă.',
    en: 'This address has no Pro subscription. You may have paid with another address.',
    es: 'Esta dirección no tiene suscripción Pro. Puede que pagaras con otra dirección.',
    fr: "Cette adresse n'a pas d'abonnement Pro. Vous avez peut-être payé avec une autre adresse.",
    de: 'Diese Adresse hat kein Pro-Abo. Vielleicht hast du mit einer anderen Adresse bezahlt.',
    pt: 'Este endereço não tem assinatura Pro. Talvez você tenha pago com outro endereço.',
    ru: 'У этого адреса нет подписки Pro. Возможно, вы платили с другого адреса.',
    ar: 'لا يملك هذا العنوان اشتراك Pro. ربما دفعت بعنوان آخر.',
    zh: '此地址没有 Pro 订阅。您可能用了另一个地址付款。',
    ja: 'このアドレスには Pro の契約がありません。別のアドレスでお支払いされた可能性があります。',
    hi: 'इस पते पर कोई Pro सदस्यता नहीं है। हो सकता है आपने किसी दूसरे पते से भुगतान किया हो।',
    tr: 'Bu adreste Pro aboneliği yok. Başka bir adresle ödeme yapmış olabilirsiniz.',
    it: 'Questo indirizzo non ha un abbonamento Pro. Forse hai pagato con un altro indirizzo.',
    ko: '이 주소에는 Pro 구독이 없습니다. 다른 주소로 결제했을 수 있습니다.',
  },
};

export function prLang(lang) {
  return PR_LANGS.includes(lang) ? lang : 'en';
}

export function prT(lang, key, vars = {}) {
  const row = PR_STRINGS[key];
  if (!row) return key;
  let s = row[prLang(lang)] || row.en;
  for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function formatDate(ms, lang) {
  try {
    return new Date(ms).toLocaleDateString(prLang(lang), { day: '2-digit', month: 'short', year: 'numeric' });
  } catch (_) {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

export function retryMinutes(sec) {
  const n = Number(sec);
  return Math.max(1, Math.ceil((Number.isFinite(n) && n > 0 ? n : 60) / 60));
}

function clock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function initialState() {
  return { view: 'email', email: '', code: '', busy: false, msg: null, emailInvalid: false, until: undefined, resendAt: 0, codeTimes: [] };
}

export function recentCodes(state, now) {
  return (state.codeTimes || []).filter(t => now - t < HOUR_MS).length;
}

function msgHtml(state, lang) {
  if (!state.msg) return '';
  const { kind, key, vars, action } = state.msg;
  const act = action
    ? ` <button type="button" class="pr-link" data-pr-act="${esc(action)}">${esc(prT(lang, action === 'newCode' ? 'newCode' : 'retry'))}</button>`
    : '';
  return `<div class="pr-msg pr-msg--${esc(kind)}" role="${kind === 'err' ? 'alert' : 'status'}">${esc(prT(lang, key, vars))}${act}</div>`;
}

function headText(state, lang) {
  if (state.view === 'active') return `✅ ${prT(lang, 'activeTitle')}`;
  if (state.view === 'expired') return prT(lang, 'expiredTitle', { date: state.until ? formatDate(state.until, lang) : '—' });
  if (state.view === 'nopro') return prT(lang, 'noProTitle');
  return `💎 ${prT(lang, 'title')}`;
}

function signOutHtml(lang) {
  return `<p class="pr-small"><button type="button" class="pr-link pr-link--muted" data-pr-act="signout">${esc(prT(lang, 'signOut'))}</button></p>`;
}

/** Inner HTML of #access-card for a state (header + body). */
export function renderCard(state, lang, now = Date.now()) {
  const L = prLang(lang);
  const headMod = state.view === 'active' ? ' pr-head--ok' : (state.view === 'expired' || state.view === 'nopro') ? ' pr-head--warn' : '';
  const head = `<div class="access-header pr-head${headMod}" id="pr-head">${esc(headText(state, L))}</div>`;
  let body = '';
  if (state.view === 'email') {
    body = `<div class="pr-steps">${esc(prT(L, 'step', { n: 1 }))}</div>`
      + `<p class="pr-lead">${esc(prT(L, 'lead'))}</p>`
      + `<form class="pr-form" data-pr-form="email" novalidate>`
      + `<label class="pr-sr" for="pr-email">${esc(prT(L, 'emailLabel'))}</label>`
      + `<input id="pr-email" class="access-input pr-input${state.emailInvalid ? ' pr-input--err' : ''}" type="email" name="email" autocomplete="email" inputmode="email" dir="ltr" placeholder="${esc(prT(L, 'emailLabel'))}" value="${esc(state.email)}"${state.emailInvalid ? ' aria-invalid="true"' : ''}>`
      + `<button type="submit" class="btn btn-verify pr-send"${state.busy ? ' disabled' : ''}>${esc(prT(L, state.busy ? 'sending' : 'send'))}</button>`
      + `</form>`
      + `<div class="pr-live" aria-live="polite">${msgHtml(state, L)}</div>`
      + `<p class="pr-small">${esc(prT(L, 'privacy'))}</p>`;
  } else if (state.view === 'code') {
    const left = state.resendAt - now;
    const limit = recentCodes(state, now) >= MAX_CODES_PER_HOUR;
    body = `<div class="pr-steps">${esc(prT(L, 'step', { n: 2 }))}</div>`
      + `<p class="pr-lead">${esc(prT(L, 'sent', { email: '\u0000' })).replace('\u0000', `<b dir="ltr">${esc(state.email)}</b>`)}</p>`
      + `<form class="pr-form pr-form--code" data-pr-form="code" novalidate>`
      + `<label class="pr-sr" for="pr-code">${esc(prT(L, 'codeLabel'))}</label>`
      + `<input id="pr-code" class="pr-otp${state.msg && state.msg.key === 'invalidCode' ? ' pr-input--err' : ''}" type="text" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="6" dir="ltr" value="${esc(state.code)}">`
      + `<button type="submit" class="btn btn-verify pr-confirm"${state.busy ? ' disabled' : ''}>${esc(prT(L, state.busy ? 'checking' : 'confirm'))}</button>`
      + `</form>`
      + `<div class="pr-meta">`
      + `<span class="pr-timer" data-pr-timer${left > 0 && !limit ? '' : ' hidden'}>${esc(prT(L, 'resendIn', { t: clock(left) }))}</span>`
      + `<button type="button" class="pr-link" data-pr-act="resend"${left > 0 || limit ? ' hidden' : ''}>${esc(prT(L, 'resend'))}</button>`
      + `<button type="button" class="pr-link pr-link--muted" data-pr-act="change">${esc(prT(L, 'changeEmail'))}</button>`
      + `</div>`
      + `<div class="pr-live" aria-live="polite">${msgHtml(state, L)}</div>`
      + `<p class="pr-small">${esc(prT(L, 'noMail'))}</p>`
      + `<p class="pr-small${limit ? ' pr-small--warn' : ''}" data-pr-limit>${esc(prT(L, 'hourLimit'))}</p>`;
  } else if (state.view === 'restoring') {
    body = `<p class="pr-lead" role="status">${esc(prT(L, 'restoring'))}</p>`;
  } else if (state.view === 'active') {
    const valid = state.until === undefined ? '' : state.until === null ? prT(L, 'lifetime') : prT(L, 'validUntil', { date: formatDate(state.until, L) });
    const who = [state.email ? `<span dir="ltr">${esc(state.email)}</span>` : '', valid ? esc(valid) : ''].filter(Boolean).join(' · ');
    body = `<p class="pr-lead"><span class="pr-pill">Pro</span>${who ? ` ${who}` : ''}</p>`
      + `<p class="pr-lead">${esc(prT(L, 'unlocked'))}</p>`
      + `<div class="pr-row">`
      + `<button type="button" class="btn btn-verify" data-pr-act="pdf">${esc(prT(L, 'pdf'))}</button>`
      + `<button type="button" id="manage-subscription" class="btn btn-manage-sub">⚙ ${esc(prT(L, 'manage'))}</button>`
      + `</div>`
      + signOutHtml(L);
  } else if (state.view === 'expired') {
    body = (state.email ? `<p class="pr-lead" dir="ltr">${esc(state.email)}</p>` : '')
      + `<div class="pr-row"><button type="button" class="btn btn-upgrade" data-pr-act="renew">${esc(prT(L, 'renew'))}</button></div>`
      + signOutHtml(L);
  } else if (state.view === 'nopro') {
    body = `<p class="pr-lead">${esc(prT(L, 'noPro'))}</p>`
      + `<div class="pr-row"><button type="button" class="pr-link" data-pr-act="change">${esc(prT(L, 'changeEmail'))}</button></div>`
      + signOutHtml(L);
  }
  return `${head}<div class="access-body pr-body">${body}</div>`;
}

/** The whole #access-card section, as the generator writes it into the homepages. */
export function cardSectionHtml(lang) {
  const L = prLang(lang);
  return `<section class="access-section pro-recovery no-print" id="access-card" data-pr-root lang="${L}" dir="${L === 'ar' ? 'rtl' : 'ltr'}" aria-labelledby="pr-head">`
    + renderCard(initialState(), L)
    + `</section>`;
}

/**
 * The flow without DOM. `ui.render(state, focus)` draws, `ui.tick(state)`
 * updates the resend countdown; `hooks` connect the planner.
 */
export function createProRecovery({ lang = 'en', fetch: fetchFn, storage, now = () => Date.now(), setInterval: setIv = setInterval, clearInterval: clearIv = clearInterval, ui = {}, hooks = {} } = {}) {
  let state = initialState();
  let timer = null;
  let curLang = prLang(lang);

  const store = {
    get(k) { try { return storage ? storage.getItem(k) : null; } catch (_) { return null; } },
    set(k, v) { try { if (storage) storage.setItem(k, v); } catch (_) { /* storage unavailable */ } },
    del(k) { try { if (storage) storage.removeItem(k); } catch (_) { /* storage unavailable */ } },
  };
  try { state.codeTimes = (JSON.parse(store.get(CODE_TIMES_KEY) || '[]') || []).filter(t => typeof t === 'number' && now() - t < HOUR_MS); } catch (_) { state.codeTimes = []; }

  const set = (patch, focus) => { state = { ...state, ...patch }; if (ui.render) ui.render(state, focus); };

  function loadSession() {
    try {
      const s = JSON.parse(store.get(SESSION_KEY) || 'null');
      return s && typeof s.refresh_token === 'string' && s.refresh_token ? s : null;
    } catch (_) { return null; }
  }
  function saveSession(session, email) {
    store.set(SESSION_KEY, JSON.stringify({
      access_token: session.access_token || null,
      refresh_token: session.refresh_token,
      expires_at: session.expires_at ?? null,
      email: email || null,
    }));
  }
  function clearSession() { store.del(SESSION_KEY); }

  // EML-001: `extraHeaders` carries X-MP-Lang on the `request` step only, so the
  // code email arrives in the page language; the JSON bodies stay unchanged.
  async function post(body, extraHeaders = {}) {
    let res;
    try {
      res = await fetchFn(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json', ...extraHeaders }, body: JSON.stringify(body) });
    } catch (_) { return { status: 0, data: {} }; }
    let data = {};
    try { data = (await res.json()) || {}; } catch (_) { data = {}; }
    return { status: res.status, data };
  }

  function failMsg(r, action) {
    if (r.status === 429) return { kind: 'warn', key: 'rateLimited', vars: { min: retryMinutes(r.data.retryAfterSec) } };
    if (r.status === 503) return { kind: 'warn', key: 'unavailable', action };
    return { kind: 'err', key: 'error', action };
  }

  function stopTimer() { if (timer !== null) { clearIv(timer); timer = null; } }
  function startTimer() {
    stopTimer();
    timer = setIv(() => {
      if (ui.tick) ui.tick(state);
      if (now() >= state.resendAt) stopTimer();
    }, 1000);
    // Node (tests): never keep the process alive for a countdown.
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  function applyAccess(data, email) {
    stopTimer();
    const until = data.until === undefined ? null : data.until;
    if (data.active === true) {
      set({ view: 'active', busy: false, msg: null, code: '', email, until });
      if (hooks.onAccess) hooks.onAccess({ active: true, found: true, until, email });
    } else if (data.found) {
      set({ view: 'expired', busy: false, msg: null, code: '', email, until });
      if (hooks.onAccess) hooks.onAccess({ active: false, found: true, until, email });
    } else {
      set({ view: 'nopro', busy: false, msg: null, code: '', email, until: null });
      if (hooks.onAccess) hooks.onAccess({ active: false, found: false, until: null, email });
    }
  }

  async function requestCode(rawEmail) {
    if (state.busy) return;
    const email = String(rawEmail ?? '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      set({ email: String(rawEmail ?? ''), emailInvalid: true, msg: { kind: 'err', key: 'badEmail' } }, 'email');
      return;
    }
    const from = state.view;
    set({ email, emailInvalid: false, busy: true, msg: null });
    const r = await post({ step: 'request', email }, { [LANG_HEADER]: curLang });
    if (r.status === 200 && r.data.sent === true) {
      const t = now();
      const codeTimes = [...state.codeTimes.filter(x => t - x < HOUR_MS), t];
      store.set(CODE_TIMES_KEY, JSON.stringify(codeTimes));
      set({ view: 'code', busy: false, code: '', msg: null, resendAt: t + RESEND_MS, codeTimes }, 'code');
      startTimer();
    } else if (r.status === 400 && r.data.error === 'invalid_email') {
      set({ view: 'email', busy: false, emailInvalid: true, msg: { kind: 'err', key: 'badEmail' } }, 'email');
    } else {
      set({ view: from === 'code' ? 'code' : 'email', busy: false, msg: failMsg(r, 'retryRequest') });
    }
  }

  async function confirmCode() {
    if (state.busy || state.view !== 'code' || !CODE_RE.test(state.code)) return;
    set({ busy: true, msg: null });
    const r = await post({ step: 'confirm', email: state.email, code: state.code });
    if (r.status === 200 && r.data.verified === true && r.data.session && r.data.session.refresh_token) {
      saveSession(r.data.session, state.email);
      applyAccess(r.data, state.email);
    } else if (r.status === 400 && r.data.error === 'invalid_email') {
      stopTimer();
      set({ view: 'email', busy: false, code: '', emailInvalid: true, msg: { kind: 'err', key: 'badEmail' } }, 'email');
    } else if (r.status === 400) {
      // invalid_code: wrong and expired codes look the same to the backend.
      set({ busy: false, code: '', msg: { kind: 'err', key: 'invalidCode', action: 'newCode' } }, 'code');
    } else {
      set({ busy: false, msg: failMsg(r, null) }, 'code');
    }
  }

  function codeInput(value) {
    const code = String(value ?? '').replace(/\D/g, '').slice(0, 6);
    state = { ...state, code };
    if (code.length === 6) confirmCode();
    return code;
  }

  function resendReady() {
    return state.view === 'code' && !state.busy && now() >= state.resendAt && recentCodes(state, now()) < MAX_CODES_PER_HOUR;
  }

  async function resend() {
    if (!resendReady()) return false;
    await requestCode(state.email);
    return true;
  }

  async function restore() {
    const s = loadSession();
    if (!s) return false;
    set({ view: 'restoring', msg: null });
    const r = await post({ step: 'refresh', refresh_token: s.refresh_token });
    if (r.status === 200 && r.data.session && r.data.session.refresh_token) {
      saveSession(r.data.session, s.email);
      applyAccess(r.data, s.email || '');
    } else if (r.status === 401 || r.status === 400) {
      clearSession();
      set({ ...initialState(), codeTimes: state.codeTimes });
      if (hooks.onSessionEnded) hooks.onSessionEnded();
    } else {
      // 429 / 5xx / offline: keep the session for the next visit, stay Free now.
      set({ view: 'email', msg: failMsg(r, 'retryRestore') });
    }
    return true;
  }

  function clear() {
    stopTimer();
    clearSession();
    set({ ...initialState(), codeTimes: state.codeTimes });
  }

  function signOut() {
    clear();
    if (hooks.onSignOut) hooks.onSignOut();
  }

  function changeEmail() {
    stopTimer();
    set({ view: 'email', code: '', busy: false, msg: null }, 'email');
  }

  function markActive({ email = null, until } = {}) {
    if (state.view === 'active') return;
    stopTimer();
    set({ view: 'active', busy: false, msg: null, code: '', email: email || '', until });
  }

  function act(name) {
    switch (name) {
      case 'resend': case 'newCode': return resendReady() ? resend() : (ui.render && ui.render(state, 'code'), undefined);
      case 'change': return changeEmail();
      case 'signout': return signOut();
      case 'renew': return hooks.onRenew && hooks.onRenew();
      case 'pdf': return hooks.onPdf && hooks.onPdf();
      case 'retryRequest': return requestCode(state.email);
      case 'retryRestore': return restore();
      default: return undefined;
    }
  }

  return {
    getState: () => state,
    getLang: () => curLang,
    setLang(l) { curLang = prLang(l); if (ui.render) ui.render(state); },
    setEmailDraft(v) { state = { ...state, email: String(v ?? '') }; },
    hasSession: () => !!loadSession(),
    requestCode, confirmCode, codeInput, resend, resendReady, restore, clear, signOut, changeEmail, markActive, act,
  };
}

/** Browser wiring: renders into #access-card, adds the entry link, restores a stored session. */
export function mountProRecovery({ lang = 'en', hooks = {}, doc = (typeof document !== 'undefined' ? document : null), win = (typeof window !== 'undefined' ? window : null) } = {}) {
  if (!doc) return null;
  const root = doc.getElementById('access-card');
  if (!root || !root.hasAttribute('data-pr-root')) return null;
  let storage = null;
  try { storage = win && win.localStorage; } catch (_) { storage = null; }

  let ctl = null;
  const ui = {
    render(state, focus) {
      const L = ctl ? ctl.getLang() : prLang(lang);
      root.setAttribute('lang', L);
      root.setAttribute('dir', L === 'ar' ? 'rtl' : 'ltr');
      root.innerHTML = renderCard(state, L);
      if (focus) {
        const el = root.querySelector(focus === 'code' ? '#pr-code' : '#pr-email');
        if (el && el.focus) el.focus();
      }
      syncEntry();
    },
    tick(state) {
      const L = ctl.getLang();
      const left = state.resendAt - Date.now();
      const timerEl = root.querySelector('[data-pr-timer]');
      const btn = root.querySelector('[data-pr-act="resend"]');
      const limit = recentCodes(state, Date.now()) >= MAX_CODES_PER_HOUR;
      if (timerEl) { timerEl.textContent = prT(L, 'resendIn', { t: clock(left) }); timerEl.hidden = left <= 0 || limit; }
      if (btn) btn.hidden = left > 0 || limit;
    },
  };

  let entry = null;
  function syncEntry() {
    if (!entry) {
      const host = doc.querySelector('.export-right');
      if (!host) return;
      entry = doc.createElement('a');
      entry.className = 'pr-entry';
      entry.href = '#access-card';
      entry.setAttribute('data-pr-entry', '');
      entry.addEventListener('click', (e) => {
        e.preventDefault();
        if (ctl.getState().view !== 'code') ctl.changeEmail();
        if (root.scrollIntoView) root.scrollIntoView({ behavior: 'smooth', block: 'start' });
        const el = root.querySelector('#pr-email') || root.querySelector('#pr-code');
        if (el && el.focus) el.focus({ preventScroll: true });
      });
      host.appendChild(entry);
    }
    entry.textContent = prT(ctl ? ctl.getLang() : lang, 'link');
    const premium = hooks.isPremium ? !!hooks.isPremium() : false;
    entry.hidden = premium || (ctl && ['active', 'restoring'].includes(ctl.getState().view));
  }

  ctl = createProRecovery({ lang, fetch: (...a) => win.fetch(...a), storage, ui, hooks });

  root.addEventListener('submit', (e) => {
    const form = e.target.closest ? e.target.closest('[data-pr-form]') : null;
    if (!form) return;
    e.preventDefault();
    if (form.getAttribute('data-pr-form') === 'email') {
      const input = form.querySelector('#pr-email');
      ctl.requestCode(input ? input.value : '');
    } else {
      const input = form.querySelector('#pr-code');
      if (input) ctl.codeInput(input.value);
      ctl.confirmCode();
    }
  });
  root.addEventListener('input', (e) => {
    const el = e.target;
    if (el.id === 'pr-code') {
      const code = ctl.codeInput(el.value);
      if (el.value !== code) el.value = code;
    } else if (el.id === 'pr-email') {
      ctl.setEmailDraft(el.value);
    }
  });
  root.addEventListener('click', (e) => {
    const btn = e.target.closest ? e.target.closest('[data-pr-act]') : null;
    if (!btn) return;
    e.preventDefault();
    ctl.act(btn.getAttribute('data-pr-act'));
  });

  const api = {
    sync: syncEntry,
    setLang(l) { ctl.setLang(l); },
    clear() { ctl.clear(); },
    markActive(info) { ctl.markActive(info); },
    restore: () => ctl.restore(),
    controller: ctl,
  };
  ui.render(ctl.getState());
  ctl.restore();
  return api;
}
