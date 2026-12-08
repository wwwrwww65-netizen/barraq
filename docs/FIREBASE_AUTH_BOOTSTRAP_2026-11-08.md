# Firebase Employee Auth Bootstrap — Baraaq

التاريخ: 2026-11-08

## الملفات
- firebase-auth-client.js: عميل Firebase Web Auth مستقل، لا يحمّل firebase-admin ولا يبحث عن service account.
- main.js: واجهات IPC منفصلة لحالة Auth ومحاولة دخول الموظف وطلب اعتماد الجهاز.
- preload.js: القنوات مسموح بها عبر allowlist وواجهات window.api الجديدة.
- tests/unit/firebase-auth-bootstrap.test.js: ثلاث حالات اختبار لحراسة الإعداد الأولي.

## السلوك الحالي
- Firebase Auth غير مهيأ حتى التحقق من Web App public config في مشروع mister-23108.
- لا يوجد اتصال Firebase جديد عند تشغيل التطبيق.
- لا يمكن للموظف تعيين custom claims أو إنشاء membership أو اعتماد جهازه.
- محاولة تسجيل الدخول السحابي ترجع username_mapping_not_provisioned حتى إنشاء عملية provisioning موثوقة.
- طلب اعتماد الجهاز يرجع trusted_enrollment_endpoint_required حتى تجهيز نقطة موثوقة.
- نظام الترخيص الحالي ما زال مستقلاً ويستخدم مساره السابق عبر Admin SDK. لم تُغيّر المجموعات Licenses أو Activation_Requests أو مهلة Offline أو إجراءات الترخيص.

## أمان وقيود
- ملف firebase-service-account.json لم يُقرأ أو يُنسخ أو يُطبع.
- لا توجد كلمات مرور أو private keys داخل firebase-auth-client.js.
- لا يجوز نشر prototype Firestore rules إلى الإنتاج.
- لا يمكن للعميل إنشاء حساب Auth نيابة عن المدير أو منح نفسه device_id claim.
- لا يتم إرسال كلمة مرور أو hash الموظف إلى Firestore.

## التحقق
- node --check نجح: firebase-auth-client.js, main.js, preload.js, sql-database.js, tests/unit/firebase-auth-bootstrap.test.js.
- git diff --check نجح.
- Firebase Auth bootstrap tests: 3/3 ناجحة.
- Outbox tests لم تُنفذ بسبب ABI mismatch الخاص بـ better-sqlite3 (145 مقابل Node 24.18.0 ABI 137).
- اختبارات القواعد Emulator لم تُنفذ بعد لأن dependencies/emulator download لم يكتمل سابقًا.

## المتبقي الضروري قبل تفعيل Auth
1. استخراج public Firebase Web App config والتحقق منه في Console لمشروع mister-23108.
2. تصميم provisioning آمن لإنشاء Firebase Auth user دون عرض حساب إداري على العميل.
3. اعتماد عضوية الموظف وربطها بالـ UID.
4. تسجيل جهاز pending باستخدام Auth موثق، ثم اعتماد الجهاز بعملية موثوقة خارج صلاحيات العميل.
5. إصدار Custom Claim device_id بعد الاعتماد فقط، ثم تحديث ID token.
6. ربط جلسة Auth بالحساب المحلي الحالي مع ترحيل تدريجي لا يكسر دخول المدير أو الموظفين.
7. اختبار قواعد Firestore فعليًا على Emulator قبل أي نشر.
8. تشغيل محرك Outbox فقط بعد المصادقة والجهاز المعتمد، وتأكيد الحدث بعد نجاح الكتابة السحابية.


## تحديث بعد تأكيد Email/Password
- أكد المستخدم أن مزود Email/Password مفعّل في Firebase Authentication.
- استُخرجت إعدادات Web App العامة لتطبيق Mister Casher Desktop من Firebase CLI (appId: `1:130749360567:web:d1bcaff659899dd5226032`) وتم وضعها في `firebase-auth-client.js`.
- لا حاجة إلى تثبيت Firebase SDK؛ تسجيل الدخول يستخدم Identity Toolkit REST من عملية Electron الرئيسية.
- أضيف تحويل ثابت لاسم المستخدم إلى بريد اصطناعي غير قابل للعكس بصيغة `u_<sha256>@employees.baraaq.invalid`، ليتمكن الموظف من إدخال اسم المستخدم وكلمة المرور دون كشف دليل أسماء المستخدمين.
- IPC `firebase-employee-sign-in` أصبح يستدعي المصادقة فعليًا ولا يعيد ID/refresh tokens إلى renderer. عند نجاح المصادقة يعيد UID وخطوة تالية `device_enrollment_required` فقط.
- اختبارات العميل: 4/4 ناجحة، وفحوص `node --check` للعميل وmain.js ناجحة.
- لا تزال حسابات Firebase غير مهيأة/غير منشأة تلقائيًا، ولم يُربط مسار الاعتماد أو واجهة الدخول أو مزامنة Firestore. لا تُعتبر المصادقة السحابية جاهزة للاستخدام حتى تنفيذ provisioning الموثوق واعتماد الجهاز وربط الواجهة واختبار Emulator.
