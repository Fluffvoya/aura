import { relative, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'

const dist = new URL('./dist/', import.meta.url)
const files = (await readdir(dist, { recursive: true, withFileTypes: true }))
  .filter(file => file.isFile() && file.name !== 'sw.js')
const assets = files.map(file =>
  './' + relative(fileURLToPath(dist), join(file.parentPath, file.name)).replaceAll('\\','/')).sort()
const hash = createHash('sha256')
for (const path of assets) hash.update(path).update(await readFile(new URL(path, dist)))
const template = await readFile(new URL('./worker.js', import.meta.url), 'utf8')
const version = hash.update(template).digest('hex').slice(0, 16)
await writeFile(new URL('sw.js', dist),
  'const version = "aura-shell-' + version + '"\nconst assets = ' + JSON.stringify(assets) + '\n' + template)
