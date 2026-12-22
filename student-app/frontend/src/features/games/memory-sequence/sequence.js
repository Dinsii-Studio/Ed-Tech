(function () {
'use strict';
const NAMES=['Wave','Spark','Steps','Orbit'], FREQ=[287,462,615,742], BEST='dinsii.memory-sequence.best.v1', SOUND='dinsii.memory-sequence.sound.v1', PROFILE='dinsii.memory-sequence.profile.v1';
const BEE_KEY='dinsii.memory-sequence.bee-tutor.v1';
const LEGACY_BEST='dinsii.classic-simon.best.v1', LEGACY_SOUND='dinsii.classic-simon.sound.v1',MAX_START=100;
const nextPattern=(pattern,rng=Math.random)=>[...pattern,Math.max(0,Math.min(3,Math.floor(rng()*4)))];
const initialPattern=(length,rng=Math.random)=>Array.from({length},()=>nextPattern([],rng)[0]);
const checkTap=(pattern,position,colour)=>colour!==pattern[position]?'miss':position+1===pattern.length?'round':'match';
const flashMs=(round)=>Math.max(440,645-(round-1)*12);
const startNumber=(n)=>Number.isSafeInteger(n)?Math.max(1,Math.min(MAX_START,n)):1;
function levelAfter(start,misses,cleared,ended){
  start=startNumber(start);
  if(cleared>0)return {start:startNumber(Math.max(start,cleared)),misses:0};
  if(!ended||start===1)return {start,misses:0};
  return misses>=1?{start:start-1,misses:0}:{start,misses:1};
}
const dayStart=(d)=>new Date(d.getFullYear(),d.getMonth(),d.getDate());
const addDays=(d,n)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
const dayKey=(d)=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
function parseDay(s){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s||'');if(!m)return null;
  const d=new Date(+m[1],+m[2]-1,+m[3]);
  return dayKey(d)===s?d:null;
}
function getRange(period,kind='week',chosen='',now=new Date()){
  if(period==='all')return {start:null,end:null,unit:'all'};
  const day=period==='pick'?parseDay(chosen):dayStart(now);
  if(!day)return null;
  const unit=period==='pick'?kind:period;
  if(unit==='month')return {unit,start:new Date(day.getFullYear(),day.getMonth(),1),end:new Date(day.getFullYear(),day.getMonth()+1,1)};
  if(unit==='week'){const start=addDays(day,-((day.getDay()+6)%7));return {unit,start,end:addDays(start,7)}}
  return {unit:'today',start:day,end:addDays(day,1)};
}
function filterRuns(rows,r){
  return r?rows.filter(x=>(r.start===null||x.at>=+r.start)&&(r.end===null||x.at<+r.end)):[];
}
function summarize(rows){
  return {games:rows.length,best:rows.reduce((a,b)=>Math.max(a,b.best),0),avg:rows.length?rows.reduce((a,b)=>a+b.best,0)/rows.length:0};
}
function series(rows,r){
  if(!r)return [];
  const list=[...rows].sort((a,b)=>a.at-b.at);
  if(r.unit==='today')return list.map((x,i)=>({label:String(i+1),full:'Game '+(i+1),best:x.best,games:1}));
  const groups=new Map(),fmt=(d)=>d.toLocaleDateString(undefined,{month:'short',day:'numeric'});
  if(r.unit==='week'||r.unit==='month'){
    for(let a=r.start;a<r.end;a=addDays(a,1)){
      const label=r.unit==='week'?a.toLocaleDateString(undefined,{weekday:'short'}):String(a.getDate());
      groups.set(dayKey(a),{label,full:fmt(a),best:null,games:0});
    }
  }
  for(const x of list){
    const d=new Date(x.at);
    const key=r.unit==='all'?dayKey(d).slice(0,7):dayKey(d);
    if(!groups.has(key))groups.set(key,{label:d.toLocaleDateString(undefined,{month:'short',year:'2-digit'}),full:d.toLocaleDateString(undefined,{month:'long',year:'numeric'}),best:null,games:0});
    const g=groups.get(key);g.best=g.best===null?x.best:Math.max(g.best,x.best);g.games++;
  }
  return [...groups.values()];
}
function activitySeries(rows,r){
  if(!r)return [];
  if(r.unit!=='today')return series(rows,r);
  const bins=Array.from({length:8},(_,i)=>{
    const d=new Date(2026,0,1,i*3);
    const label=d.toLocaleTimeString(undefined,{hour:'numeric'});
    return {label,full:label+' onward',games:0,best:null};
  });
  for(const x of rows)bins[Math.floor(new Date(x.at).getHours()/3)].games++;
  return bins;
}
const hasTime=(x)=>Number.isSafeInteger(x.ms)&&x.ms>=0;
function timeSeries(rows,r){
  if(!r)return [];
  const groups=new Map(), list=rows.filter(hasTime).sort((a,b)=>a.at-b.at);
  for(const x of list){
    const d=new Date(x.at), key=r.unit==='today'?x.id:r.unit==='all'?dayKey(d).slice(0,7):dayKey(d);
    const label=r.unit==='today'?d.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}):
      d.toLocaleDateString(undefined,r.unit==='all'?{month:'short',year:'2-digit'}:{month:'short',day:'numeric'});
    if(!groups.has(key))groups.set(key,{label,ms:0,games:0});
    const entry=groups.get(key);entry.ms+=x.ms;entry.games++;
  }
  return [...groups.values()];
}
function sampleRuns(now=new Date()){
  const today=dayStart(now), scores=[2,4,3,7,1,5,0,6,3,8,4,6];
  const times=[31000,53000,44000,91000,18000,68000,12000,76000,39000,105000,49000,81000];
  const dates=Array.from({length:4},(_,i)=>+today+Math.floor((+now-+today)*(i+1)/5));
  for(const days of [1,2,3,5,8,10,13,17,22,28,35,44,57,68,82,94,111,128]){
    const d=addDays(today,-days);
    d.setHours(9+(days%9),days%60);
    dates.push(+d);
  }
  return dates.map((at,i)=>({id:'sample-'+i,at,best:scores[i%scores.length],ms:times[i%times.length],started:1}));
}
function breakdown(rows){
  const bins=[{label:'0 tiles',count:0},{label:'1–3 tiles',count:0},{label:'4–6 tiles',count:0},{label:'7+ tiles',count:0}];
  for(const r of rows)bins[r.best===0?0:r.best<=3?1:r.best<=6?2:3].count++;
  return bins;
}
function duration(ms){
  if(ms>0&&ms<1000)return '<1 sec';
  const sec=Math.round(ms/1000),h=Math.floor(sec/3600),m=Math.floor(sec%3600/60),s=sec%60;
  return h?h+' hr '+m+' min':m?m+' min '+s+' sec':s+' sec';
}
function chartScale(values){
  const top=Math.max(1,...values.filter(Number.isFinite));
  const step=Math.max(1,Math.ceil(top/4));
  return {max:step*4,ticks:[step*4,step*3,step*2,step,0]};
}
// Saved data is checked before use. A timestamp must also be a valid Date (±8.64e15 ms), or toISOString() throws in Stats.
const validRun=(x)=>!!x&&typeof x.id==='string'&&Number.isSafeInteger(x.at)&&Math.abs(x.at)<=8.64e15&&Number.isSafeInteger(x.best)&&x.best>=0&&Number.isSafeInteger(x.started)&&x.started>=1;
const storedBest=(v)=>{const n=Number(v);return Number.isSafeInteger(n)&&n>0?n:0};
if(typeof module!=='undefined'&&module.exports){module.exports={nextPattern,initialPattern,checkTap,flashMs,levelAfter,getRange,filterRuns,summarize,series,activitySeries,chartScale,dayKey,timeSeries,breakdown,duration,sampleRuns,validRun,storedBest};return}
const q=(id)=>document.getElementById(id),pads=[...document.querySelectorAll('.pad')],wait=(ms)=>new Promise(r=>setTimeout(r,ms));
let storageOK=true;
const get=(key)=>{try{return localStorage.getItem(key)}catch{storageOK=false;return null}};
const save=(key,value)=>{try{localStorage.setItem(key,String(value))}catch{storageOK=false}};
let best=storedBest(get(BEST)??get(LEGACY_BEST));
let profile={start:startNumber(best),misses:0,runs:[]};
try{
  const p=JSON.parse(get(PROFILE)||'null');
  if(p && Array.isArray(p.runs)){
    profile={start:startNumber(p.start),misses:p.misses===1?1:0,runs:p.runs.filter(validRun)};
  }
}catch{}
let pattern=[],position=0,score=0,generation=0,press=0,phase='ready',flashing=-1,expected=-1,sound=(get(SOUND)??get(LEGACY_SOUND))==='on',audio;
let clockStart=null,openTourAfterSplash=get(BEE_KEY)!=='seen',beeActive=false,beePractice=false;
let sampleMode=false;const samples=sampleRuns();
let run=null,view='play',period='today',metric='pattern',historyLimit=15,selectedBar=null;
q('periodDate').max=dayKey(new Date());q('periodDate').value=dayKey(new Date());
function status(text){q('status').textContent=text}
const word=(n)=>n===1?'tile':'tiles';
function draw(){
  pads.forEach((pad,i)=>{pad.disabled=beeActive?(!beePractice||beeState!=='tap'):phase!=='input'||view!=='play';pad.classList.toggle('active',beeActive?beePractice&&beeFlash===i:flashing===i);pad.classList.toggle('expected',!beeActive&&expected===i)});
  q('score').textContent=score;q('best').textContent=best;
  q('start').textContent=phase==='ready'?'Start':phase==='over'?'Play again':'Restart';
  q('startHint').hidden=!beeActive&&!['ready','over'].includes(phase);
  q('startHint').textContent='Next game starts at '+profile.start+' '+word(profile.start);
}
function soundUI(){q('soundText').textContent=sound?'Sound on':'Sound off';q('sound').setAttribute('aria-pressed',String(sound))}
function unlock(){if(!sound)return;try{const C=window.AudioContext||window.webkitAudioContext;if(!C)return;audio??=new C();if(audio.state==='suspended')audio.resume().catch(()=>{});}catch{}}
function beep(i,kind){
  if(!sound||!audio||audio.state!=='running')return;
  try{const a=audio.currentTime,osc=audio.createOscillator(),g=audio.createGain();osc.type='sine';const hz=kind==='miss'?147:FREQ[i];
  osc.frequency.setValueAtTime(hz*1.035,a);osc.frequency.exponentialRampToValueAtTime(hz,a+.075);
  const overtone=audio.createOscillator();overtone.frequency.value=hz*1.99;const og=audio.createGain();og.gain.value=.145;overtone.connect(og);og.connect(g);
  g.gain.setValueAtTime(.0001,a);g.gain.exponentialRampToValueAtTime(.057,a+.02);g.gain.exponentialRampToValueAtTime(.0001,a+.21);osc.connect(g);g.connect(audio.destination);osc.start(a);overtone.start(a);osc.stop(a+.22);overtone.stop(a+.22)}catch{}
}
function syncClock(){
  const now=performance.now();
  if(clockStart!==null&&run)run.ms+=Math.max(0,now-clockStart);
  clockStart=run&&view==='play'&&!document.hidden&&!q('tour').open&&!beeActive&&['watch','input','between'].includes(phase)?now:null;
}
function record(ended){
  if(!run)return;
  syncClock();
  const next=levelAfter(run.started,run.initialMisses,score,ended);
  profile.start=next.start;profile.misses=next.misses;
  const idx=profile.runs.findIndex(r=>r.id===run.id);
  const row={id:run.id,started:run.started,at:Date.now(),best:score,ms:Math.round(run.ms)};
  if(idx<0)profile.runs.push(row);else profile.runs[idx]=row;
  save(PROFILE,JSON.stringify(profile));if(view==='stats')renderStats(false);
}
async function watch(){
  const id=++generation;position=0;flashing=-1;expected=-1;
  if(view!=='play'||document.hidden||q('tour').open||beeActive){phase='paused';draw();syncClock();return}
  phase='watch';syncClock();draw();status('Watch the '+pattern.length+' '+word(pattern.length));
  await wait(420);
  for(const color of pattern){
    if(id!==generation)return;
    flashing=color;draw();beep(color);await wait(flashMs(pattern.length-(run?.started??1)+1));
    if(id!==generation)return;
    flashing=-1;draw();await wait(195);
  }
  if(id!==generation)return;
  phase='input';draw();status('Your turn');
}
function start(){
  ++generation;score=0;position=0;clockStart=null;
  run={id:Date.now().toString(36)+'-'+Math.random().toString(36).slice(2),started:profile.start,initialMisses:profile.misses,ms:0};
  pattern=initialPattern(run.started);unlock();watch();
}
function tap(i){
  if(phase!=='input'||view!=='play')return;
  const id=generation,serial=++press;unlock();
  const step=checkTap(pattern,position,i);
  if(step==='miss'){
    ++generation;flashing=-1;expected=pattern[position];phase='over';record(true);draw();
    status('Next was '+NAMES[expected]+'. Try again?');beep(i,'miss');return;
  }
  flashing=i;beep(i);position++;
  if(step==='round'){
    score=pattern.length;if(score>best){best=score;save(BEST,best)}
    phase='between';record(false);draw();status('Correct! '+score+' '+word(score));
    wait(765).then(()=>{if(id===generation&&phase==='between'){pattern=nextPattern(pattern);watch()}});
  }else{draw()}
  wait(165).then(()=>{if(id===generation&&serial===press){flashing=-1;draw()}});
}
function pauseWatch(){
  if(phase==='watch'){++generation;flashing=-1;phase='paused';draw()}
}
function switchView(next){
  if(next===view)return;
  view=next;syncClock();
  if(next==='stats')pauseWatch();
  q('playView').hidden=next!=='play';q('statsView').hidden=next!=='stats';
  for(const [id,target] of [['playTab','play'],['statsTab','stats']]){
    if(next===target)q(id).setAttribute('aria-current','page');else q(id).removeAttribute('aria-current');
  }
  if(next==='stats'){renderStats(true);q('statsHeading').focus({preventScroll:true})}
  else if(phase==='paused'&&!beeActive){watch()}else{draw()}
  window.scrollTo(0,0);
}
function dateRangeLabel(r){
  if(!r)return 'Pick a valid date';
  if(r.unit==='all')return 'All recorded games';
  const f=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric'});
  if(r.unit==='today')return f.format(r.start);
  if(r.unit==='month')return r.start.toLocaleDateString(undefined,{month:'long',year:'numeric'});
  const last=addDays(r.end,-1);
  return f.formatRange?f.formatRange(r.start,last):f.format(r.start)+' to '+f.format(last);
}
function renderStats(reset=true){
  if(reset){historyLimit=15;selectedBar=null;}
  const r=getRange(period,q('periodKind').value,q('periodDate').value);
  const rows=filterRuns(sampleMode?samples:profile.runs,r),sorted=[...rows].sort((a,b)=>b.at-a.at),n=summarize(rows);
  q('periodInput').hidden=period!=='pick';
  for(const b of document.querySelectorAll('[data-period]'))b.setAttribute('aria-pressed',String(b.dataset.period===period));
  q('statsRange').textContent=dateRangeLabel(r);
  q('statsLevel').textContent=sampleMode?'Sample data':'Next start: '+profile.start;
  q('demoToggle').textContent=sampleMode?'Back to my stats':'Show sample data';
  q('demoToggle').setAttribute('aria-pressed',String(sampleMode));
  q('demoLabel').hidden=!sampleMode;
  q('statGames').textContent=n.games;
  q('statBest').textContent=n.games?n.best+' '+word(n.best):'—';
  q('statAvg').textContent=n.games?(Math.round(n.avg*10)/10).toLocaleString():'—';
  renderChart(rows,r);
  q('historyEmpty').hidden=!!n.games;
  const hist=q('statsHistory');hist.replaceChildren();
  for(const game of sorted.slice(0,historyLimit)){
    const li=document.createElement('li'),when=document.createElement('time'),value=document.createElement('strong'),d=new Date(game.at);
    when.dateTime=d.toISOString();when.textContent=d.toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
    value.textContent=game.best+' '+word(game.best);li.append(when,value);hist.append(li);
  }
  q('moreHistory').hidden=sorted.length<=historyLimit;
  q('statsNote').textContent=sampleMode?'These are example games. They don’t affect your scores or starting level.':storageOK?'History is saved on this browser. It doesn’t sync across devices.':'This browser can’t save results. They will be lost when you leave the page.';
}
function el(tag,cls,copy){
  const node=document.createElement(tag);
  if(cls)node.className=cls;if(copy!==undefined)node.textContent=copy;
  return node;
}
function renderChart(rows,r){
  const chart=q('statsChart'),info=q('barDetails'),axis=q('chartAxis'),extra=q('extraChart');
  const activity=metric==='activity',line=metric==='pattern',time=metric==='time';
  for(const b of document.querySelectorAll('[data-metric]'))b.setAttribute('aria-pressed',String(b.dataset.metric===metric));
  const unit=r?.unit==='today'?'per game':r?.unit==='all'?'per month':'per day';
  q('chartTitle').textContent=line?'Longest pattern '+unit:
    activity?(r?.unit==='today'?'Games by time of day':'Games played '+unit):
    time?'Play time '+unit:'How far you got';
  chart.replaceChildren();axis.replaceChildren();extra.replaceChildren();
  chart.classList.toggle('line-chart',line);
  q('chartFrame').hidden=!rows.length||time||metric==='overview';
  q('chartScrollNote').hidden=true;extra.hidden=true;
  if(!rows.length){info.textContent='No games to chart in this period.';return}
  if(time){
    const entries=timeSeries(rows,r);
    if(!entries.length){info.textContent='Play time wasn’t tracked for these games. It’ll appear after your next recorded game.';return}
    const max=entries.reduce((n,x)=>Math.max(n,x.ms),1),sum=entries.reduce((n,x)=>n+x.ms,0);
    const older=rows.filter(x=>!hasTime(x)).length;
    info.textContent=duration(sum)+' of recorded play. '+(older?older+' older '+(older===1?'game has':'games have')+' no timing data.':'Includes watching and tapping, not breaks away from the game.');
    const list=el('ol','time-chart');
    for(const {label,ms} of entries){
      const row=el('li'), track=el('div','time-track'), fill=el('span');
      track.setAttribute('aria-hidden','true');fill.style.width=100*ms/max+'%';track.append(fill);
      row.append(el('span','time-label',label),el('strong','time-value',duration(ms)),track);list.append(row);
    }
    extra.append(list);extra.hidden=false;return;
  }
  if(metric==='overview'){
    info.textContent='Each game is grouped by its longest completed pattern.';
    const strip=el('div','result-strip'),legend=el('ul','result-legend');
    strip.setAttribute('aria-hidden','true');
    for(const [i,{label,count}] of breakdown(rows).entries()){
      const pct=Math.round(100*count/rows.length);
      if(count){
        const segment=el('span','result-'+i);
        segment.style.flexGrow=count;
        segment.textContent=pct>=17?pct+'%':'';strip.append(segment);
      }
      const row=el('li'),key=el('span','result-key result-'+i);
      key.setAttribute('aria-hidden','true');
      row.append(key,el('span',null,label),el('strong',null,count+' '+(count===1?'game':'games')+' · '+(count&&pct===0?'<1':pct)+'%'));legend.append(row);
    }
    extra.append(strip,legend);extra.hidden=false;return;
  }
  info.textContent=line?'Higher dot = longer pattern. Tap a date or dot for details.':'Taller bar = more games. Tap a bar for the count.';
  const points=activity?activitySeries(rows,r):series(rows,r);
  const value=c=>activity?c.games:c.best,scale=chartScale(points.map(value));
  for(const v of scale.ticks)axis.append(el('span',null,v));
  for(const [i,c] of points.entries()){
    const v=value(c),missing=v===null, height=105*v/scale.max;
    const col=el('button','bar');col.type='button';
    col.dataset.metric=metric;col.setAttribute('aria-pressed',String(i===selectedBar));
    const label=r.unit==='today'&&line?'#'+c.label:c.label;
    const desc=c.full+': '+(missing?'no games':activity?v+(v===1?' game':' games'):v+' '+word(v)+(r.unit==='today'?'':' · '+c.games+(c.games===1?' game':' games')));
    col.setAttribute('aria-label',desc);
    const core=el('span','bar-core'),marker=el('span',activity?'bar-fill':'line-dot');
    if(activity)marker.style.height=Math.max(3,Math.round(height))+'px';
    else if(!missing){
      marker.style.bottom=height+'px';
      const previous=points[i-1]?.best;
      if(Number.isFinite(previous)){
        const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),link=document.createElementNS(ns,'line');
        svg.setAttribute('aria-hidden','true');svg.setAttribute('viewBox','0 0 100 105');svg.setAttribute('preserveAspectRatio','none');svg.classList.add('line-link');
        link.setAttribute('x1','0');link.setAttribute('x2','100');link.setAttribute('y1',105-105*previous/scale.max);link.setAttribute('y2',105-height);
        link.setAttribute('vector-effect','non-scaling-stroke');svg.append(link);core.append(svg);
      }
    }
    const val=el('span','bar-value',missing?'':v);
    if(line)val.style.bottom=(height+7)+'px';
    core.append(val);if(!missing)core.append(marker);col.append(core,el('span','bar-label',label));
    col.addEventListener('click',()=>{selectedBar=i;for(const other of chart.querySelectorAll('button'))other.setAttribute('aria-pressed','false');col.setAttribute('aria-pressed','true');info.textContent=desc});
    chart.append(col);if(i===selectedBar)info.textContent=desc;
  }
  q('chartScrollNote').hidden=chart.scrollWidth<=chart.clientWidth+2;
}
const tourPattern=[0,1];
let tourPhase='guide',tourPos=0,tourToken=0;
const tourPads=pads.map((pad,i)=>{
  const clone=pad.cloneNode(true);clone.removeAttribute('aria-keyshortcuts');
  clone.querySelector('kbd').remove();
  clone.addEventListener('click',()=>tourTap(i));
  q('tourTiles').append(clone);return clone;
});
const beeStops=[
  ['#start','Start here','Try the highlighted Start button to move to practice. In a real game, Restart begins a new game. After a mistake, you’ll see Play again.'],
  ['.pads','Watch, then copy','I’ll light two of these tiles. Wait for “Your turn,” then tap them in the same order. You can also use keys 1–4.'],
  ['.scores','Score and Best','Score is the longest pattern you finished in this game. Best is your record on this browser. A correct round adds one tile.'],
  ['#startHint','Your next starting level','The game starts at a length you’ve already shown you can do. Miss the opening pattern twice and it starts one tile shorter next time.'],
  ['#sound','Sound is up to you','Tap here to turn tile sounds on or off. The symbols and lights work either way.'],
  ['#statsTab','Check your progress','Tap the highlighted Stats button to explore example results. In a real game, tap Play to return to the board.'],
  ['.periods','Choose a time range','See Today, This week, or All time. Use Pick dates to choose a past week or month.','stats'],
  ['.trend-switch','Explore different charts','Tiles shows your longest patterns. Games counts when you played. Time tracks play time. Overview groups games by score. Tap a point or bar to see its value.','stats'],
  ['#demoToggle','Try the example scores','These are sample results. Choose Back to my stats here to see your own. Sample games never affect your score or difficulty.','stats'],
  ['.attempts h3','Review past games','Game history shows when you played and the longest pattern you finished in each game. Your results stay in this browser.','stats'],
  ['#helpTab','Find me again','Open How to play, then Start tutor to see this tour again. For a short refresher, choose Quick practice.']
];
let beeIndex=0,beePrevious,beeFocus,beeToken=0;
let beeLanding=null,beeFlightAnimation=null,beeTakeoff=false;
let beeGesture=null,beeVoiceTimer;
const beeActs={
  welcome:[[0,0,-5,1],[1,-11,9,1.05],[0,-5,-6,1],[0,0,0,1]],
  teach:[[0,0,0,1],[2,-5,-8,1.02],[3,2,8,1],[1,-3,-4,1],[0,0,0,1]],
  watch:[[0,0,0,1],[4,-2,12,1.03],[3,1,8,1.02],[0,0,0,1]],
  prompt:[[0,0,1,1],[2,-8,-6,1.04],[4,0,8,1.02],[0,0,0,1]],
  retry:[[0,0,0,1],[-2,7,-10,.97],[-1,2,-4,1],[1,-4,6,1.02],[0,0,0,1]],
  right:[[0,0,0,1],[0,-7,-7,1.03],[0,2,9,1.01],[0,0,0,1]],
  cheer:[[0,0,0,1],[-5,-9,-13,1.04],[3,-20,17,1.12],[8,-11,8,1.05],[3,1,-6,1],[0,0,0,1]],
  finish:[[0,0,0,1],[5,-9,-12,1.04],[9,-5,11,1],[4,-9,-8,1.03],[0,0,0,1]]
};
function beeMood(mood){
  const sprite=q('beeFlight'),face=sprite.querySelector('.bee-gesture');
  clearTimeout(beeVoiceTimer);beeGesture?.cancel();beeGesture=null;
  sprite.dataset.mood=mood;
  const speaking=['welcome','teach','prompt','finish'].includes(mood);
  sprite.dataset.speaking=String(speaking);
  if(speaking)beeVoiceTimer=setTimeout(()=>{sprite.dataset.speaking='false'},2100);
  if(matchMedia('(prefers-reduced-motion: reduce)').matches||typeof face.animate!=='function')return;
  const direction=Number(sprite.style.getPropertyValue('--bee-facing'))||1;
  const frames=beeActs[mood].map(([x,y,a,s])=>({transform:'translate('+x*direction+'px,'+y+'px) rotate('+a*direction+'deg) scale('+s+')'}));
  const ms=mood==='cheer'?870:mood==='finish'?810:mood==='teach'?730:570;
  beeGesture=face.animate(frames,{duration:ms,easing:'ease-in-out'});
}


