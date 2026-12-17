// Regras da partida e memória do que o adversário não tem
const D = require('../engine.js'), { A, ID } = D;
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FALHOU:', m); } else console.log('ok:', m); };
const T = (a, b) => ID[a][b];
// pontas ambíguas
let g = D.newGame('s7');
[[1,2],[3,3],[4,4],[5,5],[6,6],[0,0],[0,6]].forEach(([a,b]) => A.addMine(g, T(a,b)));
A.start(g, 'me'); A.play(g, 'me', T(1,2));
ok(g.L === 1 && g.R === 2, 'saída 1-2 → pontas 1|2');
let r = A.play(g, 'opp', T(1,2)); ok(!!r.err, 'pedra repetida recusada');
r = A.play(g, 'opp', T(2,1)); ok(!!r.err, 'mesma pedra em outra ordem também');
g = D.newGame('s7'); [[3,5],[3,3],[4,4],[5,5],[6,6],[0,0],[0,6]].forEach(([a,b]) => A.addMine(g, T(a,b)));
A.start(g, 'me'); A.play(g, 'me', T(3,5));
r = A.play(g, 'opp', T(1,3)); ok(r.ok && g.L === 1 && g.R === 5, '1-3 encaixa só no 3 → pontas 1|5');
r = A.play(g, 'me', T(5,5)); ok(r.ok && g.R === 5, 'carroça 5-5');
r = A.play(g, 'opp', T(1,5)); ok(r.need === 'side', '1-5 com pontas 1|5 pergunta a ponta');
r = A.play(g, 'opp', T(1,5), 0); ok(r.ok && g.L === 5 && g.R === 5, 'na ponta do 1 → 5|5');
// passe e "não tem"
r = A.play(g, 'me', T(4,4)); ok(!!r.err, '4-4 não encaixa em 5|5');
r = A.pass(g, 'me'); ok(r.ok, 'sem 5 na mão: passo');
A.pass(g, 'opp'); ok(g.phase === 'over' && g.result.how === 'trancado', 'os dois passaram → trancado');
g = D.newGame('s7'); [[3,5],[3,3],[4,4],[5,5],[6,6],[0,0],[0,6]].forEach(([a,b]) => A.addMine(g, T(a,b)));
A.start(g, 'me'); A.play(g, 'me', T(5,5)); r = A.pass(g, 'me'); ok(!!r.err, 'não é minha vez de passar');
A.pass(g, 'opp'); ok(D.voids(g).join() === '5', 'passou no 5 → não tem 5');
r = A.pass(g, 'me'); ok(!!r.err, 'não posso passar com pedra que encaixa');
// compra no 7 puxando
g = D.newGame('p7'); [[0,0],[1,1],[2,2],[3,3],[4,4],[5,5],[6,6]].forEach(([a,b]) => A.addMine(g, T(a,b)));
A.start(g, 'me'); A.play(g, 'me', T(6,6));
A.draw(g, 'opp', 3); ok(g.oppCount === 10 && g.boneCount === 11, 'comprou 3: 10 pedras, monte 11');
A.play(g, 'opp', T(6,1)); ok(g.events[0].d === 0 && D.voids(g).join() === '6', 'jogou a comprada: as outras 2 compradas também sem 6');
A.play(g, 'me', T(1,1)); A.draw(g, 'opp', 2); A.play(g, 'opp', T(1,2));
ok(g.events[0].d === 1, 'pedra comprada depois pode ter 6 (limite 1)');
// fim por batida e trancado
g = D.newGame('p3'); [[0,0],[0,1],[1,1]].forEach(([a,b]) => A.addMine(g, T(a,b))); A.start(g, 'me');
A.play(g,'me',T(0,0)); A.play(g,'opp',T(0,2)); A.play(g,'me',T(0,1)); A.play(g,'opp',T(2,3)); A.play(g,'me',T(1,1));
ok(g.phase === 'over' && g.result.winner === 'me', 'bati com 3 pedras');
// análise: única jogada vencedora
g = D.newGame('s14');
const mine = [[0,0],[0,1],[0,2],[0,3],[0,4],[0,5],[0,6],[1,1],[1,2],[1,3],[1,4],[1,5],[1,6],[2,2]];
mine.forEach(([a,b]) => A.addMine(g, T(a,b))); A.start(g,'me');
const res = D.analyze(D.engineInput(g), { timeMs: 800 });
ok(res.moves.length === 14 && res.samples === 1, '14 sem puxar: informação perfeita (1 cálculo)');
console.log(bad ? bad + ' falhas' : 'tudo ok'); process.exit(bad ? 1 : 0);
