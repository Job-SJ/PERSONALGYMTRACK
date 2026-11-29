# Authentication deployment

Use an isolated Supabase project and synthetic mailboxes for validation. Keep signup disabled in production while applying the migration and validating existing-account enrollment. Take a backup before the rollout. Apply all repository migrations, including `202611290001_auth_readiness.sql`, before deploying the matching web application and Expo build.

## Email and account settings

1. In Supabase **Authentication → Sign In / Providers**, enable Email and **Confirm email**. Set the password minimum to 12 characters and disable anonymous sign-ins and unused identity providers. Set email OTP expiry to 3,600 seconds. If supported by the project, enable leaked password protection. Keep email confirmation enabled in every registration mode. If using the Management API or self-hosting, also keep SMS auto-confirm disabled so GoTrue uses its obfuscated duplicate-signup response. Review existing accounts provisioned while email confirmation was off because an auto-confirmed historical account already has a confirmation timestamp.
2. In **Authentication → Email → SMTP Settings**, enable custom SMTP. Set the verified sender address and name, SMTP hostname, port, username and password from your email provider. Configure the provider's SPF, DKIM and DMARC DNS records and disable SMTP link tracking. Send a confirmation and a recovery email to synthetic addresses from outside the Supabase team. The built-in SMTP service is intended for testing. [Supabase SMTP documentation](https://supabase.com/docs/guides/auth/auth-smtp)
3. In **Authentication → URL Configuration**, set **Site URL** to the exact canonical HTTPS origin, with no trailing slash. Add the exact `https://YOUR_HOST/auth/confirm` and `personalgymtrack://auth/confirm` redirect URLs. Use a separate staging project for localhost and preview URLs. Keep wildcard redirect patterns out of production.
4. In **Authentication → Email → Templates**, use these link bodies. Keep the confirmation page GET safe for link scanners. The user explicitly submits the form to consume the link.

   **Confirm signup**

   ```html
   <p>Confirm your email to finish setting up PERSONALGYMTRACK.</p>
   <p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=email">Confirm email</a></p>
   ```

   **Invite user**

   ```html
   <p>You’ve been invited to PERSONALGYMTRACK.</p>
   <p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=invite">Accept invitation</a></p>
   ```

   **Reset password**

   ```html
   <p>Use this link to reset your PERSONALGYMTRACK password.</p>
   {{ if eq .RedirectTo "personalgymtrack://auth/confirm" }}
   <p><a href="{{ .ConfirmationURL }}">Reset in the app on this device</a></p>
   {{ end }}
   <p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=recovery">Reset in your browser</a></p>
   ```

   The app link uses the PKCE verifier stored on the requesting device. Both links consume the same recovery request. Enable password-changed and MFA-enrolled/unenrolled notifications under the same template settings. [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates)

## Turnstile and rate limits

