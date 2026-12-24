#!/bin/sh
# compila o motor para WebAssembly: dama.wasm (uma memória por worker), dama_sd.wasm (compatível) e dama_mt.wasm (memória compartilhada entre workers)
cd "$(dirname "$0")"
F="--target=wasm32 -O3 -ffast-math -msimd128 -mbulk-memory -ffreestanding -fno-builtin-memset -fno-builtin-memcpy -nostdlib -Wl,--no-entry -Wl,-z,stack-size=524288"
# dama.wasm e dama_mt.wasm usam a instrução de produto escalar (relaxed SIMD, Chrome 114+); dama_sd.wasm é a versão compatível (mesmos resultados)
clang $F -Wl,--initial-memory=25165824 -Wl,--max-memory=1073741824 -o dama_sd.wasm dama.c tb.c wasm.c || exit 1
F="$F -mrelaxed-simd"
clang $F -Wl,--initial-memory=25165824 -Wl,--max-memory=1073741824 -o dama.wasm dama.c tb.c wasm.c || exit 1
clang $F -matomics -Wl,--shared-memory -Wl,--import-memory -Wl,--export=__stack_pointer -Wl,--initial-memory=25165824 -Wl,--max-memory=1073741824 -o dama_mt.wasm dama.c tb.c wasm.c || exit 1
ls -la *.wasm | awk '{print $5,$9}'
