import { oauthEndpoints } from "./oauth-env";
import "dotenv/config";

const isProduction = process.env.NODE_ENV === "production";

function required(name: string): string {
  const value = process.env[name];
  if (!value && isProduction) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value ?? "";
}

function optional(name: string, fallback = ""): string {
  const value = process.env[name];
  return value === undefined || value === "" ? fallback : value;
}

const DEV_SECRET = "dev-only-insecure-session-secret-change-me";

/**
 * Central configuration. Only APP_SECRET and DATABASE_URL are mandatory in
 * production; every managed service (Kimi OAuth, object storage, Claude) is
 * optional and the portal degrades gracefully when one is absent.
 */
export const env = {
  isProduction,
  appId: optional("APP_ID", "reputation-tenability"),
  appSecret: isProduction ? required("APP_SECRET") : optional("APP_SECRET", DEV_SECRET),
  databaseUrl: required("DATABASE_URL"),
  publicUrl: optional("PUBLIC_URL"),
  /** Where the "Get the scanner app" card sends people (APK download or store page). */
  scannerAppUrl: optional("SCANNER_APP_URL", "https://github.com/cluen8htz-lgtm/reputation-tenability-scanner/releases/latest/download/RT-Scanner.apk"),

  // Accounts
  ownerUnionId: optional("OWNER_UNION_ID"),
  ownerEmails: optional("OWNER_EMAIL")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean),
  allowRegistration: optional("ALLOW_REGISTRATION", "true") !== "false",

  // Optional Google sign-in (OAuth 2.0 / OpenID Connect)
  googleClientId: optional("GOOGLE_CLIENT_ID"),
  googleClientSecret: optional("GOOGLE_CLIENT_SECRET"),

  // Optional Kimi OAuth (legacy platform login)
  kimiAuthUrl: oauthEndpoints.KIMI_AUTH_URL ?? optional("KIMI_AUTH_URL"),
  kimiOpenUrl: oauthEndpoints.KIMI_OPEN_URL ?? optional("KIMI_OPEN_URL"),

  // Storage driver: local | s3 | kimi (auto-detected when unset)
  storageDriver: optional("STORAGE_DRIVER"),
  storageDir: optional("STORAGE_DIR", "./.data/uploads"),
  s3Bucket: optional("S3_BUCKET"),
  s3Region: optional("S3_REGION", "us-east-1"),
  s3Endpoint: optional("S3_ENDPOINT"),

  // Claude (AI analysis + drafting). Credentials resolve through the SDK.
  anthropicModel: optional("ANTHROPIC_MODEL", "claude-opus-5-5"),
  aiDisabled: optional("AI_DISABLED") === "true",

  // Optional USPS APIs (developers.usps.com): automatic certified-mail tracking in Proof of service.
  uspsClientId: optional("USPS_CLIENT_ID"),
  uspsClientSecret: optional("USPS_CLIENT_SECRET"),
  uspsApiBase: optional("USPS_API_BASE", "https://apis.usps.com"),

  // RT Call Recorder (Twilio recording line). Off until all three are set.
  twilioAccountSid: optional("TWILIO_ACCOUNT_SID"),
  twilioAuthToken: optional("TWILIO_AUTH_TOKEN"),
  /** The recording line people merge into calls, E.164, e.g. +13055550123. */
  twilioRecordingNumber: optional("TWILIO_RECORDING_NUMBER"),
  /** Optional transcripts: "auto" (find/create the rt-recorder Voice Intelligence service) or a GA… service SID. */
  twilioIntelligenceServiceSid: optional("TWILIO_INTELLIGENCE_SERVICE_SID"),
};

export const usingDevSecret = env.appSecret === DEV_SECRET;
export const googleSignInEnabled = Boolean(env.googleClientId && env.googleClientSecret);
export const kimiOAuthEnabled = Boolean(env.kimiAuthUrl && env.kimiOpenUrl);
export const recorderEnabled = Boolean(env.twilioAccountSid && env.twilioAuthToken && env.twilioRecordingNumber);
