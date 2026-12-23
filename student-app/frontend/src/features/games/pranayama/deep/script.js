"use strict";
const $=id=>document.getElementById(id);
const paths={
 back:"M20 12H4m7-7-7 7 7 7",sound:"M3 9h4l5-5v16l-5-5H3ZM16 8q4 4 0 8M19 5q7 7 0 14",
 mute:"M3 9h4l5-5v16l-5-5H3ZM16 9l6 6m0-6-6 6",
 reset:"M4 10a8.5 8.5 0 1 1 1 7M4 4v6h6",clock:"M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2",
 in:"M12 20V4M5 11l7-7 7 7",out:"M12 4v16m-7-7 7 7 7-7",play:"M6 4v16l14-8Z",pause:"M6 5h4v14H6zM15 5h4v14h-4z"
};
function icon(name){
 return '<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="'+(['play','pause'].includes(name)?'currentColor':'none')+'"><path d="'+paths[name]+'"/></svg>';
}
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
// Draw the reef in layers, keeping the centre clear for the breathing guide.
function reef(){
 let seed=321;
 const rand=()=> (seed=seed*16807%2147483647)/2147483647;
 let art='<svg viewBox="0 0 1400 900" preserveAspectRatio="none"><defs><linearGradient id="rays" x2="0" y2="1"><stop stop-color="#b9ffff" stop-opacity=".18"/><stop offset="1" stop-color="#aaffff" stop-opacity="0"/></linearGradient><path id="fish" d="M0 0Q-22 -20 -45 -5L-58 -13Q-54 0 -58 13L-45 5Q-22 20 0 0" /></defs>';
 for(let i=0;i<16;i++){
 let x=rand()*1400;
 art+='<path fill="url(#rays)" d="M'+x+' 0h'+(8+rand()*80)+'l'+(x-760)*.63+' 650h-145Z"/>';
 }
 for(let i=0;i<145;i++) art+='<circle fill="#c1ffff" opacity="'+(.1+rand()*.5)+'" cx="'+rand()*1400+'" cy="'+rand()*900+'" r="'+(rand()*2+.6)+'"/>';
 for(let side=0;side<2;side++){
 art+='<g transform="'+(side?'translate(1400) scale(-1 1)':'')+'">';
 for(let i=0;i<8;i++)art+='<use href="#fish" fill="#022854" opacity=".43" transform="translate('+(80+rand()*320)+' '+((side?223:325)+rand()*124)+') scale('+(.28+rand()*.72)+')"/>';
 for(let j=0;j<3;j++){
 let base=490+j*130+side*28;
 art+='<g fill="'+['#064070','#062958','#03193d'][j]+'"><path d="M0 '+base+'q120 12 185 100t295 120Q650 740 820 810V950H0Z"/>';
 for(let k=0;k<16;k++){
 let x=rand()*340,h=rand()*160+45;
 art+='<path transform="translate('+x+' '+(base+x*.74+70)+') rotate('+(rand()*70-35)+') scale('+(h/200)+')" d="M-12 0C-62 -135 22 -115 -15 -230C72 -145 -8 -109 12 0Z"/>';
 }
 art+='</g>';
 }
 for(let k=0;k<8;k++){
 let x=rand()*300;
 art+='<g transform="translate('+x+' '+(820+x*.45)+') rotate('+(rand()*55-26)+') scale('+(rand()*.85+.45)+')" stroke="'+['#087898','#1494af','#5752aa','#284287'][k%4]+'" fill="none" stroke-linecap="round"><path stroke-width="15" d="M0 0Q-16 -92 8 -171M-4 -77Q-52 -90 -41 -145M-4 -50Q50 -69 48 -117M0 -115Q32 -117 32 -150"/><path stroke-width="9" d="M-42 -114l-22 -22M42 -88q27 -12 27 -34M5 -147l-18 -29"/></g>';
 }
 art+='</g>';
 }
 $('sea').innerHTML=art+'</svg>';
 for(let i=0;i<36;i++){
 let b=document.createElement('span'),d=4+rand()**2*22;
 b.style.cssText='left:'+(i%2?rand()*35:65+rand()*35)+'%;top:0;width:'+d+'px;height:'+d+'px;animation-delay:-'+rand()*30+'s;animation-duration:'+(15+rand()*15)+'s';
 $('sea').append(b);
 }
}
reef();
let minutes=1,checkAt=0,waiting=false,done=false,cycles=0;
const duration=()=>pace.in+pace.out;
const goal=()=>Math.max(6,Math.ceil(minutes*60/duration()));
const clockText=t=>pad(t/60)+':'+pad(t%60);
const choices=$('choices').querySelectorAll('button');
choices.forEach((b,i)=>b.onclick=()=>{if(!started){minutes=i+1;render()}});
const pace={in:4,out:6};
let active=false,started=false,part='in',position=0,total=0,last=0,frame,audio,sound=true;
for(const key of ['in','out']){
 const title=key==='in'?'Inhale':'Exhale';
 $(key).innerHTML='<label><i>'+icon(key)+'</i>'+title+'</label><div class="adjust"><button aria-label="Decrease '+title+'">−</button><b aria-live="polite"></b><button aria-label="Increase '+title+'">+</button></div>';
 $(key).querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{
 if(started)return;
 pace[key]=Math.max(3,Math.min(key==='in'?5:6,pace[key]+(i?1:-1)));
 render();
 });
}
function tone(){
 if(!sound)return;
 try{
 audio??=new AudioContext();
 if(audio.state==='suspended')audio.resume();
 const o=audio.createOscillator(),g=audio.createGain(),t=audio.currentTime;
 o.frequency.value=part==='in'?523.25:392;
 g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.065,t+.045);g.gain.exponentialRampToValueAtTime(.0001,t+.85);
 o.connect(g).connect(audio.destination);o.start();o.stop(t+.87);
 }catch{sound=false;updateSound()}
}
function updateSound(){
 $('sound').innerHTML=icon(sound?'sound':'mute');
 $('sound').setAttribute('aria-pressed',sound);
 $('sound').title=sound?'Mute chimes':'Enable chimes';
}
updateSound();
$('sound').onclick=()=>{sound=!sound;updateSound();if(sound)tone()};
const pad=n=>String(Math.floor(n)).padStart(2,'0');
function write(id,value){if($(id).textContent!==value)$(id).textContent=value}
function draw(p=part,f=position/pace[part],demo=false){
 const ready=!started&&!demo,paused=!active&&!demo&&!ready,inhale=p==='in';
 const size=ready?1:.72+.44*(.5-.5*Math.cos(Math.PI*(inhale?f:1-f)));
 $('lumi').style.transform='scale('+(matchMedia('(prefers-reduced-motion:reduce)').matches?1:size)+')';
 $('stage').classList.toggle('out',!inhale);
 $('mouth').setAttribute('d',inhale?'M187 188Q200 206 213 188':'M193 193a7 8 0 1 0 14 0a7 8 0 1 0 -14 0');
 $('arc').style.strokeDashoffset=ready?1:1-f;
 write('phase',ready?'Ready to breathe?':paused?'Paused':inhale?'Breathe in':'Breathe out');
 let secs=Math.ceil((1-f)*pace[p]);
 write('hint',ready?'Follow Lumi, your breathing buddy.':paused?'Breathe normally until you’re ready.':secs+(secs===1?' second':' seconds'));
 if(!demo && (waiting||done)){
  write('phase',done?'Session complete!':'How do you feel?');
  write('hint',done?'Nice work. Breathe naturally now.':'Breathe normally. Continue when ready.');
  $('lumi').style.transform='scale(1)';
  $('arc').style.strokeDashoffset=done?0:1;
 }
 write('elapsed',clockText(total)+' / '+clockText(goal()*duration()));
 write('count',cycles+' / '+goal()+' breaths');
 $('fill').style.width=(100*total/(goal()*duration()))+'%';
}
function layout(session){
 $('setup').hidden=session;
 $('progress').hidden=!session;
 $('reset').hidden=!session||done;
 $('app').classList.toggle('practice',session);
}
function render(){
 layout(started);
 choices.forEach((b,i)=>b.setAttribute('aria-pressed',minutes===i+1));
 write('plan',goal()+' breaths  ·  '+clockText(goal()*duration())+' guided time');
 for(const k in pace){
 $(k).querySelector('b').textContent=pace[k]+'s';
 $(k).querySelectorAll('button').forEach((b,i)=>b.disabled=pace[k]===(i?(k==='in'?5:6):3));
 }
 $('start').innerHTML=done?'New session':icon(active?'pause':'play')+(active?'Pause':waiting?'Continue':started?'Resume':'Start breathing');
 draw();
}
function tick(){
 if(!active)return;
 const now=performance.now(),dt=(now-last)/1000;last=now;
 if(document.hidden||dt>1||dt<0)return pause();
 total+=dt;
 const before=part;
 cycles=Math.floor(total/duration());
 if(cycles>=goal() || (cycles===checkAt && checkAt)){
  total=cycles*duration();part='in';position=0;active=false;
  done=cycles===goal();waiting=!done;checkAt=0;render();return;
 }
 position=total%duration();
 part=position<pace.in?'in':'out';
 if(part==='out')position-=pace.in;
 if(before!==part)tone();
 draw();frame=requestAnimationFrame(tick);
}
function pause(){if(active){active=false;cancelAnimationFrame(frame);render()}}
function clearSession(){
 pause();started=waiting=done=false;checkAt=cycles=total=position=0;part='in';render();
}
$('start').onclick=()=>{
 if(done)return clearSession();
 if(active)return pause();
 if(document.hidden)return;
 if(!started)checkAt=Math.floor(goal()*(.4+Math.random()*.2));
 waiting=false;started=active=true;last=performance.now();render();tone();tick();
};
$('reset').onclick=clearSession;
window.addEventListener('blur',pause);
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
window.addEventListener('pagehide',pause);
$('back').onclick=()=>{
 // Stage 4 corrective pass (approved D-S4-03): during a session Back resets it, as the Reset button does; only Back from the idle screen leaves.
 if(started||done){clearSession();return}
 pause();
 if(history.length>1)history.back();
 // No history: go to the games page only if it exists here; otherwise reset, as the file:// version already does.
 else if(location.protocol!=='file:')fetch('../../games.php',{method:'HEAD'}).then(r=>{if(r.status!==404)location.href='../../games.php';else goHome()},goHome);
 else goHome();
};
function goHome(){ clearSession(); window.scrollTo(0,0); }
$('help').onclick=()=>{pause();$('menu').showModal()};
$('close').onclick=()=>$('menu').close();
render();

