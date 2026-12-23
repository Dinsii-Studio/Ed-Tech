
const $=s=>document.querySelector(s), el=id=>$('#'+id), board=el('board'), modal=$('dialog'), reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
$('header').inert=$('main').inert=true;
setTimeout(()=>{el('splash').remove();$('header').inert=$('main').inert=false},2000);
function landscape(){
 const c=$('canvas'),g=c.getContext('2d'),w=innerWidth,h=innerHeight,d=Math.min(devicePixelRatio,2);
 c.width=w*d;c.height=h*d;g.scale(d,d);
 g.strokeStyle=getComputedStyle(document.body).getPropertyValue('--accent');g.globalAlpha=.22;g.lineWidth=1.1;
 for(let i=0;i<38;i++){
 let t=i/38;
 g.beginPath();
 const n=+document.body.dataset.skin;
 if(n===1||n===2){
 g.ellipse(w*(n===1?.93:.13),h*(n===1?.9:1.13),w*(.25+t*.32),h*(.22+t*.19),n===1?-.44:.21,0,Math.PI*2);g.stroke();continue
 }
 if(n===3){g.moveTo(0,h*(.72+.28*t*t));g.lineTo(w,h*(.72+.28*t*t));g.moveTo(w*(.25+t*.5),h*.72);g.lineTo(w*(t*2-.5),h);g.stroke();continue}
 if(n===4){g.moveTo(0,h*(.9-.32*t));g.bezierCurveTo(.35*w,h*(1.25-.2*t),.75*w,h*(.34+.8*t),w,h*(.55+.35*t));g.stroke();continue}
 g.moveTo(-5,h*(.78+t*.18));g.bezierCurveTo(.3*w,h*(1.28-t*.12),.55*w,h*(1.04-t*.6),w+5,h*(.18+t*.45));g.stroke()
 }
}
addEventListener('resize',landscape);
const data=[
 ['Pink circle','#ff889f','#ed275e','<circle cx="12" cy="12" r="8"/>',329.63],
 ['Teal triangle','#48f5df','#00a8ad','<path d="M12 4 21 20H3Z"/>',440],
 ['Purple diamond','#bd98ff','#7441ed','<path d="M12 2 22 12 12 22 2 12Z"/>',554.37],
 ['Gold square','#ffdf70','#fa9016','<rect x="4" y="4" width="16" height="16" rx="2"/>',659.25]
];
const icon=path=>'<svg aria-hidden="true" viewBox="0 0 24 24">'+path+'</svg>';
let audio,muted=false,best=0,seq=[],order=[0,1,2,3],phase='home',step=0,score=0,version=0;
try{best=Number(localStorage.patternRepBest)||0;muted=localStorage.patternRepMute==='true'}catch{}
const levels=[['Easy',1,710,290],['Classic',1,500,230],['Hard',3,365,175],['Expert',5,275,125]];
const themes=[
 ['Studio','#f6f2e9','#20212a','#d84516','#fff'],
 ['Matcha','#e4f1df','#102f29','#14674c','#fff'],
 ['Berry','#ffe6ed','#431746','#a61959','#fff'],
 ['Midnight','#15162a','#f7f4ff','#b9a4ff','#17122e'],
 ['Lagoon','#092f39','#f2ffff','#54e4cc','#063331']
];
let level=1,theme=0,scores=[0,0,0,0];
try{
 let saved=JSON.parse(localStorage.patternRepConfig||'{}');
 if(levels[saved.level])level=saved.level;
 if(themes[saved.theme]||saved.theme===5)theme=saved.theme;
 scores=scores.map((v,i)=>Number(saved.scores?.[i])||0);
 scores[1]=Math.max(scores[1],Number(localStorage.patternRepBest)||0)
}catch{}
function save(){try{localStorage.patternRepConfig=JSON.stringify({level,theme,scores})}catch{}}
function paint(choice){
 const now=new Date(),today=Math.floor(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())/86400000);
 const n=choice===5?today%5:choice;document.body.dataset.skin=n;const palette=themes[n];
 ['paper','ink','accent','on'].forEach((key,i)=>document.body.style.setProperty('--'+key,palette[i+1]));
 landscape()
}
function apply(){
 best=scores[level];el('best').value=best;
 el('difficulty').textContent=levels[level][0];paint(theme)
}
function settings(){
 let l=level,t=theme; soundIcon();
 popup('Settings','<fieldset><legend>Difficulty</legend><div class="options" id="levels"></div></fieldset><fieldset><legend>Theme</legend><div class="options" id="themes"></div></fieldset>','Save settings',()=>{level=l;theme=t;storedMute=muted;try{localStorage.patternRepMute=muted}catch{}save();apply()});
 el('exit').textContent='Cancel';
 const group=(id,items,selected,change)=>{
 const root=el(id);
 items.forEach((html,i)=>{
 let option=document.createElement('button');option.innerHTML=html;
 option.setAttribute('aria-pressed',i===selected);
 option.onclick=()=>{for(let b of root.children)b.setAttribute('aria-pressed',b===option);change(i);tone(420+i*50,.16)};
 root.append(option)
 })
 };
 group('levels',levels.map(([name,n],i)=>name+'<small>'+n+' step'+(n===1?'':'s')+' · '+['Slow','Normal','Fast','Very fast'][i]+'</small>'),l,i=>l=i);
 group('themes',themes.map(([name,bg,ink,accent])=>'<em style="background:linear-gradient(135deg,'+bg+' 50%,'+accent+' 50%)"></em>'+name).concat('<em style="background:conic-gradient(orange,teal,violet,orange)"></em>Daily mix'),t,i=>paint(t=i));
}
el('level').onclick=settings;el('settings').onclick=settings;apply();

