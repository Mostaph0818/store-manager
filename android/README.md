# Store Manager — Android

تطبيق أندرويد خفيف (WebView) لواجهة إدارة المتجر المنشورة على الويب.
لا يحتوي على أي مفاتيح API أو أسرار؛ الاتصال يتم بالخادم الذي تحدده أنت.

## الاستعمال

1. ثبّت `Store-Manager.apk` من صفحة Releases.
2. عند أول فتح، أدخل رابط موقعك المنشور (مثال: `https://your-store.netlify.app`).
3. لتغيير الرابط لاحقًا: إذا فشل الاتصال تظهر شاشة خطأ فيها زر «تغيير رابط الخادم»،
   أو امسح بيانات التطبيق من إعدادات الهاتف ليُطلب منك الرابط من جديد.

ملاحظة: التطبيق عميل فقط — يحتاج الخادم (frontend + backend) منشورًا وشغالًا.
النسخة الحالية موقعة بتوقيع debug، مناسبة للتجربة والتوزيع المباشر،
وليست مهيأة لمتجر Google Play.

## البناء من المصدر

المتطلبات: JDK 17+ وAndroid SDK (platform 37، build-tools 37).

```bash
cd android
./gradlew assembleDebug
# الناتج: app/build/outputs/apk/debug/app-debug.apk
```

- اسم الحزمة: `com.storemanager.app`
- minSdk 26 / targetSdk 36
- بدون مكتبات خارجية (Java + WebView فقط)
