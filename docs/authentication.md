# Authentication deployment

Use an isolated Supabase project and synthetic mailboxes for validation. Keep signup disabled in production while applying the migration and validating existing-account enrollment. Take a backup before the rollout. Apply all repository migrations, including `202611290001_auth_readiness.sql`, before deploying the matching web application and Expo build.

## Required migrations and environment

For a database already current with `main` through `202611280003`, the only new migration is **`202611290001_auth_readiness.sql`**. With Supabase CLI v3, use `supabase migration list --remote=STAGING_PROJECT_REF` and `supabase db push --remote=STAGING_PROJECT_REF --dry-run` to check the plan against the isolated project. Confirm the command?s target before any apply. A fresh database needs these files from `supabase/migrations/` in this order.

```text
202611250001_core.sql
202611250002_mfa.sql
202611250003_sync_lifecycle.sql
202611260001_nutrition.sql
202611270001_integration_credentials.sql
202611270002_coach.sql
202611270003_notifications.sql
202611280001_coach_chat.sql
202611280002_coach_evidence.sql
202611280003_hevy_workout_metadata.sql
202611290001_auth_readiness.sql
```

| Where | Variable | Requirement |
| --- | --- | --- |
| Web | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Required. Use the project that holds the existing users and records. |
| Web | `PGT_REGISTRATION_MODE` | Explicitly set `invite` for this rollout. Unset or invalid values resolve to `invite`. |
| Web | `PGT_TURNSTILE_SITE_KEY` | Required when CAPTCHA is enabled in Supabase. Use the public key from the same widget. |
| Web server only | `SUPABASE_SERVER_SECRET` | Required for the additional web request budgets and for existing encrypted integrations and Coach. Retain the existing server secret configuration. |
| Web server only | `INTEGRATION_KEYS`, `INTEGRATION_ACTIVE_KEY` | Required to keep existing encrypted credentials readable. Preserve every key version referenced by existing envelopes. |
| Self-hosted web, if using app IP budgets | `PGT_TRUSTED_AUTH_IP_HEADER` | Set to a single-IP header overwritten by the trusted proxy. Vercel uses its platform-owned header automatically. |
| Expo build | `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `EXPO_PUBLIC_PGT_URL` | Required. Use the same Supabase project as web and the canonical HTTPS web origin. |

Keep existing optional provider settings that are in use. These include `OPENROUTER_INSTANCE_KEY` for instance-funded Coach and `HEVY_API_KEY` with `HEVY_OWNER_ID` for a legacy Hevy connection. SMTP credentials and the Turnstile **private** key are Supabase Dashboard settings. Keep both out of app and Expo environment files.

## Email and account settings

0. In Supabase **Authentication ? Sign In / Providers**, turn **Allow new users to sign up** off before the rollout. Confirm that the app reports `registration: false` at `GET /api/auth/config` and that direct signup is rejected for both a synthetic existing address and a fresh address in staging. Use a fresh valid challenge for each request when CAPTCHA is enabled.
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
| `PGT_REGISTRATION_MODE=disabled` | **Allow new users to sign up** off | Stop provisioning and issuing administrator invites. The app closes invitation acceptance. Existing users can sign in. |
| `PGT_REGISTRATION_MODE=invite` (default) | **Allow new users to sign up** off | An administrator sends invitations from **Authentication → Users → Add user → Send invitation**. |
| `PGT_REGISTRATION_MODE=public` | **Allow new users to sign up** on, in local Auth only | The app requires a loopback Auth URL, `PGT_LOCAL_AUTH_SIGNUP=1`, and a Turnstile site key. Hosted Auth resolves this mode to disabled. |

The Supabase signup toggle controls requests sent straight to `/auth/v1/signup`. The app setting controls the hosted registration entry points, including Expo discovery. When closing registration, disable Supabase signup first. Rotate or expire outstanding invites as needed when stopping all provisioning. Remove the retired `PGT_PUBLIC_REGISTRATION` flag from deployment configuration. Only `PGT_REGISTRATION_MODE=public` can enable the app flow, and it also requires a Turnstile site key. App signup, resend and recovery use the same feedback for existing and unknown addresses.

### Candidate architecture for public registration

Keep hosted Auth signup off and validate an email-first registration service against an isolated project. Web and Expo would submit to the same server endpoint. The service would validate Turnstile server-side and reserve durable IP and address budgets before accepting the request. Return the same acknowledgement for every eligible request and process email delivery asynchronously so duplicate accounts, delivery latency and provider errors cannot be distinguished in the immediate response.

Use the supported server-only Auth Admin invitation API to issue the enrollment link and retain the existing invite acceptance and AAL2 requirements. Collect the new password after the user demonstrates control of their inbox. Handle existing and pending users without changing their password, factors, or user ID. Validate duplicate and retry behavior against the exact hosted Auth version, and provision a transactional mail sender with verified DNS before opening the service. [Supabase administrator invitations](https://supabase.com/docs/guides/auth/users) · [Cloudflare server-side token validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)

Before rollout, verify that hosted direct signup stays closed and that the remaining public Auth endpoints, registration service responses, timing, resend behavior and rate limits do not expose account existence. This candidate requires design and validation work before enabling public signup.

### Local registration with Mailpit

1. With Docker and the Supabase CLI installed, run `supabase init` from the repository root for a fresh local configuration. Use a local-only project ID. Keep the repository migrations in place. In `[auth]`, set `site_url = "http://127.0.0.1:3000"`, `minimum_password_length = 12`, `enable_anonymous_sign_ins = false`, and `enable_signup = true`. In `[auth.email]`, set `enable_signup = true` and `enable_confirmations = true`. Under `[auth.mfa.totp]` set `enroll_enabled = true` and `verify_enabled = true`.
2. Save the three HTML bodies above locally and point `[auth.email.template.confirmation]`, `[auth.email.template.invite]`, and `[auth.email.template.recovery]` at those files with `content_path`. Enable the CLI's local SMTP catcher (Mailpit). In `[auth.captcha]`, set `enabled = true`, `provider = "turnstile"`, and `secret = "1x0000000000000000000000000000000AA"` using Cloudflare’s isolated test pair. Keep the local Auth rate limits enabled. [Supabase CLI configuration](https://supabase.com/docs/guides/local-development/cli/config) · [Local email templates](https://supabase.com/docs/guides/local-development/customizing-email-templates) · [Turnstile test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/)
3. Run `supabase start`. In a local app environment file use the API URL at `http://127.0.0.1:54321` and the publishable key and server secret from the local CLI. Set `PGT_REGISTRATION_MODE=public`, `PGT_LOCAL_AUTH_SIGNUP=1`, and `PGT_TURNSTILE_SITE_KEY=1x00000000000000000000AA`. Run `npm run dev -- --hostname 127.0.0.1` and use the configured site URL. The local stack captures email without external SMTP or a domain. [Supabase local Auth testing](https://supabase.com/docs/guides/auth/testing-auth-flows)
4. Create a fresh synthetic account such as `athlete-1@example.invalid`. Check that sign-in is blocked before confirmation. Open the message in Mailpit at `http://127.0.0.1:54324`, follow the confirmation link, and enroll a TOTP factor using a test authenticator. Verify that the dashboard opens and that a later sign-in requires a code. Retry the consumed link and use a short local email OTP lifetime to check expiry.
5. For invite-only, turn off Auth signup, remove the local signup opt-in, set the app mode to `invite`, and restart the stack and app. Send an admin invite from local Studio or the local Auth Admin client to a second synthetic address. Use Mailpit to open the link, set a password and enroll TOTP. In Expo development builds, use the same local stack and the emulator’s host alias where necessary. Open invite or confirmation email on the web, then sign into Expo with the same account and challenge its enrolled factor.

