# Encrypted daily backups

Leave the repository Actions variable CARE_DAILY_APPROVAL unset pending separate approval. Only the exact value `activate-v1` enables scheduled processing on main at 02:17 UTC. Remove it to skip future runs. Check for running jobs separately. The owner-only manual rehearsal requires confirmation, writes a fictional encrypted file and never reads Firestore or prunes files.

Use the protected care-backup environment. LIVE_BACKUP_PROVIDER supplies the scheduled workload identity. LIVE_RECIPIENT and BACKUP_AGE_RECIPIENT are distinct public recipients. Keep private keys offline. DRIVE_CREDENTIALS is a drive.file OAuth secret. LIVE_FOLDER and DRIVE_FOLDER are excluded destinations. Only the unique private folder marked by the live folder rehearsal is eligible.

The scheduled job processes plaintext in runner memory. It reads the collections listed in backup-snapshot.mjs at one timestamp, including medication histories under existing parents. It excludes Authentication, MFA and service configuration. It verifies the upload metadata and downloads the ciphertext for byte comparison before trashing matching archives older than 14 days in that folder for the same recipient.

Before relying on this, independently decrypt a rehearsal with the offline key copy and test recovery in isolation. Review permissions and pending invitations before recovery. Never blindly replay requests or restore old access grants.

Enable Actions failure notifications and check for missed runs separately. Schedules can be delayed or disabled after 60 days of public repository inactivity. Monitor Spark read and transfer quotas, Drive space and the 15-minute limit as records grow. Review multipart uploads as archives approach 5 MB.

Run offline tests with Node 24 after installing locked dependencies with npm ci --ignore-scripts in this directory. Run `node --test --test-isolation=none`. Tests use ephemeral keys and simulated Google responses.
