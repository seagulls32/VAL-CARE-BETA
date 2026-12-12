# Val Care Beta — development checklist

Baseline: PR #1, commit `3b0e4f46873d6779efe8b8ab91896bd21a518232`. GitHub Actions run 48530634088 reported success. No live deployment authorized.

- [x] Review existing PR and proposed Firebase rules, build and preview workflow.
- [x] Confirm GitHub read/write access.
- [x] Confirm existing CI run succeeded.
- [ ] Expand browser coverage: family read-only, suspended account, owner legacy logbook and MAR, cross-device sync, mobile/tablet.
- [ ] Verify suspension and role changes clear visible records, including offline and reconnect scenarios.
- [ ] Review owner UID against actual Firebase owner privately; do not commit personal records or credentials.
- [ ] Resolve account provisioning partial failures; assess trusted administrator-only provisioning and public sign-up restrictions.
- [ ] Define correction/void conflict policy and test concurrent revisions.
- [ ] Review deployed Firestore rules against proposed rules; verify beta backend contains fictional records only.
- [ ] Verify beta preview environment, workload identity federation, least-privilege service account and authorized sign-in domain.
- [ ] Run isolated Hosting preview and verify fictional record persistence; Hosting preview alone does not isolate the database.
- [ ] Establish automatic tested beta deployment with appropriate environment gates and rollback.
- [ ] Review public repository for sensitive data before real use.
- [ ] Obtain explicit approval before merging to production or publishing live Hosting or database rules.

Preserve existing design and functionality. All tests must use fictional records. Do not treat emulator success as proof of deployed security.

## Inactivity and regression testing
- [x] Add client inactivity logout (10 minutes privileged roles; 15 minutes other roles; one-minute warning).
- [x] Verify same-account role downgrade and suspension in emulator rules tests (run 48537620397).
- [x] Verify carer browser inactivity warning, extension and logout (run 48823185081).
- [ ] Test reload, background tab, privileged-role timeout and sign-out failure; assess server-side session enforcement.

## Manual Beta 0.6A baseline — 11 December 2026
User-reported fictional pilot tests on Chrome (administrator) and Samsung Internet (carer), same phone: sign-in, two-way live shared record sync, persistence after sign-out/sign-in, correction history and reconnect recovery passed. Screenshot confirms original 150 ml and corrected 200 ml with reason and timestamps. Inactivity logout not demonstrated. Offline shared forms disappeared for both roles; administrator retained legacy navigation and contradictory connected status. No offline write attempted. Cross-device testing remains outstanding.
- [ ] Make offline status consistent and verify legacy administrator write protection.
- [ ] Display readable author names without weakening audit identity; rename Immutable history to Audit history.
- [x] Verify Google Cloud workload identity authentication (run 48677776613, rerun successful); hosting deployment and live rules remain unverified.

## Beta 0.7 regression — run 48823185081
Five automated tests passed, zero failures; cloud authentication passed; preview skipped. Browser test explicitly exercised offline warning, inert shared and legacy panels, reconnect, saved fictional record, warning, extension and automatic carer logout. Administrator-specific browser timeout, reload, backend outage while network remains online, cross-device testing and secure provisioning remain outstanding. No live deployment.

## Beta 0.8 functional priorities
- [ ] Map sharedCare actor, kind and createdAt into consolidated audit view alongside legacy audit; test date, user and action filters individually and combined.
- [ ] Display readable author names while retaining immutable actor IDs.
- [ ] Distinct orange 0.8 home-screen icon and version label.
- [ ] Regression tests before preview update.
User confirmed fictional-only shared backend and successful 0.7 preview opening, automatic logout, persistence and bidirectional sync with 0.6A. Keep 0.6A unchanged; security review required before real data.


## Beta 0.8 acceptance — 11 December 2026
User confirmed readable names, hydration 825 → 1025 → 975 → 825 ml, care count 4 → 5 → 5 → 4, live cross-account updates and audit filters/history. Fictional data only. Existing automated suite and preview deployment passed.

## Beta 0.9
Active account count from server, excluding suspended and invalid-role profiles, including protected owner once. Outstanding: role permission regression including displayNames, care screen consistency, MAR permissions and shared design, backup/recovery, final orange icon. No production deployment or real care data until security and functional signoff.

## Backup and recovery acceptance requirements

