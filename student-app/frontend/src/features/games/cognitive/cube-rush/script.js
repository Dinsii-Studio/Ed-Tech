
const $=s=>document.querySelector(s),icons={
help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 2.8q-1 .4-1 1.7M12 17h.01',
gear:'M10 2h4l.7 2.5 2 .9 2.4-1.1 2.2 3.6-2 2v4.2l2 2-2.2 3.6-2.4-1.1-2 .9L14 22h-4l-.7-2.5-2-.9-2.4 1.1-2.2-3.6 2-2V9.9l-2-2 2.2-3.6 2.4 1.1 2-.9ZM16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
clock:'M20.5 14a8.5 8.5 0 1 1-17 0 8.5 8.5 0 1 1 17 0M10 2h4M12 2v3M19 7l1.5-1.5M12 10v4l3 1',
moves:'M3 8h17l-4-4M21 16H4l4 4',cup:'M6 3h12v6a6 6 0 0 1-12 0ZM6 5H2q0 7 5 7M18 5h4q0 7-5 7M12 15v6M7 21h10',
play:'M6 4Q6 2 8 3L21 11Q22 12 21 13L8 21Q6 22 6 20Z',down:'M7 10l5 5 5-5',level:'M4 19v-4M10 19V10M16 19V5',
orbit:'M5 8C-5 16 14 20 21 13Q24 10 19 8M2 8h4v4M9 5h6v6H9zM9 19h6',close:'M6 6l12 12M18 6 6 18',undo:'M3 10l5-5M3 10l5 5M3 10h11q7 0 7 6v3',redo:'M21 10l-5-5M21 10l-5 5M21 10H10q-7 0-7 6v3',pause:'M8 5v14M16 5v14',home:'M3 12a9 9 0 1 0 2-6M5 2v5h5'}
function ui(s){return s.replace(/@(\w+)/g,(_,k)=>'<svg viewBox="0 0 24 24" fill="'+(k==='play'?'currentColor':'none')+'" stroke="currentColor" stroke-width="'+(k==='level'||k==='pause'?3:1.9)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[k]+'"/></svg>')}
$('main').innerHTML=ui($('main').innerHTML)
$('#splash').innerHTML=$('.logo').outerHTML
setTimeout(()=>$('#splash').remove(),2000)
const board=$('#world'),ctx=board.getContext('2d'),dlg=$('dialog'),foot=$('footer'),hint=$('#hint'),pi=Math.PI,Q=pi/2,axes=[[1,0,0],[0,1,0],[0,0,1]],pal=[['#ff6876','#e81239'],['#ffaa45','#ff5708'],['#53edb1','#00a870'],['#fff88b','#ffbf08'],['#69c5ff','#1154ee'],['#ffffff','#c2d4ed']]
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0),add=(a,b,t=1)=>a.map((x,i)=>x+t*b[i]),cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u],rot=(p,i,r)=>{let a=(i+1)%3,b=(i+2)%3,v=p.slice(),c=Math.cos(r),s=Math.sin(r);v[a]=p[a]*c-p[b]*s;v[b]=p[b]*c+p[a]*s;return v}
let yaw=-.68,pitch=-.52,W,H,X,Y,S,cubes,hits,drag,anim,busy=false,mode='home',moves=[],future=[],route=[],elapsed=0,started=0,tour=0,opts={level:1,sound:true,speed:210,records:{}}
try{Object.assign(opts,JSON.parse(localStorage.cubeRush))}catch{}
function save(){try{localStorage.cubeRush=JSON.stringify(opts)}catch{}}
function reset(){cubes=[];for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){let p=[x,y,z];cubes.push({p,f:axes.flatMap((v,i)=>[1,-1].map((d,j)=>({n:v.map(a=>a*d),c:p[i]==d?2*i+j:-1})))})}}
function apply([i,l,d]){let r=p=>rot(p,i,d*Q).map(Math.round);for(let b of cubes)if(b.p[i]==l){b.p=r(b.p);for(let f of b.f)f.n=r(f.n)}}
function solved(){let map={};for(let b of cubes)for(let f of b.f)if(f.c>=0){if(f.n in map&&map[f.n]!=f.c)return false;map[f.n]=f.c}return true}
function view(p){return rot(rot(p,1,yaw),0,pitch)}
function resize(){
W=board.clientWidth;H=board.clientHeight;let box=$('#space').getBoundingClientRect();X=box.x+box.width/2;Y=box.y+box.height*.48;S=Math.min(box.width/5.25,box.height/5.65,117)
for(let el of [board,$('#sky'),$('#fx')]){let k=Math.min(devicePixelRatio,2);el.width=W*k;el.height=H*k;el.getContext('2d').scale(k,k)}
let c=$('#sky').getContext('2d'),seed=309,r=()=>((seed=seed*16807%2147483647)/2147483647)
for(let i=0;i<W*H/2100;i++){let x=W*r(),y=H*r(),a=r();c.fillStyle='rgba(213,206,255,'+(.15+r()*.68)+')';c.beginPath();c.arc(x,y,.35+a*a*1.1,0,7);c.fill();if(a>.966){c.save();c.translate(x,y);c.beginPath();c.moveTo(0,-7);c.quadraticCurveTo(.6,0,5,0);c.quadraticCurveTo(.6,0,0,7);c.quadraticCurveTo(-.6,0,-5,0);c.quadraticCurveTo(-.6,0,0,-7);c.fill();c.restore()}}
c.save();c.translate(X,Y);c.scale(S,S)
for(let [a,b,t,h,col] of [[5.6,1.56,-.27,3.09,'#af76ff'],[6.9,2.06,.24,5.52,'#59d9ff'],[8,2.32,-.27,.85,'#fa87ec']]){
c.save();c.rotate(t);c.beginPath();c.ellipse(0,0,a,b,0,0,7);c.strokeStyle='#ba98ff36';c.lineWidth=.009;c.stroke();if(X<W*.4){c.restore();continue}c.translate(a*Math.cos(h),b*Math.sin(h));let g=c.createRadialGradient(-.05,-.07,0,0,0,.15);g.addColorStop(0,'white');g.addColorStop(.48,col);g.addColorStop(1,'#372074');c.fillStyle=g;c.shadowColor=col;c.shadowBlur=25;c.beginPath();c.arc(0,0,.14,0,7);c.fill();c.restore()}
c.translate(0,2.37);c.scale(1,.155);let g=c.createRadialGradient(0,0,0,0,0,2.5);g.addColorStop(0,'#06011ffc');g.addColorStop(.65,'#10072477');g.addColorStop(1,'#7e48ff00');c.fillStyle=g;c.fillRect(-3,-3,6,6);for(let a of [1.92,2.23]){c.strokeStyle='#ae8fff60';c.lineWidth=.017;c.beginPath();c.arc(0,0,a,0,7);c.stroke()}c.restore();draw()}
function draw(){
ctx.clearRect(0,0,W,H);hits=[]
let list=cubes.map(b=>{let on=anim&&b.p[anim.i]==anim.l,tr=v=>view(on?rot(v,anim.i,anim.r):v),p=tr(b.p);return {b,tr,p,order:anim?view(axes[anim.i])[2]*b.p[anim.i]:0}}).sort((a,b)=>a.order-b.order||a.p[2]-b.p[2])
for(let {b,tr,p} of list)for(let f of b.f){
let n=tr(f.n);if(n[2]<.001)continue
let k=f.n.findIndex(Boolean),u=tr(axes[(k+1)%3]),v=tr(axes[(k+2)%3]),m=add(p,n,.5)
ctx.save();ctx.translate(X+m[0]*S,Y+m[1]*S);ctx.transform(S*u[0],S*u[1],S*v[0],S*v[1],0,0)
function rect(w,r,color,dy=0){ctx.beginPath();ctx.roundRect(-w/2,-w/2+dy,w,w,r);ctx.fillStyle=color;ctx.fill()}
rect(1.012,.072,'#090817');rect(.976,.11,'#262438');rect(.955,.105,'#0a0b16')
if(f.c>=0){
let [a,z]=pal[f.c],g=ctx.createLinearGradient(-.48*(u[1]+.45*u[0]),-.48*(v[1]+.45*v[0]),.48*(u[1]+.45*u[0]),.48*(v[1]+.45*v[0]))
g.addColorStop(0,a);g.addColorStop(.12,z);g.addColorStop(.86,z);g.addColorStop(1,a)
rect(.902,.119,g);rect(.902,.119,'#05021f52')
let light=ctx.createLinearGradient(-.56*(u[1]+.4*u[0]),-.56*(v[1]+.4*v[0]),.56*(u[1]+.4*u[0]),.56*(v[1]+.4*v[0]))
light.addColorStop(0,'white');light.addColorStop(.065,a);light.addColorStop(.86,z);light.addColorStop(1,z)
rect(.854,.108,light);ctx.strokeStyle='#ffffff45';ctx.lineWidth=.012;ctx.stroke()
if(n[0]>.3)rect(.854,.108,'#1200381a')
hits.push({b,k,n:f.n,u,v,m})
}ctx.restore()
}}
function pick(x,y){x=(x-X)/S;y=(y-Y)/S;return hits.slice().reverse().find(({u,v,m})=>{let a=x-m[0],b=y-m[1],d=u[0]*v[1]-v[0]*u[1];return Math.max(Math.abs((a*v[1]-b*v[0])/d),Math.abs((b*u[0]-a*u[1])/d))<=.501})}
let ac
document.addEventListener('pointerdown',()=>{try{ac??=new AudioContext();if(ac.state==='suspended')ac.resume()}catch{}},true)
function sound(win=false){if(!ac||!opts.sound)return
let t=ac.currentTime
if(!win){let b=ac.createBuffer(1,Math.floor(ac.sampleRate*.08),ac.sampleRate),data=b.getChannelData(0);for(let i=0;i<data.length;i++)data[i]=(Math.random()-.5)*.23*Math.exp(-i/data.length*6);let s=ac.createBufferSource();s.buffer=b;s.connect(ac.destination);s.start()}
;(win?[392,494,587,784,988]:[320+Math.random()*50,830]).forEach((f,i)=>{let o=ac.createOscillator(),g=ac.createGain(),a=t+i*(win?.11:.022),d=win?.56:.065;o.type=win?'sine':'triangle';o.frequency.value=f;g.gain.setValueAtTime(.001,a);g.gain.exponentialRampToValueAtTime(.105,a+.004);g.gain.exponentialRampToValueAtTime(.0001,a+d);o.connect(g).connect(ac.destination);o.start(a);o.stop(a+d)})}
function turn([i,l,d],from=0,ms=opts.speed){busy=true;return new Promise(resolve=>{let t=performance.now();function frame(now){let a=Math.min(1,(now-t)/ms),ease=1-(1-a)**3+1.23*a*a*Math.sin(pi*a)*(1-a);anim={i,l,r:from+(d*Q-from)*ease};if(a<1){draw();requestAnimationFrame(frame)}else{anim=null;if(d){apply([i,l,d]);sound()}draw();busy=false;resolve()}}requestAnimationFrame(frame)})}
board.onpointerdown=e=>{if(busy||drag||!e.isPrimary)return;board.setPointerCapture(e.pointerId);let x=e.clientX,y=e.clientY;drag={x,y,yaw,pitch,h:mode==='play'||mode==='tour'&&tour===1?pick(x,y):null}}
board.onpointermove=e=>{if(!drag||!e.isPrimary)return;let {x,y,h}=drag,dx=e.clientX-x,dy=e.clientY-y
if(!h){if(Math.hypot(dx,dy)>9)drag.moved=true;yaw=drag.yaw+dx*1.3/S;pitch=drag.pitch-dy*1.3/S;draw();return}
if(!anim&&Math.hypot(dx,dy)>6){
let options=[1,2].map(j=>{let i=(h.k+j)%3,t=view(cross(axes[i],h.n)),len=Math.hypot(t[0],t[1]);return {i,l:h.b.p[i],r:0,tx:t[0]/len,ty:t[1]/len,score:Math.abs(t[0]*dx+t[1]*dy)/len}})
anim=options.sort((a,b)=>b.score-a.score)[0]}
if(anim){anim.r=Math.max(-Q,Math.min(Q,(dx*anim.tx+dy*anim.ty)/S*1.14));draw()}}
board.onpointerup=board.onpointercancel=async e=>{if(!drag||!e.isPrimary)return;let {h,moved}=drag;drag=null
if(anim){let {i,l,r}=anim,d=Math.abs(r)>.4&&e.type==='pointerup'?Math.sign(r):0,m=[i,l,d];await turn(m,r,opts.speed*.78);if(d){if(mode==='play')record(m);else {practiceMove=m;nextTour()}}}
else if(!h&&moved&&mode==='tour'&&tour===0&&e.type==='pointerup')nextTour()}
const levels=['Starter','Easy','Medium','Hard'],lengths=[1,3,8,22],inv=([i,l,d])=>[i,l,-d],fmt=t=>[Math.floor(t/60000),Math.floor(t/1000)%60].map(n=>String(n).padStart(2,'0')).join(':')
function clock(){return elapsed+(started?performance.now()-started:0)}
function freeze(){elapsed=clock();started=0}
function resume(){if(mode==='play'&&!dlg.open&&!document.hidden&&!started)started=performance.now()}
function stats(){$('#time').textContent=fmt(clock());$('#count').textContent=moves.length;$('#best').textContent=opts.records[opts.level]!=null?fmt(opts.records[opts.level]):'--:--'}
setInterval(()=>{if(started)stats()},200)
function center(){yaw=-.68;pitch=-.52;draw()}
function home(){mode='home';dlg.close();reset();[[0,1,1],[1,-1,-1],[2,1,1],[0,-1,-1],[1,1,1]].forEach(apply);moves=[];elapsed=started=0;center();stats()
hint.innerHTML=ui('@orbit Drag anywhere to explore the cube')
foot.innerHTML=ui('<button id=level onclick="difficulty()">@level '+levels[opts.level]+' @down</button><button class=primary id=start onclick="start()">@play Start game</button>');resize()}
function available(){return !busy&&!drag&&mode!=='shuffle'&&mode!=='tour'}
function modal(title,body){freeze();dlg.innerHTML=ui('<div class=line><h2>'+title+'</h2><button aria-label="Close" class=icon onclick="dlg.close()">@close</button></div>'+body);if(!dlg.open)dlg.showModal()}
dlg.onclose=()=>{if(mode==='tour'&&tour===3){tour++;showTour();return}if(mode==='won')home();else resume()}
function difficulty(){modal('Difficulty','<p>Choose how many turns mix up your cube.</p>'+levels.map((l,i)=>'<button class="'+(i===opts.level?'primary':'')+'" onclick="opts.level='+i+';save();home()">'+l+' · '+lengths[i]+' turn'+(i?'s':'')+'</button>').join(''))}
function settings(practice=false){if(!practice&&!available())return
modal('Settings','<label>Sound effects<input type=checkbox '+(opts.sound?'checked':'')+' onchange="opts.sound=this.checked;save();sound()"></label><label>Turn speed<select onchange="opts.speed=+this.value;save()">'+[330,210,135].map((s,i)=>'<option value='+s+(opts.speed===s?' selected':'')+'>'+['Slow','Normal','Fast'][i]+'</option>').join('')+'</select></label><p>Choose difficulty on the start screen. Your best time is saved separately for each difficulty.</p><button onclick="center();dlg.close()">Reset view</button><button class=primary onclick="dlg.close()">Done</button>')}
function helpPage(){if(!available())return
modal('How to play','<p>Make each of the six sides one solid color. The center square tells you which color belongs on that side.</p><p>Swipe along a row or column to turn it. Drag the empty space to look underneath or behind the cube.</p><button class=primary onclick="beginTour()">Take a guided tour</button><button onclick="guide()">7 solving steps</button><button onclick="keys()">Keyboard controls</button>')}
function guide(){modal('Solving roadmap','<ol>'+['Build a white cross. Match each edge’s second color to its side center.','Fit the white corners between their matching centers. Turn the white face down.','Find top edges without yellow. Move them between matching side centers in the middle row.','Make a yellow cross on top. Start with a horizontal yellow line or an L pointing left and back. Try F R U R′ U′ F′ and check again.','Turn the yellow corners until yellow covers the top.','Arrange the top corners so their other colors match the sides.','Move the last edges into place. Check all six sides.'].map(x=>'<li>'+x+'</li>').join('')+'</ol><p>F, R and U mean front, right and upper clockwise turns as seen from that face. A prime (′) reverses a turn.</p><button onclick="helpPage()">Back</button>')}
function keys(){modal('Keyboard controls','<p>R · right, L · left, U · up, D · down, F · front, B · back. Hold Shift to reverse a turn. Letters use the original view, even after you rotate the cube.</p><p>Use arrow keys to look around, Space to pause and Z / Y to undo or redo.</p><button onclick="helpPage()">Back</button>')}
let snapshot,practiceMove
function beginTour(){snapshot={cubes,yaw,pitch,mode};practiceMove=null;mode='tour';dlg.close();reset();center();tour=0;$('nav').inert=true;showTour()}
function showTour(){
let steps=['Drag the space around the cube to see its other sides.','Swipe a colored row or column to turn it. Try the top row.','Try Undo to reverse the turn. Redo restores it. Reset view faces the cube forward.','Pause stops the timer. Open Settings with the gear to change sound or turn speed.','Choose Starter for a one-turn puzzle. Press Start game, then match every side to its center.']
hint.innerHTML='';foot.innerHTML=ui('<div id=tour><small>Practice · '+(tour+1)+' / 5</small>'+steps[tour]+'<div class=line><button onclick="endTour()">Exit tour</button><button class=primary onclick="nextTour()">'+(tour<2?'Skip step':tour===4?'Finish':tour===2?'Undo':tour===3?'Settings':'Next')+'</button></div></div>');resize()}
async function nextTour(){if(busy||drag)return
if(tour===1&&!practiceMove){practiceMove=[1,-1,1];await turn(practiceMove)}
if(tour===2)await turn(inv(practiceMove))
if(tour===3){settings(true);return}
if(++tour===5)return endTour();if(tour===1)center();showTour()}
function endTour(){if(busy||drag)return;$('nav').inert=false;({cubes,yaw,pitch,mode}=snapshot);if(mode==='home')home();else{controls();resume()}}
function controls(){hint.innerHTML='Swipe a layer · Drag outside to rotate'
foot.innerHTML=ui('<button id=undo aria-label="Undo" title="Undo" onclick="historyTurn(false)">@undo</button><button id=redo aria-label="Redo" title="Redo" onclick="historyTurn(true)">@redo</button><button aria-label="Reset view" title="Reset view" onclick="if(available())center()">@home</button><button class=primary onclick="pauseGame()">@pause Pause</button>');update();resize()}
function update(){$('#undo').disabled=!moves.length;$('#redo').disabled=!future.length;stats()}
async function start(same=false){if(!available())return;mode='shuffle';dlg.close();moves=[];future=[];elapsed=started=0;reset();center();stats()
if(!same){route=[];for(let j=0;j<lengths[opts.level];j++){let i;do{i=Math.floor(Math.random()*3)}while(i===route.at(-1)?.[0]);route.push([i,Math.random()<.5?-1:1,Math.random()<.5?-1:1])}}
hint.textContent='Mixing the cube…';foot.innerHTML='<button disabled>Get ready</button>';resize()
for(let m of route)await turn(m,0,Math.min(opts.speed,1900/route.length))
if(solved()){let m=[0,1,1];route.push(m);await turn(m)}
mode='play';controls();resume()}
function pauseGame(){if(mode!=='play'||!available())return;modal('Game paused','<p>'+levels[opts.level]+' · '+fmt(elapsed)+' · '+moves.length+' moves</p><button class=primary onclick="dlg.close()">Resume</button><button onclick="start(true)">Retry this scramble</button><button onclick="home()">End game</button>')}
function record(m){moves.push(m);future=[];check()}
async function historyTurn(redo){if(mode!=='play'||!available())return;let a=redo?future:moves,b=redo?moves:future;if(!a.length)return;let m=a.pop();await turn(redo?m:inv(m));b.push(m);check()}
function check(){update();if(!solved())return;freeze();mode='won';let best=elapsed<(opts.records[opts.level]??Infinity);if(best){opts.records[opts.level]=elapsed;save()}stats();sound(true)
modal('Cube solved!','<p>'+levels[opts.level]+' · '+fmt(elapsed)+' · '+moves.length+' move'+(moves.length===1?'':'s')+'</p>'+(best?'<h3>New personal best!</h3>':'')+'<button class=primary onclick="start()">Play again</button><button onclick="home()">Home</button>')
let c=$('#fx').getContext('2d'),t=performance.now(),dots=Array.from({length:160},(_,i)=>[i%2,Math.random()*.6+.1,Math.random()*.9+.6,pal[i%6][1]])
requestAnimationFrame(function rain(now){let s=(now-t)/1000;c.clearRect(0,0,W,H);if(s>2.5||mode!=='won')return;for(let [j,v,w,color] of dots){c.save();c.translate(W*(j+(1-2*j)*s*v),H*(.82-w*s+.61*s*s));c.rotate(s*12+v*30);c.fillStyle=color;c.fillRect(0,0,6*Math.cos(w*s*9),13);c.restore()}requestAnimationFrame(rain)})}
document.onkeydown=async e=>{if(dlg.open||e.ctrlKey||e.metaKey||e.altKey||!available()||mode!=='play')return;let k=e.key.toUpperCase(),i='RLDUFB'.indexOf(k);if(k===' '&&e.target.tagName==='BUTTON')return
if(i>=0&&k.length===1){let l=i%2?-1:1,m=[i>>1,l,l*(e.shiftKey?-1:1)];await turn(m);record(m)}
else if(k==='Z'||k==='Y')historyTurn(k==='Y')
else if(k===' '||k==='ESCAPE'){e.preventDefault();pauseGame()}
else if(k.startsWith('ARROW')){e.preventDefault();yaw+=(k==='ARROWLEFT'?-.25:k==='ARROWRIGHT'?.25:0);pitch+=(k==='ARROWUP'?.25:k==='ARROWDOWN'?-.25:0);draw()}}
document.onvisibilitychange=()=>document.hidden?freeze():resume()
window.onresize=resize;home()
