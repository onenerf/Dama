// Gera index.html único (motor + worker embutidos, sem dependências externas)
const fs = require('fs');
let html = fs.readFileSync(__dirname + '/src/index.src.html', 'utf8');
const eng = fs.readFileSync(__dirname + '/engine.js', 'utf8');
const wk = fs.readFileSync(__dirname + '/src/worker.js', 'utf8');
if (eng.includes('</script')) throw new Error('</script no motor');
html = html.replace('/*__ENGINE__*/', () => eng).replace('/*__WORKER__*/', () => wk);
fs.writeFileSync(__dirname + '/index.html', html);
console.log('index.html', html.length, 'bytes');
