// Nonogram solver — make.fun bounty "Build the best nonogram solver,
// 2 December 2026" (nonogram-solver-01-run-20261202).
//
// Faithful TypeScript port of the Python solver at
// ~/workspace/make-fun/nonogram/solver.py (same line DP, propagation,
// line branching, single-cell fallback). No dependencies, Node built-ins
// only. Deterministic: no clock, no randomness, so two runs write the
// same bytes.
//
// I/O (per the kit's starter, kit/RULES.txt and competition.yaml):
//   One run answers a whole set of instances. Instance ids are the
//   directory names under the input dir (i001..i010). For each id it
//   reads <input>/<id>/puzzle.txt and writes
//   <output>/<id>/solution.txt, creating <output>/<id>/ itself.
//   Input/output dirs come from, in order:
//     1. argv:  node main.ts <puzzle.txt> <solution.txt>  (single
//        puzzle, Python-style)  OR  node main.ts <inputDir> <outputDir>
//     2. env:   MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR
//     3. defaults: /input and /output (the harness's mount points)
//   puzzle.txt: "<width> <height>", then one clue line per row, then
//   one per column; a clue line is space-separated block lengths, and
//   an empty row/column is written "0" (a blank line means the same).
//   solution.txt: exactly <height> lines of exactly <width> chars,
//   '#' filled, '.' empty. Prints nothing to stdout.
//
// SUBMISSION NOTE: the harness runs `node /bot/main.ts`, where /bot is
// the repository root, so for submission this file must sit at the
// REPO ROOT as main.ts (not under bot/). The workspace path bot/main.ts
// is just where it was built; copy it to the repo root before pushing.

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Cell states: -1 unknown, 0 empty, 1 filled.
type Grid = number[][];

interface Ctx {
  W: number;
  H: number;
  R: number[][]; // row clues, top to bottom
  C: number[][]; // column clues, left to right
}

// Line DP. For a line of length n with block clues c and known cells k,
// returns [canBeFilled, canBeEmpty] (one boolean per cell) for every
// placement consistent with k, or null when no placement is consistent.
// Forward/backward DP over the blocks; prefix sums make the
// "block fits here" test O(1).
function lineOptions(n: number, c: number[], k: number[]): [boolean[], boolean[]] | null {
  const m = c.length;
  const z: number[] = new Array<number>(n + 1).fill(0);
  for (let i = 0; i < n; i++) z[i + 1] = z[i] + (k[i] === 0 ? 1 : 0);
  // p[i][j]: first j blocks fit in the first i cells.
  const p: boolean[][] = Array.from({ length: n + 1 }, () => new Array<boolean>(m + 1).fill(false));
  p[0][0] = true;
  for (let i = 1; i <= n; i++) {
    p[i][0] = p[i - 1][0] && k[i - 1] !== 1;
    for (let j = 1; j <= m; j++) {
      let v: boolean = p[i - 1][j] && k[i - 1] !== 1;
      const a = c[j - 1];
      if (i >= a && z[i] - z[i - a] === 0) {
        const s = i - a;
        if ((s === 0 && p[0][j - 1]) || (s > 0 && k[s - 1] !== 1 && p[s - 1][j - 1])) v = true;
      }
      p[i][j] = v;
    }
  }
  // s[i][j]: blocks j..m-1 fit in cells i..n-1.
  const s: boolean[][] = Array.from({ length: n + 2 }, () => new Array<boolean>(m + 1).fill(false));
  s[n][m] = true;
  for (let i = n - 1; i >= 0; i--) {
    s[i][m] = s[i + 1][m] && k[i] !== 1;
    for (let j = m - 1; j >= 0; j--) {
      let v: boolean = s[i + 1][j] && k[i] !== 1;
      const a = c[j];
      if (i + a <= n && z[i + a] - z[i] === 0) {
        const e = i + a;
        if ((e === n && s[e][j + 1]) || (e < n && k[e] !== 1 && s[e + 1][j + 1])) v = true;
      }
      s[i][j] = v;
    }
  }
  if (!p[n][m]) return null;
  const F: boolean[] = new Array<boolean>(n).fill(false);
  const E: boolean[] = new Array<boolean>(n).fill(false);
  for (let q = 0; q < n; q++) {
    if (k[q] !== 1) {
      for (let j = 0; j <= m; j++) {
        if (p[q][j] && s[q + 1][j]) { E[q] = true; break; }
      }
    }
    if (k[q] !== 0) {
      let ok = false;
      for (let j = 0; j < m && !ok; j++) {
        const a = c[j];
        const lo = Math.max(0, q - a + 1);
        const hi = Math.min(q, n - a);
        for (let st = lo; st <= hi; st++) {
          if (z[st + a] - z[st] > 0) continue;
          const b = (st === 0 && j === 0) || (st > 0 && k[st - 1] !== 1 && p[st - 1][j]);
          if (!b) continue;
          const e = st + a;
          if ((e === n && j + 1 === m) || (e < n && k[e] !== 1 && s[e + 1][j + 1])) { ok = true; break; }
        }
      }
      if (ok) F[q] = true;
    }
  }
  return [F, E];
}

