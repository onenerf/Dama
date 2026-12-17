// Gera domino/index.html (arquivo único, motor embutido) e a versão instalável em docs/domino/
const fs = require('fs'), path = require('path');
let html = fs.readFileSync(path.join(__dirname, 'src/index.src.html'), 'utf8');
const eng = fs.readFileSync(path.join(__dirname, 'engine.js'), 'utf8');
if (eng.includes('</script')) throw new Error('</script no motor');
html = html.replace('/*__ENGINE__*/', () => eng);
fs.writeFileSync(path.join(__dirname, 'index.html'), html);
console.log('domino/index.html', html.length, 'bytes');
const out = path.join(__dirname, '..', 'docs', 'domino');
fs.mkdirSync(out, { recursive: true });
const pwa = html.replace('</title>', '</title>\n<link rel="manifest" href="manifest.webmanifest">\n<link rel="icon" href="icon-192.png">\n<link rel="apple-touch-icon" href="icon-192.png">')
  .replace('</body>', "<script>try{if('serviceWorker' in navigator&&(location.protocol==='https:'||location.hostname==='localhost'))navigator.serviceWorker.register('sw.js').catch(function(){})}catch(e){}</script>\n</body>");
fs.writeFileSync(path.join(out, 'index.html'), pwa);
for (const f of ['manifest.webmanifest', 'sw.js', 'icon.svg', 'icon-192.png', 'icon-512.png']) if (fs.existsSync(path.join(__dirname, 'pwa', f))) fs.copyFileSync(path.join(__dirname, 'pwa', f), path.join(out, f));
console.log('docs/domino/index.html', pwa.length, 'bytes');
