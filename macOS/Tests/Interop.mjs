import { generateRecoveryKey, encryptActivityWithKey, decryptActivityWithKey } from "./vault.mjs"
import { strict as assert } from "node:assert"
import { readFileSync, writeFileSync } from "node:fs"
const dir = process.argv[2]
const bytes = readFileSync("Resources/sample-run.tcx")
const name = "Résumé.tcx"
if (process.argv[3] === "create") {
  const key = generateRecoveryKey()
  const vault = await encryptActivityWithKey(bytes, key, name)
  writeFileSync(dir + "/js.json", JSON.stringify(vault))
  writeFileSync(dir + "/js.txt", key)
} else {
  const {name: file, bytes: data} = await decryptActivityWithKey(JSON.parse(readFileSync(dir + "/swift.json")), readFileSync(dir + "/swift.txt","utf8"))
  assert.equal(name, file)
  assert.equal(Buffer.compare(bytes, data), 0)
  console.log("Web vault successfully opened the Swift archive")
}
