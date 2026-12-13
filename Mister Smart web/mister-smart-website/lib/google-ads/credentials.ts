import crypto from "crypto";

function key() {
  const secret=process.env.SESSION_SECRET||process.env.AUTH_SECRET;
  if(!secret||secret.includes("dev-session-secret")) throw new Error("Configure a unique SESSION_SECRET before storing Google Ads credentials.");
  return crypto.createHash("sha256").update(secret).digest();
}
export function seal(value:string) { const iv=crypto.randomBytes(12);const cipher=crypto.createCipheriv("aes-256-gcm",key(),iv);const data=Buffer.concat([cipher.update(value,"utf8"),cipher.final()]);return [iv.toString("base64url"),cipher.getAuthTag().toString("base64url"),data.toString("base64url")].join("."); }
export function unseal(value:string) { const [iv,tag,data]=value.split(".");const decipher=crypto.createDecipheriv("aes-256-gcm",key(),Buffer.from(iv,"base64url"));decipher.setAuthTag(Buffer.from(tag,"base64url"));return Buffer.concat([decipher.update(Buffer.from(data,"base64url")),decipher.final()]).toString("utf8"); }
