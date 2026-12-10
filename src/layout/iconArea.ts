import type { GridBounds, GridRect } from './gridLayout'

export const ICON_AREA_MAX_INSET_PERCENT = 40

export type IconAreaFrame = {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

export type IconAreaLayoutInput = {
  viewport: {
    width: number
    height: number
    horizontalPadding: number
    topPadding: number
    bottomPadding: number
  }
  grid: {
    cellSize: number
    originX: number
    originY: number
  }
  insets: {
    leftPercent: number
    rightPercent: number
  }
  requiredCells: number
  blockers: GridRect[]
}

export type IconAreaLayout = {
  requestedFrame: IconAreaFrame
  frame: IconAreaFrame
  requestedGridBounds: GridBounds
  gridBounds: GridBounds
  expandedForCapacity: boolean
}

export function clampIconAreaInset(percent: number): number {
  if (!Number.isFinite(percent)) return 0
  return Math.max(0, Math.min(ICON_AREA_MAX_INSET_PERCENT, percent))
}

/**
 * Convert user-facing screen insets into a pixel frame, then derive the grid
 * cells that fit inside it. The visible frame remains pixel-based; grid
 * snapping is an internal placement detail.
 */
export function calculateIconAreaLayout(input: IconAreaLayoutInput): IconAreaLayout {
  const baseFrame = createFrame(input, 0, 0)
  const requestedFrame = createFrame(
    input,
    clampIconAreaInset(input.insets.leftPercent),
    clampIconAreaInset(input.insets.rightPercent),
  )
  const viewportBounds = gridBoundsWithin(baseFrame, input.grid)
  const requestedGridBounds = gridBoundsWithin(requestedFrame, input.grid)
  const firstColumn = Math.min(viewportBounds.minX, requestedGridBounds.minX)
  const capacity = columnCapacityPrefix(
    { ...viewportBounds, minX: firstColumn, maxX: Math.max(viewportBounds.maxX, requestedGridBounds.maxX) },
    input.blockers,
  )
  const available = (left: number, right: number) => capacity[right - firstColumn + 1] - capacity[left - firstColumn]

  if (available(requestedGridBounds.minX, requestedGridBounds.maxX) >= input.requiredCells) {
    return {
      requestedFrame,
      frame: requestedFrame,
      requestedGridBounds,
      gridBounds: requestedGridBounds,
      expandedForCapacity: false,
    }
  }

  const requestedLeftColumns = requestedGridBounds.minX - viewportBounds.minX
  const requestedRightColumns = viewportBounds.maxX - requestedGridBounds.maxX
  let best: {
    bounds: GridBounds
    expansion: number
    preferenceCost: number
    imbalance: number
  } | null = null

  // A wider right edge cannot win for the same left edge. As the left edge
  // expands, the smallest feasible right edge can only stay put or move left.
  let maxX = viewportBounds.maxX
  for (let minX = requestedGridBounds.minX; minX >= viewportBounds.minX && maxX >= requestedGridBounds.maxX; minX--) {
    if (available(minX, maxX) < input.requiredCells) continue
    while (maxX > requestedGridBounds.maxX && available(minX, maxX - 1) >= input.requiredCells) maxX--

    const leftExpansion = requestedGridBounds.minX - minX
    const rightExpansion = maxX - requestedGridBounds.maxX
    const expansion = leftExpansion + rightExpansion
    const preferenceCost =
      leftExpansion / Math.max(1, requestedLeftColumns) +
      rightExpansion / Math.max(1, requestedRightColumns)
    const imbalance = Math.abs(leftExpansion - rightExpansion)
    if (
      !best ||
      expansion < best.expansion ||
      (expansion === best.expansion && preferenceCost < best.preferenceCost) ||
      (expansion === best.expansion && preferenceCost === best.preferenceCost && imbalance < best.imbalance)
    ) {
      best = { bounds: { ...viewportBounds, minX, maxX }, expansion, preferenceCost, imbalance }
    }
  }

  const gridBounds = best?.bounds ?? viewportBounds
  return {
    requestedFrame,
    frame: frameContainingGrid(requestedFrame, gridBounds, input.grid, baseFrame),
    requestedGridBounds,
    gridBounds,
    expandedForCapacity: true,
  }
}

function createFrame(
  input: IconAreaLayoutInput,
  leftPercent: number,
  rightPercent: number,
): IconAreaFrame {
  const { width, height, horizontalPadding, topPadding, bottomPadding } = input.viewport
  const safeHorizontalPadding = Math.max(0, Math.min(horizontalPadding, width / 2))
  const usableWidth = Math.max(0, width - safeHorizontalPadding * 2)
  const left = safeHorizontalPadding + usableWidth * leftPercent / 100
  const right = width - safeHorizontalPadding - usableWidth * rightPercent / 100
  const top = Math.max(0, Math.min(topPadding, height))
  const bottom = Math.max(top, height - bottomPadding)
  return {
    left,
    top,
    right,
    bottom,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  }
}

function gridBoundsWithin(
  frame: IconAreaFrame,
  grid: IconAreaLayoutInput['grid'],
): GridBounds {
  const { cellSize, originX, originY } = grid
  let minX = Math.max(0, Math.ceil((frame.left - originX) / cellSize))
  let maxX = Math.max(0, Math.floor((frame.right - originX - cellSize) / cellSize))
  let minY = Math.max(0, Math.ceil((frame.top - originY) / cellSize))
  let maxY = Math.max(0, Math.floor((frame.bottom - originY - cellSize) / cellSize))

  if (minX > maxX) {
    minX = Math.max(0, Math.round(((frame.left + frame.right - cellSize) / 2 - originX) / cellSize))
    maxX = minX
  }
  if (minY > maxY) {
    minY = Math.max(0, Math.round(((frame.top + frame.bottom - cellSize) / 2 - originY) / cellSize))
    maxY = minY
  }
  return { minX, minY, maxX, maxY }
}

function columnCapacityPrefix(bounds: GridBounds, blockers: GridRect[]): number[] {
  const end = bounds.maxY + 1
  const height = end - bounds.minY
  const sorted = [...blockers].sort((a, b) => a.gridY - b.gridY)
  const prefix = [0]
  let total = 0
  for (let x = bounds.minX; x <= bounds.maxX; x++) {
    let blocked = 0
    let coveredUntil = bounds.minY
    for (const rect of sorted) {
      if (rect.gridY >= end) break
      if (x < rect.gridX || x >= rect.gridX + rect.gridW) continue
      const start = Math.max(coveredUntil, rect.gridY)
      const stop = Math.min(end, rect.gridY + rect.gridH)
      if (stop <= start) continue
      blocked += stop - start
      coveredUntil = stop
    }
    total += height - blocked
    prefix.push(total)
  }
  return prefix
}

function frameContainingGrid(
  requested: IconAreaFrame,
  bounds: GridBounds,
  grid: IconAreaLayoutInput['grid'],
  limit: IconAreaFrame,
): IconAreaFrame {
  const gridLeft = grid.originX + bounds.minX * grid.cellSize
  const gridRight = grid.originX + (bounds.maxX + 1) * grid.cellSize
  const left = Math.max(limit.left, Math.min(requested.left, gridLeft))
  const right = Math.min(limit.right, Math.max(requested.right, gridRight))
  return {
    ...requested,
    left,
    right,
    width: Math.max(0, right - left),
  }
}
