# Run your private zkStrava app

1. Unzip this folder on your own machine.
2. Install Node.js 22 or newer if it is not already available.
3. Open a terminal in this folder and run `node start-local.mjs`.
4. Open `http://127.0.0.1:4174` in your browser.

No packages, account, wallet connection, online service, or blockchain transaction are needed to use this prebuilt folder. All scripts, fonts, proof keys and sample data are included. You can disconnect from the internet before opening an activity. The local server accepts read-only requests and binds to the loopback interface; it has no upload endpoint.

Open an activity; encryption happens automatically with a fresh random 256-bit key. Save the encrypted archive and keep the recovery key in a password manager or separate offline storage. Browser downloads may initially land in the same folder: move the key out of that folder. Anyone who obtains both can decrypt the archive. The original Garmin file still exists and is not encrypted or deleted by this app.

Choose a public distance goal, paste the intended minting wallet’s public address and select the mint network. Never paste a seed phrase or private key. A zero-knowledge distance proof is required; it is bound to that wallet and network and costs local computation with no gas. Save the public milestone JSON, then open only that file in the hosted share studio. You will need the same wallet and network to mint. Changing either requires creating a new proof. Do not give the hosted page your archive or recovery key. This local app contains no wallet integration.

The raw file, its filename and coordinates are encrypted together using authenticated AES-256-GCM, a random 96-bit nonce, and a 128-bit authentication tag. The envelope is padded to 64 KiB blocks. The full-size range remains visible. Your key is not embedded in the archive, public milestone, or artwork. Files are held in browser memory until cleared/reloaded; JavaScript cannot guarantee forensic erasure of every memory copy.

Use Restore to reopen an encrypted archive with its recovery key. Decrypted bytes are parsed only in memory. No plaintext copy is automatically written to disk.

The contract verifies the numeric distance proof before minting, rejects another wallet or network and prevents reusing the same proof commitment. This does not detect fresh proofs of the same physical run. The app does not authenticate Garmin origin or prove a physical run. The included ZK setup is development-only and unaudited. See PRIVACY.md for exact guarantees and limits.
