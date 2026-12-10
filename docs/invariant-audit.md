# MTab regression and invariant audit

## Performance

Run `node scripts/bench-layout.mjs dcd54a0` from the checkout. The script compares the same inputs against the released layout code and checks equality before timing. Each number is the median per call across five batches on Node 24.

| Workload | Before | After | Speedup |
| --- | ---: | ---: | ---: |
| 22 × 12 cells, 42 icons, unrestricted | 0.00166 ms | 0.00023 ms | 7× |
| 22 × 12 cells, 140 icons, 36% side insets | 0.08045 ms | 0.00027 ms | 295× |
| 56 × 28 cells, 1,090 icons, 36% side insets | 2.26146 ms | 0.00048 ms | 4,672× |
| 120 × 36 cells, 3,250 icons, 36% side insets | 27.75849 ms | 0.00101 ms | 27,537× |

The benchmark covers calculation of the icon-area frame and grid bounds. Vue rendering, browser storage and whole-page latency remain unmeasured. A separate differential run matched the released outputs on 3,000 generated inputs for the icon area and 3,000 for both drag planners.

The change consolidates the two nearest-position searches and skips new snapshot allocations for drops that leave the snapshot untouched. Favicon fallback now lives in its sole consumer, and it uses a single index for progress and exhaustion. The generic storage wrapper shares its read path with direct reads and drops its unused removal API and autosave opt-out. Production source went from 9,665 to 9,578 lines, counting tracked and untracked files under `src` in the working tree. Published settings migrations, worker serialization, storage recovery and display modes still have callers and coverage.

## Invariants and proofs

The proofs below apply to the stated inputs. Property tests exercise finite domains and generated examples. They are executable checks of the arguments.

### Minimum icon-area expansion

For each integer column, intersect fixed blockers with the vertical viewport interval. Sort the intervals by lower endpoint. After processing any prefix, `coveredUntil` is the end of the last counted interval, or the viewport start if every processed interval was empty. The next interval can add only the part after `coveredUntil`, because its start is at least the previous processed start. Adding this suffix counts each blocked cell once, including when rectangles overlap. Column capacity is height minus this union length. Induction over columns makes the prefix difference at two boundaries equal the capacity between them.

Let `C(l, r)` be that capacity for inclusive columns `l` through `r`. Since column capacities are nonnegative, `C` is nondecreasing as either boundary moves outward. For a fixed left boundary, every feasible right boundary wider than the narrowest feasible one scores worse on total expansion. When the left boundary moves outward by one column, the previous narrowest right boundary remains feasible and the new one can only move left or stay fixed. The algorithm therefore examines every candidate that can win. Visiting left boundaries in the original order and comparing expansion, preference cost and imbalance with strict comparisons preserves the original tie order. If every candidate is too small, the whole viewport remains the fallback.

With `W` viewport columns and `B` blockers, capacity calculation is `O(B log B + WB)` and boundary selection is `O(W)`. The previous search could examine `O(W²)` intervals and scan their cells repeatedly.

### Grid placement and snapping

For finite integer grid coordinates and ordered bounds, a candidate at Chebyshev distance `r` from the clamped start is on the top row, the bottom row or a left or right edge of the square at radius `r`. The search visits each in-bounds member of these sets in ascending row and column order. Previous radii contain precisely the smaller distances. The first available origin therefore minimizes `(distance, row, column)`. The largest distance to a boundary covers the whole grid. If there is no available origin, the clamped start is returned.

When each incoming patch has a distinct ID and enough unblocked cells exist after excluding the old positions of moving IDs, applying patches gives one free cell to each. Before patch `i`, previous assignments have consumed exactly `i-1` free cells. The nearest search finds one of those that remain, and insertion consumes it before the next step. This is independent of the requested locations.

For practical integer pixel sizes and an in-bounds cell index `i`, display computes `origin + i × size`. Snapping subtracts the same origin, divides by the same size and rounds to `i`, even with pointer error strictly below half a cell on each axis. Clamping preserves an already in-bounds index.

### Settings and Read Later

