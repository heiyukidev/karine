// Convex functions read their deployment settings from `process.env`. The web typecheck includes this folder
// without Node's types, so this file brings them in.
/// <reference types="node" />
// Convex typechecks the Vitest modules that use import.meta.glob.
/// <reference types="vite/client" />
