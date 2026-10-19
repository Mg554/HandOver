# Handover Server

خادم تسليم التمريض (SBAR) على الشبكة الداخلية: Next.js + PostgreSQL، قرار التصميم **C (Hybrid)**.
الحقول الحرجة أعمدة `NOT NULL`، و`meds`/`lines` بصيغة JSONB تُتحقَّق على الخادم.

> ⚠️ نموذج تجريبي. ليس جاهزاً للبيانات الحقيقية قبل: مراجعة سريرية لجدول NEWS2، موافقة أمن المعلومات، واختبار اختراق. استعمل بيانات وهمية فقط.

## ما الذي يفرضه الخادم (لا يمكن تجاوزه من المتصفح)
- **الهوية:** جلسات بكوكي `HttpOnly` + `SameSite=Strict`، فحص `Origin` (CSRF)، انتهاء بعد 15 دقيقة خمول أو 12 ساعة، قفل الحساب بعد 5 محاولات فاشلة، تخزين hash فقط لكلمة المرور (bcrypt) ولرمز الجلسة.
- **الأدوار:** `NURSE` (مرضاه فقط)، `SUPERVISOR` (كل الجناح)، `ADMIN` (لا يقرأ ولا يوقّع بيانات سريرية).
- **التوقيع المزدوج:** المُستلم يجب أن يكون مستخدماً مختلفاً. عند توقيع المُسلِّم يُحسب hash لمحتوى التقرير ويتجمّد التقرير (على مستوى التطبيق **وقاعدة البيانات**). عند توقيع المُستلم يُعاد حساب الـ hash؛ أي تلاعب خلف ظهر التطبيق يُرفض ويُسجَّل.
- **حالات التقرير:** `DRAFT` → `SIGNED_OUT` → `LOCKED`. يمكن للمُستلم فقط إعادة `SIGNED_OUT` إلى `DRAFT` عبر `return-for-correction` (سبب إلزامي)، فيُبطَل توقيع المُسلِّم إبطالاً ناعماً (يبقى في السجل) ويُخزَّن السبب في جدول `correction`، ويُسجَّل الحدث في التدقيق.
- **الملاحق (Addendum)** فقط بعد القفل الكامل.
- **مقارنة الوردية السابقة:** الخادم يحسب `prev` = آخر تقرير `LOCKED` لنفس المريض، لإظهار الفروقات في الواجهة.
- **التدقيق:** جدول append-only (trigger يمنع UPDATE/DELETE) مع سلسلة hash، فأي تعديل أو حذف يُكتشف عبر `GET /api/audit/verify`. لا يحتوي بيانات مريض: أسماء الحقول المعدّلة ومعرّفات فقط. قراءة التقارير مسجَّلة أيضاً.
- **NEWS2:** نسخة مبسّطة مطابقة لحساب الواجهة تماماً (RR, SpO2, ضغط, نبض, حرارة). **لا تُحتسب** درجة الوعي ولا الأوكسجين المساعد، وهذا قرار موثَّق لا نقص. المتجهات المشتركة في `tests/news2-vectors.json`.
- **التزامن:** `version` للتفاؤل (409 عند التعارض).

## التشغيل المحلي
```bash
npm install
export DATABASE_URL=postgresql://handover:handover@localhost:5432/handover
npm run db:migrate                       # يطبّق db/migrations/*.sql
ADMIN_PASSWORD='long-password-12+' npm run db:seed -- --demo   # مستخدمون ومرضى وهميون
npm run dev
npm test                                 # Postgres على 5433 أو TEST_DATABASE_URL
```
`tests/db.test.ts` **يفرغ قاعدة الاختبار** (`DROP SCHEMA public`). لا توجّهه أبداً إلى قاعدة فيها بيانات.

## النشر على الشبكة الداخلية (Docker)
```bash
cp .env.example .env                      # ضع DB_PASSWORD قوياً
mkdir -p deploy/certs                     # ضع handover.crt و handover.key (شهادة داخلية)
docker compose up -d --build
```
قاعدة البيانات على شبكة داخلية فقط (بلا منفذ منشور). `nginx` وحده يفتح 443.

## الـ API
| Method | Path | الوصف |
|---|---|---|
| POST | `/api/auth/login` · `/api/auth/logout` | الجلسة |
| GET | `/api/me` | المستخدم الحالي |
| GET | `/api/reports?date=YYYY-MM-DD&shift=DAY` | قائمة (مدقَّقة) |
| POST | `/api/reports` | إنشاء `{patientId, shift, shiftDate, content}` |
| GET / PUT | `/api/reports/:id` | قراءة / تعديل مسودة `{version, content}` |
| POST | `/api/reports/:id/sign-out` · `/sign-in` | التوقيع المزدوج |
| POST | `/api/reports/:id/return-for-correction` | إعادة `SIGNED_OUT` لمسودة `{reason}` (المُستلم فقط) |
| POST | `/api/reports/:id/addendum` | ملحق |
| GET | `/api/audit/verify` | تحقق سلسلة التدقيق (SUPERVISOR/ADMIN) |

اختبار شامل عبر HTTP: `BASE=... PASSWORD=... PATIENT_ID=... node scripts/smoke.mjs`.

مطابقة حساب NEWS2 بين الواجهة والخادم (قراءة فقط للواجهة، لا يحتاج قاعدة بيانات):

```bash
node scripts/news2-vectors.mjs        # يتحقق أن news() في src/core.js يطابق tests/news2-vectors.json
```

## غير مكتمل (صراحةً)
- الواجهة الحالية `HandOver.html` ما زالت تخزّن محلياً؛ ربطها بهذا الـ API هي الخطوة التالية.
- لا إدارة مستخدمين عبر الـ API (الإنشاء عبر `db:seed`)، ولا تغيير كلمة مرور، ولا LDAP/AD.
- لا rate limit على مستوى الشبكة (يوجد قفل حساب فقط). ضعه في nginx أو الجدار الناري.
- لا تشفير للقرص أو النسخ الاحتياطي (مسؤولية البنية التحتية).
- ملفات Docker لم تُشغَّل في بيئة التطوير هذه.
- استُبدل Prisma بـ `pg` + SQL مباشر لأن محرّك Prisma محجوب في بيئة التطوير ولم أستطع اختبار كودها. طبقة الوصول معزولة في `src/services/`، فالانتقال لاحقاً ممكن.
