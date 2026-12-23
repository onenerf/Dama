#!/bin/sh
# compila o motor para WebAssembly: dama.wasm (uma memória por worker) e dama_mt.wasm (memória compartilhada entre workers)
cd "$(dirname "$0")"
F="--target=wasm32 -O3 -ffast-math -msimd128 -mbulk-memory -ffreestanding -fno-builtin-memset -fno-builtin-memcpy -nostdlib -Wl,--no-entry -Wl,-z,stack-size=524288"
clang $F -Wl,--initial-memory=8388608 -Wl,--max-memory=1073741824 -o dama.wasm dama.c wasm.c || exit 1
clang $F -matomics -Wl,--shared-memory -Wl,--import-memory -Wl,--export=__stack_pointer -Wl,--initial-memory=8388608 -Wl,--max-memory=1073741824 -o dama_mt.wasm dama.c wasm.c || exit 1
ls -la *.wasm | awk '{print $5,$9}'
