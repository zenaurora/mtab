import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

const server = await createServer({ appType: 'custom', server: { hmr: false, middlewareMode: true, ws: false } })
test.after(() => server.close())
const { createCanvasGrid } = await server.ssrLoadModule('/src/layout/canvasGrid.ts')
const { calculateIconAreaLayout } = await server.ssrLoadModule('/src/layout/iconArea.ts')
const { createGridSnapshot, findNearestFreePosition, planBlockerDrop, resolveGridPatches } =
  await server.ssrLoadModule('/src/layout/gridLayout.ts')

const unit = { gridW: 1, gridH: 1 }

function cells(bounds) {
  const positions = []
  for (let y = bounds.minY; y <= bounds.maxY; y++) {
    for (let x = bounds.minX; x <= bounds.maxX; x++) positions.push({ gridX: x, gridY: y })
  }
  return positions
}

function fits(rect, gridX, gridY) {
  return gridX >= rect.gridX && gridX < rect.gridX + rect.gridW &&
    gridY >= rect.gridY && gridY < rect.gridY + rect.gridH
}

function layoutOracle(requested, viewport, blockers, required) {
  const capacity = (bounds) => cells(bounds)
    .filter(({ gridX, gridY }) => !blockers.some((rect) => fits(rect, gridX, gridY))).length
  if (capacity(requested) >= required) return requested
  const candidates = []
  for (let minX = requested.minX; minX >= viewport.minX; minX--) {
    for (let maxX = requested.maxX; maxX <= viewport.maxX; maxX++) {
      const bounds = { ...viewport, minX, maxX }
      if (capacity(bounds) < required) continue
      const left = requested.minX - minX
      const right = maxX - requested.maxX
      const preference = left / Math.max(1, requested.minX - viewport.minX) +
        right / Math.max(1, viewport.maxX - requested.maxX)
      candidates.push({ bounds, expansion: left + right, preference, imbalance: Math.abs(left - right) })
    }
  }
  candidates.sort((a, b) => a.expansion - b.expansion || a.preference - b.preference || a.imbalance - b.imbalance)
  return candidates[0]?.bounds ?? viewport
}

test('icon-area expansion matches exhaustive minimum-width placement with the original tie order', () => {
  for (let columns = 2; columns <= 4; columns++) {
    const viewport = { minX: 0, minY: 0, maxX: columns - 1, maxY: 1 }
    const positions = cells(viewport)
    for (let mask = 0; mask < 2 ** positions.length; mask++) {
      const blockers = positions.filter((_, index) => (mask >> index) & 1).map((cell) => ({ ...cell, ...unit }))
      if (mask % 3 === 0) {
        // Overlapping rectangles and rectangles extending past the viewport count only once.
        blockers.push({ gridX: -1, gridY: -1, gridW: 2, gridH: 3 }, { gridX: 0, gridY: 1, gridW: 2, gridH: 2 })
      }
      for (const leftPercent of [0, 25, 40]) {
        for (const rightPercent of [0, 25, 40]) {
          for (let requiredCells = 0; requiredCells <= positions.length + 1; requiredCells++) {
            const layout = calculateIconAreaLayout({
              viewport: { width: columns * 64, height: 128, horizontalPadding: 0, topPadding: 0, bottomPadding: 0 },
              grid: { cellSize: 64, originX: 0, originY: 0 },
              insets: { leftPercent, rightPercent },
              requiredCells,
              blockers,
            })
            assert.deepEqual(layout.gridBounds, layoutOracle(layout.requestedGridBounds, viewport, blockers, requiredCells))
            assert.ok(layout.frame.left >= 0 && layout.frame.right <= columns * 64)
          }
        }
      }
    }
  }
})

test('nearest free cell is the minimum Chebyshev distance with row-major ties', () => {
  const bounds = { minX: 1, minY: 2, maxX: 3, maxY: 4 }
  const positions = cells(bounds)
  for (let mask = 0; mask < 2 ** positions.length; mask++) {
    const occupied = positions.filter((_, index) => (mask >> index) & 1)
    const blocked = occupied.filter((_, index) => index % 2 === 0).map((cell) => ({ ...cell, ...unit }))
    const movable = occupied.filter((_, index) => index % 2 === 1).map((cell, index) => ({ ...cell, id: String(index) }))
    const snapshot = createGridSnapshot(movable, blocked)
    const free = positions.filter((_, index) => !((mask >> index) & 1))
    for (const preferred of positions) {
      const distance = (cell) => Math.max(Math.abs(preferred.gridX - cell.gridX), Math.abs(preferred.gridY - cell.gridY))
      const nearest = [...free].sort((a, b) => distance(a) - distance(b))[0] ?? preferred
      assert.deepEqual(findNearestFreePosition(snapshot, preferred, unit, bounds), nearest)
    }
  }
})

test('display and pointer snapping share the same grid origin across viewport sizes', () => {
  for (const cellSize of [64, 76, 104]) {
    for (let width = 128; width <= 1600; width += 73) {
      for (let height = 128; height <= 1100; height += 97) {
        const grid = createCanvasGrid({
          viewportWidth: width, viewportHeight: height, cellSize,
          padding: { left: 12, right: 24, top: 42, bottom: 16 },
        })
        for (const position of cells(grid.boundsFor())) {
          const pixels = grid.toPixels(position)
          assert.deepEqual(grid.snapPixels({ x: pixels.x + 0.1, y: pixels.y - 0.1 }), position)
        }
      }
    }
  }
})

test('patch placement avoids fixed occupied cells when one free cell remains per placement', () => {
  const bounds = { minX: 0, minY: 0, maxX: 2, maxY: 1 }
  const positions = cells(bounds)
  for (let mask = 0; mask < 2 ** positions.length - 1; mask++) {
    const blocked = positions.filter((_, index) => (mask >> index) & 1).map((cell) => ({ ...cell, ...unit }))
    const plan = positions.slice(blocked.length).map((_, index) => ({ id: String(index), ...positions[0] }))
    const resolved = resolveGridPatches(plan, [], blocked, bounds)
    assert.deepEqual(resolved.map(({ id }) => id), plan.map(({ id }) => id))
    assert.equal(new Set(resolved.map(({ gridX, gridY }) => `${gridX},${gridY}`)).size, plan.length)
    assert.ok(resolved.every(({ gridX, gridY }) => !blocked.some((rect) => fits(rect, gridX, gridY))))
  }
})

test('a saturated one-cell grid is a counterexample to unconditional non-overlap', () => {
  const onlyCell = { gridX: 0, gridY: 0 }
  const bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 }
  const blocker = { ...onlyCell, ...unit }
  const drop = planBlockerDrop(onlyCell, unit, createGridSnapshot([], [blocker]), bounds, bounds)
  assert.deepEqual(drop.position, onlyCell)
  assert.equal(fits(blocker, drop.position.gridX, drop.position.gridY), true)
})
