import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import ts from 'typescript'

const revision = process.argv[2] ?? 'dcd54a0'
const source = execFileSync('git', ['show', `${revision}:src/layout/iconArea.ts`], {
  cwd: new URL('..', import.meta.url),
  encoding: 'utf8',
})
async function loadLayout(input) {
  const { outputText } = ts.transpileModule(input, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  })
  return (await import('data:text/javascript,' + encodeURIComponent(outputText))).calculateIconAreaLayout
}
const baseline = await loadLayout(source)
const current = await loadLayout(await readFile(new URL('../src/layout/iconArea.ts', import.meta.url), 'utf8'))

const scenarios = [
  ['Normal desktop', 22, 12, 0, 42, 10_000],
  ['Restricted desktop', 22, 12, 36, 140, 1000],
  ['Dense 4K desktop', 56, 28, 36, 1090, 250],
  ['Wide stress case', 120, 36, 36, 3250, 30],
]

function medianTime(fn, input, repetitions) {
  for (let i = 0; i < Math.min(100, repetitions); i++) fn(input)
  const samples = Array.from({ length: 5 }, () => {
    const start = performance.now()
    for (let i = 0; i < repetitions; i++) fn(input)
    return (performance.now() - start) / repetitions
  })
  return samples.sort((a, b) => a - b)[2]
}

console.log(`Median milliseconds per layout, baseline ${revision}`)
for (const [label, columns, rows, inset, requiredCells, repetitions] of scenarios) {
  const input = {
    viewport: { width: columns * 64, height: rows * 64, horizontalPadding: 0, topPadding: 0, bottomPadding: 0 },
    grid: { cellSize: 64, originX: 0, originY: 0 },
    insets: { leftPercent: inset, rightPercent: inset },
    requiredCells,
    blockers: [
      { gridX: 4, gridY: 3, gridW: 3, gridH: 4 },
      { gridX: 12, gridY: 3, gridW: 5, gridH: 3 },
      { gridX: 7, gridY: 5, gridW: 3, gridH: 4 },
    ],
  }
  assert.deepEqual(current(input), baseline(input), label)
  const before = medianTime(baseline, input, repetitions)
  const after = medianTime(current, input, repetitions * (inset ? 5 : 1))
  console.log(`${label}: ${before.toFixed(5)} → ${after.toFixed(5)} ms (${(before / after).toFixed(1)}×)`)
}
