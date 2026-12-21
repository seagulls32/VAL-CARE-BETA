#!/bin/bash
# Run in a fresh checkout. Only the isolated folder goes to the test channel.
set -euo pipefail
cd "$(dirname "$0")/../.."
src=ops/live/factor
build=$(mktemp -d)
mkdir "$build/public"
out="$build/public"
key=$(sed -n "s/.*apiKey:'\\([^']*\\)',authDomain:'val-care-beta.firebaseapp.com'.*/\\1/p" index.html)
test "$(printf %s "$key" | sha256sum | cut -d' ' -f1)" = 1ead5ed338a2103ec8efc3bd4b9e245edcd5be4d36f513945312d6e14bfa1aba
sed 's/care-records-live/val-care-beta/g' "$src/firebase.json" > "$build/firebase.json"
if [[ ${2:-} == password ]]; then
  cp ops/spark/password.html "$out/index.html"
  cp ops/spark/phone-login.mjs "$out/"
  sed "s/BETA_WEB_KEY/$key/" ops/spark/password.js > "$out/password.js"
else
sed -e 's/Care records/Val Care Beta/g' \
    -e 's/Use your own care account email and care password. No Google account needed. Val Care Beta stay closed./Use only your +caretest Gmail address and beta password. This test cannot open care records./' \
    -e 's/autocomplete="username"/autocomplete="off" pattern=".+[+]caretest@gmail[.]com" title="Enter the +caretest Gmail address"/' \
    -e 's/autocomplete="current-password"/autocomplete="off"/' \
    "$src/index.html" > "$out/index.html"
sed -e 's/care-records-live--factor-/val-care-beta--firstlogin-/' \
    -e "/const response=await fetch/,/const auth=initializeAuth/c\\  const auth=initializeAuth(initializeApp({apiKey:'$key',projectId:'val-care-beta'}),{persistence:inMemoryPersistence});" \
    "$src/setup.js" > "$out/setup.js"
sed 's/Care records/Val Care Beta/g' ops/spark/enrol.mjs > "$out/enrol.js"
sed 's/Open your authenticator app/Open Val Care Beta in your authenticator app/' ops/spark/challenge.mjs > "$out/challenge.js"
grep -q 'val-care-beta--firstlogin-' "$out/setup.js"
grep -q "projectId:'val-care-beta'" "$out/setup.js"
fi
if grep -riE 'care-records-live|firestore' "$build"; then exit 1; fi
if [[ ${1:-} == --local-test ]]; then
  cp hosting/firebase-{app,auth}.js "$out/"
else
  curl -fsSL https://registry.npmjs.org/firebase/-/firebase-13.5.0.tgz | tar xz -C "$out" --strip-components=1 package/firebase-auth.js package/firebase-app.js
  sed -i 's|https://www.gstatic.com/firebasejs/13.5.0/|./|g' "$out"/firebase-{app,auth}.js
fi
cd "$build"
echo '32263577ef0864996c6d8257b6492aeb80c9618022043598794199b67cf9ebff  public/firebase-auth.js
e230beda63c8689290e04b4c7e8b85248511132ba270e5621ccc390011b0ff57  public/firebase-app.js' | sha256sum -c -
if [[ ${1:-} == --local-test ]]; then
  pwd
else
  npx --yes firebase-tools@15.39.0 hosting:channel:deploy firstlogin --expires 24h --no-authorized-domains --project val-care-beta
fi
