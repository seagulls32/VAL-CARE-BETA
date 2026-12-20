# Free-plan access rehearsal

Run `npm run rehearse:spark` with Chromium and the local Firebase emulators. All identities, grants and records are fictional. No credentials, server deployment, billing account, function or schedule are needed. The page only runs on loopback. The rules pin the token audience to a demo project. Never deploy this rehearsal or the beta hosting folder.

The strict rules require verified email. Administrators and existing authenticator grants also require a matching TOTP claim. The rules test simulates those claims. The phone and tablet exercise explicitly selects password-only emulator mode. It does not prove MFA enrolment or real-device support. The test seeds separate administrator, care manager, carer and family profiles, each with a grant keyed by its account ID and bound to the matching role. Each requires an explicit fullLog grant to read shared notes and medication records. The manager can acknowledge and resolve flagged handovers. The carer can read the follow-up but cannot acknowledge on behalf of a supervisor. The rehearsal replaces the demo team editor and omits the rota. The carer cannot change administrator notes or close a different account’s sessions. No client can directly add users, change roles, replace that grant or access the legacy logbook.

Firestore checks the original login time against server time on each protected request. Access expires after ten minutes even with continued activity. Signing out online advances a cutoff for all devices using the same account. A fresh login must be later than that cutoff. Mobile background suspension can delay visual updates. Offline lock clears the local view but cannot confirm remote logout. Revoking access does not erase information already viewed. This design does not provide per-device revocation. A captured valid token could remain usable during the access window. Test actual device locking, loss of connectivity and recovery independently before any rollout.

The loopback /setup route checks a fictional login with the Auth emulator and rejects an unverified address. The enrolment dialog tests use simulated Firebase responses for approval, failure, cancellation, existing factors and expiry. No production authenticator has been enrolled by these tests. Do not share setup keys or screenshots of the enrolment screen.

## Remaining decisions

Use the read-only Cloud Shell readiness check to establish current billing and authentication settings. Unknown results need investigation. The check does not change project configuration or establish eligibility for a free upgrade. Do not enable billing, SMS, paid services or new providers. Verify that the project can support authenticator apps without billing before proposing changes. Complete verified email, secure enrolment and recovery, cost and quota review, device testing and the other checks in RELEASE-V24.md. Keep the live rules and holding page closed. The Spark quota can interrupt access, so retain independent care and medication records.

## Carer approval rehearsal

Each carer needs a separate account. Confirm the carer's identity, authority, scope and end date independently. Keep the account without a grant during setup. Check recovery arrangements and a fresh sign-in before approval. Never collect passwords, setup keys or codes.

The strict emulator grant also matches the verified email and Firebase second_factor_identifier from the sign-in token. The identifier names an enrolled factor, not a physical device. Confirm the claim on a real sign-in before considering rollout. A replacement factor or changed address needs review. Suspend the profile immediately on loss or departure, since a previously issued token can retain old claims. Revoke sessions and require a fresh login after recovery. No automatic shift expiry is implemented.

## Remote access to the shared log

The same dashboard shows saved notes, fluids, medication outcomes and corrections to both approved readers automatically. Family is read-only. Existing grants without fullLog set to true cannot read records. Full access includes history, reasons and clinical details. Confirm each reader is authorised for that scope before any live grant.

The rehearsal uses the existing administrator forms to create fictional scheduled doses and as-needed prescriptions. The strict rules check the active Administrator role, matching grant and two-step login. Carers and Care Managers retain the existing outcome controls. Family access remains read-only. This does not verify real prescriptions, device compatibility, production deployment or clinical readiness. Continue the agreed records until a reviewed cutover.

## In-app invitations (local only)

Administrators can invite each role. Care Managers can invite and suspend carers only. The panel requests a Firebase password reset email after account creation and offers resend for pending accounts. The invitation authorises full history for the selected role. A pending profile has no grant. Activation requires a verified email and a fresh sign-in using the permitted method. Suspended profiles fail the active check. The original administrator is protected from suspension.

