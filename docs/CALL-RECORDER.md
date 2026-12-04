# RT Call Recorder — setup

Records a phone call through an RT "recording line" (a Twilio number) that the caller merges
into the call. Android doesn't let apps record call audio directly, so the line does the recording.

## How a call works
1. A registered phone calls the line (or merges it into a call). Unregistered numbers hear a message and are hung up.
2. The line waits (up to 10 minutes) for the caller to merge the call and press **1**.
3. On **1**: recording starts, then everyone hears *"This call is being recorded. If you do not agree to be recorded, please hang up now."* The announcement is in the recording as proof of notice.
4. When the call ends, Twilio sends the recording; the server copies the MP3 into private storage.
5. If transcripts are on, Twilio Voice Intelligence writes one; the text is saved and Twilio's copies are deleted.

Recordings appear on the website's **Call log** page and in the app's **Call log** tab, private to the account.

## One-time setup (owner)
1. Create a Twilio account and buy a US voice number (this is the recording line).
2. Number → Voice configuration → "A call comes in": **Webhook**, `POST https://www.reputation-tenability.com/api/voice/incoming`.
3. Transcripts (optional): Twilio Console → Voice Intelligence → create a Service (English). Copy its SID (starts with `GA`).
4. In Railway → the portal service → **Variables**, add:
   - `TWILIO_ACCOUNT_SID` (starts with `AC`)
   - `TWILIO_AUTH_TOKEN` (secret: paste only into Railway, never into chat or code)
   - `TWILIO_RECORDING_NUMBER` (e.g. `+13055550100`)
   - `TWILIO_INTELLIGENCE_SERVICE_SID` (optional, for transcripts): `auto` makes the server find or create a Voice Intelligence service named `rt-recorder` (auto-transcribe off), or give a `GA…` service SID. Anything else turns transcripts off.
   - `PUBLIC_URL=https://www.reputation-tenability.com` (webhook signatures are checked against this address)
5. Redeploy. The Call log page then shows the line number; until then it says the line is being set up.

## Security
- Every Twilio webhook is checked with `X-Twilio-Signature` (HMAC-SHA1 with the auth token); forged requests get 403.
- Callers are matched by caller ID to numbers that users registered with a consent acknowledgement (max 3 per account).
- Audio downloads re-check ownership on every request (staff can open any).

## Legal
Florida, California and several other states require every party's consent. The line announces the recording
before it starts, on every call; there is no silent mode. Not legal advice; have counsel review the wording.

## Testing
- Unit: `npx vitest run` (signature check, TwiML, phone normalising).
- Integration (real database, fake Twilio): `RT_INTEGRATION_DB=1 RT_TEST_USER=<user id> npx vitest run --config vitest.integration.config.ts tests/integration`
