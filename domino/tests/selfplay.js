// Partidas simuladas usando só a interface de Partida (como o app faz):
// "eu" jogo com o motor; o adversário joga guloso (pedra mais pesada). Mede vitórias e tempo.
const D = require('../engine.js');
const { A } = D;
function rnd(seed){ let s=Math.imul(seed^0x9E3779B9,0x85EBCA6B)>>>0||1; for(let i=0;i<8;i++){s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;} return ()=>{ s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296; }; }
function play(mode, seed, useEngine, timeMs) {
  const r = rnd(seed), M = D.MODES[mode];
  const deck = [...Array(28).keys()]; for (let i=27;i>0;i--){const j=(r()*(i+1))|0;[deck[i],deck[j]]=[deck[j],deck[i]];}
  let my = deck.slice(0,M.hand), op = deck.slice(M.hand,2*M.hand), bone = M.draw ? deck.slice(2*M.hand) : [];
  const g = D.newGame(mode); my.forEach(t=>A.addMine(g,t));
  let opH = new Set(op); const who0 = seed%2 ? 'me':'opp'; A.start(g, who0);
  let maxMs = 0, sumMs=0, n=0;
  while (g.phase === 'play') {
    if (g.turn === 'me') {
      const inp = D.engineInput(g);
      const t0=Date.now();
      const res = useEngine ? D.analyze(inp,{timeMs, seed: seed*7+n, div: +(process.env.DIV||6)}) : null;
      const dt=Date.now()-t0; maxMs=Math.max(maxMs,dt); sumMs+=dt; n++;
      const mv = D.genMoves(g.my,g.L,g.R);
      if (!mv.length) { if (M.draw && g.boneCount>0) { const t=bone.shift(); A.draw(g,'me',t); } else A.pass(g,'me'); continue; }
      let m = useEngine ? res.moves[0].mv : mv.sort((a,b)=>D.PIPS[b>>1]-D.PIPS[a>>1])[0];
      const x = A.play(g,'me',m>>1,m&1); if(!x.ok) throw new Error(JSON.stringify(x));
    } else {
      let hm=0; opH.forEach(t=>hm|=1<<t);
      let mv = D.genMoves(hm,g.L,g.R);
      if (!mv.length) {
        if (M.draw && bone.length) { let k=0; while(bone.length){const t=bone.shift();k++;opH.add(t); if(D.fits(t,g.L,g.R))break;} A.draw(g,'opp',k); continue; }
        A.pass(g,'opp'); continue;
      }
      mv.sort((a,b)=>D.PIPS[b>>1]-D.PIPS[a>>1]); const m=mv[0];
      opH.delete(m>>1); const x=A.play(g,'opp',m>>1,m&1); if(!x.ok) throw new Error('opp '+JSON.stringify(x));
    }
  }
  // trancado sem informação: resolve com a mão real
  let w = g.result.winner;
  if (w==='?'){ const a=D.pipsOf(g.my); let b=0; opH.forEach(t=>b+=D.PIPS[t]); w=a<b?'me':a>b?'opp':'tie'; }
  return { w, maxMs, avgMs: n? sumMs/n:0 };
}
const N = +(process.argv[2]||60), timeMs = +(process.argv[3]||300);
for (const mode of (process.argv[4]||"p7,s7,s14,p3").split(",")) {
  for (const eng of [false,true]) {
    let W=0,L=0,T=0,mx=0,av=0;
    for (let s=1;s<=N;s++){ const r=play(mode,s,eng,timeMs); if(r.w==='me')W++;else if(r.w==='opp')L++;else T++; mx=Math.max(mx,r.maxMs); av+=r.avgMs; }
    console.log(mode.padEnd(4), eng?'motor ':'guloso', `vitórias ${W}  derrotas ${L}  empates ${T}  (${(100*W/N).toFixed(0)}%)`, eng?`tempo médio ${(av/N).toFixed(0)}ms máx ${mx}ms`:'');
  }
}