- A disjoint settings edit preserves remote values on other JSON leaves if container shapes stay the same and keyed array entries retain their IDs and membership. On a locally unchanged leaf, `mergeChanges` returns the latest value. On a locally changed leaf, the other edit leaves its original value. Applying the rule to children gives the same result in either order by structural induction. Shared leaves, array reordering and deletion of an edited item require separate policies.
- For settings accepted by the coordinate and currency migrations, clamping replaces each negative axis with zero and leaves the other axes unchanged. A legacy currency pair receives both required input fields, the currency widget receives its current dimensions, and the Read Later migration writes its presence marker. After the first pass these triggers are false, so the listed migrations are idempotent.
- Capture merge scans selected rows followed by stored rows. At every step the seen set contains exactly the URLs in the emitted prefix, and a new row is emitted only for an unseen URL. Returning after the limit preserves uniqueness by raw URL, first-occurrence precedence and the size bound. ID uniqueness requires a separate condition on the inputs.
- With unique IDs and URLs and no intervening edits, removing by ID and then restoring returns the same row fields and leaves every other row intact. Restore prepends the recovered row to the underlying storage array. The display uses the retained timestamp when sorting.
- The background mutation queue starts mutation `i+1` after mutation `i` settles, including on rejection. With that worker as the sole writer and successful storage writes, each read sees the previous committed result. The settings direct-storage fallback can race across tabs because each tab performs its own read and write.

### Counterexamples

| Claim | Minimal counterexample |
| --- | --- |
| Blocks never overlap | The sole cell in a 1 × 1 grid already contains a fixed blocker. A second 1 × 1 block falls back to that cell. |
| Settings edits always commute | Starting at note `old`, merging `A` over `B` produces `A`. Reversing them produces `B`. |
| Saving an array permutation preserves user order | Starting at IDs `[a, b]`, a reorder-only patch to `[b, a]` is merged into the existing order `[a, b]`. |
| Decoding Read Later data guarantees unique IDs and at most 50 rows | Two distinct URLs can carry the same ID. A 51-row payload also passes the shape check. The capture merge enforces its own URL and size invariants. |
| Direct settings fallback preserves all independent edits across tabs | If two tabs read revision `r` before either writes, each can compute a different revision-`r+1` snapshot. The later storage write can replace the earlier one. |
| Ancient stored settings always migrate with their custom bookmarks | A v1.0-era object with `searchBarWidth` and a custom bookmark lacks the current `searchBar` object. The current decoder falls back to defaults, as covered by the canonical-schema regression. |

## Historical regressions

The inventory uses the 19 entries in [CHANGELOG.md](../CHANGELOG.md) and the commits it cites. Coverage is limited to history available in this checkout. Both native Windows controls and the real browser XML parser remain untested here. The property checks for those cases cover the CSS contract and upload flow with an injected DOM respectively.

| Recorded regression | Current evidence |
| --- | --- |
| Concurrent Read Later capture lost rows | Concurrent worker test and generated merge, import and undo properties |
| New tabs overwrote each other's settings | Two-tab integration and generated disjoint edits to keyed records |
| Read Later stopped at four pages | Component rendering for queue sizes up to 50 |
| Clicking away lost just-typed notes | Navigation observes persisted text across several input sizes and forms |
| Negative saved coordinates escaped the new grid | Legacy migration property across positive and negative axes |
| Converter input state reset on reload | All supported legacy pairs and both modern input sides |
| Currency dropdown was unreadable on Windows | Explicit light and dark CSS and contrast checks across ten palettes |
| Nested bookmark folders did not open reliably | Generated tree depths and sibling toggle sequences |
| Add icon preview jumped back | Component-level drag preview property across several valid target cells |
| IME confirmation submitted search | Key and composition matrix plus the search component regression |
| GIF animation was lost | MIME, extension and file-size matrix rejects GIF before image I/O |
| Invalid SVG and oversized files broke upload | Injected parser failures and DOM traversal, size boundaries and Unicode serialization |
| Custom uploaded icons were treated as invalid | Data-URL filter bypass and editor preview checks over incomplete and complete inputs |
| Failed favicon lookup produced blank icons | Ordered fallback, exhaustion and reset across different URLs |
| Blank or tiny favicon was accepted | Pixel and image-size matrix, with a bounded sample surface |
| Display and drag used different coordinate origins | Round trips across sampled viewport sizes and every cell in each grid |
| A slow write could overwrite newer layout | Controlled asynchronous writes with up to 12 queued edits |
| Widgets animated a second time after drop | Widget IDs retain the transition override through two simulated frames |
| Old or incomplete settings produced broken bookmarks | Validating recovery across missing and malformed bookmark lists. The old field layout resets to defaults. |
