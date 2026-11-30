# Email vendor, wired but not chosen

Issue #171 asked for a vendor to be picked. The answer is that picking stops being a code decision: both vendors now exist behind the interface the feature already had, and the choice is `EMAIL_PROVIDER`.

## Specs

**S1.** A deployed environment sends through `EMAIL_PROVIDER`: `resend` over HTTPS with `EMAIL_RESEND_API_KEY`, or `cloudflare` through the Worker's `SEND_EMAIL` binding. Development and test keep the file-writing sender even when a vendor is configured, because a local run must never post a live token.

**S2.** An incoherent configuration is refused when the configuration resolves, naming the offending value and what is missing — a vendor without its credential is a deployment error, not a silent `undefined`.

**S3.** With no vendor named, a deployed environment keeps exactly today's behaviour: no sender, one boot warning that carries no token, and `RESET_PASSWORD_DISABLED` on the reset endpoint.

**S4.** A vendor that fails — network, 5xx, a rejecting binding — never fails the sign-up or the reset request that scheduled the message. The failure is reported in the log without the link, because the link is a live single-use credential.

**S5.** `emailAndPassword.requireEmailVerification` stays off. `S23` of the feature document made turning it on a separate change; a sender being deliverable is what makes that change possible, not part of delivering it.

## Tasks

- [x] **T1** — Both adapters, the factory matrix, the fail-closed configuration and the two pins (`S1`–`S4`). `S1`,`S2`,`S3`,`S4`.
- [x] **T2** — Record the follow-up the sender enables and leave the verification flag alone (`S5`). `S5`.

## Log

**L1** (the user, verbatim): `podemos hacer 7 y 8?` — where 7 was issue #171.

**L2** (why both). The earlier deferral was about a choice that had no cheap answer: the two vendors differ in what they require of a deployment (a domain on Cloudflare's DNS and Workers Paid for arbitrary recipients, versus a verified domain on any DNS). Implementing both turns that into configuration, so the choice can be made by whoever operates it, later, without a code change.

**L3** (evidence). RED before implementation: `6 fail / 2 errors` (both adapter modules absent, the configuration refusals not thrown). GREEN: the adapter/factory suite 8, `config.test.ts` 33, `email-flows.test.ts` 9 — 50 pass, 179 expects — with the pre-existing sender/factory/auth suites unchanged at 70. Two pins carry the rules that must not move: a deployment with a rejecting binding answers **200** to both sign-up and reset while the failure is logged without a `token=`, and a deployment with no vendor still returns `undefined` plus exactly one warning.

**L4** (the residual). `wrangler.jsonc` documents the `SEND_EMAIL` binding **commented out**, because declaring it unconditionally would change what every deployment requires and a Cloudflare Email Service binding needs a domain onboarded to Cloudflare. Uncommenting it is the deployment step, not part of this change.

- **Completion & Delivery**: both tasks done, in one commit on `feat/user-authentication`. `make check-types`/`check-lint`/`check-format` green, `make check-tests` 1455 pass / 0 fail (shared 111, api 262, mobile 1082). Issue #171 is closed by this change, with the choice of vendor now a deployment setting rather than a pending decision.

**L5** (the two review findings that were defects, not notes.)

**A configured vendor could keep the development sender address.** `EMAIL_FROM` defaults to `no-reply@myself.local`, so a deployment that named a vendor and forgot the address booted "fine" and had every message rejected by the provider for a domain it never verified — the silent misconfiguration the vendor refusals exist to prevent, one field over. The refusal lives in configuration resolution now, fires only on the placeholder itself (a deployment may pick any other address) and names both values: `Missing required configuration: EMAIL_FROM. EMAIL_PROVIDER="resend" is configured, but the sender address is still the development placeholder "no-reply@myself.local", which no vendor accepts …`. Credential refusals still resolve first, so a vendor without its key reports the key.

**The outbound send had no bound.** The Resend adapter called `fetch` with no signal on the `waitUntil` path, so a vendor that black-holes the connection held the invocation and delayed the only operator-visible failure line. `RESEND_SEND_TIMEOUT_MS` (10 s, far above Resend's normal answer) is applied through an `AbortController`, the timer is cleared in `finally`, and the abandonment reads `Resend did not answer within <n> ms and the request was aborted. Nothing was delivered.` — no link, and the rule that a failing send never fails the request still holds.

Three findings were recorded rather than fixed, and they stay open: the response body of a rejected send is discarded (good for not echoing a token, bad for telling a 401 misconfiguration from a 422), neither adapter retries a transient 429/5xx, and the Cloudflare adapter has no bound because the binding offers no signal. None is a regression against a baseline that had no vendor at all.

**Evidence.** RED for both: the configuration resolved a placeholder sender without throwing, and the adapter exported no bound (`SyntaxError: Export named 'RESEND_SEND_TIMEOUT_MS' not found`). GREEN 45 pass / 0 fail across the two focused suites, with the abandonment proven by an injected transport that never settles against a 20 ms bound rather than a real clock wait. One pre-existing test built a deployed vendor configuration without an address and therefore hit the new refusal — corrected with a single field, and the correction is the proof that the refusal fires where it should.

Checks: `make check-types` 3/3; `make check-format` clean; `make check-tests` **1459 pass / 0 fail** (shared 111, api 266, mobile 1082).
