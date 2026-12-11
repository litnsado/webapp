# ROOTS Profile and Account Access

The Profile tab now opens the account center. Members can keep using the existing guest session, connect an email to that same account, sign in with email and password on another device, reset a password, or sign out on the current device. An existing ROOTS card stays attached when its guest account is linked to email.

## Supabase Auth settings

The account center uses the existing Supabase project and does not need a database migration, new table, Storage bucket, or service-role key. Google sign-in supports both signing into an existing account and connecting Google to a guest/member account.

In **Supabase Dashboard → Authentication → Sign In / Providers**:

1. Keep **Anonymous Sign-Ins** enabled so existing guest access and the reunion games continue to work.
2. Enable the **Email** provider and password sign-in.
3. Enable **Manual Identity Linking** so a guest can attach an email to the same Supabase user and keep their existing ROOTS card and related records. Supabase currently labels this setting as beta.
4. Keep email verification enabled. After the user confirms the email from the original browser, they return to Account and set a password.
5. Enable the **Google** provider. In Google Cloud Console, create an OAuth client with application type **Web application**. Add the Supabase callback below as an **Authorized redirect URI**, then copy the OAuth client ID and secret into the Google provider settings in Supabase. Keep the secret in Supabase; never commit it or paste it into chat.

```text
https://djlfercvxngnspybbjzv.supabase.co/auth/v1/callback
```

The Google OAuth consent screen must be configured for the intended ROOTS audience. If it is in testing mode, add the Google accounts that will test sign-in as test users.

In **Authentication → URL Configuration**, set the Site URL to the deployed ROOTS base URL and allow these account redirects (including their query strings):

```text
https://litnsado.github.io/webapp/account.html?email-confirmed=1
https://litnsado.github.io/webapp/account.html?password-reset=1
https://litnsado.github.io/webapp/account.html?google=1
```

For a local static preview, also allow the matching local redirects, for example:

```text
http://localhost:8000/account.html?email-confirmed=1
http://localhost:8000/account.html?password-reset=1
http://localhost:8000/account.html?google=1
```

Use the actual local port and site base path if they differ. The app builds the redirect URL from its current GitHub Pages or local path, so the same code works at either location.

For reunion use, configure a verified custom SMTP sender in Supabase so confirmation and password-reset emails reach members reliably. Do not add SMTP credentials to this repository.

## Safe account behavior

- Guests remain supported. Their account is still browser-specific until they connect an email.
- Connecting an email links it to the current guest account; it does not create a second profile owner.
- **Connect Google and keep this account** uses Supabase identity linking, preserving the guest/member user ID and ROOTS card. Manual Identity Linking must be enabled. If that Google identity is already attached to another Supabase account, Supabase will reject the link; sign in to that account instead.
- **Sign in with Google** replaces the current browser session with the Google account. The page warns before switching from a guest session because guest-owned records stay with that guest identity.
- Signing in to a different existing account switches the browser to that account. If the current guest has a ROOTS card, the app warns first. The guest card is not deleted; it remains with the original guest identity.
- Signing out leaves the user in guest mode on this device. It does not delete the email account, ROOTS card, memories, or games data.
- Password reset and email confirmation codes are handled before the app creates a new guest session.

## GitHub Pages

Publish the contents of `ROOTS/` to the existing Pages site. Keep the relative links and the current service-worker cache version. The Profile tab points to `account.html`; public ROOT Cards remain at `profile.html?id=…`.

After the Supabase Auth settings and Google credentials are configured, verify these flows on the deployed URL: guest account display, connect Google while retaining the guest ROOT Card, sign in with Google in a second browser, email confirmation and password creation, password reset, sign-out back to guest mode, and access to the existing ROOTS card. OAuth cannot complete until the provider credentials and redirect allowlist are set in Supabase. Do not test account creation with a real member email until email sending and redirect URLs are configured.