// The tour previews each phase without changing the student's session.
const steps=[
 ['help','Welcome to Breathe Easy','Tap ? anytime for breathing tips or to replay this tour. Opening help pauses your session.'],
 ['back','Go back','Use the arrow to return to the games page. Leaving ends this session.'],
 ['sound','Listen for the change','A higher chime means breathe in. A lower one means breathe out. Tap the speaker to mute or restore sound.'],
 ['length','Choose your session','Pick 1, 2 or 3 minutes. We round up to a whole breath and include at least 6. Check the exact time below your choice.'],
 ['in','Set your inhale','Use − or + to change the time by one second, from 3 to 5 seconds. Start with a comfortable, gentle breath.'],
 ['out','Set your exhale','Choose 3 to 6 seconds. Pick an easy pace. End the session anytime if it feels uncomfortable.'],
 ['start','Start breathing','Tap Start breathing to begin. Settings disappear until you end or finish.'],
 ['stage','Breathe in with Lumi','Watch Lumi grow. Breathe in gently through your nose. The ring shows how far you are through this breath.'],
 ['stage','Breathe out with Lumi','Lumi closes their eyes and shrinks. Let the air out slowly. The next breath starts without a hold.'],
 ['prompt','Follow the countdown','The words tell you which way to breathe. The seconds count down to the next change. You can always breathe at your own pace.'],
 ['progress','Count complete breaths','One inhale and one exhale make one breath. The bar tracks guided time. Pauses and time away do not count.'],
 ['start','Pause anytime','Tap Pause to rest. Breathe normally while paused.'],
 ['start','Resume','Pick up where you paused. Switching tabs pauses your session automatically.'],
 ['start','One quick check-in','Lumi pauses once between breaths. Take your time. Tap Continue when you feel ready, or End to stop.'],
 ['reset','End early','End returns to settings and clears this attempt. You can stop whenever you want.'],
 ['start','Finish a session','After the last exhale, review your time and breath count. New session takes you back to settings.']
];
let index=0,preview,target;
const guide=$('guide');
function place(){
 if(!guide.open)return;
 const r=target.getBoundingClientRect(),h=innerHeight,w=innerWidth;
 guide.style.maxHeight=(h-20)+'px';
 const below=h-r.bottom>=r.top;
 const room=(below?h-r.bottom:r.top)-24;
 guide.style.maxHeight=Math.max(120,room)+'px';
 guide.style.top=Math.max(8,below?r.bottom+14:r.top-guide.offsetHeight-14)+'px';
 guide.style.left=Math.max(8,Math.min(w-guide.offsetWidth-8,r.left+r.width/2-guide.offsetWidth/2))+'px';
}
function showStep(){
 cancelAnimationFrame(preview);target?.classList.remove('focus');render();
 let [id,title,body]=steps[index]; if(id==='back' && location.protocol==='file:')body='The arrow goes back to your previous page. If you opened this file directly with no previous page, it resets the exercise.';
 target=$(id);target.classList.add('focus');
 write('step',(index+1)+' / '+steps.length);write('topic',title);write('detail',body);
 $('prev').disabled=index===0;
 write('next',index===steps.length-1?'Finish':'Next');
 layout(index>=7);
 $('reset').hidden=index<7||index===15;

 if(id==='start')$('start').innerHTML=({6:'Start breathing',11:'Pause',12:'Resume',13:'Continue',15:'New session'})[index];
 if(index===13||index===15){write('phase',index===13?'How do you feel?':'Session complete!');write('hint','Tour preview')}
 if(id==='stage'||id==='prompt'){
 const phase=index===8?'out':'in',start=performance.now();
 function loop(){draw(phase,((performance.now()-start)/1000%pace[phase])/pace[phase],true);preview=requestAnimationFrame(loop)}
 loop();
 }
 if(!guide.open)guide.showModal();
 target.scrollIntoView({block:target.getBoundingClientRect().top<innerHeight/2?'start':'end'});
 guide.scrollTop=0;place();$('next').focus({preventScroll:true});
}
$('tour').onclick=()=>{$('menu').close();index=0;showStep()};
$('prev').onclick=()=>{index--;showStep()};
$('next').onclick=()=>{if(++index===steps.length)guide.close();else showStep()};
$('skip').onclick=()=>guide.close();
guide.onclose=()=>{cancelAnimationFrame(preview);target.classList.remove('focus');render();$('help').focus({preventScroll:true})};
window.addEventListener('resize',place);window.addEventListener('scroll',place);
$('topic').setAttribute('aria-live','polite');
$('detail').setAttribute('aria-live','polite');


