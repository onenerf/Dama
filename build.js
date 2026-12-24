// Gera index.html único (motor + worker embutidos, sem dependências externas)
const fs = require('fs');
let html = fs.readFileSync(__dirname + '/src/index.src.html', 'utf8');
const eng = fs.readFileSync(__dirname + '/engine.js', 'utf8');
const wk = fs.readFileSync(__dirname + '/src/worker.js', 'utf8');
const b64f = f => fs.readFileSync(__dirname + '/motor/' + f).toString('base64');
const zip = f => require('zlib').deflateSync(fs.readFileSync(__dirname + '/motor/' + f), { level: 9 }).toString('base64');
const wasmJs = fs.readFileSync(__dirname + '/src/wasm.js', 'utf8') + `\n(typeof self !== 'undefined' ? self : this).DAMA_BIN = { wasm: '${b64f('dama.wasm')}', mt: '${b64f('dama_mt.wasm')}', sd: '${b64f('dama_sd.wasm')}', net: '${zip('rede.bin')}', tb: '${zip('finais.bin')}' };\n`;
if (eng.includes('</script')) throw new Error('</script no motor');
const seed = fs.existsSync(__dirname + '/data/memory_seed.json') ? fs.readFileSync(__dirname + '/data/memory_seed.json', 'utf8').trim() : '[]';
html = html.replace('/*__SEED__*/[]', () => seed).replace('/*__ENGINE__*/', () => eng + '\n' + wasmJs).replace('/*__WORKER__*/', () => wk);
fs.writeFileSync(__dirname + '/index.html', html);
console.log('index.html', html.length, 'bytes');
// versão instalável (PWA): manifesto + service worker para uso sem internet
let pwa = html.replace('</title>', '</title>\n<link rel="manifest" href="manifest.webmanifest">\n<link rel="icon" href="icon-192.png">\n<link rel="apple-touch-icon" href="icon-192.png">')
  .replace('</body>', '<script>try{if(\'serviceWorker\' in navigator&&(location.protocol===\'https:\'||location.hostname===\'localhost\')){navigator.serviceWorker.register(\'sw.js\').catch(function(){});var rl=function(){try{if(!window.crossOriginIsolated&&!sessionStorage.getItem(\'dama.rl\')&&!(window.__dama&&window.__dama.st.started)){sessionStorage.setItem(\'dama.rl\',\'1\');location.reload()}}catch(e){}};if(navigator.serviceWorker.controller)rl();else navigator.serviceWorker.addEventListener(\'controllerchange\',rl)}}catch(e){}</script>\n</body>');
fs.writeFileSync(__dirname + '/docs/index.html', pwa);
console.log('docs/index.html', pwa.length, 'bytes');
