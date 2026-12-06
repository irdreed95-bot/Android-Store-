# Android Store

متجر Android احترافي بواجهة **Premium Dark** ودعم عربي RTL، مع API مركزي يفرض الاشتراك من جهة الخادم قبل إصدار روابط التنزيل، ولوحة إدارة مستقلة وتطبيق Android Native.

> هذا المستودع بدأ فارغًا. هذه أول قاعدة تشغيلية حقيقية وليست بيانات تجريبية. لا توجد ملفات APK أو بيانات اعتماد مضمّنة.

## البنية

- `apps/api`: Fastify + TypeScript + PostgreSQL + JWT + rate limiting.
- `apps/admin`: لوحة إدارة React/Vite عربية RTL.
- `apps/android`: Android Native Kotlin/Jetpack Compose.
- `db/schema.sql`: الجداول والعلاقات والفهارس والقيود.
- `infra/docker-compose.yml`: PostgreSQL وMinIO للتطوير المحلي.

## التشغيل المحلي

1. انسخ `.env.example` إلى `.env` وغيّر كل الأسرار.
2. شغّل `docker compose -f infra/docker-compose.yml up -d`.
3. طبّق المخطط: `psql "$DATABASE_URL" -f db/schema.sql`.
4. ثبّت الحزم: `npm install`.
5. شغّل API: `npm run dev:api` (المنفذ 4000).
6. شغّل لوحة الإدارة: `npm run dev:admin` (المنفذ 5173).
7. افتح مشروع `apps/android` في Android Studio وابنِ نسخة debug بعد ضبط عنوان الـ API في طبقة الشبكة.

## الأمان

- كلمات المرور تُخزّن باستخدام bcrypt، ولا توجد أسرار في Git.
- التحقق من الاشتراك ووقت الانتهاء يتم على الخادم بوقت PostgreSQL، وليس ساعة الهاتف.
- لا يصدر endpoint التنزيل إلا عند وجود اشتراك فعال وإصدار منشور.
- ملفات APK يجب أن تبقى في Private Object Storage، وأن تستبدل طبقة `downloadUrl` الحالية بتوقيع S3/MinIO قصير العمر قبل الإنتاج.
- تفعيل الأكواد الإنتاجي يجب أن يستخدم transaction و`SELECT ... FOR UPDATE` مع hash للكود؛ جدول الأكواد مجهز لهذا المسار.
- لوحة الإدارة تعتمد على JWT ودور `admin` يتحقق منه الخادم.

## الاختبارات والبناء

```bash
npm run build:api
npm run build:admin
npm run test:api
```

## إنشاء أول مدير

لا تضع بيانات المدير داخل المستودع. أنشئ مستخدمًا عبر مسار التسجيل، ثم نفّذ ترقية الدور من اتصال PostgreSQL إداري موثوق:

```sql
INSERT INTO user_roles(user_id, role_id)
SELECT '<USER_UUID>', id FROM roles WHERE name = 'admin';
```

في بيئة الإنتاج يجب تنفيذ ذلك عبر migration/command محمي وتدوين العملية في `audit_logs`.

## ملاحظات الإصدار الحالي

القاعدة التشغيلية والواجهات الأساسية جاهزة. ما يزال إعداد التخزين الموقّع، مزامنة السورسات adapters، شاشة توليد الأكواد الكاملة، وإخراج APK release يتطلب ربط بيانات الاعتماد والبنية التحتية الخاصة بالإطلاق، لذلك لم تُخفَ هذه المتطلبات خلف أزرار وهمية.
