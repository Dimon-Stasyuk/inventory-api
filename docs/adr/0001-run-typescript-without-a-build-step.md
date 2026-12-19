# Run TypeScript directly on Node without a build step

Node 26 runs `.ts` files by stripping their types, so the server runs from `src/` and there is no `dist/` folder. We chose this over compiling with `tsc` and using `tsx` in development because it removes a build step and a dependency, and development and production run the same files.

## Consequences

- Node does not check types. `tsc --noEmit` does, as a separate command locally and in CI.
- Only erasable syntax is allowed: no `enum`, no runtime `namespace`, no constructor parameter properties.
- Relative imports use the `.ts` extension.
- Node 26 or newer is required.
