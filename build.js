// Gera index.html único (motor + worker embutidos, sem dependências externas)
const fs = require('fs');
let html = fs.readFileSync(__dirname + '/src/index.src.html', 'utf8');
const eng = fs.readFileSync(__dirname + '/engine.js', 'utf8');
const wk = fs.readFileSync(__dirname + '/src/worker.js', 'utf8');
if (eng.includes('</script')) throw new Error('</script no motor');
const seed = fs.existsSync(__dirname + '/data/memory_seed.json') ? fs.readFileSync(__dirname + '/data/memory_seed.json', 'utf8').trim() : '[]';
html = html.replace('/*__SEED__*/[]', () => seed).replace('/*__ENGINE__*/', () => eng).replace('/*__WORKER__*/', () => wk);
fs.writeFileSync(__dirname + '/index.html', html);
console.log('index.html', html.length, 'bytes');
// versão instalável (PWA): manifesto + service worker para uso sem internet
let pwa = html.replace('</title>', '</title>\n<link rel="manifest" href="manifest.webmanifest">\n<link rel="icon" href="icon-192.png">\n<link rel="apple-touch-icon" href="icon-192.png">')
  .replace('</body>', '<script>try{if(\'serviceWorker\' in navigator&&(location.protocol===\'https:\'||location.hostname===\'localhost\'))navigator.serviceWorker.register(\'sw.js\').catch(function(){})}catch(e){}</script>\n</body>');
fs.writeFileSync(__dirname + '/docs/index.html', pwa);
console.log('docs/index.html', pwa.length, 'bytes');
