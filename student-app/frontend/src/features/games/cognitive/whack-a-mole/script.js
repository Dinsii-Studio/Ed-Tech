const $ = id => document.getElementById(id);
const board = $('board'), panel = $('panel'), play = $('play');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
let seed=17;
function rand(){ seed=seed*16807%2147483647; return seed/2147483647 }
for(let i=0;i<155;i++){
  const x=rand()*1440,y=425+rand()*490;
  $('meadow').insertAdjacentHTML('beforeend', '<g transform="translate('+x+' '+y+') scale('+(y/900*(.5+rand()))+')">'+
  (i%4===0 && Math.abs(x-720)>330?'<use href="#flower"/>':'<path fill="#479d36" opacity=".35" d="M-12 0l-6-12L-5-4L0-20L5-4L16-12L10 0Z"/>')+'</g>');
}
const art = `
<svg class="pit" viewBox="0 0 200 80" preserveAspectRatio="none">
<ellipse cx="100" cy="48" rx="96" ry="32" fill="#407a28" opacity=".38"/>
<path d="M12 40Q8 25 31 22Q36 12 61 12Q78 2 105 9Q130 2 150 15Q172 13 178 27Q195 30 191 46Q188 61 166 61Q151 77 129 69Q106 81 82 72Q61 79 42 64Q19 65 17 54Q4 52 12 40" fill="#b86938" stroke="#824326" stroke-width="4"/>
<ellipse cx="100" cy="38" rx="84" ry="30" fill="#e89a52"/>
<ellipse cx="100" cy="38" rx="76" ry="24" fill="#733b27"/>
<ellipse cx="100" cy="34" rx="72" ry="20" fill="#38222a"/>
<path d="M20 40l7-10M42 57l16 5M124 65l8-2M169 51l6-6" stroke="#ffd280" stroke-width="5" stroke-linecap="round"/>
</svg>
<div class="clip"><svg class="mole" viewBox="0 0 160 150" preserveAspectRatio="xMidYMax meet">
<path d="M27 148V72Q26 22 70 18L64 7Q80 7 86 16L100 6L97 19Q136 25 134 78V148" stroke="#452638" stroke-width="5" fill="#915030" stroke-linejoin="round"/>
<path d="M31 95Q24 26 78 23Q133 21 130 95Q85 140 31 95" fill="#b97145"/>
<ellipse cx="80" cy="142" rx="37" ry="40" fill="#edab69"/>
<path d="M43 48Q48 36 65 32" stroke="#e59559" stroke-width="7" fill="none" stroke-linecap="round"/>
${[53,107].map(x=>`<ellipse cx="${x}" cy="65" rx="10" ry="14" fill="#301e2a"/><circle cx="${x-3}" cy="60" r="4" fill="white"/><ellipse cx="${x+(x<80?-9:9)}" cy="86" rx="10" ry="6" fill="#ff8c80"/>`).join('')}
<ellipse cx="80" cy="92" rx="30" ry="23" fill="#ffd093"/>
<path d="M65 94Q80 102 95 94Q82 124 65 94" fill="#542938"/>
<rect x="75" y="98" width="10" height="9" rx="2" fill="white"/>
<ellipse cx="80" cy="79" rx="17" ry="12" fill="#572338"/><ellipse cx="80" cy="76" rx="15" ry="10" fill="#ff7887"/><ellipse cx="75" cy="72" rx="5" ry="2.5" fill="#ffd6d3"/>
<path d="M7 78l26 8M9 99l25-5M153 78l-26 8M151 99l-25-5" stroke="#492735" stroke-width="3" stroke-linecap="round"/>
${[32,128].map(x=>`<g transform="translate(${x} 130)" stroke="#502931" stroke-width="4"><ellipse rx="21" ry="16" fill="#f5a47b"/><path d="M-7 3v11M6 3v11" stroke-linecap="round"/></g>`).join('')}
</svg></div>`;
const keys="QWEASD";
const holes=Array.from(keys,(key,i)=>{
  const h=document.createElement('button');
  h.className='hole';
  h.setAttribute('aria-label','Hole '+(i+1)+', '+key);
  h.innerHTML=art+'<kbd>'+key+'</kbd>';
  board.append(h);
  h.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    e.preventDefault();
    strike(i);
  });
  h.addEventListener('click',e=>{if(e.detail===0)strike(i)});
  return h;
});