1. In Cloudflare **Turnstile**, create a **Managed** widget and allow the canonical web hostname. Use a separate widget for staging. Set the widget’s public site key as `PGT_TURNSTILE_SITE_KEY` on the web deployment.
2. In Supabase **Authentication → Attack Protection**, enable CAPTCHA, select **Cloudflare Turnstile**, and paste the private widget key. Supabase verifies each token on the Auth server. Expo loads the HTTPS challenge page from `EXPO_PUBLIC_PGT_URL` and forwards the token to the same Supabase project configured in `EXPO_PUBLIC_SUPABASE_URL`. The native app needs a development or release build with the bundled WebView and the `personalgymtrack` scheme. [Supabase CAPTCHA](https://supabase.com/docs/guides/auth/auth-captcha) · [Cloudflare mobile integration](https://developers.cloudflare.com/turnstile/get-started/mobile-implementation/)
3. In Supabase **Authentication → Rate Limits**, start with 30 signup/recovery/resend requests per 5 minutes per IP, 150 token requests per 5 minutes per IP, 30 verification requests per 5 minutes per IP, a 60-second email cooldown per address, and 30 emails per hour per project using custom SMTP. Supabase enforces its fixed MFA challenge and verification limit of 15 attempts per minute per IP. Check the units shown by the dashboard before entering values. Tune project-wide email capacity to your provider quota and expected beta traffic. [Supabase Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits)
4. The web server adds per-minute budgets of 15 sign-ins and 5 requests each for registration, recovery, and resend per trusted client IP, and 10 TOTP verifications per account. Set the existing server-only `SUPABASE_SERVER_SECRET` for these checks. Vercel supplies its platform-owned IP header. For self-hosting, set `PGT_TRUSTED_AUTH_IP_HEADER` to a header the reverse proxy overwrites with a single IP and block direct traffic to the origin. Supabase's own limits still govern native and direct Auth requests.

## Registration modes

| App environment | Supabase configuration | Provisioning |
| --- | --- | --- |
| `PGT_REGISTRATION_MODE=disabled` | **Allow new users to sign up** off | Stop provisioning and issuing administrator invites. Existing users can sign in. |
| `PGT_REGISTRATION_MODE=invite` (default) | **Allow new users to sign up** off | An administrator sends invitations from **Authentication → Users → Add user → Send invitation**. |
| `PGT_REGISTRATION_MODE=public` | **Allow new users to sign up** on | Open only after confirming required email verification, CAPTCHA, SMTP, and rate limits in the isolated project. |

The Supabase signup toggle controls requests sent straight to `/auth/v1/signup`. The app setting controls the hosted registration entry points, including Expo discovery. When closing registration, disable Supabase signup first. Rotate or expire outstanding invites as needed when stopping all provisioning. The legacy `PGT_PUBLIC_REGISTRATION=true` is read only when the new mode is unset. The public form requires a Turnstile site key in either case. App signup, resend and recovery use the same feedback for existing and unknown addresses. The hosted raw Auth API controls its own response payloads. Compare responses for synthetic existing and unknown addresses in staging, including response shape and rate limits, before approving public access.

## TOTP and recovery

In **Authentication → Multi-Factor**, enable enrollment and verification for Authenticator App (TOTP). Disable factor types that the deployment does not support. Keep password/email changes protected by Supabase AAL2 for enrolled accounts. Users without TOTP are guided through enrollment when they first sign in. Existing records stay attached to the same user ID. The workspace API, direct Data API and workspace RPCs require confirmed email, a verified TOTP factor and AAL2.

Ask users to store their authenticator setup key securely or add a separate backup authenticator while signed in. A password reset still requires a TOTP code once enrolled. If all factors and backups are lost, handle recovery manually with independent identity verification. Verify the account and ownership against trusted records, record the support decision, revoke existing sessions, and only then reset factors through authorized Supabase administration. Never remove a factor solely on the strength of an email request. [Supabase MFA](https://supabase.com/docs/guides/auth/auth-mfa)

## Unverified account cleanup

Run from the Supabase SQL Editor as the database operator. The function defaults to dry-run, supports 1–500 candidates per batch, and refuses ages under 24 hours. Pick an age comfortably longer than email link validity.

```sql
select private.cleanup_unverified_accounts(interval '7 days', 100, true);
```

Review the returned count. After validating with synthetic examples and taking a backup, run the same call with the third argument set to `false`. Delivery does not install a schedule. The cleanup skips confirmed addresses, invitations, previously signed-in accounts, recently reissued links and accounts with application records referencing the user. Review any newly added non-FK storage, third-party tables, or external data stores before scheduling it. Account self-deletion is user-initiated, owner-scoped, and requires a fresh authenticator verification.

## Isolated release validation

Exercise this matrix against the isolated Auth project and mail sender, then repeat the handheld checks on Android and iOS development builds. Record results without logging email tokens, setup keys, or session credentials.

- Create an account, try a duplicate signup, resend, and recover a nonexistent address. The visible responses must not reveal whether the address belongs to an account. Confirm that unverified accounts cannot read or write preferences, workouts, nutrition, Coach, or integrations.
- Submit signup, login and recovery directly to Supabase with missing, invalid and replayed CAPTCHA tokens. Repeated resend/signup and MFA challenge requests must hit the provider limits. Cloudflare test widgets and keys are for isolated projects only.
- Confirm a new address, retry the confirmation after consumption, and test an expired link. Enroll a TOTP factor, try an incorrect code, restart setup, then verify and open the workspace.
- Sign in as an existing verified user with synthetic records and no TOTP. Confirm access is blocked until enrollment and the original data is visible afterwards. Repeat with two users and verify cross-account isolation. Test native bearer tokens at AAL1 and AAL2.
- Reset a password with an enrolled factor using the web link and the native PKCE link. Check that the older password fails, the factor is retained, and other sessions must sign in again. Test a saved or backup authenticator on a second device.
- Save a nickname, change Coach consent, set a goal and log a meal without enabling an integration. Exercise sign-out and delete a dedicated synthetic account. Verify that its records are removed and that a different synthetic account is unaffected.
