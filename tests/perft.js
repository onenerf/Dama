const D = require('../engine.js');
const e = D.createEngine({ ttBits: 10 });
e.setPosition(D.initialBoard(), 1, 0, null, 0);
const exp = [7, 49, 302, 1469, 7482, 37986, 190146];
let ok = true;
for (let d = 1; d <= 7; d++) {
  const t = Date.now(); const n = e.perft(d);
  const good = d > 6 ? '' : (n === exp[d - 1] ? 'OK' : 'FALHOU (esperado ' + exp[d - 1] + ')');
  if (d <= 6 && n !== exp[d - 1]) ok = false;
  console.log(`perft ${d}: ${n} ${good} ${Date.now() - t}ms`);
}
process.exit(ok ? 0 : 1);
