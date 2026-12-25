# zkStrava / Private Miles

A local-first running milestone app with authenticated GPS-file encryption, mandatory browser zero-knowledge distance proofs for minting, clean vector art, and wallet-controlled soulbound run NFTs on Robinhood Chain.

**Privacy priority:** raw activities and recovery keys belong only in the user's local app. The hosted studio accepts only a strict public milestone envelope. It never accepts or decrypts GPS archives. NFT metadata includes a chosen distance goal, randomized distance commitment and a digest of the public envelope, never a hash of the original GPS file.

This repository contains development source. Neither network has an active collection here. The included activity sample is synthetic. The project is unaudited and its single-operator setup is unsuitable for production. Start with [Build and self-host](#build-and-self-host).

## Use the prebuilt local app

Download `zkstrava-local.zip` from the share studio, unzip it, and run `node start-local.mjs` inside the folder (Node 22+). Open the printed `http://127.0.0.1:4174` address. The folder contains every dependency, proof asset, and synthetic sample; no package install, cloud account, internet connection, or wallet connection is required. Creating a mintable milestone requires only the intended public wallet address and network. See `LOCAL_APP.md`.

1. Open one FIT, TCX or GPX activity. It is read and encrypted in the browser.
2. Save the encrypted activity archive. Keep its recovery key in a password manager or separate offline storage. The browser may initially download both into one folder; move the key out of that folder. Never share either with the hosted studio.
3. Choose the distance goal you want to reveal. Paste the public address of the wallet that will mint this NFT and select Robinhood mainnet or testnet. A wallet- and network-bound development ZK proof is mandatory; creating it requires browser computation only, with no gas or platform proving fee.
4. Save the public milestone JSON. Open only this public file in the hosted share studio to check it and save its artwork.
5. Optionally mint a separate soulbound NFT for the run with your own browser wallet. Choose Robinhood mainnet or testnet, connect and switch the wallet, estimate the fee, then confirm the mint. The studio uses the site's shared collection; runners never deploy a contract or enter an address. Minting remains disabled until the operator activates that network's collection.

The archive does not include the recovery key. The public milestone does not include the archive or key. The original Garmin file is not deleted or encrypted in place.

## Build and self-host

Use Node 22 or later and Circom 2.2.2. Set `CIRCOM_BIN` if needed. In a clean checkout, run setup once to create the local development proof files and Solidity verifier. Setup changes the verifier pin in `src/proof.js`. Regeneration invalidates proofs from the previous setup. See [circuit instructions](circuits/README.md).

The build creates a source archive from the project directory. Keep real activities, wallet records, credentials and unrelated files outside the checkout. Check the archive contents before sharing any build.

```sh
npm ci
node scripts/setup-zk.mjs
npm run build:swarm
npm test
npm run local
```

`npm run local` serves the private local vault on loopback port 4174. `npm run dev` serves the public-only studio on loopback port 4173. Neither local server has an upload endpoint. The prebuilt local app can run after disconnecting from the internet.

For Docker, build first, then run `docker compose -f compose.local.yaml up --build`. The container is read-only, drops capabilities, and exposes the app only on `127.0.0.1:4174`. The browser holds all user data; no data volume is needed.

The Swarm build also prepares the fixtures used in the archive and URL tests. It runs the normal build first. For subsequent local builds without those tests, use `npm run build`.

Build outputs include

- `local-dist/`: self-contained private vault, activity parser, encryption, proof generation, artwork, and a read-only localhost server.
- `dist/`: hosted share studio, strict public-envelope verification, artwork, wallet minting, and a separate operator collection-setup page. No GPS parser or decryption module is included.
- `dist/downloads/zkstrava-local.zip`: ready-to-run local app.
- `dist/downloads/zkstrava-source.zip`: source, locked dependency inputs and build instructions. Site identity, credentials, work files and generated output directories are excluded.

The build fails if private activity/decryption code enters the hosted bundle, or wallet code enters the local vault. Both pages use a restrictive content security policy. The local app permits only same-origin proof/asset requests and has no external dependencies at runtime.

## Encryption

The UI uses Web Crypto AES-256-GCM with a fresh random 256-bit key and 96-bit nonce per import, a 128-bit authentication tag, and authenticated format information. Filename, original length and activity bytes are encrypted together and padded to 64 KiB blocks. The archive still discloses a coarse size range. Recovery keys use canonical base64url and are kept separate from the ciphertext. Wrong keys and modified archives fail authentication.

No source can honestly promise that encrypted data is impossible to recover under every circumstance. Key exposure, compromised devices/extensions, a modified application, the original unencrypted Garmin file and memory copies remain relevant. Store the recovery key separately. No automatic browser storage or server persistence is used. Read `PRIVACY.md` for the full threat model and limits.

The password-based v1 helper is retained only for compatibility tests. The UI uses the stronger full-entropy v2 recovery-key mode.

## Public statements and proof limits

A public milestone contains a chosen integer-meter threshold, a fresh random public identifier and P-256 self-attestation, plus a required Groth16 distance proof bound to a public wallet address and network. It contains no exact distance, location, route, filename, timestamp, duration, heart rate, device ID, raw-file hash, ciphertext, or encryption key. Extra fields are rejected. Signatures verify envelope integrity; they do not authenticate a person or a run.

The ZK statement is `Poseidon(privateDistance, privateSalt, recipient, chainId) = publicCommitment` and `privateDistance >= publicThreshold`, with unsigned distance/range checks, a nonzero uint160 recipient and a nonzero uint64 chain ID. The browser API uses positive safe-integer chain IDs. The public signals are `[commitment, thresholdMeters, recipient, chainId]`. It does not prove the distance came from the activity file or Garmin. A user can choose any qualifying private number. The included circuit/keys use a single-operator development trusted setup and are unaudited. They are not suitable for valuable rewards, anti-cheat or origin guarantees. The v1 proof assets and tests live under `circuits/` and `public/zk/`.

## Robinhood NFT

The compiled `PrivateMiles` contract uses OpenZeppelin ERC-721 with ERC-5192 recognition. Each run's public milestone mints a separate token to the caller's wallet; a wallet may hold many run tokens. Tokens are permanently locked: transfers and approvals are disabled, with no burn, unlock, recovery or administrator transfer function. Losing access to the wallet means losing access to its run NFTs.

The contract stores the public goal, randomized commitment and a SHA-256 digest of the canonical public milestone. Every mint must supply a valid Groth16 proof; the fixed verifier is included in the same collection contract and cannot be replaced. It checks that the public threshold matches the NFT goal, the recipient equals the caller, and the chain matches the current chain. Invalid or missing proofs revert even when calling the contract directly. The contract does not parse the envelope or recompute its digest; the browser validates and hashes that public envelope. It discloses a chosen distance threshold, not the exact private distance. SVG art and metadata are generated onchain, with the token ID in each NFT's name. The geometric track lanes never depend on a real GPS trace. Browser-exported and onchain art use the exact same SVG template, checked in tests; the artwork is labeled `SOULBOUND`, and metadata identifies the numeric distance proof as verified while leaving the source unverified.

The studio pins one shared collection for each activated network in `public/nft/shared-collection.json`. Mainnet and testnet currently have no configured address: no real-network collection deployment has been performed. Until activation, runners see the pending setup state and cannot estimate or send a mint.

The contract is nonpayable and charges no mint fee. The operator pays the one-time collection deployment gas; runners pay their own mint gas. Each transaction requires explicit wallet approval and a current fee estimate. The app never requests a seed phrase, wallet private key, recovery key, or token allowance.

The client verifies deployed bytecode against the bundled compiler artifact before minting, and verifies the proof locally before any mint request. The contract rejects the same commitment twice, including when the envelope digest changes. It also rejects an identical public digest twice from the same caller. A copied proof cannot mint to another wallet or chain. This does not establish physical-run uniqueness: creating a fresh proof with new randomness can reuse the same activity, and anyone can choose an arbitrary qualifying private distance. No raw-file hash is used for deduplication. The proof, wallet ownership, transaction timing, goal, randomized commitment and public digest are public onchain. The contract, circuit and setup are unaudited.

### Activate the shared collection

The site operator opens `/collection-setup.html`, connects an injected browser wallet, selects and switches to the intended network, estimates deployment, and explicitly approves the deployment transaction. The page waits for confirmation, checks the deployed bytecode and exports a public deployment record. This record contains no activity data or wallet secrets. The operator page cannot change the site's pinned configuration by itself.

The maintainer verifies and pins the deployment record with:

```sh
npm run configure:collection -- --deployment path/to/shared-deployment.json
npm run build
```

The configuration command checks the RPC chain, runtime bytecode and successful matching deployment receipt before atomically updating the network's address. Publish the rebuilt `dist/` to activate that collection for every runner. Each network needs its own deployment; a testnet deployment does not activate mainnet. Contract deployment and wallet signing are human actions, not development or test automation.

Official network configuration:

| Network | Chain ID | Gas | Public RPC | Explorer |
|---|---:|---|---|---|
| Robinhood Chain | 4663 | ETH | `https://rpc.mainnet.chain.robinhood.com` | `https://robinhoodchain.blockscout.com` |
| Robinhood Chain Testnet | 46630 | Test ETH | `https://rpc.testnet.chain.robinhood.com` | `https://explorer.testnet.chain.robinhood.com` |

Public RPCs are rate limited. A production wallet/provider configuration should use appropriate infrastructure. Fees vary; no fixed “cheap” price is promised. The contract targets Cancun EVM and is compiled with the locked Solidity toolchain. See [Robinhood configuration](https://docs.robinhood.com/chain/connecting/), [contract deployment](https://docs.robinhood.com/chain/deploy-smart-contracts/), and [fees](https://docs.robinhood.com/chain/gas-and-fees/).

## Tests and source

`npm test` covers the parsers, encryption, strict public boundaries, proof verification, shared-collection configuration and the NFT. Install Foundry's `anvil` to run the disposable local-chain test; it is explicitly reported as skipped if unavailable. The test deploys and mints with synthetic local accounts only, checks exact SVG/metadata, soulbound transfer and approval rejection, missing/tampered/replayed proofs, wallet/network/threshold binding, the nonpayable contract, wrong networks and the exact browser minting functions. It stops its local chain afterward.

`npm run compile:nft` regenerates `contracts/PrivateMiles.sol` and the ABI/bytecode artifact from the Solidity template, fixed generated verifier and SVG constants. The verifier is embedded in the downloadable collection source; deploy the `PrivateMiles` contract with no constructor arguments. `node scripts/setup-zk.mjs` regenerates development proof parameters with Circom 2.2.2; this changes the browser verifier pin and Solidity verifier, invalidates existing proofs, and requires recompiling and redeploying the collection. See `circuits/README.md`.

Relevant files: `src/vault.js`, `src/certificate.js`, `src/share-bundle.js`, `src/local-app.js`, `src/share-app.js`, `src/nft.js`, `src/shared-collection.js`, `src/collection-setup.js`, `scripts/configure-shared-collection.mjs`, `src/art.js`, `contracts/`, and `PRIVACY.md`.

No license for the project's original code has been selected. Dependency licenses and notices are preserved; snarkjs/circomlib are GPL-licensed. Garmin's SDK is development-only, used to create synthetic FIT fixtures and never shipped in the runtime app. This independent project is not affiliated with Garmin, Strava, or Robinhood.
