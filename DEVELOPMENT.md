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

## Beta 0.10 integration after workflow 83

All new checks use fictional data. Formal correction conflict resolution stays parked.
No live configuration changes are part of these commits.

- Isolated lock-first logout tests cover synchronous failure, rejected promises, retry and overlapping attempts. Device background acceptance remains open.
- Chromium exercises a legacy MAR schedule without instructions alongside a new schedule with escaped instructions, a Carer refusal and Family history. Physical Samsung Internet, independent clinical review, prescription compatibility and real-device acceptance remain open.
- The default build and default rules retain the existing backend contract. The trusted variant must be enabled as a coordinated change. Never publish only one side.

### Trusted integration candidate

Use Node 24, npm ci and npm test. For isolated review, run
`node scripts/build.mjs --trusted` and `node server/rules.mjs > /tmp/val-care-candidate.rules`.
The build writes hosting files locally. A normal npm run build restores the default variant.
Mount the exported handler(auth, db) from server/handler.mjs at POST /api/care with
Firebase Admin Auth and Firestore for the same isolated project, HTTPS, a small JSON body limit,
rate limits and no body or authorization logging. Keep Admin credentials outside Hosting.
The emulator browser test starts its own local server and uses emulator tokens.

New sessions require a recent password login. The server binds a random session ID to a
custom token and uses Firestore transaction read time for 10 or 15 minute deadlines.
A check cannot extend the deadline. Each accepted activity renewal checks the role and
deadline. Revoke removes only that device's lease. If remote logout fails, the local lock
still applies and the remote lease may last until expiry. A client can simulate activity.
Review replay protection, maximum lifetime, read and write costs, server cleanup of
expired leases, offline reconnect and mid-session suspension before enabling this variant.

Owner provisioning binds a random request ID to a server-assigned UID and exact details.
Retry on the same browser with the same details after interruption. An existing email
under a different UID is never adopted. Reconcile missing request IDs privately against
provisionJobs, users, displayNames and Authentication. Do not restore sessions from backup.
Identity Platform public sign-up restrictions, real token signing, password email delivery,
service identity permissions and owner UID verification require isolated project access.
Browser-only registration in the default build remains a release blocker.

### Backup and drill operations

The version 2 snapshot includes 14 application collections and both nested medication
history paths beneath existing parents. It excludes authentication, Hosting, transient
sessions and provisioning jobs. Orphan histories and unknown collections need separate
inventory before claiming complete database coverage. The drill verifies typed fields
and IDs, including application timestamps. Firestore system create/update times are
archived but regenerated on restore. A failed drill may leave a partial target.

- Run scripts/daily.mjs only on a private trusted runner. See ops/backup.cron.example for the daily schedule, lock and mail alert. Supply BACKUP_PROJECT and read-only application default credentials, DRIVE_FOLDER for an unshared app-authorized folder, DRIVE_SECRET_FILE pointing to protected OAuth JSON with client_id, client_secret and refresh_token scoped to drive.file, and BACKUP_AGE_RECIPIENT containing one public age X25519 recipient. Keep private recovery material offline. Never put secrets or archives in this checkout.
- The job downloads and verifies encrypted bytes before trashing matching app snapshots older than 14 days. Drive trash has its own retention. Drive tests use simulated responses. The owner reported a successful manual AES file round trip, production OAuth refresh and folder check. The scheduled service and alert delivery remain unverified. Verify pricing, quota, retention and failure delivery privately before activation.
- For a fictional archive only, set FICTIONAL_ARCHIVE_FILE and RECOVERY_KEY_FILE outside the checkout. Use the age identity file for .age archives or the original raw 32-byte AES key for legacy snapshots. Start an empty emulator with `npx --no-install firebase emulators:exec --project demo-val-restore --only firestore "node scripts/drill.mjs"`. The tool is restricted to loopback and demo-val-restore. Retain the count, duration, date and discrepancy report. Test access rules separately before permitting access.
- The automated drill uses one synthetic document per application path. A complete realistic export, Google Drive retrieval, Auth recovery, rule revalidation and Hosting rollback rehearsal remain release gates. Never restore over live records.

Before a future approved release, verify isolated project identity, rules, domain and
least privilege, preserve the previous Hosting version and matching rules, and run
fictional smoke checks. If checks fail, block access and revert the matched application
and service versions under separate approval. Do not roll back care records or weaken
session rules to restore access.

### Public-key recovery (development only)

The automated path now emits standard binary age archives. No private key is needed on
the runner. The OAuth token can still read or delete app files, and the job can see
plaintext while exporting. Restrict workflow changes and verify the intended recipient
independently. Encryption alone does not prove who created a file.

1. On a trusted recovery device, install age. For Termux use `pkg install age`.
   Outside any shared or synced directory, create a fresh identity once with
   `umask 077 && age-keygen -o "$HOME/val-care-age.key"`. This file is private.
   Keep a verified physical copy offline and keep the original AES key separately.
   A key on an internet-connected phone is not itself offline.