// Audio is generated locally and unlocked by the first interaction.
let audio,muted=false,best=0;
try{best=Number(localStorage.getItem('dinsii.mole.best'))||0;muted=localStorage.getItem('dinsii.mole.mute')==='1'}catch{}
$('best').textContent=best;
function tone(hz,end,duration=.1,delay=0,level=.08){
  if(muted)return;
  try{
    audio??=new AudioContext({latencyHint:'interactive'});
    if(audio.state==='suspended')audio.resume();
    const osc=audio.createOscillator(), gain=audio.createGain(), t=audio.currentTime+delay;
    osc.frequency.setValueAtTime(hz,t);
    osc.frequency.exponentialRampToValueAtTime(end,t+duration);
    gain.gain.setValueAtTime(.0001,t);
    gain.gain.linearRampToValueAtTime(level,t+.006);
    gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);osc.stop(t+duration);
  }catch{}
}
function soundIcon(){
  $('sound').innerHTML='<svg width="24" height="24" viewBox="0 0 24 24"><path fill="currentColor" d="M2 9h4l6-5v16l-6-5H2Z"/><path fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" d="'+(muted?'M16 9l6 6m0-6l-6 6':'M16 8q4 4 0 8M19 5q7 7 0 14')+'"/></svg>';
  $('sound').setAttribute('aria-pressed',String(!muted));
}
soundIcon();
$('sound').onclick=()=>{
  muted=!muted;soundIcon();
  try{localStorage.setItem('dinsii.mole.mute',muted?'1':'0')}catch{}
  tone(440,720);
};
function fx(parent,txt,x,y,ms,color){
  if(reduced||!parent.animate)return;
  const el=document.createElement('span');
  el.className='fx';el.textContent=txt;el.style.color=color;
  parent.append(el);
  el.animate([{transform:'translate(-50%,0)'},{transform:'translate('+x+'px,'+y+'px) rotate('+(txt==='+1'?0:170)+'deg)',opacity:0}],{duration:ms,easing:'ease-out'}).onfinish=()=>el.remove();
}

