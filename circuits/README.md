# Development wallet-bound distance proof

`distance-threshold-v1-dev.circom` proves knowledge of a private distance and salt such that:

- the distance is an unsigned 32-bit integer, in whole meters;
- the public threshold is between 1 and 1,000,000 meters and the distance meets it;
- the public recipient is a nonzero unsigned 160-bit Ethereum address;
- the public chain ID is a nonzero unsigned 64-bit integer;
- the public commitment is `Poseidon(distanceMeters, salt, recipient, chainId)`.

The public signals, in order, are **`[commitment, thresholdMeters, recipient, chainId]`**, where the last two signals are decimal field elements. The browser bundle also includes a canonical lowercase `0x` recipient address and numeric chain ID. Its API restricts chain IDs to positive safe JavaScript integers, a subset of the circuit's uint64 range. The circuit's public recipient and chain are cryptographically bound to the proof, so changing either invalidates it. The collection must enforce that they equal the minting wallet and current chain, verify the proof, and reject reusing the same commitment.

The proof discloses the recipient, chain, and that the threshold was met. It omits the exact distance, salt, source file, filename, timestamps, route, and other activity details. The browser uses a fresh uniformly random nonzero field salt, so repeated proofs use different commitments. A proof can still be submitted repeatedly unless a contract checks commitment reuse. Fresh proofs of the same activity cannot be recognized as duplicates: the circuit neither authenticates an activity nor establishes physical-run uniqueness.

This statement does **not** establish that Garmin produced the input or that a real run occurred. Anyone can choose a qualifying private distance. FIT/GPX/TCX files are user-controlled input. Wallet and chain binding prevents stealing an existing proof to mint to a different wallet or chain; it does not authenticate the distance source.

## Build and use

Install the pinned project dependencies and Circom 2.2.2, then run:

```sh
node scripts/setup-zk.mjs
npm run compile:nft
npm run build:swarm
npm test
```

Set `CIRCOM_BIN` if the compiler is outside your PATH. The setup script compiles the circuit, creates a 2^12 powers-of-tau setup with fresh OS randomness, contributes separate fresh entropy to the Groth16 circuit key, verifies those artifacts, and exports the final WASM, proving key, verification key, public manifest, and generated `contracts/DistanceVerifier.sol`. The Solidity verifier is the unmodified snarkjs Groth16 template with its GPL-3.0 license preserved; it exposes `Groth16Verifier.verifyProof` with four public signals. The manifest records the verifier source hash as well as circuit and key hashes.

Entropy stays in memory and is never placed in command arguments, environment variables, logs, or published files. Setup intermediates in `work/zk-setup-*` are removed on normal completion and errors. The browser module's verification-key SHA-256 pin updates automatically. Rebuilding parameters changes the pin, invalidates old proofs, and requires recompiling and redeploying the verifier-backed collection.

This procedure is repeatable, not byte-for-byte deterministic: cryptographic parameters require fresh randomness. The included parameters use a **single-operator development trusted setup**, and the circuit, verifier integration, and application are unaudited. A compromised setup can allow forged proofs. Use independently reviewed circuits, application, and contract plus a reviewed multiparty ceremony before a production launch where forged claims have consequences. Local validity checks are not an independent audit.

Browser API in `src/proof.js`:

```js
const bundle = await generateProof(
  10250,
  5000,
  '0x1234567890abcdef1234567890abcdef12345678',
  46630,
);
const valid = await verifyProof(bundle);
```

Load the locally served snarkjs browser bundle before calling these functions. No wallet library or remote service is used by the proof module; the user supplies a public recipient and chain. The prover loads `/zk/distance-threshold-v1-dev.wasm` and `.zkey`. The verifier fetches the fixed local `.vkey.json`, checks its SHA-256 against the compiled-in pin, and rejects verification keys supplied in JSON. Malformed or invalid proofs return `false`; missing or modified verification assets throw an operational error. Serve over HTTPS or localhost for Web Crypto.

The portable `zkstrava-proof/v2` bundle has exactly `schema`, `protocol`, `circuitId`, `commitment`, `thresholdMeters`, `recipient`, `chainId`, `publicSignals`, and `proof`. All duplicated public fields must match the signals exactly. Old unbound v0 proofs are rejected. The browser performs proving locally; only the public proof statement and proof are needed for minting.

Implementation references: [Circom documentation](https://docs.circom.io/), [circomlib circuits](https://github.com/iden3/circomlib), and [snarkjs setup, proving, and verification](https://github.com/iden3/snarkjs).
