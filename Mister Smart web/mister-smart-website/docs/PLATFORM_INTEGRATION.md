# MISTER SMART — Platform Webhook Integration Contract

هذا الدليل يوضح كيفية ربط **لوحة تحكم برنامجكم** مع **موقع MISTER SMART ولوحة المسوقين** لاحتساب العمولات تلقائياً عند اشتراك أي عميل عبر رابط إحالة.

## 1. مسار الاستقبال (Webhook Endpoint)
```text
POST https://YOUR_WEBSITE_DOMAIN/api/integrations/platform/webhook
```

## 2. الترويسات المطلوبة (Headers)
- `Content-Type: application/json`
- `x-mister-smart-signature: sha256=<HMAC_SHA256_HEX>`

يتم حساب التوقيع باستخدام المفتاح السري المشترك `PLATFORM_WEBHOOK_SECRET` المضاف في ملف `.env`:
```js
const signature = crypto
  .createHmac("sha256", process.env.PLATFORM_WEBHOOK_SECRET)
  .update(rawJsonBody)
  .digest("hex");
```

## 3. صيغة الطلب عند تأكيد اشتراك العميل (`subscription.activated`)
```json
{
  "event_id": "evt_2026_0001",
  "event_type": "subscription.activated",
  "referral_code": "MS1A2B3C4D5E",
  "subscription_id": "SUB-987654",
  "amount": 1000,
  "currency": "SAR",
  "plan_name": "Lifetime Local + Cloud"
}
```

## 4. صيغة الطلب عند إلغاء أو استرداد الاشتراك (`subscription.refunded` أو `subscription.cancelled`)
```json
{
  "event_id": "evt_2026_0002",
  "event_type": "subscription.refunded",
  "subscription_id": "SUB-987654",
  "amount": 1000,
  "currency": "SAR"
}
```

## 5. ضمانات الأمان ومنع التلاعب
- لا تُحتسب العمولة إلا بعد التحقق الخادمي من توقيع `HMAC-SHA256`.
- يمنع التكرار عبر `event_id` (`Idempotency`).
- تُحتسب العمولة تلقائياً حسب شريحة المسوق الحالية مع حفظ نسخة ثابتة من القاعدة (`ruleSnapshotJson`).
- في حال الإلغاء أو الاسترداد تُعكس العمولة تلقائياً وتُوثّق في `AuditLog`.