let beeFlash=-1,beeTapAt=0,beeState='idle';
const beePattern=[0,1];
function startBee(){
  if(beeActive)return;
  beeFocus=document.activeElement;
  beePrevious={view,period,metric,sampleMode,message:q('status').textContent};
  beeActive=true;beeIndex=0;beeLanding=null;
  pauseWatch();syncClock();
  q('beeGuide').hidden=false;
  goBee();
}
function closeBee(){
  if(!beeActive)return;
  resetBeePractice();
  beeActive=false;clearTimeout(beeVoiceTimer);beeGesture?.cancel();beeGesture=null;beeFlightAnimation?.cancel();beeFlightAnimation=null;q('beeGuide').hidden=true;q('gameApp').inert=false;
  save(BEE_KEY,'seen');
  ({period,metric,sampleMode}=beePrevious);
  if(beePrevious.view!==view)switchView(beePrevious.view);
  else if(view==='stats')renderStats(true);
  if(phase==='paused'&&view==='play')watch();else draw();
  syncClock();
  const fallback=beePrevious.view==='stats'?q('statsTab'):q('start');
  const target=beeFocus?.id&&beeFocus.getClientRects().length?beeFocus:fallback;
  target.focus({preventScroll:true});
}
function resetBeePractice(){
  ++beeToken;beePractice=false;beeState='idle';beeFlash=-1;
  if(beePrevious)status(beePrevious.message);
}
function goBee(){
  resetBeePractice();beeTakeoff=true;
  const [selector,title,copy,page='play']=beeStops[beeIndex];
  if(page==='stats'){sampleMode=true;period='today';metric='pattern'}
  if(page!==view)switchView(page);else if(page==='stats')renderStats(true);
  draw();
  q('gameApp').inert=!beeAction();
  q('beeCount').textContent=(beeIndex+1)+' of '+beeStops.length;
  q('beeTitle').textContent=title;q('beeCopy').textContent=copy;
  q('beeBack').hidden=beeIndex===0;
  q('beeNext').disabled=false;
  q('beeNext').textContent=beeIndex===1?'Watch my example':beeIndex===beeStops.length-1?'Done':'Next';
  beeTarget().scrollIntoView({block:'center',behavior:'instant'});
  placeBee();beeMood(beeIndex===0?'welcome':beeIndex===beeStops.length-1?'finish':'teach');requestAnimationFrame(placeBee);
  q('beeTitle').focus({preventScroll:true});
}
function beeAction(){return beeIndex===0?q('start'):beeIndex===5?q('statsTab'):null}
function beeTarget(){
  const target=document.querySelector(beeStops[beeIndex][0]);
  return target.getClientRects().length?target:q('start');
}
function placeBee(){
  if(!beeActive)return;
  const r=beeTarget().getBoundingClientRect(),card=q('beeCard'),spot=q('beeSpot');
  const w=document.documentElement.clientWidth,h=window.innerHeight,pad=6;
  const l=Math.max(4,r.left-pad),t=Math.max(4,r.top-pad),right=Math.min(w-4,r.right+pad),bottom=Math.min(h-4,r.bottom+pad);
  if(right<=l||bottom<=t){spot.hidden=true;q('beePointer').hidden=true;q('beeFlight').hidden=true;return}
  spot.hidden=false;q('beePointer').hidden=false;
  Object.assign(spot.style,{left:l+'px',top:t+'px',width:(right-l)+'px',height:(bottom-t)+'px'});
  const cw=card.offsetWidth,ch=card.offsetHeight,mid=(l+right)/2;
  let x=Math.max(8,Math.min(w-cw-8,mid-cw/2));
  let below=h-bottom>=ch+27||(t<ch+27&&h-bottom>=t);
  const y=below?Math.max(6,Math.min(h-ch-8,bottom+29)):Math.max(6,t-ch-29);
  Object.assign(card.style,{left:x+'px',top:y+'px'});
  const line=q('beeLine'),end=below?bottom+2:t-2,start=below?y:y+ch;
  q('beePointer').hidden=Math.abs(start-end)<9||(below?start<end:start>end);
  line.setAttribute('x1',Math.max(x+18,Math.min(x+cw-18,mid)));
  line.setAttribute('y1',start);
  line.setAttribute('x2',mid);line.setAttribute('y2',end);
  placeFlyingBee({l,t,r:right,b:bottom},{l:x,t:y,r:x+cw,b:y+ch},w,h);
}
function placeFlyingBee(spot,card,width,height){
  const sprite=q('beeFlight'),wasHidden=sprite.hidden;
  sprite.hidden=false;
  const w=sprite.offsetWidth,h=sprite.offsetHeight,m=(spot.l+spot.r)/2,k=(spot.t+spot.b)/2;
  const limit=(n,lo,hi)=>Math.min(Math.max(n,lo),Math.max(lo,hi));
  const candidates=[
    [spot.r+7,k-h/2],[spot.l-w-7,k-h/2],
    [spot.r-w,spot.t-h-5],[spot.l,spot.b+6],
    [card.r-w-6,card.t-h-3],[card.l+6,card.t-h-3],
    [card.r-w-6,card.b+3],[card.l+6,card.b+3]
  ];
  const overlap=(a,x,y)=>Math.max(0,Math.min(a.r,x+w)-Math.max(a.l,x))*Math.max(0,Math.min(a.b,y+h)-Math.max(a.t,y));
  let landing,lowest=Infinity;
  for(let [x,y] of candidates){
    x=limit(x,4,width-w-4);y=limit(y,6,height-h-7);
    const distance=Math.hypot(Math.max(spot.l-(x+w),x-spot.r,0),Math.max(spot.t-(y+h),y-spot.b,0));
    const cost=5*overlap(card,x,y)+4*overlap(spot,x,y)+10*distance+Math.abs(x+w/2-m)*.15;
    if(cost<lowest){landing={x,y};lowest=cost}
  }
  const {x,y}=landing,old=beeLanding;
  if(old&&!beeTakeoff&&Math.hypot(old.x-x,old.y-y)<2&&!wasHidden)return;
  const flight=beeTakeoff,rect=sprite.getBoundingClientRect();
  const from=old?{x:rect.left,y:rect.top}:{x:x<width/2?-w-10:width+10,y:limit(y+44,12,height-h-12)};
  beeTakeoff=false;beeLanding=landing;
  beeFlightAnimation?.cancel();beeFlightAnimation=null;
  sprite.style.setProperty('--bee-facing',x+w/2>m?'-1':'1');
  const frame=(px,py,bend=0)=>'translate3d('+px+'px,'+py+'px,0) rotate('+bend+'deg)';
  sprite.style.transform=frame(x,y);
  if(!flight||matchMedia('(prefers-reduced-motion: reduce)').matches||typeof sprite.animate!=='function')return;
  const dx=x-from.x,dy=y-from.y,distance=Math.hypot(dx,dy);
  const side=Math.abs(dx)>12?Math.sign(dx):(x>width/2?-1:1);
  const arc=Math.min(64,24+distance*.11);
  const midX=(p)=>limit(from.x+dx*p+(Math.abs(dx)<26?side*23:0),-w*.45,width-w*.55);
  const midY=(p,lift)=>limit(from.y+dy*p-arc*lift,4,height-h-7);
  beeFlightAnimation=sprite.animate([
    {transform:frame(from.x,from.y,0),opacity:old?1:0,offset:0,easing:'cubic-bezier(.25,.05,.65,1)'},
    {transform:frame(midX(.29),midY(.28,.85),side*12),opacity:1,offset:.29,easing:'ease-out'},
    {transform:frame(midX(.73),midY(.75,1),side*-9),opacity:1,offset:.7,easing:'ease-in-out'},
    {transform:frame(x,y,0),opacity:1,offset:1}
  ],{duration:Math.min(860,580+distance*.48)});
}
async function playBeeExample(){
  const token=++beeToken;beePractice=true;beeState='watch';beeTapAt=0;beeFlash=-1;
  q('gameApp').inert=false;
  q('beeCopy').textContent='Watch the tiles on the board. Then it’s your turn.';
  q('beeNext').disabled=true;q('beeExit').focus({preventScroll:true});
  status('Bee’s practice: watch the tiles');draw();placeBee();beeMood('watch');
  await wait(440);
  for(const tile of beePattern){
    if(token!==beeToken)return;
    beeFlash=tile;status('Watch: '+NAMES[tile]);draw();beeMood('watch');await wait(800);
    if(token!==beeToken)return;
    beeFlash=-1;draw();await wait(250);
  }
  if(token!==beeToken)return;
  beeState='tap';draw();status('Your turn: copy the two tiles');
  q('beeCopy').textContent='Your turn! Tap the same two tiles in the same order.';
  placeBee();beeMood('prompt');
}
function beeTap(i){
  if(beeState!=='tap')return;
  if(beePattern[beeTapAt]!==i){
    beeState='idle';q('gameApp').inert=true;draw();status('Try the practice again');
    q('beeCopy').textContent='Not quite. Let’s watch the pattern again. Practice doesn’t count toward your score.';
    q('beeNext').textContent='Watch again';beeMood('retry');
  }else if(++beeTapAt<beePattern.length){status('Correct. Now tap the second tile.');beeMood('right');return}
  else{
    beeState='done';q('gameApp').inert=true;draw();status('Both tiles matched!');
    q('beeCopy').textContent='You got both! In a real game the next round adds one more tile. Practice doesn’t count toward your score.';
    q('beeNext').textContent='Next';beeMood('cheer');
  }
  q('beeNext').disabled=false;q('beeNext').focus({preventScroll:true});placeBee();
}
q('beeNext').addEventListener('click',()=>{
  if(beeIndex===1&&beeState!=='done'){playBeeExample();return}
  if(beeIndex===beeStops.length-1)closeBee();else{beeIndex++;goBee()}
});
q('beeBack').addEventListener('click',()=>{if(beeIndex>0){beeIndex--;goBee()}});
q('beeExit').addEventListener('click',closeBee);
window.addEventListener('resize',placeBee);
window.addEventListener('scroll',placeBee,{passive:true});
q('gameApp').addEventListener('click',e=>{
  if(!beeActive||(beePractice&&e.target.closest('.pad')))return;
  e.preventDefault();e.stopImmediatePropagation();
  if(beeAction()?.contains(e.target)){beeIndex++;goBee()}
},true);
document.addEventListener('keydown',e=>{
  if(!beeActive)return;
  if(e.key==='Escape'){e.preventDefault();closeBee();return}
  if(e.key!=='Tab')return;
  const choices=[...(beeState==='tap'?pads:beeAction()?[beeAction()]:[]),...q('beeCard').querySelectorAll('button:not([hidden]):not(:disabled)')];
  const i=choices.indexOf(document.activeElement),next=e.shiftKey?(i<=0?choices.length-1:i-1):(i+1)%choices.length;
  e.preventDefault();choices[next]?.focus({preventScroll:true});
});

