// Packs this repository, installs the tarball in a scratch app outside it, and
// there typechecks and runs the test suite and typechecks the README's
// TypeScript blocks. Pass an Effect version to test against that one.
import { execFileSync } from "node:child_process"
import { cpSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "..")
const { name, devDependencies } = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"))
const app = realpathSync(mkdtempSync(path.join(tmpdir(), "tanstack-charts-effect-")))
const run = (command, args, cwd = app) => execFileSync(command, args, { cwd, stdio: "inherit" })
const writeJson = (file, value) => writeFileSync(path.join(app, file), JSON.stringify(value, null, 2))

const effect = process.argv[2] ?? devDependencies.effect
console.log(`Testing the packed package with effect ${effect} in ${app}`)

run("pnpm", ["pack", "--pack-destination", app], root)
const tarball = readdirSync(app).find((file) => file.endsWith(".tgz"))
const { vite: _, ...dependencies } = devDependencies
writeJson("package.json", {
  name: "consumer",
  private: true,
  type: "module",
  dependencies: { ...dependencies, effect, [name]: `file:./${tarball}` },
})
run("pnpm", ["install", "--strict-peer-dependencies"])

const installed = realpathSync(path.join(app, "node_modules", name))
if (!installed.startsWith(app + path.sep)) throw new Error(`${name} resolved to ${installed}.`)

cpSync(path.join(root, "test"), path.join(app, "test"), { recursive: true })
writeFileSync(
  path.join(app, "vitest.config.ts"),
  `export default { test: { environment: "jsdom", setupFiles: ["test/setup.ts"] } }\n`
)
const snippets = [...readFileSync(path.join(root, "README.md"), "utf8").matchAll(/^```ts\n(.*?)^```/gms)]
if (snippets.length === 0) throw new Error("The README has no TypeScript blocks.")
snippets.forEach(([, code], index) => writeFileSync(path.join(app, `readme-${index + 1}.ts`), code))

const compilerOptions = {
  strict: true,
  exactOptionalPropertyTypes: true,
  noUncheckedIndexedAccess: true,
  noEmit: true,
  skipLibCheck: true,
  target: "ES2022",
  lib: ["ES2022", "DOM", "DOM.Iterable"],
  types: ["node"],
}
for (const [module, moduleResolution] of [["NodeNext", "NodeNext"], ["ESNext", "bundler"]]) {
  console.log(`Typechecking with ${moduleResolution} resolution`)
  writeJson("tsconfig.json", { compilerOptions: { ...compilerOptions, module, moduleResolution } })
  run("pnpm", ["exec", "tsc"])
}
run("pnpm", ["exec", "vitest", "run"])

// Kept on failure, so that the app can be inspected.
rmSync(app, { recursive: true, force: true })
console.log(`${name} works from its tarball.`)