The dashboard tests check panel visibility and role options. A separate phone-sized test mounts the account endpoint on loopback with emulated Auth and Firestore, simulated token verification, simulated enrolled factors and a mail stub. It cannot establish delivery or real MFA setup.

The separate server prototype would require a trusted runtime to serve POST /api/accounts over HTTPS using accountEndpoint(accountService(auth, db)) from server/accounts.mjs with the correct Firebase Admin instances. Keep credentials off the client and public registration disabled. Static Hosting alone cannot run this service. No live runtime has been configured. First-time authenticator enrolment still needs to be connected to the invitation journey. Verify delivery, enrolment, fresh login, access and suspension together before release.

## Private invitation queue experiment

Only the strict demo rules accept inviteRequests/{senderUid}. The client can submit one immutable request and check its own slot. A request alone creates no login, profile or access. Add user writes the queue using a Firestore transaction. Check invitation reads the server. Show users and Suspend use Firestore directly. Pending accounts submit activation requests after a verified TOTP login. Existing approved logins use Firestore directly. No trigger is installed.

A possible replacement is an owner-authorised private Apps Script timer with no public web endpoint. At five-minute intervals 288 polls per day would consume 288 URL fetches for a single request per empty poll. The consumer quota of 90 minutes of trigger execution per day allows an average of 18.75 seconds per run before other triggers. Check actual usage and latency. See https://developers.google.com/apps-script/guides/services/quotas

Before connecting the panel, test permissions and account creation in a separate fictional project. Recheck sender privileges, login cutoff, factor and request age before processing and again before creating a pending profile. Use a transactional claim and server-generated unique account ID. Never adopt an existing login by email. Keep ambiguous failures closed for reconciliation. Only advance the queue after recording the outcome. Verify the automatic password email, resend, suspension, first MFA activation and recovery. No production credentials or care data belong in this experiment.

### Timer prototype

The private Apps Script source in timer/ is pinned to an emulator project ID. No installation or trigger is included. Do not authorise the manifest against a personal production account. Its cloud-platform scope requires a separately restricted execution identity and permission review. The script must remain private and run without any public web interface.

The local test runs processInvite with Firestore and Authentication emulators. Sender Auth lookup is simulated. The Apps Script network adapter, OAuth permissions, timer execution, delivery and real factor setup remain unverified. Firestore REST batch reads use the transaction in the request body. The worker checks the sender's current enrolled factor and permissions twice. The ten-minute window runs from login, so requests near expiry may time out before polling.

After a successful password email request the worker writes a private receipt and frees the sender slot atomically. No access grant is written. An interrupted creation can leave a login without a profile. A mail failure can leave a pending profile. Claimed and mailPending jobs stay blocked for reconciliation to avoid duplicate accounts or mail. Expired or invalid requests also need handling before rollout. The phone test connects the panel to the adapter through Playwright with simulated claims. The timer is exercised separately.

## Roster and suspension

The strict rehearsal allows administrators to read the roster. Care Managers must query for Carer profiles only. These reads expose whole profile documents, so keep sensitive account secrets and care data out of users. Family and Carer accounts have no roster access. Only active approved supervisors can suspend eligible users. Rules require a server timestamp and the caller ID, and reject changes to other fields. The original administrator, self and profiles missing creator information are protected. No client can restore an account. Suspension blocks subsequent server reads and writes through the existing active check. It does not disable the underlying Auth identity or erase data already seen.

## First activation experiment

A pending active invitee with a verified email and a fresh matching login can read their own profile and submit the login binding and login time. Rules check these values against the Firebase token. This step grants no record access. The private timer checks Auth for one matching enrolled factor or the explicit password-only policy with no enrolled factor and confirms the pending profile, email, login age and revocation cutoff. A conditional commit consumes the request, ends pending status and creates a new grant bound to the original role and factor. A fresh login after commit is required. Existing grants cannot be replaced.

This adds a one-time wait and second sign-in for new users. Five minutes is the proposed timer interval, not a delivery guarantee. No timer is installed. Real setup, scheduling, least-privilege authorisation, failure recovery and device tests remain open. The emulator tests simulate claims and Auth lookup and test each component separately.

