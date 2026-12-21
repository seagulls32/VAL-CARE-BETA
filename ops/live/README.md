# Initial Firestore isolation

Status on 14 December 2026 — prepared and tested locally. No hosted project or database verified. This directory is intentionally outside the beta deployment configuration.

1. Use a new, dedicated Firebase project under the intended owner, with two-step verification and recovery access. Record the exact project ID privately. Stop if it is val-care-beta, an existing project, attached to unexpected billing or owned by the wrong account.
2. Check project IAM including inherited roles, groups and service accounts. Restrict access to necessary administrators. Firestore client rules do not limit privileged IAM or Admin SDK access. Do not reuse beta deployment credentials or issue downloadable keys.
3. Confirm the required data location before creation. For UK use, London (europe-west2) is a candidate for Firestore. Location is permanent for that database and does not govern every Firebase service. Confirm suitability and any costs first.
4. Create the Standard edition default Firestore database in Native mode with production rules. Never select test mode. Verify the published rules are equivalent to the deny-all file here. Check no documents or users exist. Do not import any beta data.
5. Check unauthenticated and authenticated denials in the rules simulator, including nested history paths. Record project ID, database ID, location, effective permissions, rules and verification date in a private release log. If anything differs, stop and investigate before connecting any app.
6. Keep the initial block in place until the access design and remaining RELEASE-V24.md checks are complete. Configure production hosting separately. Never deploy the root beta config or browser build to the new project.

The automated isolation test uses a disposable emulator and fictional records only. It cannot verify a hosted deployment.

## Separate closed hosting build

Place only the registered Firebase web configuration object as JSON in the ignored web.local.json beside prepare.mjs. The fingerprint pins the registration supplied by the owner. Run `node ops/live/prepare.mjs` from the repository root. This checks the supplied values locally, without proving the project is reachable or the caller has access. The output deliberately contains no application, scripts, credentials, SDK or forms. No production deployment is wired into the preview workflow. The separate hosting config contains no database rules target. Never use the repository root hosting build for this project.

## Administrator access rehearsal

Run `npm run rehearse:access` with Chromium installed and emulator ports free. This uses the app sign-in and sign-out flow with a separate demo project, an in-memory browser build and a loopback test adapter. Keep the ordinary beta build and the closed hosting site separate. Never upload the hosting directory to the live project.

The server factory in access.mjs requires an explicit project and a privately configured SHA-256 fingerprint of the project ID, a colon and the authorised UID. It checks the active Administrator profile at issue, check and renewal. Revocation remains possible after suspension. Provisioning is disabled. Keep client Firestore rules closed.

This rehearsal does not install a server. Before any live trial, review hosting and costs, privileged MFA and service identity permissions, implement the same-origin /api/care transport with bounded JSON requests and no credential logging, and test real token signing and expiry. The isolated access page only confirms a session. Care and medication screens stay closed. See RELEASE-V24.md for the remaining rollout checks.

## Private integration candidate

From the repository root with the existing private web.local.json registration, run
`npm run build && node tests/live-candidate.mjs && node ops/live/package-candidate.mjs`.
The last line gives a fresh private temporary directory. Only its public subdirectory contains web assets.
The ordinary hosting directory still targets beta. Keep this candidate offline pending release checks.
The default locked site and deny-all rules remain in place.

The private Apps Script files require a separate restricted execution identity with only
Firebase Authentication lookup and creation rights, without Firestore IAM access.
Never grant the script the owner's Google permissions. Use a dedicated Firebase Auth
worker with UID `care-invite-worker-v2` and boolean invitationWorker claim. After disabling
the original worker, run Prepare.gs manually as the restricted trigger owner. It checks
CARE_WEB_KEY and saves CARE_V2_PASSWORD in that user’s private properties. Verify the
replacement identity separately before granting its claim. Never reactivate the old login.
Keep the script private, without a web endpoint. The pollInvites time trigger must run
within the ten-minute login window. Check queue completion and delivery with a controlled
account before relying on it. Packaging creates no accounts or triggers.

For the independent daily job use BACKUP_PROJECT=care-records-live, a separate private
Drive folder, read-only Firestore credentials and an offline recovery key. Follow
ops/backup.cron.example on a persistent runner. Cloud Shell is temporary.
Version 3 includes access, inviteRequests, inviteReceipts and activationRequests.
Encrypted recovery still accepts version 2. Authentication identities and factors
are separate. Keep restored grants and queues isolated until reviewed against
current identities and suspensions. Never replay pending requests automatically.

### Daily Actions backup (inactive template)

Keep daily-backup.yml.example outside .github/workflows until reviewed and approved.
Release only the backup dependencies, locked package files and reviewed workflow to
main. Restrict care-backup to main and protect changes to main, including actions,
scripts and dependencies. Keep repository variable ENABLE_DAILY unset during setup.
The template uses a standard Ubuntu runner for at most 15 minutes per scheduled
attempt (465 minutes in 31 days). Check current GitHub billing, Spark read and
egress quotas and Drive space before enabling. Full snapshots grow with history.
GitHub schedules may be delayed or disabled after inactivity in a public repository.
Enable failure notifications and monitor for missing daily files independently.

Resume after the successful fictional Drive transfer (test-live-folder run 3).
The owner confirmed local decryption with the phone key. Verify the separate
paper copy independently. Keep all four existing destination and recipient settings.
DRIVE_FOLDER and LIVE_FOLDER are both excluded. The scheduled template locates
the single owner-only folder marked valCareDestination=live-v1. Missing, shared,
trashed or ambiguous matches stop the export before Firestore access.

backup-access.sh defaults to a no-op. On owner approval use --prepare-identity
in Cloud Shell on care-records-live. This enables IAM and token services and creates
a dedicated pool, provider, account and unbound custom role. Stop and inspect any
partial failure. Verify repository owner ID, provider condition, dedicated pool and
account permissions. Store the printed provider path as LIVE_BACKUP_PROVIDER.
Only use --grant-read after separate approval. It grants get/list for all documents
in the default database, bypassing application rules. No write permission is needed.
Revoke that conditional IAM binding to remove access. Keep the approved workflow
filename .github/workflows/daily-backup.yml for the scheduled identity.

Provision a separate live read-only service account. Restrict Google federation to
the immutable repository and owner IDs, main ref, scheduled event, care-backup
environment and exact reviewed workflow ref. Deny manual tokens at the provider.
Set LIVE_BACKUP_PROVIDER only after verifying the binding and read-only access.
After explicit approval, set ENABLE_DAILY=yes at repository level for 02:17 UTC.
Remove it to stop future runs. Check the first encrypted transfer and alert delivery.
Snapshots cover Firestore app collections only. Handle Auth recovery separately.