For a browser regression run without Docker, run `npm run build` then `npm run test:e2e:private -- auth-signup.spec.ts`. Repeat with `PGT_AUTH_PUBLIC_E2E=1` for public mode or `PGT_AUTH_DISABLED_E2E=1` for disabled mode. These tests use a synthetic provider and email tokens, while the Mailpit walkthrough exercises Supabase Auth and actual message delivery.

The CI **authentication-screenshots** artifact contains synthetic captures at 1440×960 and 390×844. The private workspace lifecycle spec captures email confirmation, authenticator setup and challenge, password recovery and onboarding in addition to the sign-in and registration captures. Expo bundle checks verify the native builds. Use a device or simulator and the isolated Auth project to verify the native screens, deep links and real email delivery.

**Public beta hold.** Supabase's hosted signup API can return an empty identities array for an obfuscated duplicate account and a populated array for a new account. Email confirmation and Turnstile reduce exposure and abuse. They leave this response distinction in place. The Before User Created hook can reject new accounts based on policy and has no documented response-rewriting capability. The Send Email hook controls delivery. The supported mitigation for this release is to keep hosted signup off and use server-side administrator invitations. Leave both app and Supabase public registration closed until a supported path passes the direct-endpoint test with synthetic accounts. [Supabase signup response documentation](https://supabase.com/docs/reference/csharp/v1/auth-signup) ? [Before User Created hook](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook) ? [Administrator invitations](https://supabase.com/docs/guides/auth/users)

