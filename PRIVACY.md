# zkStrava privacy and trust model

The priority is to keep GPS and decryption keys on the owner's machine. The system uses two separate browser applications. Neither sends activity files to a server.

## Local vault

The downloadable local app opens FIT, TCX and GPX files on localhost. It has no wallet code, analytics, accounts, upload endpoint, external scripts, third-party fonts, or external data requests. All required assets are included, so it works without internet access after setup. Its content security policy permits only same-origin asset/proof requests and blocks external connections; its local HTTP server is read-only and binds to the loopback interface by default.

For each import, Web Crypto generates a fresh uniformly random 256-bit recovery key and 96-bit AES-GCM nonce. AES-256-GCM uses a 128-bit authentication tag. The version, algorithm and padding mode are authenticated as additional data. The filename, raw activity bytes, and their true lengths are inside the encrypted payload, padded to the next 64 KiB block. The archive discloses only the format, algorithm, padding method, nonce and ciphertext. The coarse ciphertext-size range remains visible.

The key is a separate 43-character base64url value. It is not stored in the archive, shared milestone, NFT, URL, browser storage, or server. The app holds it temporarily in memory and lets the user save or view it. Save it in a password manager or separate offline storage. Downloads can initially land together in the same folder; move the recovery key out of that folder. An attacker with the archive and key can decrypt it. No service can recover a lost key.

The user-selected original file remains on disk unchanged. This app does not overwrite, delete, encrypt in place, or remove the Garmin copy. A local attacker or cloud backup service may already have that original. The app attempts to zero byte buffers it owns after processing; JavaScript, Web Crypto, browser file handling and garbage collection can make additional memory copies. Forensic memory erasure is not promised.

The browser necessarily sees plaintext while importing and decrypting. Encryption cannot protect against compromised devices, malicious extensions, modified local software, screen capture, or an attacker watching the recovery key. A source review and code signing/distribution strategy are still needed for production. No encryption is claimed to be impossible to break for all adversaries and all time.

The password-based v1 encryption helper remains in the source for compatibility tests. The product UI exclusively uses the v2 random-key mode. Human-password entropy is not relied on by the default flow.

## Public milestone

Only a strict, validated `zkstrava-public-milestone/v3` envelope can be opened in the share studio. It contains:

- A self-attested distance goal in whole meters.
- A random public identifier and ephemeral public signing key/signature.
- A required development zero-knowledge distance proof, its randomized commitment, public threshold, intended public wallet address and chain ID.

It contains no exact distance, GPS, filename, start/finish time, duration, heart rate, device identifier, raw-file hash, encryption key, or ciphertext. Extra fields are rejected, including private activity fields, even if the rest of the envelope is valid. The hosted application does not include the activity parser or encryption/decryption code. A build check enforces that boundary. Public JSON is checked in browser memory; it is not uploaded or automatically persisted by the share studio.

A selected goal and the fact it was met are information. Reusing a public milestone or NFT also creates a correlation handle. The hosting provider sees ordinary page requests and connection metadata. Opening an external explorer or requesting wallet operations exposes the usual public wallet/network information to that provider.

The local self-attestation uses a fresh P-256 key and ECDSA/SHA-256 signature. This authenticates consistency of the certificate and knowledge of a transient key, not a person's identity, Garmin issuance, or physical exercise.

The required Groth16 proof establishes knowledge of a salted private distance `d` such that `d >= public goal` and `Poseidon(d,salt,recipient,chainId)` equals the public commitment. Distance is constrained to an unsigned 32-bit integer and the threshold to 1..1,000,000 meters. The public recipient is nonzero uint160 and the chain ID is nonzero uint64; the browser API uses positive safe-integer chain IDs. Changing the public threshold, wallet, chain or commitment invalidates the proof. The browser verifies the proof before exporting or accepting a milestone. Older proofless or unbound milestones are rejected and must be regenerated in the latest local app. The circuit does not parse the source file or authenticate Garmin. A user can choose arbitrary qualifying values. The included parameters come from a single-operator development setup. The code and circuit are unaudited and not suitable for valuable rewards or anti-cheat decisions.

