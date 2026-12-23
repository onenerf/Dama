const D = require('../engine.js');
const e = D.createEngine({ ttBits: 10 });
e.setPosition(D.initialBoard(), 1, 0, null, 0);
// com a lei da maioria (capturar o máximo de peças); conferido por tests/perft_ref.js (gerador independente)
// sem a maioria (regra antiga, captura livre) era 7, 49, 302, 1469, 7482, 37986, 190146
const exp = [7, 49, 302, 1469, 7473, 37628, 187302];
let ok = true;
for (let d = 1; d <= 7; d++) {
  const t = Date.now(); const n = e.perft(d);
  const good = d > 7 ? '' : (n === exp[d - 1] ? 'OK' : 'FALHOU (esperado ' + exp[d - 1] + ')');
  if (d <= 7 && n !== exp[d - 1]) ok = false;
  console.log(`perft ${d}: ${n} ${good} ${Date.now() - t}ms`);
}
process.exit(ok ? 0 : 1);
