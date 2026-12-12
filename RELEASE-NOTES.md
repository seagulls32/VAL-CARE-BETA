# Beta 0.10 — development candidate

12 December 2026. Fictional data only. Not approved for actual care.

## Verified baseline
- Workflow 64: successful emulator suite, including isolated sample care record restoration.
- Four-role browser regression and database role revocation tests.
- Encrypted backup disk recovery and corruption rejection.
- Earlier manual acceptance of shared care sync, hydration totals and audit filters.

## Release gates
- Complete backup coverage and database/authentication recovery; scheduled encrypted Google Drive backups remain unverified.
- Secure account provisioning, offline role revocation, cross-device tests, privileged timeout and correction conflict policy.
- Outstanding medication safety, compatibility and browser verification.
- Deployed rules, backend isolation and preview authentication verification.

## Release procedure
Run the full emulator suite on this candidate. Review outstanding gates in DEVELOPMENT.md. Do not merge or deploy without explicit approval. Keep the previous verified commit 0a75726d2d76746de93284e93e5983d68af4270a as a development reference, not a verified production rollback. No production deployment or clinical use authorized.

## Updated verification — workflow 79
Successful cumulative emulator suite at 3b39b798759bf7bc62229775e5b5bd463bc3fb67: registration failure scenarios, duplicate prevention, independent browser synchronization, reconnect and suspension, privileged inactivity, concurrent shared-care revisions and family audit display. Remaining gates are listed in the latest DEVELOPMENT.md review. No deployment authorized.
