import { readFile } from 'node:fs/promises'

const readJson = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'))
const [pkg, lock, manifest] = await Promise.all([
  readJson('../package.json'),
  readJson('../package-lock.json'),
  readJson('../public/manifest.json'),
])

const expected = pkg.version
if (typeof expected !== 'string' || expected.length === 0) {
  throw new Error('package.json must define a version')
}

for (const [source, version] of [
  ['package-lock.json', lock.version],
  ['package-lock.json packages[""]', lock.packages?.['']?.version],
  ['public/manifest.json', manifest.version],
]) {
  if (version !== expected) {
    throw new Error(`${source} version ${version} does not match package.json version ${expected}`)
  }
}

const ref = process.env.GITHUB_REF ?? ''
if (ref.startsWith('refs/tags/v') && ref !== `refs/tags/v${expected}`) {
  throw new Error(`Release tag ${ref.slice('refs/tags/'.length)} does not match version ${expected}`)
}

console.log(`Extension versions match: ${expected}`)
