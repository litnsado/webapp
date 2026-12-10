# ROOTS — Supabase Fixed Test OTP Setup

This setup is for development and end-to-end testing of The Last Attendance participant login. It does not send SMS and does not require Twilio, MSG91, DLT, or a paid SMS gateway.

## Important limitation

Supabase fixed test phone numbers are for controlled testing only. They are not a production SMS replacement and should not be used as the reunion's public participant login:
- A configured phone number always receives the configured fixed OTP; no SMS is sent.
- Anyone who knows that number and code can sign in as that test identity.
- Reusing one test number means all test logins share one Supabase user and cannot represent separate participants.
- Do not publish test numbers or codes in the app, QR signs, or public documentation.

## Configure one private test identity

1. Open the Supabase project dashboard:
   https://supabase.com/dashboard/project/djlfercvxngnspybbjzv/auth/providers
2. Open **Authentication → Sign In / Providers → Phone**.
3. Enable **Phone** sign-in if it is not already enabled.
4. Find **Test Phone Numbers and OTPs**.
5. Add a phone number in E.164 format, for example `+919876543210`, and assign a six-digit test code, for example `654321`.
   - Use a number you control.
   - The example number and code are placeholders; choose your own.
6. Save the provider settings.
7. Do not configure a real SMS provider just for this test.

## Test ROOTS

1. Open the deployed participant page: https://litnsado.github.io/webapp/game/
2. Enter the exact test phone number configured above.
3. Tap **Send SMS code**. Supabase accepts the request without sending an SMS.
4. Enter the fixed six-digit code configured for that number.
5. Successful verification should create a participant session and continue to team selection (or restore the existing participant's team).

The ROOTS client already uses Supabase's standard methods:
- `signInWithOtp({ phone, options: { shouldCreateUser: true } })`
- `verifyOtp({ phone, token, type: 'sms' })`

No special test-mode code or bypass is required in the browser. The same code path is used for real SMS OTP after a provider is configured.

## Troubleshooting

- **SMS provider not configured / phone provider disabled:** confirm Phone sign-in is enabled and the test number is saved under Test Phone Numbers and OTPs.
- **Invalid OTP:** check that the phone number exactly matches the configured E.164 number and enter its configured six-digit code.
- **Old page or script:** hard-refresh the page or open it in a private window; the service worker may otherwise serve cached assets.
- **Team/status RPC error after successful verification:** this is separate from OTP; check that the Last Attendance participant migrations and seed data are applied.

## Before the reunion

Remove or rotate development test numbers/codes before public launch. Configure a real SMS provider for each participant to receive an individual verified phone identity. Fixed test OTPs must not be treated as verified production identities.