## Invitation to first login

After setting the password from the invitation, new carers, managers and family sign in directly. New administrators choose Set up two-step sign-in. The setup page uses in-memory authentication only. If Firebase reports an unverified address, it requests a verification message and signs out. Follow that message privately, return to setup and complete enrolment. A fresh sign-in requests activation. The local tests check the password reset against the timer-created identity and the verification message on a separate unverified phone fixture. Real delivery, enrolment and callback navigation remain untested.

## Google access boundary

Identity Toolkit project account creation and lookup both list only the cloud-platform OAuth scope in the v1 discovery document. Firestore accepts datastore or cloud-platform. A scope limits which APIs a token can call. IAM separately determines what the execution identity can do. Installing an owner-run trigger inherits that person's permissions.

For a separate test identity evaluate firebaseauth.users.create and firebaseauth.users.get only for Auth. No user deletion, password hash export or project administration is needed by the worker. Give the trigger identity no Firestore IAM access, including inherited access. Server IAM access would bypass client rules. The prototype now uses a separate Firebase ID token for Firestore. Test with a dedicated fictional project and review the database access boundary before considering deployment. No IAM assignment is included.

- https://identitytoolkit.googleapis.com/$discovery/rest?version=v1
- https://firestore.googleapis.com/$discovery/rest?version=v1
- https://cloud.google.com/identity-platform/docs/access-control
- https://cloud.google.com/firestore/docs/security/iam

## Restricted worker rehearsal

Only the strict rehearsal includes timer/worker.rules. A dedicated fictional Firebase Auth user must have both the pinned UID and the invitationWorker custom claim. The worker is explicitly excluded from normal care sign-in. The timer reads TEST_WORKER_EMAIL and TEST_WORKER_PASSWORD from private script properties and uses a fresh Firebase ID token for database requests. The Google OAuth token is supplied only for account creation and lookup. Script editors could read private properties, so keep this isolated and never enter production secrets.

The worker may poll the two queues and read individual profiles and grants associated with outstanding work. Rules constrain invitation state changes and tie pending profiles to the submitted email, role, name and creator. Grant creation requires a fresh activation request and atomic consumption of that request with the matching profile and factor. The timer remains trusted for checking the Auth account. Account metadata is sensitive even when clinical documents are inaccessible.

Local tests seed fictional data with emulator privileges and exercise the processor using a real emulator-issued Firebase ID token. The adapter routing test uses fake network responses. Neither test verifies effective cloud IAM permissions, quotas or delivery. No trigger, cloud IAM binding, worker account or rules have been installed remotely.

## Personal phone sign-in

New Carer, Care Manager and Family invitations from this rehearsal carry passwordAccess. A verified password session can open records only with this explicit profile flag and an active matching verified-password grant. That reserved value describes single-factor access. It is never a TOTP identifier. Existing factor-bound grants are unchanged. The ten-minute expiry and suspension checks still apply.

The form uses username and current-password autocomplete. On a private device a password manager can ask for a fingerprint before autofill. Firebase cannot tell whether autofill or a fingerprint was used. A stolen password can still be used elsewhere while access is active. Never save passwords on shared phones. One Samsung phone successfully completed the isolated beta sign-in using Samsung Pass and a separate tap. The full onboarding and dashboard flow still needs real-device testing. This change is local to the rehearsal.

## Phone password check

Run `bash ops/spark/beta-preview.sh --local-test password` after the SDK build to prepare the isolated password preview locally. The explicit deploy command `bash ops/spark/beta-preview.sh --deploy password` replaces only the temporary firstlogin channel for val-care-beta for 24 hours. The original administrator setup template is unchanged. This page checks authentication only and signs out. It cannot open the dashboard or assign access.

The phone test simulates a reduced viewport and a second sign-in with fictional credentials. Actual Samsung Pass prompts and fingerprint use require a compatible physical device. A saved credential is specific to its website. Do not overwrite a live login with a test password.
