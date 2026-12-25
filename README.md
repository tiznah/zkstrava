[![zkStrava — a 5 km milestone card with no route or GPS coordinates](docs/preview.png)](https://tiznah.gwei.limo/zkstrava/index.html)

**[Open the studio ↗](https://tiznah.gwei.limo/zkstrava/index.html)** · [Get the local app](https://tiznah.gwei.limo/zkstrava/downloads/zkstrava-local.zip) · [Privacy](PRIVACY.md) · [Full guide](docs/guide.md)

## Verify a 5 km milestone

A synthetic **6.4 km** run becomes a public proof of **at least 5 km**. The exact distance and route stay on your device.

1. Open the [sample milestone](docs/5km.milestone.json) and click **Download raw file**.
2. In the [studio](https://tiznah.gwei.limo/zkstrava/index.html#studio), choose **Open a milestone file** and select the JSON.
3. Look for **Verified** and save the artwork. No wallet connection required.

The proof checks a distance threshold. It cannot authenticate a physical run. This development setup is unaudited and minting is inactive.

## Build and self-host

Use Node.js 22+ and Circom 2.2.2 in a clean checkout.

```sh
npm ci
node scripts/setup-zk.mjs
npm run build:swarm
npm run local
```

Open [the local app](http://127.0.0.1:4174), then run `npm run dev` in a second terminal for [the studio](http://127.0.0.1:4173). A fresh setup creates new proof parameters. Use the [local app](LOCAL_APP.md) to generate a matching proof.

[Proof circuit](circuits/README.md) · [Deployment](docs/guide.md#activate-the-shared-collection) · [Third-party notices](THIRD_PARTY_NOTICES.md)
