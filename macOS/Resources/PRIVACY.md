# Local vault and public milestones

Private activity files, names and recovery keys stay on this machine unless you choose a destination that synchronizes or shares them. Selecting an activity leaves its original file untouched. Avoid storing an archive and its key together. The file picker cannot detect every copy or shared folder.

A fresh random 256-bit key protects each new archive. The app uses CryptoKit AES-256-GCM with a random nonce and authenticated format fields. The encrypted payload includes the filename and activity, padded to 64 KiB blocks. Approximate file size remains observable. There is no account or key recovery service.

The offline WebKit process reads activity data in memory to parse the file. It also runs the bundled proof and verification libraries. The app starts no server. Clearing the session or closing the app cannot guarantee forensic erasure of temporary copies, recent file records, backups or files you saved.

The public JSON contains the chosen threshold, public recipient, chain identifier, self-attestation and distance proof. Sharing it links that address to the claim. Do not share a private archive, its key or the original run. Artwork alone cannot verify a milestone.

The circuit uses an unaudited single-operator development setup. A valid proof does not authenticate the source activity, runner, device or route. The Mac app does not send transactions or connect to a wallet.
