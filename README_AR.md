# AZ Edu Backend Starter v1

هذه حزمة تأسيسية للخادم الخلفي، وليست موقعاً منشوراً أو خدمة مستضافة. تحتاج إلى Node.js 20+ وPostgreSQL.

## ماذا تحتوي؟
- تسجيل حساب طالب/مدرس/ولي أمر مع كلمة مرور مشفرة بـ bcrypt.
- تسجيل دخول وإصدار JWT.
- حساب المالك يُنشأ بأمر إداري منفصل؛ لا يمكن اختياره من التسجيل العام.
- صلاحيات API للمالك فقط لعرض ملخص المنصة والمستخدمين ومحتوى المدرسين.
- حماية أساسية عبر Helmet وCORS وتحديد معدل الطلبات، مع حد منفصل لتسجيل الدخول والتسجيل.
- التحقق من حالة الحساب وأدواره الحالية من قاعدة البيانات في كل طلب محمي، والتحقق من JWT issuer/audience.
- استخدام استعلامات SQL مُعلّمة لتقليل مخاطر SQL injection.

## تشغيل محلي
1. ثبّت Node.js 20 أو أحدث، وأنشئ قاعدة PostgreSQL.
2. أنشئ قاعدة باسم `az_edu`.
3. نفّذ `sql/001_schema.sql` ثم `sql/002_platform_modules.sql` ثم `sql/003_vodafone_cash_payments.sql`، أو استخدم `npm run db:migrate` بعد ضبط `DATABASE_URL`.
4. انسخ `.env.example` إلى `.env`، ثم أدخل `DATABASE_URL` و`JWT_SECRET` عشوائياً بطول 32 بايت على الأقل، واضبط `CORS_ORIGIN` على عنوان الواجهة.
5. نفّذ:
   ```bash
   npm install
   npm run dev
   ```
6. في نافذة طرفية أخرى أنشئ حساب المالك:
   ```bash
   npm run bootstrap:owner
   ```
   اختر كلمة مرور قوية لا تقل عن 14 حرفاً. لا تضعها داخل ملفات المشروع أو تشاركها.

## المسارات المتاحة
- `GET /api/health`
- `POST /api/auth/register` — أدوار التسجيل العام: student أو teacher أو parent فقط.
- `POST /api/auth/login`
- `GET /api/auth/me` — يتطلب `Authorization: Bearer <token>`.
- `GET /api/owner/overview` — يتطلب دور owner.
- `GET /api/owner/users` — يتطلب دور owner.
- `GET /api/owner/teachers/content` — يتطلب دور owner.
- `POST /api/teacher/content` و`GET /api/teacher/content` — يتطلبان دور teacher.
- `PATCH /api/owner/teachers/content/:id/review` — يتطلب دور owner، ويسجل قرار المراجعة في audit_logs داخل معاملة واحدة.
- `GET /api/platform/content` و`POST /api/platform/content/:id/purchase` — عرض المحتوى المنشور وشراؤه من رصيد العملات.
- `GET /api/platform/wallet` — رصيد العملات وسجل الحركات.
- `GET /api/platform/lessons` — الدروس المنشورة المطابقة لبيانات الطالب.
- `GET /api/platform/exams` و`POST /api/platform/exams/:id/attempts` و`POST /api/platform/exams/attempts/:attemptId/submit` — دورة الامتحان الأساسية.
- `POST /api/platform/parent/link-code` و`POST /api/platform/parent/link` و`GET /api/platform/parent/children` و`GET /api/platform/parent/children/:id/progress` — ربط ولي الأمر برمز موافقة يصدره الطالب وعرض نتائج الامتحانات.

### مثال تسجيل
```json
{
  "fullName": "اسم الطالب",
  "phone": "01000000000",
  "password": "استخدم-كلمة-مرور-قوية-هنا",
  "role": "student",
  "educationTrack": "general",
  "grade": "الصف الأول الثانوي"
}
```

## قرارات المشروع المالية
مخطط قاعدة البيانات يحافظ على القيم المعتمدة:
- اشتراك الطالب الشامل للترم: 200 جنيه.
- اشتراك المدرس للترم: 500 جنيه.
- سعر المذكرة: 50 عملة.
- المدرس المشترك: 30 عملة للمنصة و20 للمدرس.
- المدرس غير المشترك: 25 عملة للمنصة و25 للمدرس.
- رسوم نشر مذكرة المدرس غير المشترك: 100 عملة غير مستردة.
- مكافأة المشاهدات المبدئية: 30 جنيهاً لكل 1000 مشاهدة مؤهلة بعد المراجعة.

## حدود النسخة الحالية
- لم يتم إنشاء قاعدة البيانات أو استضافتها لك؛ ملف SQL فقط يجهّز الجداول عند تنفيذه.
- لا توجد بوابة دفع مربوطة ولا شحن محفظة حقيقي أو تسويات وسحب ولا رفع ملفات سحابي ولا إرسال OTP أو استعادة كلمة مرور.
- لا يوجد نشر على الإنترنت أو إعداد نطاق/SSL.
- لا تعتبر هذه الحزمة جاهزة للإنتاج قبل مراجعة أمنية، وإعداد HTTPS، وأسرار الإنتاج، والنسخ الاحتياطي، ومراقبة السجلات، وسياسة الخصوصية.
- الربط من واجهة HTML جزئي: التسجيل/الدخول، إرسال محتوى المدرس، وبعض بيانات لوحة المالك تستخدم API؛ لا تزال وظائف عديدة في الواجهة محلية أو تجريبية.
- صلاحيات المالك تُمنح فقط عبر bootstrap-owner على الخادم، وليس من واجهة التسجيل.

## ملاحظة أمنية
لا تستخدم بيانات حقيقية قبل نشرها على بيئة آمنة ومراجعتها. لا ترسل كلمة مرور قاعدة البيانات أو JWT_SECRET في المحادثة.


## طلبات فودافون كاش (مراجعة يدوية)
- `GET /api/payments/details`
- `POST /api/payments/requests`
- `GET /api/payments/my-requests`
- `GET /api/payments/owner/requests` (owner)
- `PATCH /api/payments/owner/requests/:id/review` (owner)
- `PATCH /api/payments/owner/settings/vodafone-number` (owner)

يجب مطابقة رقم العملية يدوياً قبل اعتماد الطلب. لا يوجد تكامل دفع مباشر مع Vodafone Cash.
