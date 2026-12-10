# VAL-CARE-BETA
Care logbook application – Beta testing

## Local verification

Use Node.js 24, Java 21 and Chromium. Run `npm ci`,
`npx playwright-core install chromium`, then `npm test`. Set
`CHROMIUM_PATH` to use a locally installed Chromium. Tests start the Auth,
Firestore and Hosting emulators under `demo-val-care-beta` and use fictional
records. The browser uses `http://127.0.0.1:5000/?emulator`. Use that exact
URL for manual emulator checks. The standard app URL uses the beta backend.

## GitHub → Firebase

Pull requests and pushes to main run the emulator tests. The **Test and preview
Firebase beta** workflow can also be dispatched from main. Before the first merge, applying the
`deploy-beta-preview` label to the same-repository `care-beta-integration` pull
request explicitly requests a preview. After passing tests,
it deploys the tested HTML to the seven-day `github-beta` Hosting channel
in `val-care-beta`.

Before the first preview, confirm the backend contains only fictional test
records and verify the preview host can sign in. Hosting preview channels
use the configured Firebase backend. Configure the GitHub `beta-preview`
environment, and add these environment
variables:

- `FIREBASE_WIF_PROVIDER`: Google Cloud workload identity provider resource name.
- `FIREBASE_HOSTING_SERVICE_ACCOUNT`: dedicated beta Hosting service account email.

Allow federation only for this repository and the beta-preview environment,
with either a manual main dispatch or the approved preview pull request.
Configure GitHub environment deployment policies to admit the corresponding refs.
Grant the service account Firebase Hosting deployment access on `val-care-beta`
and grant the federated identity permission to impersonate that account.
The workflow does not publish Firestore rules or deploy a live channel.
Trigger a preview and verify the workflow URL, sign-in and a fictional record
before treating the deployment process as operational.

`firestore.rules` is the proposed policy for review. It keeps the legacy logbook
and account management owner-only. Shared care has append-only entries with
corrections and voids. Only active accounts can access shared care, and Family
is read-only. Security-rule changes require a separate review and release.

## Beta review

The Firebase console has Email/Password enabled. Account creation currently
uses Firebase's client sign-up and then creates a Firestore role profile and
requests a password reset email. Those steps can fail independently, leaving
an account without a profile or a setup email. The Firestore rules deny care
access to an account without an active, recognised profile. Move provisioning
to an administrator-only trusted backend if the beta graduates to real use.

The shared-care rules currently treat every active member as part of one
care group. The legacy logbook and medication administration record remain
owner-only. Shared-care corrections and voids append audit events, and multiple
concurrent revisions can target the same original entry. Agree the desired
conflict and void policy before expanding the pilot.
