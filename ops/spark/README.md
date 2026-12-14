# Free-plan access rehearsal

Run `npm run rehearse:spark` with Chromium and the local Firebase emulators. All identities, grants and records are fictional. No credentials, server deployment, billing account, function or schedule are needed. The page only runs on loopback. The rules pin the token audience to a demo project. Never deploy this rehearsal or the beta hosting folder.

The default rule generator requires a verified email and a Firebase TOTP claim. The rules test simulates those claims. The phone and tablet exercise explicitly selects password-only emulator mode. It does not prove MFA enrolment or real-device support. A privileged process seeds a single account grant and active administrator profile. No client can add users, change roles, replace that grant or access the legacy logbook.

Firestore checks the original login time against server time on each protected request. Access expires after ten minutes even with continued activity. Signing out online advances a shared cutoff for all devices. A fresh login must be later than that cutoff. Mobile background suspension can delay visual updates. Offline lock clears the local view but cannot confirm remote logout. Revoking access does not erase information already viewed. This design does not provide per-device revocation. A captured valid token could remain usable during the access window. Test actual device locking, loss of connectivity and recovery independently before any rollout.

## Remaining decisions

Use the read-only Cloud Shell readiness check to establish current billing and authentication settings. Unknown results need investigation. The check does not change project configuration or establish eligibility for a free upgrade. Do not enable billing, SMS, paid services or new providers. Verify that the project can support authenticator apps without billing before proposing changes. Complete verified email, secure enrolment and recovery, cost and quota review, device testing and the other checks in RELEASE-V24.md. Keep the live rules and holding page closed. The Spark quota can interrupt access, so retain independent care and medication records.
