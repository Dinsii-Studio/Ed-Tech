
'use strict';
const $=id=>document.getElementById(id), c=$('world').getContext('2d'), reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
const icon=d=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="'+d+'"/></svg>';
$('pause').innerHTML=icon('M8 5V19M16 5V19');$('stats').innerHTML=icon('M5 19V12M12 19V5M19 19V9');$('back').innerHTML=icon('M20 12H4L11 5M4 12L11 19');
$('back').hidden=location.protocol==='file:'||window.top!==window.self;
$('back').onclick=()=>location.href='../../games.php';
// Letter skeletons with a continuous navy outline and dimensional lower edge.
const letters={T:'M0 0H42M21 0V58',O:'M21 0Q0 0 0 28Q0 58 21 58Q42 58 42 28Q42 0 21 0Z',W:'M-3 0L4 58L22 25L39 58L48 0',E:'M37 0H0V58H37M0 28H30',R:'M0 58V0H21Q42 0 42 17Q42 34 21 34H0M20 34L43 58',B:'M0 0V58H22Q43 58 43 43Q43 28 22 28H0H21Q39 28 39 14Q39 0 21 0Z',L:'M0 0V58H36',C:'M40 7Q35 0 21 0Q0 0 0 29Q0 58 21 58Q35 58 40 51',K:'M0 0V58M39 0L1 33M18 20L43 58',S:'M38 5Q5 -9 2 13Q0 26 21 29Q44 32 40 46Q37 64 0 54'};
for(let [dy,w,col] of [[6,31,'#174887'],[0,31,'#174887'],[5,20,null],[0,20,null]]){
$('logo').innerHTML+=[...'TOWERBLOCKS'].map((l,i)=>'<path transform="translate('+[5,65,130,201,258,350,413,468,530,590,653][i]+' '+(12+dy)+')" d="'+letters[l]+'" fill="none" stroke="'+(col||(i<5?(dy?'#9edffa':'white'):(dy?'#f7901b':'#ffda39')))+'" stroke-width="'+w+'" stroke-linecap="round" stroke-linejoin="round"/>').join('')}
let data={best:0,games:0,total:0,perfect:0,mute:false},saved=true;
try{const old=JSON.parse(localStorage.getItem('dinsii.tower.v2'));if(old){for(const key of Object.keys(data))data[key]=old[key]??data[key];if(Object.keys(old).length>Object.keys(data).length)save()}}catch{saved=false}
function save(){try{localStorage.setItem('dinsii.tower.v2',JSON.stringify(data))}catch{saved=false}}
let audio;
function tone(f,d=.16,delay=0){
 if(data.mute)return;
 try{audio??=new AudioContext();audio.resume();let o=audio.createOscillator(),g=audio.createGain(),t=audio.currentTime+delay;o.frequency.value=f;g.gain.setValueAtTime(.001,t);g.gain.linearRampToValueAtTime(.115,t+.009);g.gain.exponentialRampToValueAtTime(.001,t+d);o.connect(g).connect(audio.destination);o.start(t);o.stop(t+d)}catch{}
}
function sound(){ $('sound').innerHTML=icon('M3 9H7L12 5V19L7 15H3Z '+(data.mute?'M16 10L21 15M21 10L16 15':'M16 8Q20 12 16 16M19 5Q26 12 19 19'));$('sound').ariaLabel=data.mute?'Enable sound':'Mute sound'}
sound();$('sound').onclick=()=>{data.mute=!data.mute;sound();save();tone(550)};
let W,H,U,time=0,state='home',stack=[],moving,axis,offset,dir,score,perfect,cam,fx=[],flash=0,last,previous;
const base=()=>({x:0,z:0,w:1,d:1,n:0}), panel=$('panel');
function ui(){
 let home=state==='home';$('home').hidden=!home;$('hud').hidden=home;$('pause').hidden=home;$('stats').hidden=!home;$('back').hidden=!home||location.protocol==='file:'||window.top!==window.self;
 $('best').textContent=data.best;$('score').textContent=score||0;$('hint').hidden=state!=='play'||score>1;layout()
}
function spawn(){
 axis=score%2?'z':'x';moving={...stack.at(-1),n:score+1};dir=score%4<2?1:-1;offset=-dir*1.08;moving[axis]+=offset
}
function start(){
 document.activeElement.blur();panel.close();state="play";stack=[base()];fx=[];score=cam=perfect=flash=0;previous=data.best;$('feedback').textContent='';spawn();ui();tone(440);tone(660,.2,.08);last=performance.now()
}
function drop(){
 if(state!=='play')return;
 const a=axis,k=a==='x'?'w':'d',size=moving[k],delta=Math.abs(offset),sign=Math.sign(offset);
 function fall(b){fx.push({b,a,sign,t:0})}
 if(delta>=size){
 fall(moving);moving=null;state='end';data.games++;data.total+=score;data.perfect+=perfect;save();ui();tone(294,.3);tone(196,.4,.12);setTimeout(results,440);return
 }
 if(delta<=Math.min(.048,size*.35)){
 moving[a]-=offset;perfect++;flash=1;
 $('feedback').textContent='Perfect!';tone(715);tone(990,.26,.07)
 }else{
 fall({...moving,[k]:delta,[a]:moving[a]+sign*(size-delta)/2});moving[k]-=delta;moving[a]-=offset/2;
 $('feedback').textContent=Math.round((1-delta/size)*100)+'% aligned';tone(320+score%8*30)
 }
 if(!reduced)for(let id of ['feedback','score'])$(id).animate([{transform:'scale(1.2)'},{transform:'scale(1)'}],240);
 stack.push(moving);if(stack.length>26)stack.shift();score++;if(score>data.best){data.best=score;save()}spawn();ui()
}
function menu(){panel.close();document.activeElement.blur();state='home';ui()}
function modal(title,content,label,action,home=false){
 panel.innerHTML='<h2 id=title>'+title+'</h2>'+content+'<button class=primary>'+label+'</button>'+(home?'<br><button class=link>Home</button>':'');
 panel.querySelector('button').onclick=action;if(home)panel.querySelector('.link').onclick=menu;panel.showModal();panel.scrollTop=0
}
function grid(obj){return '<div class=grid>'+Object.entries(obj).map(([key,v])=>'<div><b>'+v+'</b>'+key+'</div>').join('')+'</div>'}
function results(){
 modal(score>previous?'New best!':score?'Tower complete!':'Try once more',grid({'Blocks':score,'Best':data.best,'Perfect drops':perfect})+'<p>'+(score===0?'Wait until the moving block covers the base, then tap.':perfect===score?'Every block you stacked was perfect!':'Watch the front corners. Tap when they line up.')+'</p>','Play again',start,true)
}
function pause(){if(state!=="play")return;state="paused";ui();modal('Paused','<p>'+score+' blocks stacked</p>','Resume',()=>{panel.close();document.activeElement.blur();state="play";last=performance.now();ui()},true)}
$('start').onclick=start;$('pause').onclick=pause;
$('guide').onclick=()=>modal('How to play','<ol><li>Watch the block slide across the tower.</li><li>Tap, click or press Space when the edges line up. A perfect drop keeps the whole block.</li><li>Overhangs fall away. The next block changes direction and moves a little faster.</li><li>Each block earns one point. Miss the tower and the round ends.</li></ol>','Got it',menu);
$('stats').onclick=()=>modal('My stats',grid({'Best tower':data.best,'Rounds finished':data.games,'Perfect drops':data.perfect})+'<p>'+data.total+' blocks in completed rounds</p><p>'+(saved?'Saved in this browser':'Available this session only')+'</p>','Done',menu);
panel.oncancel=e=>{e.preventDefault();if(state==='end')menu();else panel.querySelector('button').click()};
$('world').onpointerdown=e=>{if(e.isPrimary&&e.button===0)drop()};
document.onkeydown=e=>{
 if(e.repeat)return;
 if(panel.open){if(e.code==='Escape'&&state==='end'){e.preventDefault();menu()}return}
 if(e.code==="Space" && document.activeElement.matches("button:focus-visible"))return;
 if(e.code==="Space"){e.preventDefault();state==='home'?start():drop()}
 if(e.code==='Escape'||e.code==='KeyP'){e.preventDefault();pause()}
};
document.onvisibilitychange=()=>{if(document.hidden)pause()};window.onblur=pause;
// Sky, distant buildings and cloud banks
let sky=document.createElement('canvas'),previewSize,previewY,playY;
const main=document.querySelector('main'),footer=document.querySelector('footer');
// Use the space between actual controls, including device safe areas.
function layout(){
 const bounds=main.getBoundingClientRect();
 if(state==='home'){
  const title=$('logo').getBoundingClientRect();
  const startY=title.bottom+Math.min(17,H*.035),endY=bounds.top+footer.offsetTop-6;
  previewSize=Math.max(1,Math.min((endY-startY)/3.55,bounds.width*.285,H*.166));
  previewY=(startY+endY)/2+previewSize*.965;
 }else{
  const ceiling=$('hud').getBoundingClientRect().bottom+6;
  const floor=bounds.bottom-Math.min(68,H*.14);
  playY=Math.max(H*.57,(ceiling+floor)/2);
  U=Math.max(1,Math.min(bounds.width*.231,H*.218,(playY-ceiling)/1.12,(floor-playY)/1.03));
 }
}
function resize(){
 const rect=c.canvas.getBoundingClientRect();
 W=Math.max(1,rect.width);H=Math.max(1,rect.height);
 layout();
 const r=Math.min(devicePixelRatio||1,2,Math.sqrt(8300000/(W*H)));
 sky.width=c.canvas.width=W*r;sky.height=c.canvas.height=H*r;c.scale(r,r);
 const g=sky.getContext('2d');g.scale(r,r);
 let glow=g.createRadialGradient(W*.5,H*.63,0,W*.5,H*.63,H*.65);glow.addColorStop(0,'#ffffe496');glow.addColorStop(1,'#ffffff00');g.fillStyle=glow;g.fillRect(0,0,W,H);
 let seed=7,rand=()=>((seed=seed*16807%2147483647)/2147483647);
 for(let i=0;i<3;i++){
 g.fillStyle=['#a7def1','#87c9eb','#6cb2df'][i];let x=-10;
 while(x<W){let w=H*(.026+rand()*.055),y=H*(.68+i*.085-rand()*.14+.17*Math.sin(Math.PI*x/W));g.fillRect(x,y,w,H);
 if(rand()<.45){g.fillRect(x+w*.2,y-w*.28,w*.6,w*.31);g.fillRect(x+w*.48,y-w*.75,2,w)}
 g.save();g.fillStyle='#ffffff50';for(let a=5;a<w-6;a+=10)for(let b=y+8;b<H;b+=14)if(rand()<.55)g.fillRect(x+a,b,4,7);g.restore();x+=w+rand()*8}
 }
 for(let i=0;i<3;i++){g.fillStyle=['#c4ecff','#e4f7ff','#fff'][i];for(let x=-.1*H;x<W+.12*H;x+=.075*H){let y=H*(.89+i*.073+.125*Math.sin(Math.PI*x/W)),radius=H*(.075+rand()*.07);g.beginPath();g.arc(x,y,radius,0,7);g.fill();g.fillRect(x-radius,y,2*radius,H)}}
}
let pending;
function scheduleResize(){cancelAnimationFrame(pending);pending=requestAnimationFrame(resize)}
window.addEventListener('resize',scheduleResize);
window.visualViewport?.addEventListener('resize',scheduleResize);
if(window.ResizeObserver)new ResizeObserver(scheduleResize).observe(main);
resize();ui();
function cloud(x,y,r){
 c.save();c.translate(x,y);c.scale(r,r);c.globalAlpha=.8;
 for(let j of [0,1]){c.fillStyle=j?'#fff':'#d3f4ff';c.beginPath();for(let [a,b,s] of [[-1,0,.48],[-.27,-.32,.8],[.59,-.12,.6],[1.18,.09,.39]]){c.moveTo(a+s,b);c.arc(a,b-j*.09,s,0,7)}c.fill();c.fillRect(-1,.1-j*.09,2.18,.38)}c.restore()
}
function balloon(x,y,s,red){
 c.save();c.translate(x,y);c.scale(s,s);
 c.strokeStyle='#805375';c.lineWidth=.035;c.stroke(new Path2D('M-.26 .56L-.11 1.04H.11L.26 .56'));
 c.fillStyle='#aa5e47';c.fillRect(-.14,1,.28,.23);c.fillStyle='#ffbd55';c.fillRect(-.17,.96,.34,.09);
 for(let [width,color] of [[1,red?'#ef4760':'#7560ef'],[.71,'#fff2cc'],[.33,red?'#ff6a51':'#9274ff']]){
 c.save();c.scale(width,1);c.fillStyle=color;c.fill(new Path2D('M0 -.8C-.84 -.8 -1 .04 -.2 .76H.2C1 .04 .84 -.8 0 -.8'));c.restore()}
 c.fillStyle='#ffd16a';c.fillRect(-.2,.71,.4,.09);c.restore()
}
function star(x,y,r){
 c.save();c.translate(x,y);c.scale(r,r);c.fillStyle='white';c.fill(new Path2D('M0 -1Q.1 -.1 .8 0Q.1 .1 0 1Q-.1 .1 -.8 0Q-.1 -.1 0 -1'));c.restore()
}
const palette=[259,233,204,175,145,43,15,346,313,276];
function block(b,origin,scale,dy=0,angle=0){
 const x=(b.x-b.z)*scale+W/2,y=origin+((b.x+b.z)*.395-b.n*.25)*scale+dy;
 let w=b.w*scale,d=b.d*scale,h=.25*scale,hue=palette[Math.max(0,b.n)%10];
 c.save();c.translate(x,y+h/2);c.rotate(angle);c.translate(0,-h/2);
 const A=[(d-w)/2,-(w+d)*.1975],B=[(w+d)/2,(w-d)*.1975],C=[-A[0],-A[1]],D=[-B[0],-B[1]],down=p=>[p[0],p[1]+h];
 const col=l=>'hsl('+hue+' 92% '+l+'%)';
 function face(points,l){
 let g=c.createLinearGradient(0,-scale*.21,scale*.12,h+scale*.2);g.addColorStop(0,col(l+7));g.addColorStop(1,col(l-5));c.fillStyle=c.strokeStyle=g;c.lineWidth=Math.min(4,scale*.028,w*.35,d*.35);c.lineJoin='round';c.beginPath();for(let p of points)c.lineTo(...p);c.closePath();c.stroke();c.fill()
 }
 face([D,C,down(C),down(D)],56);face([B,C,down(C),down(B)],44);face([A,B,C,D],71);
 c.strokeStyle='#ffffff77';c.lineWidth=scale*.013;c.beginPath();for(let p of [D,C,B])c.lineTo(...p);c.stroke();
 c.restore()
}
function draw(now){
 let dt=Math.max(0,Math.min(.05,(now-last)/1000||0));last=now;
 if(state!=='paused')time+=dt;
 let t=reduced?0:time,home=state==='home';
 c.clearRect(0,0,W,H);c.drawImage(sky,0,0,W,H);
 for(let [x,y,s] of [[.05,.32,.053],[.95,.39,.065],[.25,.53,.028],[.72,.61,.035],[.79,.12,.019],[.09,.62,.042]])cloud(x*W+Math.sin(t*.22+x*13)*W*.03,y*H,Math.min(H,W)*s);
 if(home){
 balloon(W*.13,previewY-previewSize*1.25+Math.sin(t)*7,Math.min(W,H)*.058,true);balloon(W*.87,previewY-previewSize*1.92+Math.cos(t*.8)*6,Math.min(W,H)*.04,false);
 let u=previewSize,o=previewY+Math.sin(t*1.6)*Math.min(4,u*.035);
 c.fillStyle='#2462ad30';c.beginPath();c.ellipse(W/2,previewY+.58*u,u*.83,u*.14,0,0,7);c.fill();
 for(let n=0;n<7;n++)block({...base(),n,x:[0,0,.065,.065,-.04,-.04,.15*Math.sin(t*1.4)][n],z:n===3||n===4?.05:0},o,u);
 block({...base(),n:7,x:.35*Math.sin(t*1.4+.45)},o,u,-u*(.28+.055*Math.cos(t*2)));
 for(let [x,y,r] of [[-1.25,-1.65,12],[1.29,-1.03,10],[1.1,-2.12,6],[-1.31,-.4,6]])star(W/2+x*u,o+y*u,r*(1+.24*Math.sin(t*3+x)))
 }else{
 if(state==='play'){
 offset+=dir*dt*Math.min(2.65,1.04+score*.053);
 if(Math.abs(offset)>1.08){offset=Math.sign(offset)*(2.16-Math.abs(offset));dir*=-1}
 moving[axis]=stack.at(-1)[axis]+offset;
 cam+=(score-cam)*(reduced?1:1-Math.exp(-13*dt));flash=Math.max(0,flash-dt*2.75)
 }
 const top=stack.at(-1),o=playY+U*(cam*.25-(top.x+top.z)*.395);
 c.save();c.translate(-(top.x-top.z)*U,0);
 for(let n=-Math.ceil((H-o)*4/U)-3;n<0;n++)block({...base(),n},o,U);
 for(let b of stack)block(b,o,U);
 if(flash){c.save();c.translate((top.x-top.z)*U,playY);c.scale(1+(1-flash)*.55,1+(1-flash)*.55);c.strokeStyle='rgba(255,255,255,'+flash+')';c.lineWidth=4;c.beginPath();for(let [i,j] of [[-1,-1],[1,-1],[1,1],[-1,1]])c.lineTo((top.w*i-top.d*j)*U/2,(top.w*i+top.d*j)*.1975*U);c.closePath();c.stroke();c.restore()}
 if(moving)block(moving,o,U);
 for(let f of fx){if(state!=='paused'){f.t+=dt;f.b[f.a]+=dt*f.sign*.85}block(f.b,o,U,H*f.t*f.t*2,reduced?0:f.sign*f.t*2.3)}
 fx=fx.filter(f=>f.t<.8);c.restore()
 }
 requestAnimationFrame(draw)
}
requestAnimationFrame(draw)
