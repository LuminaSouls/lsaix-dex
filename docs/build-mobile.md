# بناء تطبيق الموبايل (APK / AAB)

التطبيق Expo React Native في `apps/mobile/`. معرّف الحزمة
`xyz.luminasouls.dex`، والاسم LuminaSouls DEX.

## التشغيل أثناء التطوير

```bash
cd apps/mobile
npm install
npx expo start        # امسح QR بتطبيق Expo Go على موبايلك
```

ملاحظة: بعض المزايا الأصلية (البصمة، SecureStore) تعمل في Expo Go بحدود؛
للتجربة الكاملة ابنِ نسخة تطوير (dev build) عبر EAS كما بالأسفل.

## بناء APK للتجربة عبر EAS (الأسهل)

يتطلب حساب Expo مجانيًا (إنشاء الحساب خطوة يدوية لصاحب المشروع):

```bash
npm install -g eas-cli
eas login
cd apps/mobile
eas build --platform android --profile preview   # ينتج APK قابل للتثبيت المباشر
```

الملف `eas.json` مُهيأ مسبقًا: `preview` ينتج APK، و`production` ينتج AAB
للمتجر. بعد انتهاء البناء يعطيك EAS رابط تنزيل الـAPK.

## بناء نسخة متجر (AAB)

```bash
eas build --platform android --profile production
eas submit --platform android   # يتطلب حساب Google Play Console
```

لـiOS: `eas build --platform ios` ويتطلب حساب Apple Developer.

## البناء محليًا (بدون EAS)

يتطلب Android Studio + Android SDK + JDK 17 على جهازك:

```bash
cd apps/mobile
npx expo prebuild --platform android
cd android
./gradlew assembleRelease   # APK
./gradlew bundleRelease     # AAB
```

التوقيع للإصدار يحتاج keystore خاصًا بالمشروع — أنشئه واحفظه خارج الريبو
تمامًا، ولا يُرفع على GitHub أبدًا (مستثنى في `.gitignore`).

## متغيرات البيئة للتطبيق

انسخ `.env.example` إلى `apps/mobile/.env`:

- `EXPO_PUBLIC_ROBINHOOD_RPC_URL`: رابط RPC لشبكة Robinhood Chain testnet.
- `EXPO_PUBLIC_WALLETCONNECT_PROJECT_ID`: اختياري لتفعيل WalletConnect.