// Enumerate the placements of one line consistent with k, as 0/1 arrays.
// Returns the list (at most 200 are ever kept), or null when there are
// more than 200 — i.e. the line is too unconstrained to branch on.
function linePlacements(n: number, c: number[], k: number[]): number[][] | null {
  const out: number[][] = [];
  const cur: number[] = new Array<number>(n).fill(0);
  function rec(i: number, pos: number): void {
    if (out.length > 200) return;
    if (i === c.length) {
      for (let t = pos; t < n; t++) if (k[t] === 1) return;
      out.push(cur.slice());
      return;
    }
    const a = c[i];
    for (let st = pos; st < n; st++) {
      let blocked = false;
      for (let t = pos; t < st; t++) if (k[t] === 1) { blocked = true; break; }
      if (blocked) break;
      if (st + a > n) break;
      let bad = false;
      for (let t = st; t < st + a; t++) if (k[t] === 0) { bad = true; break; }
      if (bad) continue;
      if (i < c.length - 1 && st + a < n && k[st + a] === 1) continue;
      for (let t = st; t < st + a; t++) cur[t] = 1;
      rec(i + 1, st + a + 1);
      for (let t = st; t < st + a; t++) cur[t] = 0;
      if (out.length > 200) return;
    }
  }
  rec(0, 0);
  return out.length <= 200 ? out : null;
}

// Propagate line options over all rows and columns until nothing
// changes. Returns false on contradiction, true at a fixed point.
function propagate(ctx: Ctx, g: Grid): boolean {
  for (;;) {
    let changed = false;
    for (let r = 0; r < ctx.H; r++) {
      const res = lineOptions(ctx.W, ctx.R[r], g[r]);
      if (res === null) return false;
      const [F, E] = res;
      for (let q = 0; q < ctx.W; q++) {
        if (F[q] && !E[q] && g[r][q] !== 1) { g[r][q] = 1; changed = true; }
        if (E[q] && !F[q] && g[r][q] !== 0) { g[r][q] = 0; changed = true; }
      }
    }
    for (let t = 0; t < ctx.W; t++) {
      const col: number[] = new Array<number>(ctx.H);
      for (let r = 0; r < ctx.H; r++) col[r] = g[r][t];
      const res = lineOptions(ctx.H, ctx.C[t], col);
      if (res === null) return false;
      const [F, E] = res;
      for (let q = 0; q < ctx.H; q++) {
        if (F[q] && !E[q] && g[q][t] !== 1) { g[q][t] = 1; changed = true; }
        if (E[q] && !F[q] && g[q][t] !== 0) { g[q][t] = 0; changed = true; }
      }
    }
    if (!changed) return true;
  }
}

