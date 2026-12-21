#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir public
cp index.html setup.js public/
cp ../../spark/enrol.mjs public/enrol.js
cp ../../spark/challenge.mjs public/challenge.js
curl -fsSL https://registry.npmjs.org/firebase/-/firebase-13.5.0.tgz | tar xz -C public --strip-components=1 package/firebase-auth.js package/firebase-app.js
sed -i 's|https://www.gstatic.com/firebasejs/13.5.0/|./|g' public/firebase-{app,auth}.js
echo '32263577ef0864996c6d8257b6492aeb80c9618022043598794199b67cf9ebff  public/firebase-auth.js
e230beda63c8689290e04b4c7e8b85248511132ba270e5621ccc390011b0ff57  public/firebase-app.js' | sha256sum -c -
