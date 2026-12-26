[![zkStrava · A 5 km milestone without a GPS route](docs/preview.png)](https://github.com/tiznah/zkstrava/releases/tag/mac-v0.1.0)

**[Download zkStrava for Mac ↓](https://github.com/tiznah/zkstrava/releases/download/mac-v0.1.0/zkStrava-0.1.0-macOS.zip)** · [Mac guide](macOS/README.md) · [Privacy](macOS/Resources/PRIVACY.md) · [Notices](THIRD_PARTY_NOTICES.md)

Apple silicon · macOS 14+ · [Preview 0.1.0 and checksum](https://github.com/tiznah/zkstrava/releases/tag/mac-v0.1.0)

Unzip and drag **zkStrava** into Applications. This build is signed locally and has no Apple notarization. macOS may block it.

Encrypt a run and verify a distance milestone offline on your Mac. No server, wallet connection or Node installation required.

## Try a 5 km proof

1. Download the [sample milestone](https://github.com/tiznah/zkstrava/raw/refs/heads/main/docs/5km.milestone.json).
2. Open **zkStrava** and choose **Check public proof**. Select the JSON to verify the 5 km claim.
3. To make your own, choose **Try sample** for a synthetic 6.4 km run, set a 5 km goal and enter a public wallet address.

Share only the milestone or artwork. Keep the archive and recovery key separate. This unaudited development proof cannot authenticate a run. The app sends no transactions.

<details>
<summary>Build from source</summary>

With Xcode Command Line Tools and Python 3 installed, run this from the repo root.

```sh
python3 macOS/build.py
```

The app ZIP appears in `macOS/build/`.

</details>
