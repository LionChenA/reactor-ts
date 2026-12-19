# Third-Party Notices

`reactor-ts` source code is licensed under the [MIT License](./LICENSE), and its documentation under `docs/` is licensed under [CC-BY-4.0](./docs/LICENSE).

This file lists the third-party open-source packages resolved in the workspace production dependency graph (`bun.lock`) as well as notices applicable to standalone binaries compiled with `bun build --compile`.

## 1. Runtime NPM Dependencies

### `cordis` (`4.0.0-rc.14`)
- **Used by**: `@reactor/core`
- **License**: MIT
- **Copyright**: Copyright (c) 2021-2024 Shigma

### `cosmokit` (`1.8.1`)
- **Used by**: `cordis` (transitive runtime dependency)
- **License**: MIT
- **Copyright**: Copyright (c) 2021-2024 Shigma

### `@standard-schema/spec` (`1.1.0`)
- **Used by**: `cordis` (transitive schema specification package)
- **License**: MIT
- **Copyright**: Copyright (c) 2024 Colin McDonnell, Fabian Hiller, David Blass

Permission is hereby granted, free of charge, to any person obtaining a copy of the above MIT-licensed software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the condition that the above copyright notices and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.

## 2. Standalone Compiled Binaries (`bun build --compile`)

Prebuilt single-file `reactor` executables published on GitHub Releases embed the **Bun** runtime (`oven-sh/bun`):

- **Bun Runtime**: Copyright (c) Oven (`oven-sh/bun`), licensed under the MIT License.
- **Bundled Native Components inside Bun**: Bun's prebuilt executable runtime links components from WebKit / JavaScriptCore (BSD-2-Clause and LGPL-2.0-or-later), BoringSSL (ISC / OpenSSL / BSD-style), mimalloc (MIT), zlib (Zlib), libuv (MIT), and Zig standard library components (MIT). Refer to the upstream `oven-sh/bun` repository license manifest for full native component notices corresponding to the Bun version (`>=1.4.5`) used to build the binary.