Creating a certificate, encrypting the file and generating a proof require browser computation only. No blockchain gas or platform proving fee is needed. Device energy and performance vary.

## NFT

The minting interface supports Robinhood Chain mainnet and testnet. It uses the visitor's browser wallet; the app never requests a seed phrase, private key, recovery key, token approval, or transfer of ETH beyond the network transaction fee. The contract is nonpayable and charges no mint price. The operator pays for a shared collection deployment on each intended network; runners approve and pay only for their own mints. Current gas estimates and the wallet's final fee preview determine the network cost; no fixed price is promised.

Runners use the site's pinned shared collection and never deploy or enter a collection address. The checked-in `public/nft/shared-collection.json` has no address for either network because no real-network collection deployment has occurred. Minting is disabled until the operator deploys through the separate `/collection-setup.html` page and the maintainer verifies the public deployment record, pins the address, rebuilds and publishes the site. The setup page checks confirmed deployed bytecode; activation from the deployment record also checks the RPC chain and successful matching deployment receipt. Neither step receives activity files or recovery keys.

The contract stores the disclosed goal, randomized proof commitment and SHA-256 digest of the already-public milestone envelope. Each mint includes the public proof and four public signals in transaction calldata. A fixed Groth16 verifier embedded in the collection verifies the proof before any NFT is created; the contract requires the proof recipient to equal the caller and the proof chain to equal the current chain. Verification keys cannot be supplied by the caller or changed by an administrator. The envelope digest is validated and calculated by the browser, not reconstructed by the contract. The digest is not a hash of the GPS file or encrypted archive. It generates the clean geometric SVG and token metadata onchain; there is no image or private-data hosting dependency. The same SVG artwork is available locally. Its track-lane geometry is fixed original artwork and never comes from GPS.

Each run's public milestone mints a separate soulbound token to the calling wallet. A wallet can hold many run NFTs. Tokens are permanently locked, with ERC-5192 recognition: transfers and approvals are disabled, and there is no burn, unlock, recovery or administrator transfer function. Lost-wallet recovery is unavailable. Each NFT's name includes its token ID; its metadata reports the verified numeric statement and explicitly leaves the activity source unverified.

Minting makes the proof, public wallet address, chain, transaction timing, chosen distance threshold, randomized commitment and public envelope digest visible and durable. The exact private distance and salt are not disclosed. Missing, invalid or altered proofs fail even through a direct contract call. The collection rejects reuse of the same commitment even with a new digest, and prevents the same caller from minting an identical public digest twice. Copying a public file cannot mint to a different wallet or chain. This does not establish physical-run uniqueness or source authenticity: a new proof with new randomness can reuse the same activity, and a prover can supply an arbitrary qualifying number. No hash of the original activity file is used for deduplication.

The browser checks the collection's deployed bytecode against the bundled compiler artifact before estimating or sending a mint. The contract uses OpenZeppelin ERC-721. This project and its contract have not undergone an independent security audit. Tests use a disposable local blockchain; real-network deployment and minting require explicit human wallet actions.

## Verification performed

Automated tests cover authenticated encryption roundtrips, tampered ciphertext/nonces, wrong recovery keys/passwords, randomization, strict schemas, the lack of plaintext private fields in public artifacts, real proof verification and tampering, public-bundle threshold/wallet/network binding, mandatory onchain verification and replay rejection, and NFT contract behavior on a disposable local chain. Browser QA checks local encryption/proving, public milestone import, art export, and rejection of private archives. Source inspection and build input checks enforce the private/public module boundaries; restrictive browser policies block external asset/data connections in the local app. The browser tool did not expose a request-level network audit. These checks are evidence about this implementation, not an independent audit or an absolute security guarantee.

References: [Web Crypto AES-GCM](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/encrypt#supported_algorithms), [NIST GCM specification](https://csrc.nist.gov/pubs/sp/800/38/d/final), [snarkjs](https://github.com/iden3/snarkjs), [Robinhood Chain](https://docs.robinhood.com/chain/connecting/).
