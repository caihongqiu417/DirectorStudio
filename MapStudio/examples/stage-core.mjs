// Create an isolated, publish-disabled SDK package without copying the editor
// manifest's UI dependencies. Run npm pack inside the new directory afterwards.
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.argv.length !== 3) throw Error('Usage: node examples/stage-core.mjs NEW_DIRECTORY')
const source = fileURLToPath(new URL('../', import.meta.url))
const target = resolve(process.argv[2])
const pkg = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'))
const { name, version, description, type, main, types, exports, engines } = pkg
const files = ['dist/sdk', 'sdk', 'examples/preview.mjs', 'examples/preview.test.mjs', 'docs/SDK接入示例.md']
const dependencies = {}
for (const key of ['simplex-noise', 'zod']) {
  if (!pkg.dependencies[key]) throw Error('Missing SDK dependency ' + key)
  dependencies[key] = pkg.dependencies[key]
}
// A distinct prerelease version avoids two tarballs with the same name/version.
const manifest = {
  name, version: version + '-core.0', private: true, description, type, main, types,
  exports, engines, files, dependencies,
}
await mkdir(target) // Fail before writing if the staging directory already exists.
for (const file of files) {
  await cp(join(source, file), join(target, file), {
    recursive: true, force: false, errorOnExist: true,
    // Keep local engineering handoffs out of the distributable source.
    filter: path => basename(path).toLowerCase() !== 'handoff.md',
  })
}
await writeFile(join(target, 'package.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8')
