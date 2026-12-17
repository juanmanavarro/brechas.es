import { config } from './config.mjs'
import { execFileSync, spawnSync } from 'node:child_process'
import { createDecipheriv, privateDecrypt, createPublicKey } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import publicKey from '../src/clave.json' with { type: 'json' }

const key = readFileSync(homedir() + '/.config/brechas.es/avisos.pem')
if (createPublicKey(key).export({ format: 'jwk' }).n !== publicKey.n)
  throw Error('La clave privada no corresponde al buzón')
const { namespace } = config
if (!namespace) throw Error('Configura el buzón en config.local.json')
function cf(...args) {
  return execFileSync('cf', ['kv', 'keys', ...args, '--namespace-id', namespace], { encoding: 'utf8' })
}
const entries = []
let cursor
do {
  const args = ['kv', 'keys', 'list', '--prefix', 'aviso-', '--namespace-id', namespace]
  if (cursor) args.push('--cursor', cursor)
  const { stdout, stderr, status, error } = spawnSync('cf', args, { encoding: 'utf8' })
  if (error || status) throw error ?? Error(stderr)
  entries.push(...JSON.parse(stdout))
  cursor = JSON.parse(stderr.match(/^result_info: (.+)$/m)?.[1] ?? '{}').cursor
} while (cursor)
console.log(entries.length + ' avisos en el buzón')
for (const { name } of entries) {
  const payload = Buffer.from(cf('get', name, '--text'), 'base64')
  try {
    const aes = privateDecrypt({ key, oaepHash: 'sha256' }, payload.subarray(0, 384))
    const decipher = createDecipheriv('aes-256-gcm', aes, payload.subarray(384, 396))
    decipher.setAuthTag(payload.subarray(-16))
    const message = Buffer.concat([
      decipher.update(payload.subarray(396, -16)),
      decipher.final(),
    ]).toString()
    console.log('\n' + name)
    console.log(message.replace(/[^\P{C}\n\t]/gu, ''))
  } catch {
    console.error(name + ': aviso ilegible')
  }
}