function showTour(){
  const d=q('tour');
  if(d.open)return;
  tourPhase='guide';tourPos=0;q('openTutor').hidden=false;
  q('tourStep').textContent='QUICK GUIDE';
  q('tourTitle').textContent='How to play';
  q('tourCopy').textContent='Watch the tiles light up, then tap them in the same order. Get it right and the pattern grows by one tile.';
  q('tourStatus').textContent='Practice won’t count toward your stats.';
  q('tourTiles').hidden=true;
  q('tourNext').textContent='Quick practice';q('tourNext').disabled=false;
  q('tourClose').textContent='Back to game';
  d.showModal();pauseWatch();syncClock();
}
async function tourWatch(){
  const token=++tourToken;
  tourPhase='watch';tourPos=0;
  q('openTutor').hidden=true;
  q('tourStep').textContent='1 OF 2 · WATCH';
  q('tourTitle').textContent='Watch the tiles';
  q('tourCopy').textContent='Remember which tile lights up first and which comes next.';
  q('tourStatus').textContent='Get ready…';q('tourTiles').hidden=false;
  q('tourNext').disabled=true;q('tourClose').focus({preventScroll:true});
  for(const pad of tourPads){pad.disabled=true;pad.classList.remove('active')}
  await wait(550);
  for(const i of tourPattern){
    if(token!==tourToken)return;
    tourPads[i].classList.add('active');q('tourStatus').textContent=NAMES[i]+' lit up.';
    await wait(850);if(token!==tourToken)return;
    tourPads[i].classList.remove('active');await wait(230);
  }
  if(token!==tourToken)return;
  tourPhase='input';q('tourStep').textContent='2 OF 2 · REPEAT';
  q('tourTitle').textContent='Your turn';
  q('tourCopy').textContent='Tap the same two tiles in the same order.';
  q('tourStatus').textContent='Tap the first tile.';
  for(const pad of tourPads)pad.disabled=false;
  q('tourTitle').focus({preventScroll:true});
}
function tourRetry(copy){
  ++tourToken;tourPhase='retry';
  for(const pad of tourPads){pad.disabled=true;pad.classList.remove('active')}
  q('tourStatus').textContent=copy;q('tourNext').textContent='Watch again';q('tourNext').disabled=false;
  q('tourNext').focus({preventScroll:true});
}
function tourTap(i){
  if(tourPhase!=='input')return;
  if(tourPattern[tourPos]!==i){tourRetry('Not quite. Watch the pattern again.');return}
  if(++tourPos<tourPattern.length){q('tourStatus').textContent='Correct! Now tap the second tile.';return}
  tourPhase='done';
  for(const pad of tourPads)pad.disabled=true;
  q('tourTitle').textContent='You got it!';
  q('tourCopy').textContent='In a real game, each correct round adds one more tile. You can open How to play again anytime.';
  q('tourStatus').textContent='Both tiles matched. Practice complete.';
  q('tourNext').disabled=false;q('tourNext').textContent='Go to game';q('tourNext').focus({preventScroll:true});
}
q('helpTab').addEventListener('click',()=>showTour());
q('tourClose').addEventListener('click',()=>q('tour').close());
q('tourNext').addEventListener('click',()=>tourPhase==='done'?q('tour').close():tourWatch());
q('openTutor').addEventListener('click',()=>{
  q('tour').addEventListener('close',startBee,{once:true});
  q('tour').close();
});
q('tour').addEventListener('close',()=>{
  ++tourToken;
  if(phase==='paused'&&view==='play')watch();
  syncClock();
});

