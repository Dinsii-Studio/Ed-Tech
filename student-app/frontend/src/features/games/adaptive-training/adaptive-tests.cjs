
const fs=require("node:fs"),assert=require("node:assert/strict");
const source=fs.readFileSync("DINSII-Shape-Studio.html","utf8").split('<script id="adaptive-engine">')[1].split("</script>")[0];
const engine=Function(source+";return DinsiiAdaptive")();
const {profile,generate,evaluate,adapt,levels}=engine;
let seed=887;
Math.random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
let lures=0;
for(let lv=1;lv<=100;lv++){
 const c=profile(lv).config;
 assert.equal(c.n,[10,25,45,65,82,100].findIndex(end=>lv<=end)+1);
 for(let i=0;i<100;i++){
  const seq=generate(c);let run=0;
  assert.equal(seq.length,c.n+c.trials);
  seq.forEach((turn,t)=>{
   assert.ok(Number.isInteger(turn.tile)&&"CHKLQRST".includes(turn.note));
   run=turn.matches.length?run+1:0;assert.ok(run<=2);
   for(const [key,lane] of [["note","sound"],["tile","position"]]){
    assert.equal(turn.matches.includes(lane),t>=c.n&&turn[key]===seq[t-c.n][key]);
    if(turn.lures.includes(lane)){lures++;assert.ok(!turn.matches.includes(lane));assert.ok([c.n-1,c.n+1].some(lag=>lag>0&&seq[t-lag]?.[key]===turn[key]))}
   }
  });
  for(const lane of ["sound","position"])assert.equal(seq.filter(t=>t.matches.includes(lane)).length,Math.round(c.trials*c.target));
  assert.ok(seq.some(t=>t.matches.length===2));
  const answers=seq.slice(c.n).map(()=>({}));
  assert.equal(evaluate(c,seq,answers.slice(1)),null);
  assert.equal(evaluate(c,seq,[{sound:c.responseMs},...answers.slice(1)]),null);
  assert.equal(evaluate(c,seq,[{unexpected:10},...answers.slice(1)]),null)
 }
}
console.log("100 levels, 10,000 sequences, lure trials",lures);
function simulate(label,start,rounds,behavior){
 let state=profile(start),rows=[],changes=new Set(),maxInterval=0;
 for(let i=0;i<rounds;i++){
  const c=state.config,sequence=generate(c),type=behavior(i);
  const inputs=sequence.slice(c.n).map((turn,j)=>{
   const out={};
   for(const key of ["position","sound"]){
    const target=turn.matches.includes(key);
    if(type==="uneven"&&key==="sound"){if(!target&&j%2===0)out.sound=900;continue}
    if(type==="poor"){if(!target&&j%2===0)out[key]=c.responseMs-150;continue}
    if(target)out[key]=type==="variable"?(j%2?100:c.responseMs-60):400+j%4*12
   }
   return out
  });
  const row={...evaluate(c,sequence,inputs),n:c.n,stage:state.level};
  const next=adapt(state,rows,row);
  const changed=Object.keys(c).filter(k=>c[k]!==next.config[k]);
  assert.ok(changed.length<=1);
  assert.ok(next.level<=100&&next.level>=1&&next.config.n<=6&&next.config.n>=1);
  assert.ok(next.highest>=state.highest&&next.highestN>=state.highestN&&next.mastered>=state.mastered);
  assert.ok(next.config.interval-next.config.responseMs>=300);
  assert.ok(row.xp>=1&&row.xp<=10);
  if(changed.includes("n")){assert.equal(state.cooldown,0);assert.ok(i>=2)}
  if(i<2)assert.ok(next.level<=start);
  rows.push({...row,nextStage:next.level,change:next.change});
  changes.add(next.change);maxInterval=Math.max(maxInterval,next.config.interval);
  state=next
 }
 console.log(label,state.level,state.config.n,state.config.interval,Array.from(changes).join(","));
 return {state,rows,maxInterval}
}
const a=simulate("Beginner",1,8,()=>"poor");assert.equal(a.state.config.n,1);assert.ok(a.state.config.interval>3000);
const b=simulate("Gradual",1,22,i=>i<5?"poor":"perfect");assert.ok(b.state.level>1&&b.state.config.interval<b.maxInterval);
const c=simulate("Fast",1,145,()=>"perfect");assert.equal(c.state.level,100);assert.equal(c.state.config.n,6);assert.ok(c.state.config.interval<3000);
const d=simulate("Inconsistent",35,24,i=>i%2?"poor":"perfect");assert.equal(d.state.level,35);assert.equal(d.state.config.n,3);assert.ok(d.maxInterval<=3000);
const e=simulate("Uneven",11,10,()=>"uneven");assert.equal(e.state.visual.accuracy,100);assert.ok(e.state.auditory.accuracy<75&&e.state.highest===11);
const variable=simulate("Variable RT",1,10,()=>"variable");assert.equal(variable.state.level,1);
const recover=simulate("Recovery",35,3,()=>"poor");assert.equal(recover.state.config.n,2);assert.equal(recover.state.highestN,3);
console.log("PASS")