- Use managed Firestore backups under the project owner's control, subject to billing and regional availability. Do not expose database export controls to care accounts.
- Include all Firestore collections, including shared care, MAR schedules, outcomes, corrections, display names and legacy records. Firebase Authentication accounts and Hosting releases require separate recovery arrangements.
- Proposed retention: daily backups for 14 days, subject to owner approval and cost review.
- Restore to a separate database or isolated test project, never overwrite the live database during a drill.
- Verify record counts, document identifiers, timestamps, original outcomes and correction history, and reapply and test access rules before permitting access.
- Record backup success, restore date, recovery duration and any missing records. Do not declare recovery tested until an actual fictional-data restore succeeds.
- Additional role security test submission remains blocked; independent verification remains a release gate.

### Approved alternative backup destination
Owner approved existing personal Google Drive storage (200 GB plan) as preferred destination. This supersedes the proposed managed backup destination, pending technical and privacy review. Use a dedicated private folder, daily encrypted snapshots and 14-day retention. A trusted scheduled service must perform exports and uploads independently of browser sessions. Use narrowly scoped authorization, separate recovery keys, verified upload before pruning, and failure notification. Never put credentials, keys or care data in the public repository or workflow logs. Test with fictional data and isolated restoration before enabling real records. Google Drive storage capacity is confirmed; service authorization, execution costs and recovery remain unverified.

## Beta 0.9 non-medication release review — 12 December 2026
Baseline: workflow 64 (48952944204), successful, commit 0a75726d2d76746de93284e93e5983d68af4270a. Workflow 63 had 34 passes and one restoration fixture failure; the fixture was corrected in workflow 64.

- [x] Four-role browser access regression (workflow 61).
- [x] Database-level role downgrade and suspension regression.
- [x] Encrypted fictional backup disk round trip, wrong-key and corruption rejection (workflow 62).
- [x] Isolated fictional shared-care sample restoration, timestamp comparison and Family read-only regression (workflow 64).
- [ ] Complete database restoration, authentication recovery and backup coverage verification. The sample test is not a complete restore utility.
- [ ] Scheduled encrypted Google Drive upload, retention, authorization and failure notification.
- [ ] Secure account provisioning and partial-failure recovery.
- [ ] Cross-device, offline role revocation, administrator timeout and concurrent correction policy verification.
- [ ] Verify deployed rules, preview authentication and backend isolation before release.
- [ ] Medication safety and compatibility verification remain separate unresolved release gates.

Decision: development-only baseline; no merge, live deployment, real care data or clinical use authorized. Previous manual acceptance results remain historical evidence, not fresh verification of this commit.

## Beta 0.10 release readiness review — 12 December 2026
Verified cumulative emulator workflow 79 (48959164823), commit 3b39b798759bf7bc62229775e5b5bd463bc3fb67. Workflow 76 isolated a privileged timeout test failure; installing the simulated clock before application startup resolved it.

- [x] Registration failure messages and fictional incomplete/duplicate registration tests.
- [x] Bidirectional independent phone/tablet browser sessions, offline reconnect and suspended account access removal after reconnect.
- [x] Administrator and Care Manager inactivity warning, extension and logout in simulated browser time.
- [x] Concurrent shared-care corrections preserve original and both revisions; multiple revision warning and Family read-only audit display.
- [ ] Formal conflict resolution: multiple revisions are flagged, latest revision still drives displayed values and totals.
- [ ] Physical device acceptance, reload/background timeout, sign-out failure and server-side session enforcement.
- [ ] Trusted account provisioning and recovery of partially created accounts.
- [ ] Complete backup coverage, isolated full restoration, authentication recovery and scheduled encrypted Drive uploads.
- [ ] Medication safety, compatibility and browser acceptance; prior blocked submissions remain unresolved.
- [ ] Verify deployed rules, preview authentication, backend isolation and release/rollback procedure.
- [ ] Explicit approval before any merge or deployment.

Status: development candidate only. No real care records or clinical use. Automated emulator success does not establish production readiness.

## Session security review — workflows 82 and 83
- [x] Privileged session deadline preserved on reload (workflow 82, run 48960386740).
- [x] Privileged background resume expiry with simulated wall time and lifecycle event (workflow 83, run 48961227394).
- [ ] Physical device background acceptance and failed sign-out regression.
- [ ] Server-side session enforcement: current Firestore rules check identity, role and active membership but not inactivity. Browser locking alone is insufficient. Design trusted session issuance, renewal and revocation with server time; cover owner and every protected collection, concurrent devices, expiry, offline reconnect and role changes. Test expired-session reads and writes directly against emulator rules before release. Do not introduce a client-writable expiry as a security boundary.
- [ ] Failed sign-out test submission blocked; retain as release gate pending isolated unit testing.
No production merge or deployment authorized.