q('start').addEventListener('click',start);
q('sound').addEventListener('click',()=>{sound=!sound;save(SOUND,sound?'on':'off');soundUI();unlock()});
q('playTab').addEventListener('click',()=>switchView('play'));
q('statsTab').addEventListener('click',()=>switchView('stats'));
for(const b of document.querySelectorAll('[data-metric]'))b.addEventListener('click',()=>{metric=b.dataset.metric;selectedBar=null;renderStats(false)});
for(const b of document.querySelectorAll('[data-period]'))b.addEventListener('click',()=>{period=b.dataset.period;renderStats(true)});
for(const id of ['periodKind','periodDate'])q(id).addEventListener('change',()=>renderStats(true));
q('demoToggle').addEventListener('click',()=>{
  sampleMode=!sampleMode;
  if(sampleMode&&period==='pick'&&!filterRuns(samples,getRange(period,q('periodKind').value,q('periodDate').value)).length)period='today';
  renderStats(true);
});
q('moreHistory').addEventListener('click',()=>{historyLimit+=15;renderStats(false)});
pads.forEach((b,i)=>b.addEventListener('click',()=>beeActive?beeTap(i):tap(i)));
document.addEventListener('keydown',e=>{
  if(e.repeat||e.ctrlKey||e.metaKey||e.altKey||!/^[1-4]$/.test(e.key))return;
  if(beeActive){if(beeState==='tap'){e.preventDefault();beeTap(Number(e.key)-1)}return}
  if(q('tour').open){if(tourPhase==='input'){e.preventDefault();tourTap(Number(e.key)-1)}return}
  if(phase==='input'&&view==='play'){e.preventDefault();tap(Number(e.key)-1)}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden){pauseWatch();if(q('tour').open&&tourPhase==='watch')tourRetry('Ready to watch again?')}else if(phase==='paused'&&view==='play'&&!q('tour').open&&!beeActive)watch();syncClock()});
function setupSplash(){
  const splash=q('splash'),app=q('gameApp');
  app.inert=true;
  setTimeout(()=>{
    splash.classList.add('splash-out');
    const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(()=>{
      splash.hidden=true;app.inert=false;
      if(openTourAfterSplash)startBee();
    },reduce?0:180);
  },2020);
}
draw();soundUI();setupSplash();
})();