function tone(f,length=.4,delay=0,vol=.12){
 if(muted)return;
 try{
 audio??=new (window.AudioContext||window.webkitAudioContext)();if(audio.state==='suspended')audio.resume();
 let t=audio.currentTime+delay;
 for(let n of [1,2,3]){
 let o=audio.createOscillator(),g=audio.createGain();o.frequency.value=f*n;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(vol/(n*n),t+.012);g.gain.exponentialRampToValueAtTime(.0001,t+length/Math.sqrt(n));o.connect(g).connect(audio.destination);o.start(t);o.stop(t+length)
 }
 }catch{}
}
function soundIcon(){el('sound').innerHTML=icon('<path d="M3 9h4l6-5v16l-6-5H3Z"/><path d="'+(muted?'M17 10l5 5m0-5-5 5':'M16 8q4 4 0 8m3-11q6 7 0 14')+'"/>');el('sound').innerHTML+='Sound effects<span>'+(muted?'Off':'On')+'</span>';el('sound').setAttribute('aria-checked',String(!muted))}
let storedMute=muted,touring=false;
el('sound').onclick=()=>{muted=!muted;soundIcon();if(muted)audio?.suspend();else tone(523)};
const tiles=data.map(([name,a,b,path],i)=>{
 let t=document.createElement('button');t.className='tile';t.style.cssText='--a:'+a+';--b:'+b;t.innerHTML=icon(path);t.setAttribute('aria-label',name);t.onclick=()=>tap(i);board.append(t);return t
});
function position(){order.forEach((i,j)=>{tiles[i].style.left=(6+j%2*46)+'%';tiles[i].style.top=(12.5+Math.floor(j/2)*42.5)+'%'})}
function state(s,msg='',num=0){
 el('settings').hidden=s!=='home';phase=s;board.className=s;tiles.forEach(t=>{t.disabled=s!=='play';t.classList.remove('lit','hint')});
 for(let id of ['home','start','guide'])el(id).hidden=s!=='home';
 for(let id of ['pause','status','progress'])el(id).hidden=s==='home';
 el('cue').textContent=msg;el('label').textContent='ROUND '+(score/10+1)+'  ·  SCORE '+score;
 if(touring)el('label').textContent='PRACTICE TOUR · '+({watch:'WATCH',shuffle:'SHUFFLE',play:'YOUR TURN',win:'DONE',paused:'PAUSED'}[s]||'');
 progress(num)
}
function progress(n){$('progress').max=seq.length||1;$('progress').value=n;el('count').textContent=n+' / '+seq.length;$('progress').setAttribute('aria-label',el('count').textContent)}
function home(){touring=false;document.body.classList.remove('touring');version++;order=[0,1,2,3];position();state('home')}
home();
const wait=ms=>new Promise(r=>setTimeout(r,ms)),pick=()=>Math.floor(Math.random()*4);
async function watch(){
 const id=++version;step=0;state('watch',touring?'Watch three taps':'Watch closely');await wait(touring?1150:600);
 for(let [j,i] of seq.entries()){
 if(id!==version)return;
 if(touring)el('cue').textContent=(j+1)+' · '+data[i][0]+(j===2?' again':'');tiles[i].classList.add('lit');tone(data[i][4],.56);progress(j+1);
 await wait(touring?860:levels[level][2]);if(id!==version)return;tiles[i].classList.remove('lit');await wait(touring?310:levels[level][3])
 }
 if(id!==version)return;
 state('shuffle',touring?'Follow the shapes as they move':'Shuffling…',seq.length);
 let old=order.join();
 if(touring)order=order.slice(2).concat(order.slice(0,2));else do{for(let i=3;i>0;i--){let j=Math.floor(Math.random()*(i+1));[order[i],order[j]]=[order[j],order[i]]}}while(order.join()===old);
 position();[880,660,440,330].forEach((f,j)=>tone(f,.13,j*.055,.04));
 await wait(touring?1450:740);if(id===version){state('play','Your turn');if(touring)hint()}
}
function hint(wrong=false){
 const i=seq[step];
 tiles.forEach((t,k)=>t.classList.toggle('hint',k===i));
 el('cue').textContent=(wrong?'Try again · ':['Tap the pink circle','Now tap the teal triangle','Tap the triangle again'][step])+(wrong?data[i][0]:'');
}
function tour(){
 touring=true;document.body.classList.add('touring');seq=[0,1,1];tone(262);watch()
}
function start(){touring=false;document.body.classList.remove('touring');tone(262);score=0;seq=Array.from({length:levels[level][1]},pick);watch()}
el('start').onclick=start;
function burst(){
 if(reduced)return;
 for(let j=0;j<32;j++){
 let p=document.createElement('i');p.style.cssText='position:fixed;left:50%;top:50%;pointer-events:none;background:'+data[j%4][1];document.body.append(p);
 let a=j*Math.PI/16,r=board.offsetWidth*(.55+Math.random()*.4);
 p.animate([{transform:'scale(.4)'},{transform:'translate('+r*Math.cos(a)+'px,'+r*Math.sin(a)+'px) rotate(300deg)',opacity:1,offset:.65},{transform:'translate('+r*Math.cos(a)*1.1+'px,'+(r*Math.sin(a)+50)+'px) rotate(440deg)',opacity:0}],{duration:780,easing:'ease-out'}).onfinish=()=>p.remove()
 }}
