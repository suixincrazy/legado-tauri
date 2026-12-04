# QuickJS Asyncify JavaScript Build

This is QuickJS Emscripten 0.32.0 compiled to JavaScript with Asyncify. It preserves synchronous source-script calls to asynchronous host functions while avoiding intermittent memory corruption in older WebKit WebAssembly compilation. Each source operation still uses its own runtime, memory limit, interrupt handler and cancellation signal.

Source: [justjake/quickjs-emscripten](https://github.com/justjake/quickjs-emscripten/tree/df4efb9ef2cb25c417ecb57986da462d11b244ed), commit `df4efb9ef2cb25c417ecb57986da462d11b244ed`, including QuickJS `2025-09-13`. Build with the upstream singlefile CJS release Asyncify Makefile, Emscripten `5.0.1`, and its existing `-Oz` flags plus `-s WASM=0`. No runtime limits are removed.

On Linux with Docker, GNU make and Python 3, check out that exact source revision into a clean directory, then run:

```sh
python3 scripts/build-quickjs-asyncify.py /path/to/quickjs-emscripten
```

The script pins the Emscripten Docker image digest and verifies the source revision and output SHA-256 before replacing the vendored file:

```text
61f744ab349e54ee84b3c9c67de56de0f116ffa8d0425bca97dd08fea359dedf  emscripten-module.cjs
```

The FFI and core packages are pinned to 0.32.0. `scripts/patch-quickjs.cjs` keeps async runtime callbacks registered until `QTS_FreeRuntime` has completed, matching the synchronous runtime's cleanup order. SourceRuntime explicitly disposes the runtime after its context because the upstream async context ignores owned runtime lifetimes.

Run `npm test`, `node scripts/check-source-runtime.cjs` and `node scripts/check-rss-debugger.cjs` to verify source contracts, repeated initialization, interruption and cancellation. Browser checks require the corresponding Playwright engine. Native iPhone and iPad checks are separate CI coverage; this build does not by itself establish physical-device acceptance. Generated source is covered by the adjacent MIT license.
