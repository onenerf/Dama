const D = require('../engine.js');
const T = (s) => { const r = D.parseSpeech(s); return { tiles: r.tiles.map(D.name), count: r.count, who: r.who, side: r.side, sideNum: r.sideNum, draw: r.draw, pass: r.pass, inc: r.incomplete }; };
const cases = [
 ['seis e seis, cinco e três, quatro e dois, branco e um, carroça de cinco, 6 4, 2x1', ['6-6','3-5','2-4','0-1','5-5','4-6','1-2']],
 ['ele jogou cinco e três', ['3-5']],
 ['comprou dois e jogou cinco e três', ['3-5'], {count:2, draw:true}],
 ['comprou duas pedras', [], {count:2}],
 ['comprou', [], {draw:true}],
 ['passou', [], {pass:true}],
 ['53', ['3-5']],
 ['sessenta e seis', ['6-6']],
 ['vinte e três', ['2-3']],
 ['quinze', ['1-5']],
 ['cinco e três no cinco', ['3-5'], {sideNum:5}],
 ['cinco e três na ponta do três', ['3-5'], {sideNum:3}],
 ['seis e quatro na direita', ['4-6'], {side:1}],
 ['bucha de branco', ['0-0']],
 ['ás e duque', ['1-2']],
 ['comprei seis e dois', ['2-6'], {who:'me', draw:true, count:null}],
 ['meia e quina', ['5-6']],
 ['6/6 5-5', ['6-6','5-5']],
 ['quatro', [], {inc:true}],
 ['um e um', ['1-1']],
];
let bad = 0;
for (const [s, tiles, extra] of cases) {
  const r = T(s); let ok = JSON.stringify(r.tiles) === JSON.stringify(tiles);
  for (const k in (extra||{})) if (r[k] !== extra[k]) ok = false;
  if (!ok) { bad++; console.log('FALHOU', s, JSON.stringify(r)); }
}
console.log(cases.length - bad + '/' + cases.length + ' frases ok');
process.exit(bad ? 1 : 0);
