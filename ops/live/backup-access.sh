#!/usr/bin/env bash
# No changes by default. Use only from the owner's Cloud Shell after review.
set -euo pipefail
project=care-records-live
account=care-backup@$project.iam.gserviceaccount.com
pool=care-daily-v1
provider=scheduled-main
role=careBackupReader
condition="assertion.repository_id=='1490368817' && assertion.repository_owner_id=='362462608' && assertion.repository=='seagulls32/VAL-CARE-BETA' && assertion.ref=='refs/heads/main' && assertion.event_name=='schedule' && assertion.environment=='care-backup' && assertion.workflow_ref=='seagulls32/VAL-CARE-BETA/.github/workflows/daily-backup.yml@refs/heads/main' && assertion.run_attempt=='1'"
case "${1:-}" in
  --prepare-identity|--grant-read) ;;
  *) echo "Plan only. Dedicated scheduled identity, then separate default database read grant."; exit 0 ;;
esac
[[ $(gcloud config get-value project) == "$project" ]]
number=$(gcloud projects describe "$project" --format='value(projectNumber)')
[[ $number =~ ^[0-9]+$ ]]
path=projects/$number/locations/global/workloadIdentityPools/$pool
member="principalSet://iam.googleapis.com/$path/attribute.repository_id/1490368817"
cloud(){ gcloud --quiet --project="$project" "$@"; }
if [[ $1 == --prepare-identity ]]; then
  # Create only. Stop on collisions instead of trusting a pre-existing principal.
  cloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com
  cloud iam workload-identity-pools create "$pool" --location=global
  cloud iam workload-identity-pools providers create-oidc "$provider" \
    --workload-identity-pool="$pool" --location=global \
    --issuer-uri=https://token.actions.githubusercontent.com \
    --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id" \
    --attribute-condition="$condition"
  cloud iam service-accounts create care-backup --display-name="Care daily reader"
  cloud iam roles create "$role" --title="Care snapshot reader" \
    --permissions=datastore.entities.get,datastore.entities.list --stage=GA
  cloud iam service-accounts add-iam-policy-binding "$account" \
    --member="$member" --role=roles/iam.workloadIdentityUser --format=none
  echo "Identity prepared. No Firestore role granted."
  echo "$path/providers/$provider"
  exit 0
fi
# Separate explicit release step. Verify the role and federation before binding.
[[ $(cloud iam workload-identity-pools providers describe "$provider" --location=global \
  --workload-identity-pool="$pool" --format='value(attributeCondition)') == "$condition" ]]
cloud iam roles describe "$role" --format=json | python3 -c '
import json,sys
if sorted(json.load(sys.stdin)["includedPermissions"]) != ["datastore.entities.get","datastore.entities.list"]: sys.exit(1)'
cloud projects add-iam-policy-binding "$project" --member="serviceAccount:$account" \
  --role="projects/$project/roles/$role" --format=none \
  --condition="expression=resource.name == 'projects/$project/databases/(default)',title=CareDefaultDatabase"
echo "Read grant submitted. Schedule unchanged."