// One clock governs spawns, hits, pause and the round deadline.
const duration=10000;
let state,score,active,last,until,deadline,frame,pausedAt,readyAt,previous,misses,times,shown;
function hide(){
  if(active>=0)holes[active].classList.remove('up');
  active=-1;
}
function reset(){
  cancelAnimationFrame(frame);hide();
  state='idle';score=0;last=-1;misses=0;times=[];
  board.className='idle';holes[1].classList.add('up');
  holes.forEach(h=>h.disabled=true);
  $('score').textContent=0;clock(duration);
  play.textContent='▶  Start game';play.disabled=false;
  $('hint').textContent='Tap the mole as fast as you can!';
  $('help').disabled=false;
}
function clock(ms){
  $('time').textContent=(Math.ceil(ms/100)/10).toFixed(1)+'s';
  $('bar').style.transform='scaleX('+ms/duration+')';
  $('bar').style.background=ms<=3000?'#ff8562':'#69ecda';
}
function start(){
  reset();board.className='';
  holes[1].classList.remove('up');
  state='ready';readyAt=performance.now()+1000;
  play.disabled=true;play.textContent='Get ready!';
  $('hint').textContent='One point per mole';
  $('help').disabled=true;tone(320,480,.2);
  frame=requestAnimationFrame(loop);
}
function spawn(now){
  let i=Math.floor(Math.random()*(last<0?6:5));
  if(last>=0&&i>=last)i++;
  active=last=i;shown=now;
  until=now+Math.max(425,900-(duration-(deadline-now))*.042)+Math.random()*90;
  holes[i].classList.add('up');tone(255,520,.085,0,.036);
}
function loop(){
  const now=performance.now();
  if(state==='ready'&&now>=readyAt){
    state='playing';deadline=now+duration;until=now;
    holes.forEach(h=>h.disabled=false);
    play.disabled=false;play.textContent='Ⅱ  Pause';
    $('help').disabled=false;
    $('hint').textContent='Tap a hole or use Q W E / A S D';
  }
  if(state==='playing'){
    if(now>=deadline)return finish();
    clock(deadline-now);
    if(now>=until){
      if(active>=0){hide();until=now+105}
      else spawn(now);
    }
  }
  frame=requestAnimationFrame(loop);
}
function strike(i){
  const now=performance.now();
  if(state!=='playing'||now>=deadline)return;
  if(i!==active||now>=until){
    misses++;tone(145,70,.08,0,.045);
    if(!reduced)holes[i].animate?.([{transform:'translateY(4px)'},{transform:'none'}],100);
    return;
  }
  hide();until=now+105;
  times.push(now-shown);
  $('score').textContent=++score;
  tone(180,65,.105);tone(650+score%5*65,1000,.15,.018);
  fx(holes[i],'+1',-14,-70,440,'white');
  for(let j=0;j<6;j++)fx(holes[i],'✦',Math.cos(j*1.047)*68,Math.sin(j*1.047)*53-26,350,j%2?'#ffdd31':'white');
  if(!reduced)$('score').animate?.([{transform:'scale(1.35)'},{transform:'none'}],160);
}
function show(title,body,label,action,exit=true){
  $('heading').textContent=title;$('copy').innerHTML=body;
  $('home').hidden=!exit;$('ok').textContent=label;
  $('ok').onclick=()=>{panel.close();action()};
  if(!panel.open)panel.showModal();
  $('ok').focus();
}
function finish(){
  state='done';hide();clock(0);
  const record=score>best;
  best=Math.max(score,best);$('best').textContent=best;
  try{localStorage.setItem('dinsii.mole.best',best)}catch{}
  const reaction=score?Math.round(times.reduce((a,b)=>a+b,0)/score)+' ms':'No hits';
  const results='<b class="total">'+score+(score===1?' mole':' moles')+'</b>'+
    '<dl><div><dt>Personal best</dt><dd>'+best+'</dd></div>'+
    '<div><dt>Empty taps</dt><dd>'+misses+'</dd></div>'+
    '<div><dt>Avg. reaction</dt><dd>'+reaction+'</dd></div></dl>';
  show(record?'New best!':"Time's up!",results,'Play again',start);
  if(score)[523,659,784,1047].forEach((n,i)=>tone(n,n,.32,i*.085));
}
function resume(){
  const delta=performance.now()-pausedAt;
  deadline+=delta;until+=delta;shown+=delta;
  state='playing';frame=requestAnimationFrame(loop);
}
function pause(info=false){
  if(state==='playing'){
    if(performance.now()>=deadline){cancelAnimationFrame(frame);finish();return}
    pausedAt=performance.now();cancelAnimationFrame(frame);state='paused';
  }
  const paused=state==='paused';
  show(info?'How to play':'Game paused',info?'Tap anywhere on the hole with the mole. Each catch earns one point. You have 10 seconds.<br><br>Use Q W E for the top row and A S D for the bottom. Press P to pause.':'Score '+score+' · '+$('time').textContent+' left',paused?'Resume':'Got it',paused?resume:()=>{},paused);
}
play.onclick=()=>state==='playing'?pause():start();
$('help').onclick=()=>pause(true);
$('home').onclick=()=>{panel.close();reset()};
$('back').onclick=()=>{
  if(state==='playing')pause();
  else if(state==='ready')reset();
  else if(location.protocol!=='file:')location.href='../../games.php';
  else if(document.referrer)history.back();
  else show('Standalone game','Close this tab to leave the game.','Got it',()=>{},false);
};
panel.oncancel=e=>{e.preventDefault();if(state==='done')$('home').click();else $('ok').click()};
document.addEventListener('keydown',e=>{
  if(panel.open||e.repeat||e.ctrlKey||e.altKey||e.metaKey)return;
  if(state!=='playing')return;
  const i=keys.indexOf(e.key.toUpperCase());
  if(i>=0){e.preventDefault();strike(i)}
  else if(['Escape','p','P'].includes(e.key)){e.preventDefault();pause()}
});
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)return;
  if(state==='playing')pause();
  else if(state==='ready')reset();
});
reset();