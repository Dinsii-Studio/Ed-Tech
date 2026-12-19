
const engine=DinsiiAdaptive;
const saveKey="dinsii.studio.solo";
let state,sessions,revision,activeRound,storageProblem=false,temporary=null;
function migrate(){
 let old=[];
 try{old=JSON.parse(saved("practice")||"[]")}catch{storageProblem=true}
 const rows=Array.isArray(old)?old.filter(r=>r&&Number.isFinite(r.acc)&&Number.isFinite(r.n)&&Number.isFinite(r.score)&&Number.isFinite(Date.parse(r.date))):[];
 const last=rows.at(-1);
 const convert=v=>{
  const stage=Math.min(18,Math.max(1,v)),band=Math.floor((stage-1)/3);
  const begin=[1,11,26,46,66,83][band],end=[10,25,45,65,82,100][band];
  return begin+Math.floor(((stage-1)%3)*(end-begin+1)/3)
 };
 const p=engine.profile(convert(last?.nextStage||((last?.n||1)-1)*3+1));
 for(const row of rows){
  p.highestN=Math.max(p.highestN,row.n);
  if(row.stage)p.highest=Math.max(p.highest,convert(row.stage));
  if(row.nextStage>row.stage)p.mastered=Math.max(p.mastered,convert(row.stage))
 }
 p.lastDate=last?.date||null;
 return {state:p,sessions:rows,revision:0}
}
function readProgress(){
 if(temporary)return temporary;
 try{
  const raw=localStorage.getItem(saveKey);
  const legacyId=saved("activeLearner")||"default";
  const prior=raw||localStorage.getItem("dinsii.studio.learner."+legacyId);
  if(!prior)return migrate();
  const data=JSON.parse(prior);
  if(!data.state?.config||!Array.isArray(data.sessions))throw Error("Invalid saved history");
  if(!raw)persist(data);
  return data
 }catch{
  storageProblem=true;
  temporary={state:engine.profile(),sessions:[],revision:0,blocked:true};
  return temporary
 }
}
function refreshProgress(){
 const data=readProgress();
 state=data.state;sessions=data.sessions;revision=data.revision;sample=false
}
function persist(record){
 if(temporary?.blocked){temporary={...record,blocked:true};return}
 try{localStorage.setItem(saveKey,JSON.stringify(record));temporary=null;storageProblem=false}
 catch{storageProblem=true;temporary=record}
}
function exclusive(work){return navigator.locks?navigator.locks.request("dinsii-training",work):Promise.resolve().then(work)}
function currentPlan(){return {...state.config,stage:state.level,scored:state.config.trials}}
function nextLevel(){return state.config.n}
function xpOf(r){return r.xp??r.score}
function player(){
 return {xp:sessions.reduce((total,s)=>total+xpOf(s),0),level:state.level,games:sessions.length,best:Math.round(Math.max(0,...sessions.map(s=>s.acc)))}
}
function pathProgress(){
 const c=state.config;
 return `<div class="metrics">${metric("Highest level",state.highest)}${metric("Mastered level",state.mastered||"—")}${metric("Highest N",state.highestN+"-back")}</div><p>${engine.levels[state.level-1].stage} · ${c.trials} scored turns · ${(c.interval/1000).toFixed(2)} s per cue · ${(c.responseMs/1000).toFixed(2)} s to answer</p><p>${state.recommendation}</p>`
}
function nextMessage(){
 return `<p>${state.recommendation} Next up is level ${state.level} · ${state.config.n}-back.</p>`
}
function learningStats(rows){
 const mean=(list,key)=>{
  const values=list.map(r=>r[key]).filter(Number.isFinite);
  return values.length?Math.round(values.reduce((a,b)=>a+b,0)/values.length):null
 };
 const display=(v,u)=>v===null?"—":v+u;
 const recent=rows.slice(-3);
 const trend=recent.length<2?null:Math.round(recent.at(-1).acc-recent[0].acc);
 const days=new Set(rows.map(r=>new Date(r.date).toDateString())).size;
 const history=rows.filter(r=>r.config);
 const changes={n:"Look-back",interval:"Pace",responseMs:"Response time",trials:"Length",visual:"Position options",audio:"Letter options",lure:"Distractors",target:"Target rate",hold:"Practice"};
 return `<div class="metrics">${metric("Position accuracy",display(mean(rows,"pa"),"%"))}${metric("Letter accuracy",display(mean(rows,"sa"),"%"))}${metric("Both decisions correct",display(mean(rows,"dual"),"%"))}${metric("Response time",display(mean(rows,"rt")," ms"))}${metric("Training days",days)}${metric("Recent change",trend===null?"—":(trend>0?"+":"")+trend+" pp")}</div>
 <p>Recent change compares the first and last of up to three games. A training day counts once.</p>
 ${history.length?`<details><summary>Difficulty history</summary>${history.slice().reverse().map(r=>`<div class="historyRow"><b>${new Date(r.date).toLocaleString()}</b><p>Level ${r.stage} · ${r.n}-back · ${r.config.interval} ms · ${r.completed} turns</p><p>${changes[r.change]} · Next level ${r.nextStage}, ${r.nextN}-back</p></div>`).join("")}</details>`:""}`
}
function launchRound(){
 const c=state.config;
 activeRound={revision,config:c,sequence:engine.generate(c),started:Date.now(),settled:false};
 const config={mode:"Dual",n:c.n,trials:c.n+c.trials,stage:state.level,sounds,interval:c.interval,responseMs:c.responseMs,sequence:activeRound.sequence};
 $("#training").srcdoc=FRAME.replace("=CONFIG","="+JSON.stringify(config))
}
async function commitRound(inputs,seconds,interrupted){
 const round=activeRound;
 if(!round||page!=="game"||round.settled)return;
 round.settled=true;
 const result=engine.evaluate(round.config,round.sequence,inputs);
 if(!result||interrupted){
  render("home");app.insertAdjacentHTML("afterbegin",'<p role="status" class="panel">Practice finished. Your level and XP stayed the same because the round was interrupted.</p>');return
 }
 await exclusive(()=>{
  const stored=readProgress();
  if(stored.revision!==round.revision){
   refreshProgress();render("home");app.insertAdjacentHTML("afterbegin",'<p role="status">A newer round was saved in another tab. Play again to use your latest level.</p>');return
  }
  const record={...result,mode:"Dual",date:new Date().toISOString(),started:round.started,stage:state.level,n:round.config.n,config:round.config,
   eligible:true,adaptive:true,trials:round.sequence.length,sec:seconds,
   trialData:round.sequence.map((t,i)=>[t.tile,t.note,t.lures.includes("position"),t.lures.includes("sound"),inputs[i-round.config.n]?.position??null,inputs[i-round.config.n]?.sound??null])};
  const next=engine.adapt(state,stored.sessions,record);
  Object.assign(record,{nextStage:next.level,nextN:next.config.n,change:next.change,nextConfig:next.config});
  const rows=[...stored.sessions,record];
  if(rows.length>100)delete rows[rows.length-101].trialData;
  persist({state:next,sessions:rows,revision:stored.revision+1});
  refreshProgress();render("results")
 })
}

