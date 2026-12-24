# نشر نسخة الويب على dex.luminasouls.xyz

نسخة الويب (`apps/web`) تطبيق ثابت (static) بالكامل: لا سيرفر خلفي،
والتوجيه hash-based، فتعمل على أي استضافة ملفات ثابتة دون rewrites.

## البناء

```bash
cd apps/web
npm install
cp .env.example .env   # املأ عناوين العقود بعد النشر على Robinhood Chain testnet
npm run build          # الناتج في apps/web/dist
```

متغيرات البيئة المهمة وقت البناء: `VITE_ROBINHOOD_RPC_URL` وعناوين العقود
`VITE_*_ADDRESS` (انظر `.env.example`). بدون عناوين يعمل وضع المحاكاة.

## خيارات الاستضافة وDNS

الدومين المستهدف: `dex.luminasouls.xyz`. اختر مزودًا واحدًا:

### Cloudflare Pages
1. اربط الريبو، أمر البناء `npm run build`، مجلد الإخراج `apps/web/dist`،
   مجلد الجذر `apps/web`.
2. Custom domains ← أضف `dex.luminasouls.xyz`؛ لو DNS على Cloudflare
   يُنشأ السجل تلقائيًا (CNAME إلى `*.pages.dev`).
3. لو DNS خارجي: سجل `CNAME dex -> <project>.pages.dev`.

### Vercel
1. Import الريبو، Root Directory ‏`apps/web`، Framework ‏Vite.
2. Settings ← Domains ← `dex.luminasouls.xyz`.
3. DNS: سجل `CNAME dex -> cname.vercel-dns.com`.

### Netlify
1. New site from Git، Base directory ‏`apps/web`، Build ‏`npm run build`،
   Publish ‏`apps/web/dist`.
2. Domain settings ← أضف `dex.luminasouls.xyz`.
3. DNS: سجل `CNAME dex -> <site>.netlify.app`.

### سيرفر خاص (nginx)
```nginx
server {
    listen 443 ssl;
    server_name dex.luminasouls.xyz;
    root /var/www/lsaix-dex-web/dist;
    index index.html;
    location / { try_files $uri $uri/ /index.html; }
    # ترويسات أمان موصى بها
    add_header X-Content-Type-Options nosniff;
    add_header Referrer-Policy strict-origin-when-cross-origin;
    add_header X-Frame-Options DENY;
}
```
DNS: سجل `A dex -> <IP السيرفر>` وشهادة TLS عبر Let's Encrypt.

## ملاحظات

- لا تضع أي مفاتيح خاصة في متغيرات `VITE_*` — كلها تصل للمتصفح.
- بعد نشر العقود حدّث العناوين وأعد البناء؛ تحقق أن شارة Testnet ظاهرة
  وأن وضع المحاكاة اختفى.
- ربط الدومين وتغيير DNS خطوة يدوية لصاحب المشروع مع مزود الدومين.