2. Export only the public recipient with `age-keygen -y "$HOME/val-care-age.key"`.
   The single line starting with `age1` is BACKUP_AGE_RECIPIENT. Never send the
   identity file or an AGE-SECRET-KEY line to GitHub. A protected environment variable
   can carry the public recipient. Revoke temporary setup tokens after use.
3. Before enabling any schedule, download a fictional .age fixture encrypted to this
   recipient. On the owner's device run `age -d -i "$HOME/val-care-age.key" fixture.age`
   only for a known non-sensitive sample. For a full fictional snapshot use the isolated
   drill above. Verify recovery with the independent copy before relying on the key.
4. Compare ciphertext after upload. This confirms transfer integrity only. Test private
   key recovery separately after key rotation and at regular intervals. Retention is
   scoped to the current recipient. Review older key sets and legacy .enc files manually.
   The original phone test was one fictional record, not a version 2 database snapshot.

No schedule or workflow changes are included. Before activation, update the published
backup information and privacy pages under separate approval. The draft pages here
describe the new key handling. Keep the authentication-only workflow on main inactive
for data access until an explicit decision to proceed.

## Whole-app readiness review — 12 December 2026

Use this list alongside the historical test notes above. Keep the clinical pilot fictional.

1. **Medication.** Check that the list, outcome and correction show the same amended dose and instructions. Exercise scheduled and as-required medicines on Samsung Internet and tablet, including previous blocked submissions, a delayed dose followed up by a manager, a stopped prescription, concurrent attempts and reconnect. Verify original and amended history separately. Confirm compatibility with the intended prescriptions and obtain independent clinical review before use.
2. **Daily care.** Repeat the accepted care count, fluid totals and audit filter scenarios across roles on the release candidate. Check midnight boundaries, offline warnings, correction and void history. Keep formal conflict policy parked pending an owner decision. Multiple revisions still affect displayed totals.
3. **Access.** Verify trusted account creation, interrupted registration recovery, public sign-up restrictions, owner identity, suspension, role changes and server-enforced session expiry across devices. Check background locking and sign-out failure on physical devices. Default browser registration and client timeouts remain insufficient.
4. **Recovery.** The owner confirmed phone decryption of the fixed 316-record sample. Separate local drills exercised emulator restoration and fictional care histories. Neither establishes complete production coverage. Inventory all collections and nested histories including missing parents, plan identity recovery, verify consistent reads on an isolated backend, test failure alerts, retention and recovery. Keep schedules off pending approval.
5. **Release.** Check phone and tablet layouts, accessibility, icon and version, privacy pages, public repository contents, actual backend isolation, deployed permissions and rollback. Record test evidence against the exact candidate. Obtain explicit approval before any production change.

## Browser rehearsal — shared care and medicines

Use fictional accounts and fictional prescriptions in an isolated environment. Record the browser, device, role, commit and result. The date on the daily overview controls the handover. “Review MAR for this date” opens the matching medication date. As-required (PRN) history spans dates. Handovers are a view of shared entries, with no shift sign-off or change to permissions.

- Carer on phone — enter an observation, record a drink, correct its volume and check that only the revised value contributes to the total. Void the entry and check that it disappears from the handover while the audit retains it. Check a second date and return. Confirm that dismissing the draft prompt preserves typed notes.
- Incoming carer on tablet — open the same day and check that the notes, times, author and last drink match. Review observations, concerns and other care. Review medication separately, including history on the previous day for a shift spanning midnight.
- Medication — check revised instructions and actual times. Review delayed follow-up, refusal, discontinued and unrecorded doses. Check that an incomplete PRN event history blocks the record button. Rehearse two devices, loss of connection, reloading and returning from the background. Keep a record of any blocked submission using fictional details.
- Family — verify read-only access and no stale records following sign-out or suspension. Supervisor — verify the original, reason and correction remain visible.

A handover lists only the selected day's shared records. It cannot establish that all care was recorded. The last drink reflects a positive recorded fluid volume. The browser uses UK time. Automatic backup work remains parked.

### Team and rota development rehearsal

Use fictional accounts in the beta emulators. The owner and active Care Manager can open Team and shift rota. Managers can create Carer accounts through the beta registration flow and suspend carers. Only the owner can reinstate a suspended account. Check the email carefully before confirming. A password setup request does not prove delivery or ownership. The beta uses client provisioning and cannot establish that the supplied profile belongs to the intended recruit. Keep production registration closed.

Enter both UK dates for overnight cover. The editor rejects ambiguous or missing UK clock-change times and shifts longer than 24 elapsed hours. It checks the displayed rota for overlaps. Concurrent edits to the same shift require the current revision and archive the old one. Two separate simultaneous bookings can still overlap. Recheck cover after changes. Suspensions flag assignments for cover and preserve previous entries. Carers can see their own shifts. Family accounts cannot see the rota. Assignments do not control record access.

Before release, review trusted provisioning, account audit history, team scope, conflict enforcement, the rota and history backup/restore paths, and mobile testing. These demo features are excluded from the separate Spark access rehearsal and the live project.
