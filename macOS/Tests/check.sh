#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
opts=(-parse-as-library -target arm64-apple-macosx14.0 -module-cache-path "${SWIFT_CACHE:-$scratch/modules}" -O -whole-module-optimization)
swiftc "${opts[@]}" Engine.swift Vault.swift Tests/VaultTest.swift -o "$scratch/test"
node Tests/Interop.mjs "$scratch" create
"$scratch/test" "$scratch"
node Tests/Interop.mjs "$scratch" restore
swiftc "${opts[@]}" Engine.swift Tests/Proof.swift -o "$scratch/proof"
"$scratch/proof" "$PWD/Resources"
