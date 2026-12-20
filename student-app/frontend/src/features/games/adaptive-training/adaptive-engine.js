function AdaptiveTraining(){
"use strict";
const stages=[[10,"Foundation"],[25,"Developing"],[45,"Intermediate"],[65,"Advanced"],[82,"Expert"],[100,"Master"]];
const schedule=[
 [5,3000,10],[10,2800,12],[15,3000,12],[20,2800,14],[25,2500,16],
 [30,3000,14],[35,2800,16],[40,2500,18],[45,2300,20],[50,3000,16],
 [55,2800,18],[60,2500,20],[65,2300,20],[70,3000,18],[75,2700,20],
 [82,2400,20],[87,3000,20],[92,2700,20],[96,2400,22],[100,2200,24]
];
const rules={accuracy:90,falseRate:.1,minRecall:.8,spread:.12,window:3,strong:2,minTrials:10,cooldown:3};
const levels=Array.from({length:100},(_,i)=>{
 const level=i+1,band=stages.findIndex(([end])=>level<=end);
 const [,interval,trials]=schedule.find(([end])=>level<=end);
 return {level,stage:stages[band][1],promotion:rules,n:band+1,interval,trials,responseMs:interval-450,
  target:level<=10?.36:level<=45?.33:.30,visual:Math.min(4,Math.floor(i/13)),
  audio:Math.min(4,Math.floor(i/11)),lure:Math.min(4,Math.floor(i/10))}
});
const controls=["n","interval","responseMs","trials","target","visual","audio","lure"];
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const average=a=>a.length?a.reduce((sum,v)=>sum+v,0)/a.length:null;
function profile(level=1){
 const config=Object.fromEntries(controls.map(key=>[key,levels[level-1][key]]));
 return {config,level,highest:level,highestN:config.n,mastered:0,cooldown:0,trend:null,lastDate:null,rounds:0,recommendation:"Watch the square and listen for the letter."}
}
const lanes=["position","sound"];
const keys={position:"tile",sound:"note"};
const pick=a=>a[Math.floor(Math.random()*a.length)];
function masks(c){
 // Bit 1 is position and bit 2 is sound. Both streams have a fixed target budget.
 const targets=clamp(Math.round(c.trials*c.target),3,Math.floor(c.trials*.4));
 const both=Math.max(1,Math.round(targets/3));
 const bag=[...Array(both).fill(3),...Array(targets-both).fill(1),...Array(targets-both).fill(2)];
 const slots=Array(c.trials).fill(0);
 for(let i=0;i<slots.length&&bag.length;i++){
  if(i>=2&&slots[i-1]&&slots[i-2])continue;
  const after=slots.length-i-1;
  if(bag.length>after-Math.floor(after/3)||Math.random()<bag.length/(after+1)){
   slots[i]=bag.splice(Math.floor(Math.random()*bag.length),1)[0]
  }
 }
 if(bag.length)throw Error("Invalid target density");
 return slots
}
function generate(c){
 const slots=masks(c),sequence=[];
 const pools={position:[0,2,4,6,8,1,7,3,5].slice(0,5+c.visual),sound:["H","K","L","R","Q","S","T","C"].slice(0,4+c.audio)};
 for(let i=0;i<c.trials+c.n;i++){
  const prev=sequence[i-c.n],mask=slots[i-c.n]||0;
  const turn={matches:[],lures:[]};
  for(const lane of lanes){
   const key=keys[lane];
   if(mask&(lane==="position"?1:2)){turn[key]=prev[key];turn.matches.push(lane);continue}
   const choices=pools[lane].filter(v=>v!==prev?.[key]);
   const near=[c.n-1,c.n+1].filter(lag=>lag>0&&i>=lag).map(lag=>sequence[i-lag][key]);
   const lure=choices.filter(v=>near.includes(v));
   if(prev&&lure.length&&Math.random()<c.lure*.095){
    turn[key]=pick(lure);turn.lures.push(lane)
   }else turn[key]=pick(choices.filter(v=>!near.includes(v)))
  }
  sequence.push(turn)
 }
 return sequence
}
function stream(){return {hits:0,misses:0,falseAlarms:0,rejections:0,lures:0,lureErrors:0,times:[]}}
function evaluate(c,sequence,inputs){
 if(!Array.isArray(inputs)||inputs.length!==c.trials||c.trials<rules.minTrials||sequence.length!==c.trials+c.n)return null;
 const streams={position:stream(),sound:stream()};
 let dual=0;
 for(let i=0;i<c.trials;i++){
  const turn=sequence[i+c.n],prev=sequence[i],input=inputs[i];
  if(!input||Array.isArray(input)||typeof input!=="object"||Object.keys(input).some(k=>!lanes.includes(k)))return null;
  let clean=true;
  for(const lane of lanes){
   const s=streams[lane],key=keys[lane];
   const target=turn[key]===prev[key],pressed=Object.hasOwn(input,lane);
   if(target!==turn.matches.includes(lane))return null;
   if(pressed&&(!Number.isFinite(input[lane])||input[lane]<0||input[lane]>=c.responseMs))return null;
   if(pressed&&target){s.hits++;s.times.push(input[lane])}
   else if(target)s.misses++;
   else if(pressed)s.falseAlarms++;
   else s.rejections++;
   if(turn.lures.includes(lane)){s.lures++;if(pressed)s.lureErrors++}
   if(pressed!==target)clean=false
  }
  if(clean)dual++
 }
 const times=[];
 for(const s of Object.values(streams)){
  const targets=s.hits+s.misses,other=s.rejections+s.falseAlarms;
  if(targets<2||other<2)return null;
  s.accuracy=100*(s.hits+s.rejections)/c.trials;
  s.falseRate=s.falseAlarms/other;
  s.recall=s.hits/targets;
  s.score=50*(s.recall+1-s.falseRate);
  s.rt=average(s.times);
  times.push(...s.times);delete s.times
 }
 const a=streams.position,b=streams.sound,rt=average(times);
 const spread=times.length>=3?Math.sqrt(average(times.map(t=>((t-rt)/c.interval)**2))):null;
 const consistent=spread!==null&&spread<=rules.spread;
 const worst=Math.min(a.accuracy,b.accuracy),recall=Math.min(a.recall,b.recall);
 const hits=a.hits+b.hits,wrong=a.falseAlarms+b.falseAlarms,miss=a.misses+b.misses;
 const strong=worst>=rules.accuracy&&Math.max(a.falseRate,b.falseRate)<rules.falseRate&&consistent&&recall>=rules.minRecall;
 const grade=worst<50?"recovery":worst<65?"difficult":worst<80?"moderate":worst<90?"good":"excellent";
 return {streams,pa:a.accuracy,sa:b.accuracy,acc:(a.accuracy+b.accuracy)/2,dual:100*dual/c.trials,
  rt,spread,consistent,normalized:rt===null?null:rt/c.interval,grade,strong,recall,score:hits*10,
  xp:1+Math.round(9*2*hits/(2*hits+wrong+miss)),pos:a.hits,snd:b.hits,wrong,miss,
  correctRejections:a.rejections+b.rejections,falseRate:wrong/(wrong+a.rejections+b.rejections),completed:c.trials}
}
function adapt(state,history,row){
 const current=state.config,c={...current};
 const recent=[...history.slice(1-rules.window),row].filter(r=>r.streams&&r.n===current.n&&r.completed>=rules.minTrials);
 const ready=recent.length===rules.window;
 const weak=r=>r.grade==="difficult"||r.grade==="recovery"||r.recall<.4;
 const prior=recent.at(-2);
 const repeated=ready&&weak(row)&&weak(prior);
 const strong=ready&&row.strong&&recent.filter(r=>r.strong).length>=rules.strong&&!recent.some(weak);
 const split=Math.abs(row.pa-row.sa)>=12;
 const focus=row.pa<row.sa?"visual":"audio";
 let level=state.level,mastered=state.mastered;
 let recommendation="Keep practicing at this pace.";
 const alternating=ready&&weak(row)&&prior.strong&&weak(recent[0]);
 if(alternating){
  recommendation="Let's practice a little longer at this pace."
 }else if(weak(row)){
  recommendation="Let's strengthen this skill with a lighter round.";
  if(repeated&&!state.cooldown&&c.n>1){
   c.n--;level=Math.max(1,level-1)
  }else{
   if(prior?.change==="interval"&&c.responseMs<c.interval-350)c.responseMs=Math.min(c.interval-350,c.responseMs+250);
   else if(c.lure>0&&prior&&weak(prior))c.lure--;
   else if(c.interval<4200)c.interval=Math.min(4200,c.interval+200);
   else if(c.responseMs<c.interval-350)c.responseMs=Math.min(c.interval-350,c.responseMs+250);
   else if(c[focus]>0)c[focus]--;
   else if(c.trials>10)c.trials=Math.max(10,c.trials-2);
   if(repeated&&prior.nextStage===prior.stage)level=Math.max(1,level-1)
  }
 }else if(strong&&prior.strong){
  mastered=Math.max(mastered,level);
  level=Math.min(100,level+1);
  const ref=levels[level-1];
  if(c.n<ref.n&&!state.cooldown&&recent.every(r=>r.strong)){
   c.n++;recommendation="Great consistency. Try looking back one more turn."
  }else{
   // Approach the reference one control at a time, preserving room for feedback.
   const steps={responseMs:120,interval:100,trials:2,target:.03,visual:1,audio:1,lure:1};
   const pending=Object.keys(steps).filter(key=>c[key]!==ref[key]);
   const key=pending.find(k=>{
    if(k==="responseMs")return ref[k]<=c.interval-300;
    if(k==="interval")return c.responseMs<=c.interval+clamp(ref[k]-c.interval,-100,100)-300;
    return true
   });
   if(key)c[key]+=clamp(ref[key]-c[key],-steps[key],steps[key]);
   else if(level<100&&c.interval>ref.interval-100&&c.responseMs<=c.interval-400&&row.normalized<.65&&levels[level].interval<ref.interval)c.interval-=100;
   recommendation=level>state.level?"Great consistency. Ready for another challenge?":"Great consistency at the top level."
  }
 }else if(strong&&c.interval>levels[level-1].interval-100&&c.interval>=2350&&c.responseMs<=c.interval-400&&row.normalized<.65){
  c.interval-=100;recommendation="Try a slightly quicker pace."
 }else if(split&&row.grade==="moderate"&&c[focus]>0&&prior?.grade==="moderate"){
  c[focus]--
 }else if(row.grade==="good"&&row.normalized>.75&&c.responseMs<c.interval-300){
  c.responseMs=Math.min(c.interval-300,c.responseMs+100)
 }
 if(split&&!row.strong)recommendation=focus==="audio"?"Let's practice listening for the same letter.":"Let's practice spotting the same square.";
 const change=controls.find(k=>current[k]!==c[k])||"hold";
 return {...state,level,mastered,config:c,highest:Math.max(level,state.highest),highestN:Math.max(c.n,state.highestN),
  cooldown:change==="n"?rules.cooldown:Math.max(0,state.cooldown-1),change,recommendation,
  trend:recent.length>1?row.acc-recent[0].acc:null,visual:row.streams.position,auditory:row.streams.sound,
  dual:row.dual,rt:row.rt,lastDate:row.date,rounds:state.rounds+1}
}
return {levels,profile,generate,evaluate,adapt,rules}
}
const DinsiiAdaptive = AdaptiveTraining();
