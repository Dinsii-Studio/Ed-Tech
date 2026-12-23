const $=s=>document.querySelector(s);
function landscape(){
 const canvas=$('canvas'),c=canvas.getContext('2d'),w=innerWidth,h=innerHeight,d=Math.min(2,devicePixelRatio);
 canvas.width=w*d;canvas.height=h*d;c.scale(d,d);
 let seed=765;
 const rand=()=> (seed=seed*16807%2147483647)/2147483647;
 const lake=h*.65;
 function sky(y,z,colors){
  let g=c.createLinearGradient(0,y,0,z);
  for(let [p,col] of colors)g.addColorStop(+p,col);
  c.fillStyle=g;c.fillRect(0,y,w,z-y);
 }
 sky(0,lake,[[0,'#101939'],[.37,'#32458d'],[.69,'#917ecc'],[.87,'#ffafbb'],[1,'#ffd497']]);
 function dot(x,y,r,col){c.beginPath();c.arc(x,y,r,0,7);c.fillStyle=col;c.fill()}
 for(let j=0;j<w*h/3400;j++){
  let x=rand()*w,y=rand()*h*.48,r=.4+rand();
  dot(x,y,r,'#ffffffaa');
  if(j%14===0){c.fillRect(x-4,y-.5,8,1);c.fillRect(x-.5,y-4,1,8)}
 }
 let mx=w*.81,my=h*.235,m=Math.min(w*.036,h*.04);
 c.shadowColor='#fff3b3';c.shadowBlur=22;
 c.beginPath();c.arc(mx,my,m,-1.35,2.75);c.bezierCurveTo(mx+m*.15,my+m*.55,mx+m*.85,my-m*.32,mx+m*.22,my-m*.98);c.fillStyle='#fff1c6';c.fill();c.shadowBlur=0;
 for(let j=0;j<36;j++){
  let x=rand()*w,y=h*(.38+rand()*.24);
  c.fillStyle='#ffd4d931';c.beginPath();c.ellipse(x,y,rand()*w*.14,rand()*5,0,0,7);c.fill()
 }
 sky(lake,h,[[0,'#ffc4b4'],[.13,'#9d85dd'],[.36,'#424e98'],[.72,'#172759'],[1,'#0b1535']]);
 for(let i=0;i<650;i++){
  let y=rand(),x=rand();
  c.fillStyle=Math.abs(x-.5)<.06+y*.26?'#fff1dc50':'#e7d8ff22';
  c.fillRect(x*w,lake+y*h*.29,rand()*w*.053,1+rand())
 }
 function tree(x,y,s){
  c.beginPath();c.moveTo(x,y-s);
  for(let a of [1,-1]){
   c.moveTo(x,y-s);
   for(let k=1;k<=7;k++){
    c.lineTo(x+a*s*(.028*k+rand()*.03),y-s*(1-k/7));
    c.lineTo(x+a*s*.014*k,y-s*(1.11-k/7))
   }
   c.lineTo(x,y);c.lineTo(x,y-s)
  }c.fill()
 }
 for(let side=0;side<2;side++){
  c.save();if(side){c.translate(w,0);c.scale(-1,1)}
  ;['#8371af','#57549b','#333c7c','#182858','#0b1637'].forEach((color,i)=>{
   let width=w*[.54,.46,.37,.29,.21][i],base=lake+h*[0,.012,.042,.104,.21][i];
   c.fillStyle=color;c.beginPath();c.moveTo(0,base);
   let points=[];
   for(let x=0;x<=width;x+=2){
    let t=x/width,noise=Math.sin(t*10+i+side*4)*.034+Math.cos(t*21+side)*.013+Math.sin(t*50)*.004;
    let y=base-h*(1-t)*(.16+noise+rand()*.006);
    c.lineTo(x,y);points.push([x,y,t])
   }
   c.lineTo(width,base);c.fill();
   if(i>=2)for(let [x,y,t] of points)if(rand()>.55)tree(x,y+3,h*(1-t)*(.02+rand()*[0,0,.04,.13,.26][i]));
   c.fillRect(0,base,width*.93,2);
  });
  c.restore()
 }
 for(let j=0;j<65;j++){
  let x=rand(),y=.6+rand()*.37;
  if(Math.abs(x-.5)>.32){c.shadowBlur=9;c.shadowColor='#ffdc80';dot(x*w,y*h,rand()*2,'#ffe591')}
 }
}
landscape();window.addEventListener('resize',landscape);
const play=$('#play'),hold=$('#hold'),motion=$('#motion'),rounds=$('#length'),sound=$('#audio');

