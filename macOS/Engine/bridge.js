import { parseRunXml, parseRunFit } from './src/import-run.js'
import { createShareBundle, verifyShareBundle } from './src/share-bundle.js'
import { achievementSvg } from './src/art.js'

// Only the three packaged resources are available to the proof runtime.
// Content security policy separately blocks all outgoing connections.
function bytes(encoded) {
  const binary = atob(encoded)
  const data = new Uint8Array(binary.length)
  for (let i = 0; i < data.length; ++i) data[i] = binary.charCodeAt(i)
  return data
}
let assets = new Map()
globalThis.fetch = async path => {
  if (!assets.has(path)) throw Error("This resource is unavailable offline.")
  return new Response(assets.get(path))
}
globalThis.localMiles = Object.freeze({
  install(files) {
    assets = new Map(Object.entries(files).map(([file, data]) => ["./zk/" + file, bytes(data)]))
    return !!globalThis.crypto?.subtle && !!globalThis.snarkjs?.groth16 && assets.size === 3
  },
  read(input, format) {
    let data = bytes(input)
    try {
      return format === 'FIT' ? parseRunFit(data.buffer) : parseRunXml(new TextDecoder().decode(data), format)
    } finally { data.fill(0) }
  },
  async create(distance, goal, wallet, chain) {
    const result = await createShareBundle(distance, goal, wallet, chain)
    if (!(await verifyShareBundle(result))) throw Error("The milestone could not be verified locally.")
    return { json: JSON.stringify(result, null, 2), svg: achievementSvg(goal) }
  },
  async check(json) {
    const result = JSON.parse(json)
    if (!(await verifyShareBundle(result))) throw Error("This file is not a valid public milestone.")
    return { goal: result.proof.thresholdMeters, wallet: result.proof.recipient, chain: result.proof.chainId }
  }
})
