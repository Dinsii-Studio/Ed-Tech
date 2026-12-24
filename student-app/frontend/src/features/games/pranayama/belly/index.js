/** SPDX-License-Identifier: Apache-2.0
 * DINSII redesign of the original belly breathing exercise.
 */
const $ = id => document.getElementById(id);
function landscape(){
 const canvas=$('lake'),c=canvas.getContext('2d'),w=innerWidth,h=innerHeight,d=Math.min(2,devicePixelRatio);
 canvas.width=w*d;canvas.height=h*d;c.scale(d,d);
 let seed=142;
 function rnd(){seed=seed*16807%2147483647;return seed/2147483647}
 function disc(x,y,r,color){c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,7);c.fill()}
 function glow(x,y,r,color){let g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,color);g.addColorStop(1,'transparent');disc(x,y,r,g)}
 function gradient(y,end,colors){let g=c.createLinearGradient(0,y,0,end);colors.forEach((s,i)=>g.addColorStop(i/(colors.length-1),s));c.fillStyle=g;c.fillRect(0,y,w,end-y)}
 gradient(0,h*.72,['#0b1135','#20275e','#5051a1','#b487c9','#ffbb99']);
 glow(.52*w,.42*h,.42*h,'#7767c78a');
 for(let i=0;i<w*h/2900;i++){
  let x=w*rnd(),y=h*rnd()*.63,r=rnd()*1.5;
  disc(x,y,r,'#fff9');if(i%17===0){glow(x,y,11,'#ecfaff99');c.fillStyle='#fff9';c.fillRect(x-4,y,9,1);c.fillRect(x,y-5,1,11)}
 }
 let mx=w*.84,my=h*.265,R=Math.min(w*.037,h*.04);
 glow(mx,my,R*4,'#fff4bc50');c.fillStyle='#fff4cc';c.beginPath();c.arc(mx,my,R,-.2,4.35);c.bezierCurveTo(mx-R*.52,my+.14*R,mx+.46*R,my+.63*R,mx+.98*R,my-.2*R);c.fill();
 function pine(x,y,s){
  c.fillRect(x-s*.023,y-s,s*.046,s);
  for(let j=0;j<6;j++){let a=y-s+j*s*.12,b=s*(.065+j*.024);c.beginPath();c.moveTo(x,a);c.lineTo(x-b,a+s*.31);c.lineTo(x,a+s*.27);c.lineTo(x+b,a+s*.31);c.fill()}
 }
 const water=h*.715;
 for(let j=0;j<4;j++){
  c.fillStyle=['#7562a4','#534d92','#353774','#202652'][j];
  let noise=0;
  for(let x=0;x<w;x++){
   let u=x/w,f=Math.abs(u-.52)*2;
   noise=noise*.984+(rnd()-.5)*2;
   let y=water-h*((.14-j*.042)+f*(.11+j*.015)+.021*Math.sin(14*u+j*3)+.016*Math.sin(25*u+j))+noise;
   c.fillRect(x,y,1,Math.max(0,water-y+1));if(j>1&&rnd()<.32)pine(x,y+3,4+rnd()*h*.036*f)
  }
 }
 gradient(water,h,['#9b85cc','#484692','#21245b','#0b1233']);
 for(let i=0;i<950;i++){
  let y=rnd(),x=rnd();c.fillStyle=Math.abs(x-.5)<rnd()*.18?'#ffdcbd55':'#c1d9ff26';c.fillRect(x*w,water+y*h*.28,2+rnd()*w*.045,1+rnd())
 }
 for(let dir of [0,1]){
  c.save();if(dir){c.translate(w,0);c.scale(-1,1)}
  for(let j=0;j<2;j++){
   c.fillStyle=j?'#080f2c':'#141940';
   for(let x=0;x<w*.47;x++){
    let u=x/(w*.47),y=h*(.73+j*.12+u*(.1+j*.16)+Math.sin(u*9+dir)*.013);
    c.fillRect(x,y,1,h);if(rnd()<.18)pine(x,y+8,(1-u)**2*h*(.08+rnd()*.27)+10)
   }
  }
  for(let i=0;i<w/27;i++){
   let x=rnd()*.29*w,y=h*(.64+rnd()*.36);
   glow(x,y,12,'#ffd95b66');disc(x,y,1+rnd(),'#ffeb92')
  }
  c.restore()
 }
}
landscape();window.addEventListener('resize',landscape);
let limit=3,hold=4,state='idle',startTime,frame,last='',audio,enabled=false;
const main=$('primary'),play=main.innerHTML,reduce=matchMedia('(prefers-reduced-motion: reduce)');
function cue(freq){
 if(!enabled||!audio)return;
 const t=audio.currentTime,o=audio.createOscillator(),g=audio.createGain();
 o.frequency.value=freq;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.08,t+.05);g.gain.exponentialRampToValueAtTime(.0001,t+1.3);
 o.connect(g).connect(audio.destination);o.start(t);o.stop(t+1.4)
}
$('sound').onclick=()=>{
 try{audio??=new (window.AudioContext||window.webkitAudioContext)();audio.resume();enabled=!enabled;$('sound').setAttribute('aria-pressed',enabled);cue(523)}
 catch{$('sound').disabled=true;$('sound').title='Audio unavailable'}
};
document.querySelectorAll('.choices button').forEach((b,i,all)=>b.onclick=()=>{
 limit=[3,5,Infinity][i];all.forEach(k=>k.setAttribute('aria-pressed',k===b))
});
$('rhythm').onclick=()=>$('settings').showModal();
for(let id of ['classic','easy'])$(id).onclick=()=>{
 hold=id==='classic'?4:0;$('rhythm').firstChild.textContent=$(id).textContent+' ';$('settings').close()
};
function message(title,hint){
 $('title').textContent=title;$('hint').textContent=hint
}
function pose(amount,progress,phase){
 $('arc').setAttribute('stroke-dasharray',progress+' 1');
 $('breath').setAttribute('r',reduce.matches?140:109+amount*49);
 $('belly').style.transform='scale('+(reduce.matches?1:.88+amount*.34)+')';
 const face=phase?['','in','hold','out'][phase]:state==='running'?'ready':state==='idle'?'hello':state;
 if($('pip').getAttribute('data-face')!==face)$('pip').setAttribute('data-face',face)
}
function screen(mode){
 cancelAnimationFrame(frame);state=mode;last='';
 const idle=mode==='idle',active=mode==='running'||mode==='paused';
 $('setup').hidden=!idle;$('stop').hidden=!active;$('status').hidden=idle;
 main.innerHTML=idle?play:mode==='running'?'Pause':mode==='paused'?'Resume':'Back to start';
 if(idle){message('Belly Bee Breathing','Rest a hand on your belly and follow Pip.');pose(.5,0,0)}
 if(mode==='paused'){message('Paused','Breathe normally. Resume when you’re ready.');pose(.5,0,0);$('seconds').textContent='';$('count').textContent='Resume to restart this breath.'}
 if(mode==='done'){message('Nice work!','Let your breath return to its natural rhythm.');pose(.5,1,0);$('seconds').textContent='✓';$('count').textContent=limit+' breaths complete';cue(784)}
}
let completed=0,offset=0;
function tick(){
 const elapsed=(performance.now()-startTime)/1000-3,cycle=10+hold;
 if(elapsed>=(limit-offset)*cycle)return screen('done');
 const t=elapsed<0?elapsed:elapsed%cycle;
 completed=offset+Math.max(0,Math.floor(elapsed/cycle));
 const phase=t<0?0:t<4?1:t<4+hold?2:3;
 const remaining=[0,4,4+hold,cycle][phase]-t;
 const progress=1-remaining/[3,4,hold,6][phase];
 if(last!==phase){
  last=phase;
  message(['Get ready','Breathe in','Hold gently','Breathe out'][phase],['Relax your shoulders.','Through your nose. Let your belly rise.','Stay comfortable. You can breathe if needed.','Through your mouth. Let your belly fall.'][phase]);
  $('count').textContent='Breath '+(completed+1)+(limit===Infinity?'':' of '+limit);
  if(phase)cue([0,659,523,392][phase])
 }
 $('seconds').textContent=Math.ceil(remaining)+'s';
 pose(phase===0?0:phase===1?progress:phase===2?1:1-progress,progress,phase);
 frame=requestAnimationFrame(tick)
}
main.onclick=()=>{
 if(state==='running')return screen('paused');
 if(state==='done')return screen('idle');
 if(state==='idle')completed=0;
 offset=completed;startTime=performance.now();
 screen('running');tick()
};
$('stop').onclick=()=>screen('idle');
$('back').onclick=()=>{if(state!=='idle')screen('idle');else if(history.length>1)history.back();else $('hint').textContent='You can close this tab to exit.'};
$('info').onclick=()=>{if(state==='running')screen('paused');$('guide').showModal()};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&state==='running')screen('paused')});

// Show the welcome once per page load. The session still starts on demand.
window.addEventListener('load',()=>{
 setTimeout(()=>{
  document.body.classList.remove('intro');
  $('splash').remove();
 },2000);
},{once:true});