motion.checked=matchMedia('(prefers-reduced-motion: reduce)').matches;
let state='ready',elapsed=0,start=0,frame,last='',audio;
function chime(i){
 if(!audio||sound.getAttribute('aria-pressed')!=='true')return;
 const o=audio.createOscillator(),g=audio.createGain(),t=audio.currentTime;
 o.frequency.value=[523,659,392,784][i];g.gain.setValueAtTime(0,t);
 g.gain.linearRampToValueAtTime(.065,t+.05);g.gain.exponentialRampToValueAtTime(.0001,t+1.4);
 o.connect(g).connect(audio.destination);o.start();o.stop(t+1.5)
}
sound.onclick=()=>{
 const on=sound.getAttribute('aria-pressed')!=='true';
 if(on){if(!window.AudioContext){sound.disabled=true;return}audio??=new AudioContext();audio.resume()}else audio?.suspend();
 sound.setAttribute('aria-pressed',on);
 $('#waves').setAttribute('d',on?'M16 9q3 3 0 6m3-9q5 6 0 12':'m16 10 5 5m0-5-5 5');chime(0)
};
function render(){
 let n=+rounds.value,cycle=hold.checked?19:12,total=cycle*n;
 let t=state==='running'?(performance.now()-start)/1000:elapsed;
 if(n&&t>=total){t=elapsed=total;state='done';if(last!=='done')chime(3)}
 let pos=t%cycle,r=Math.floor(t/cycle)+1;
 let i=pos<4?0:pos<cycle-8?1:2;
 let active=state==='running',done=state==='done',paused=state==='paused';
 let key=active?r+'-'+i:state;
 if(last!==key){
  $('.orb').dataset.face=active?['in','hold','out'][i]:state;
  last=key;if(active)chime(i);
  $('#cue').textContent=active?['Inhale','Hold gently','Exhale'][i]:done?'Well done!':paused?'Paused':'Ready?';
  $('#round').textContent=done?'Complete':state==='ready'?(n?n+' round'+(n===1?'':'s'):'Continuous'):'Round '+r+(n?' of '+n:'');
  $('#play span').textContent=active?'Pause':paused?'Resume':done?'Breathe again':'Start breathing';
  $('#symbol').setAttribute('d',active?'M6 5h4v14H6zM14 5h4v14h-4z':'M6 4v16l13-8Z');
  document.body.classList.toggle('active',active);
  document.querySelectorAll('.steps div').forEach((el,j)=>{el.hidden=j===1&&!hold.checked;el.classList.toggle('lit',active&&j===i)});
  $('#skip').textContent=hold.checked?'Skip the hold':'Restore hold';
  $('#skip').hidden=!hold.checked&&(active||paused);
 }
 const seconds=n?Math.ceil(total-t):Math.floor(t);
 $('time').textContent=[Math.floor(seconds/60),seconds%60].map(v=>String(v).padStart(2,'0')).join(':');
 $('#count').textContent=active?Math.ceil([4,cycle-8,cycle][i]-pos):done||paused?'Breathe normally':'Follow the cloud';
 let growth=i===0?pos/4:i===1?1:(cycle-pos)/8;
 $('.orb').style.setProperty('--puff',motion.checked?1:1+growth*.13);
 $('.orb').style.transform='scale('+(motion.checked||!active?1:.94+.26*growth)+')';
 if(active)frame=requestAnimationFrame(render)
}
function reset(){cancelAnimationFrame(frame);elapsed=0;state='ready';last='';render()}
function pause(){if(state==='running'){cancelAnimationFrame(frame);elapsed=(performance.now()-start)/1000;state='paused';render()}}
play.onclick=()=>{
 if(state==='running')return pause();
 if(state==='done')elapsed=0;
 start=performance.now()-elapsed*1000;state='running';render()
};
$('#reset').onclick=reset;
$('#skip').onclick=()=>{
 if(!hold.checked){hold.checked=true;reset();return}
 let run=state==='running';pause();hold.checked=false;
 elapsed=Math.floor(elapsed/19)*12+Math.min(elapsed%19,4)+Math.max(0,elapsed%19-11);
 last='';
 if(state!=='paused')reset();
 else if(run)play.click();
 else render()
};
$('#about').onclick=()=>{pause();$('#help').showModal()};
$('#setup').onclick=()=>{pause();$('#options').showModal()};
rounds.onchange=hold.onchange=reset;
motion.onchange=()=>document.body.classList.toggle('still',motion.checked);
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
motion.onchange();reset();

const intro=$('#intro'),main=$('main'),enter=$('#enter'),back=$('#back');
const standalone=location.protocol==='file:' || document.documentElement.hasAttribute('data-standalone');
function showExercise(){
 clearTimeout(opening);
 intro.hidden=true; main.inert=false;
 $('#audio').hidden=$('#about').hidden=back.hidden=false;
 if(document.activeElement===enter)play.focus({preventScroll:true});
}
$('#audio').hidden=$('#about').hidden=true;
const opening=setTimeout(showExercise,motion.checked?350:2200);
enter.onclick=showExercise;
back.onclick=e=>{
 e.preventDefault();
 // Stage 4 corrective pass (approved D-S4-03): during a session Back resets it, as the Reset button does; only Back from the idle screen leaves.
 if(state!=='ready'){reset();return}
 pause();
 if(history.length>1){history.back();return}
 // No history: go to the games page only if it exists here; otherwise use the standalone home screen instead of a 404.
 if(!standalone){fetch(back.href,{method:'HEAD'}).then(r=>{if(r.status!==404)location.href=back.href;else home()},home);return}
 home();
};
function home(){
 clearTimeout(opening);
 intro.classList.add('home');intro.hidden=false;main.inert=true;
 $('#audio').hidden=$('#about').hidden=back.hidden=true;
 enter.textContent=state==='paused'?'Return to session':'Open exercise';
 enter.focus({preventScroll:true});
};
