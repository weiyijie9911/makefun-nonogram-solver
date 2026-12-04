# makefun-nonogram-solver

Nonogram solver for make.fun — Build the best nonogram solver, 2 December 2026.
Prize $150 total, top 50 paid. Deadline 2026-12-04 20:00 CST.

## Run

```sh
node main.ts
```

One run answers a whole set: it reads `<input>/<id>/puzzle.txt` for each
instance id under the input dir and writes `<output>/<id>/solution.txt`,
creating the output dir itself. Input/output dirs default to `/input`
and `/output`, or pass them as arguments: `node main.ts <inputDir> <outputDir>`.
Single puzzle: `node main.ts <puzzle.txt> <solution.txt>`.

Node 22, TypeScript with erasable syntax only, Node built-ins only.
Deterministic, no clock, no randomness.

Practice set: 4/10 solved (400,000 points), beating the house baseline
of 200,000. Larger random puzzles are answered with the propagated
partial grid within a deterministic 150-node search budget per puzzle,
so the whole set finishes well inside the 60 s wall.