async function tap(i){
 if(phase!=='play')return;
 const id=version,t=tiles[i];
 if(touring){
  if(i!==seq[step]){tone(220,.23);hint(true);return}
  tone(data[i][4]);progress(++step);
  if(step<seq.length){
   if(!reduced)t.animate([{transform:'scale(.93)'},{transform:'scale(1)'}],180);
   hint();return
  }
  state('win','You got it!',step);burst();tone(659,.5,.14);tone(880,.5,.28);
  popup('Tour complete','<p>You followed the shapes after they moved and tapped the triangle twice. Each new round adds one tap.</p><p>Your best score is unchanged.</p>','Start game',start);return
 }
 if(i!==seq[step]){
 state('end','Round over',step);tone(294,.42);tone(220,.6,.16);
 popup(score?'Nice effort!':'Try once more','<p>Score <strong>'+score+'</strong> &nbsp; · &nbsp; Best '+best+'</p><p>At step '+(step+1)+', you tapped '+data[i][0].toLowerCase()+'. The next tile was the <strong>'+data[seq[step]][0].toLowerCase()+'</strong>.</p>','Play again',start);return
 }
 tone(data[i][4]);progress(++step);
 if(step<seq.length){
 clearTimeout(t.timer);t.classList.add('lit');t.timer=setTimeout(()=>t.classList.remove('lit'),145);return
 }
 score+=10;best=Math.max(best,score);el('best').value=best;scores[level]=best;save();if(level===1)try{localStorage.patternRepBest=best}catch{}
 state('win','Perfect! +10',step);t.classList.add('lit');burst();[659,831,988].forEach((f,j)=>tone(f,.5,.1+j*.09,.07));
 await wait(1050);if(id!==version)return;seq.push(pick());watch()
}
function popup(title,body,action,cb,help=false){
 el('sound').hidden=title!=='Settings';modal.scrollTop=0;el('exit').textContent='Back to home';el('heading').textContent=title;el('details').innerHTML=body;el('action').textContent=action;el('action').onclick=()=>{modal.close();cb()};el('exit').hidden=help;modal.showModal()
}
el('exit').onclick=()=>{modal.close();muted=storedMute;apply();home()};
el('guide').onclick=()=>{popup('How to play','<ol><li><strong>Watch</strong> the tiles light up. Each shape has its own sound.</li><li><strong>Wait</strong> for the shuffle. Remember the colors or shapes, even when they move.</li><li>When you see <strong>Your turn</strong>, tap the same sequence. A tile can repeat.</li></ol><p>Each correct round adds 10 points and one more step. A wrong tap ends the game.</p>','Start tour',tour);el('exit').textContent='Got it'};
function pause(){
 if(modal.open||phase==='home')return;
 if(phase==='win')seq.push(pick());
 version++;state('paused','Paused');popup(touring?'Tour paused':'Game paused',touring?'<p>Resume to watch the three taps again.</p>':'<p>Round '+(score/10+1)+' · Score '+score+'</p><p>The pattern will replay when you resume.</p>','Resume',watch)
}
el('pause').onclick=pause;document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
modal.oncancel=e=>{e.preventDefault();if(phase==='end'||phase==='home'||touring&&phase==='win')el('exit').click();else el('action').click()};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!modal.open&&phase!=='home'){e.preventDefault();pause()}});
