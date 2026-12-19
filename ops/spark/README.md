# Free-plan access rehearsal

Run `npm run rehearse:spark` with Chromium and the local Firebase emulators. All identities, grants and records are fictional. No credentials, server deployment, billing account, function or schedule are needed. The page only runs on loopback. The rules pin the token audience to a demo project. Never deploy this rehearsal or the beta hosting folder.

The default rule generator requires a verified email and a Firebase TOTP claim. The rules test simulates those claims. The phone and tablet exercise explicitly selects password-only emulator mode. It does not prove MFA enrolment or real-device support. The test seeds separate administrator, care manager and carer profiles, each with a grant keyed by its account ID and bound to the matching role. All three share practice notes and are denied medication access. The manager can acknowledge and resolve flagged handovers. The carer can read the follow-up but cannot acknowledge on behalf of a supervisor. The notes-only rehearsal omits the team editor and rota. The carer cannot change administrator notes or close a different account’s sessions. No client can add users, change roles, replace that grant or access the legacy logbook.

Firestore checks the original login time against server time on each protected request. Access expires after ten minutes even with continued activity. Signing out online advances a cutoff for all devices using the same account. A fresh login must be later than that cutoff. Mobile background suspension can delay visual updates. Offline lock clears the local view but cannot confirm remote logout. Revoking access does not erase information already viewed. This design does not provide per-device revocation. A captured valid token could remain usable during the access window. Test actual device locking, loss of connectivity and recovery independently before any rollout.

The loopback /setup route checks a fictional login with the Auth emulator and rejects an unverified address. The enrolment dialog tests use simulated Firebase responses for approval, failure, cancellation, existing factors and expiry. No production authenticator has been enrolled by these tests. Do not share setup keys or screenshots of the enrolment screen.

## Remaining decisions

Use the read-only Cloud Shell readiness check to establish current billing and authentication settings. Unknown results need investigation. The check does not change project configuration or establish eligibility for a free upgrade. Do not enable billing, SMS, paid services or new providers. Verify that the project can support authenticator apps without billing before proposing changes. Complete verified email, secure enrolment and recovery, cost and quota review, device testing and the other checks in RELEASE-V24.md. Keep the live rules and holding page closed. The Spark quota can interrupt access, so retain independent care and medication records.

## Carer approval rehearsal

Each carer needs a separate account and a private authenticator. Confirm the carer's identity, authority, scope and end date independently. Keep the account without a grant during setup. Check recovery arrangements and a fresh sign-in before approval. Never collect passwords, setup keys or codes.

The strict emulator grant also matches the verified email and Firebase second_factor_identifier from the sign-in token. The identifier names an enrolled factor, not a physical device. Confirm the claim on a real sign-in before considering rollout. A replacement factor or changed address needs review. Suspend the profile immediately on loss or departure, since a previously issued token can retain old claims. Revoke sessions and require a fresh login after recovery. No automatic shift expiry is implemented.

## Remote family log rehearsal

The carer can share a note at entry time. The checkbox starts clear. Both approved Family accounts see the latest shared version by UK care date, with no separate family post. A blank day means no shared entries are visible. It cannot establish that care took place. There are no push alerts.

Family access applies to the whole marked document and its revisions, including original text, author identifiers and correction reasons, even if the screen displays only the latest version. Sharing cannot be reversed by editing or voiding. Confirm consent and the agreed scope before any rollout. Separate family accounts have no access to unmarked care notes, supervisor follow-up documents or medication records. Browser tests use fictional accounts and password-only emulators. No live accounts or grants are created.
