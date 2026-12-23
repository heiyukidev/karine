# Packages are deep modules

Each package is a **deep module**: a lot of behaviour behind a small **interface**. Callers and tests cross the same **seam** — the package's **entry points** (its root files). Everything in a subfolder is implementation, hidden from outside.

Copy `example/` (or delete it). `packages/example` is a starter template, not a product package.

```
packages/
  <name>/
    index.ts        ← an entry point (public). Import this from outside.
    client.ts       ← another entry point. Packages may expose SEVERAL.
    lib/            ← implementation: hidden from outside, free to import each other.
    tests/          ← co-located tests + fixtures (a subfolder, so private).
```

Import only through a package's entry points (its root files). Prefer several small entry points over a barrel that re-exports a whole subtree through one `index.ts`.

Run the check: `pnpm lint:boundaries`.

**Entry-point seam.** Code outside a package (app code or another package) may import that package's root files, never anything in its subfolders. Depth lives behind this seam: callers learn the interface, not `lib/`.

**Intra-package freedom.** A package's own files import each other freely. Internal seams stay private to the implementation.

**Tests through the entry points.** Files under `<pkg>/tests/` exercise packages the same way callers do: they may import any package's entry points and their own `tests/` fixtures, never any package's internals (not even their own). The interface is the test surface.

**No cycles.** Packages must not form a dependency cycle. Layering (which packages may depend on which) is a separate concern; add those rules in `.dependency-cruiser.cjs` when you need them.