## TOTP and recovery

1. In **Authentication ? Multi-Factor**, enable enrollment **and** verification for Authenticator App (TOTP). Keep password and email changes protected by AAL2 for enrolled users. Disable unsupported factor types and confirm the project's verified-factor limit allows a backup factor.
2. Before rollout, identify existing users with unconfirmed email or a verified factor type other than TOTP using the Auth administration interface. Resolve those cases individually. For an existing unconfirmed email, have the user complete email verification for the same account. If normal resend is unavailable, verify mailbox control through an approved out-of-band challenge and independently verify account ownership. Then the operator can explicitly confirm that one address using `auth.admin.updateUserById(userId, { email_confirm: true })`. Avoid bulk confirmations or replacement accounts. Resolve verified non-TOTP factors with the account holder before disabling those factor types. When the current app cannot challenge the old factor, use the verified, owner-scoped admin recovery procedure below, then enroll TOTP on the same account.
3. In staging, sign in as a verified legacy account with no factor. The same user ID should reach authenticator setup. Abandon one setup attempt, start it again, enter a wrong code, then complete with a fresh code. Confirm the workspace, workouts, nutrition, existing integrations and Coach history are available only after AAL2. Sign out and repeat sign-in with the new factor. Repeat from an Expo development build. [Supabase MFA](https://supabase.com/docs/guides/auth/auth-mfa) ? [Update an existing user](https://supabase.com/docs/reference/javascript/auth-admin-updateuserbyid)

### Recover an existing account

1. If the user still has a saved setup key or backup TOTP factor, have them restore the key in their authenticator or select the backup at sign-in. If they forgot the password, issue a normal reset to their existing address. An enrolled user needs a current authenticator code to complete that reset.
2. If all factors are lost, independently verify ownership using trusted records and record the support decision. An inbox request by itself is insufficient. Identify the existing Auth UUID and use a server-only Supabase administrator client to run `auth.admin.mfa.listFactors({userId})`. Confirm the target user and factor IDs before removal.
3. Remove only the verified factors that the user lost using `auth.admin.mfa.deleteFactor({userId, id})`. Supabase revokes active sessions when a verified factor is removed. Existing access JWTs can remain valid until expiration. If compromise is suspected, contain access and allow the configured JWT lifetime to elapse before restoring access. Keep the original Auth UUID, verify control of the email, and have the user sign in and enroll or use their remaining factor to add a replacement. Check the original data after AAL2 and record the result. [List factors](https://supabase.com/docs/reference/javascript/auth-admin-listfactors) ? [Delete a factor](https://supabase.com/docs/reference/javascript/auth-admin-deletefactor) ? [Supabase session lifetime](https://supabase.com/docs/guides/auth/sessions)

## Rollback

1. Disable **Allow new users to sign up** in Supabase, set `PGT_REGISTRATION_MODE=invite`, and pause any separately configured cleanup jobs. Capture the currently deployed commit, migration history, Supabase Auth settings and backup references. Keep the database and integration keyring intact.
2. Fix configuration in place when possible, especially if either TOTP toggle, SMTP, or the Turnstile keys are mismatched. For an application regression, redeploy the previous known-good web/API release and its corresponding email templates and Expo distribution. If the previous client lacks CAPTCHA support, use maintenance mode while restoring the matching app and Auth settings. Keep signup closed throughout.
3. Leave the additive schema and existing factors in place. The strict RLS predicate still requires MFA even on the older client. If that prevents urgent access for verified legacy accounts, test an emergency forward migration on a copy first. The following temporary relaxation restores AAL1 access only to email-confirmed accounts with no verified TOTP. It applies to the Data API as well as the web app. Use it only with the previous compatible application release, explicit security approval and a time-limited rollback window.

   ```sql
   create or replace function private.training_aal_allowed() returns boolean
   language sql stable security definer set search_path = '' as $$
     select exists (
       select 1 from auth.users where id = auth.uid() and email_confirmed_at is not null
     ) and (
       coalesce(auth.jwt()->>'aal' = 'aal2', false)
       or not exists (
         select 1 from auth.mfa_factors
         where user_id = auth.uid() and status = 'verified' and factor_type = 'totp'
       )
     );
   $$;
   ```

4. Verify synthetic existing users, MFA challenges, data isolation and closed signup. To end the rollback, apply the original strict `create or replace function private.training_aal_allowed()` statement from `202611290001_auth_readiness.sql` in a new forward migration. Keep database migration history intact. A database restore is reserved for data loss, since restoring an older snapshot can discard newer activity.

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
