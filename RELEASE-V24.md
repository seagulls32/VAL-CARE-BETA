# Val’s Care Record | V24 RC1
14 December 2026 · **Fictional rehearsal only. Hold real rollout.**

## Plan for the next shifts
Keep the existing care plan, medication administration record and agreed downtime arrangements in force. Before the next shift, confirm who is responsible for the record, who takes escalation calls and where the current approved instructions are held. Give staff the [one-page practice guide](CARER-GUIDE.pdf) for fictional training only. Keep all personal information out of test accounts, screenshots and GitHub.

## Evidence from this candidate
Feature freeze at V23 commit 8d97531. Only the version label changed in the app. No changes to Firestore permissions. The deployment workflow still targets the seven-day beta preview. The default build points to the beta project and has trustedBackend disabled.

- Local Chromium and Firebase emulators passed 60 tests with zero failures. Coverage includes role restrictions, handover history, individual discontinuation, delayed reviews, recurring schedules, rolling limits, concurrent corrections and two browser sessions.
- A separate clean-start check opened the sign-in page at 360 px. Both before and afterwards, the emulator reported zero accounts and zero top-level collections. Reproduce with `npm run rehearse:clean` in a fresh environment, then run `npm test`. These are separate runs. No hosted database was inspected or cleared.
- Encrypted recovery tests restored synthetic records from the 18 listed Firestore collections and two nested history paths. They checked field equality and rejected a second restore into a populated target. Firebase Authentication accounts and credentials are outside that archive.
- Built hosting/index.html SHA-256 `e9bb239a4697895395eb789d4a15cdf9b415f20c3eb4cfa45db8115c5d5120aa`
- Tested firestore.rules SHA-256 `305244c481d179f2efd01c6097c0dadcc6621f82ab5f4bfbb29140f8d01946af`

## Before any real use
Keep each item open until the named responsible party records the result, date and exact version in a private release log.

| Responsible party | Open check | Evidence needed |
|---|---|---|
| Owner and engineer | Separate hosting, authentication and database | Approve isolated project, region and costs. Configure a separate owner identity, build and rules. Verify permanent URL, authorised domains, empty account and data inventory and no connection to beta. Never promote or clean the pilot in place. |
| Engineer and administrator | Access | Verify server-enforced session expiry, controlled account creation, privileged MFA, recovery, suspension and revocation on actual devices including offline return. Match deployed rules to the tested version. Family can read shared information including resolution notes. Confirm need for that access before granting it. |
| Owner and care provider | Privacy | Confirm authority to record and share information, privacy obligations, minimum access, retention, secure exports and incident contacts. Review device locks and access after staff leave. |
| Engineer and owner | Recovery | Test a complete encrypted backup and an isolated restore, including identity recovery, role mapping and nested histories. Verify key custody, missed-backup alerts, retention, tolerable loss and recovery time. No automatic job has been enabled by this release. |
| Care lead and appropriate clinical reviewer | Medicines and records | Reconcile every schedule with the authoritative record. Check duplicate medicines across scheduled and when-needed entries, units, rolling limits, midnight, delayed outcomes and simultaneous edits. Confirm how unknown outcomes are escalated and conflicting revisions reconciled. Never retire real overdue doses to suppress warnings. |
| Shift lead | Device and outage rehearsal | On Samsung and tablet, practise a note, read-back, correction, warning follow-up, sign-out and lost connection. Confirm the backup record is accessible and agree who reconciles entries before resuming. |
| Owner | Release decision | Confirm the above evidence and approve the exact production build, rules and cutover separately. Record the previous working version and fallback contacts. |

## If a check fails
Stop the cutover. Continue the agreed care process. If a later release fails during use, tell the shift lead, preserve the audit trail and restrict writes through the authorised administrator. Reconcile the last confirmed entries against the fallback record. Restore only to an isolated target first. Verify access and reconcile changes before any authorised switch back. A hosting rollback alone cannot restore data.
