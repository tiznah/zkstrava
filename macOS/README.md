# zkStrava for Mac

Keep a run on your Mac and export a public distance milestone. The SwiftUI vault runs offline, including the bundled sample and proof verifier. It needs no Node installation, browser window, server, wallet connection or payment.

1. Choose **Try sample** for a synthetic 6.4 km run, or **Open activity** for a FIT, GPX or TCX file up to 20 MiB.
2. Save your private archive. Store its recovery key separately in a password manager or offline. The key is a 43-character string. Anyone with both files can read the run. The original file is unchanged.
3. Set a distance goal in kilometres. Use the recipient’s public wallet address and pick a network. Never enter a seed phrase or private key.
4. Choose **Create & verify proof**. Share only the milestone JSON or its SVG artwork. Use **Check public proof** to verify a JSON milestone on this Mac. Minting is outside the app.
5. **Clear session** drops the current run and key from the interface. Save what you need before clearing, replacing the run or quitting. Restore from an archive by pasting the key itself.

The local archive is compatible with the web vault’s v2 format. Swift calls Apple CryptoKit for AES-GCM. A nonpersistent WebKit context runs the original activity parsers and JS/Wasm proof engine against the same pinned development assets. Its page has no interactive UI and blocks external connections. The native app does not start an HTTP listener.

**Development only.** Proofs verify the claimed threshold against a supplied distance. They cannot establish that an activity is genuine. The unaudited setup is unsuitable for rewards. Read [Privacy](Resources/PRIVACY.md) before using personal data. Third-party licenses are in Resources/licenses.

## Build the Mac app

On an Apple silicon Mac with macOS 14 or later, Xcode Command Line Tools and Python 3, run the following from the repo root.

```sh
python3 macOS/build.py
```

Open the ZIP in `macOS/build/` and drag the app into Applications. The build applies an ad hoc signature. It does not use a Developer ID or Apple notarization.

## Tests

Run `bash macOS/Tests/check.sh` with Node 22 or newer in a logged-in macOS session. The tests use only synthetic activities, check v2 archive compatibility both ways and generate and verify a development milestone.

## Proof engine

The app includes the offline JS and Wasm resources, so the Mac build needs no npm install. To rebuild the JS bridge, run `npm install` and `npm run bundle` in `macOS/Engine`. Keep the bundled circuit files and verifier pin paired with this release. See the [third-party notices](../THIRD_PARTY_NOTICES.md).