// Backtracking search. Branch on the whole line (row, then column) with
// the fewest consistent placements; fall back to a single cell in the
// sparsest row. First solution found is returned (puzzles may have
// more than one; any grid satisfying the clues scores).
//
// WORK BUDGET (not in the Python original — see README): one search()
// call is one node. The puzzles this bounty draws are random planted
// grids where propagation leaves almost every cell unknown, and on
// those the search can run for minutes; a run past the 60 s wall earns
// NOTHING on any instance, so a puzzle whose search passes this budget
// is abandoned and answered with its propagated partial grid instead.
// The budget counts work, never the clock, so two runs still write the
// same bytes. Measured: the practice set's solvable puzzles need 2-5
// nodes; the unsolvable-by-this-search ones pass 3,000 nodes in 30 s
// without finishing. Budget 150 nodes/puzzle keeps the worst-case
// whole-set run near ~20 s on this VM.
const SEARCH_NODE_BUDGET = 150;
let searchNodes = 0;
class SearchAborted extends Error {}
function search(ctx: Ctx, g: Grid): Grid | null {
  if (++searchNodes > SEARCH_NODE_BUDGET) throw new SearchAborted();
  if (!propagate(ctx, g)) return null;
  let branch: ['r' | 'c', number] | null = null;
  let branchPlacements: number[][] | null = null;
  for (let r = 0; r < ctx.H; r++) {
    if (g[r].some((v) => v < 0)) {
      const o = linePlacements(ctx.W, ctx.R[r], g[r]);
      if (o && (branchPlacements === null || o.length < branchPlacements.length)) {
        branch = ['r', r];
        branchPlacements = o;
      }
      if (branchPlacements && branchPlacements.length <= 2) break;
    }
  }
  if (!branchPlacements || branchPlacements.length > 10) {
    for (let t = 0; t < ctx.W; t++) {
      const col: number[] = new Array<number>(ctx.H);
      for (let r = 0; r < ctx.H; r++) col[r] = g[r][t];
      if (col.some((v) => v < 0)) {
        const o = linePlacements(ctx.H, ctx.C[t], col);
        if (o && (branchPlacements === null || o.length < branchPlacements.length)) {
          branch = ['c', t];
          branchPlacements = o;
        }
        if (branchPlacements && branchPlacements.length <= 2) break;
      }
    }
  }
  if (branchPlacements && branch !== null) {
    const [kind, idx] = branch;
    for (const placement of branchPlacements) {
      const h: Grid = g.map((row) => row.slice());
      if (kind === 'r') {
        for (let t = 0; t < ctx.W; t++) h[idx][t] = placement[t];
      } else {
        for (let r = 0; r < ctx.H; r++) h[r][idx] = placement[r];
      }
      const z = search(ctx, h);
      if (z !== null) return z;
    }
    return null;
  }
  let cell: [number, number] | null = null;
  let best = 99;
  for (let r = 0; r < ctx.H; r++) {
    const unknown: number[] = [];
    for (let t = 0; t < ctx.W; t++) if (g[r][t] < 0) unknown.push(t);
    if (unknown.length > 0 && unknown.length < best) { best = unknown.length; cell = [r, unknown[0]]; }
  }
  if (cell === null) return g;
  const [r, t] = cell;
  for (const v of [1, 0]) {
    const h: Grid = g.map((row) => row.slice());
    h[r][t] = v;
    const z = search(ctx, h);
    if (z !== null) return z;
  }
  return null;
}

function parseClue(line: string | undefined): number[] {
  if (line === undefined) return [];
  const s = line.trim();
  if (s === '' || s === '0') return [];
  return s.split(/\s+/).map(Number);
}

function solvePuzzle(text: string): string {
  const d = text.split('\n');
  const [W, H] = d[0].trim().split(/\s+/).map(Number);
  const R: number[][] = [];
  for (let i = 0; i < H; i++) R.push(parseClue(d[1 + i]));
  const C: number[][] = [];
  for (let i = 0; i < W; i++) C.push(parseClue(d[1 + H + i]));
  const ctx: Ctx = { W, H, R, C };
  const start: Grid = Array.from({ length: H }, () => new Array<number>(W).fill(-1));
  // One propagation first: its partial grid is the fallback answer if
  // the search is abandoned (or if the puzzle is contradictory).
  let z: Grid | null = null;
  if (propagate(ctx, start)) {
    searchNodes = 0;
    try {
      z = search(ctx, start.map((row) => row.slice()));
    } catch (e) {
      if (!(e instanceof SearchAborted)) throw e;
      z = start; // budget exceeded: answer with the partial grid
    }
  }
  if (z === null) z = Array.from({ length: H }, () => new Array<number>(W).fill(0));
  return z.map((row) => row.map((v) => (v === 1 ? '#' : '.')).join('')).join('\n') + '\n';
}

function solveFile(inPath: string, outPath: string): void {
  const text = readFileSync(inPath, 'utf8');
  writeFileSync(outPath, solvePuzzle(text));
}

function main(): void {
  const args = process.argv.slice(2);
  if (args.length >= 2) {
    const [a, b] = args as [string, string];
    if (existsSync(a) && statSync(a).isDirectory()) {
      // node main.ts <inputDir> <outputDir>
      const I = a;
      const O = b;
      for (const id of readdirSync(I).sort()) {
        if (!statSync(join(I, id)).isDirectory()) continue;
        mkdirSync(join(O, id), { recursive: true });
        solveFile(join(I, id, 'puzzle.txt'), join(O, id, 'solution.txt'));
      }
      return;
    }
    // node main.ts <puzzle.txt> <solution.txt> (single puzzle)
    solveFile(a, b);
    return;
  }
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (const id of readdirSync(I).sort()) {
    if (!statSync(join(I, id)).isDirectory()) continue;
    mkdirSync(join(O, id), { recursive: true });
    solveFile(join(I, id, 'puzzle.txt'), join(O, id, 'solution.txt'));
  }
}

main();
