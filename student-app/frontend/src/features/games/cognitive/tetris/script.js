
const $=id=>document.getElementById(id),ctx=c=>c.getContext('2d'),home=$('home'),board=$('board'),modal=$('modal'),intro=$('intro'),reduce=matchMedia('(prefers-reduced-motion:reduce)').matches
const icons={cup:'M6 3h12v6a6 6 0 0 1-12 0zM6 5H2q0 7 5 7M18 5h4q0 7-5 7M12 15v6M7 21h10',gear:'M10 2h4l1 3 3-1 3 4-2 3v2l2 3-3 4-3-1-1 3h-4l-1-3-3 1-3-4 2-3v-2L3 8l3-4 3 1z M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3q-1 .5-1 2M12 17v.2',go:'M6 3L21 12 6 21Z',pause:'M8 5v14M16 5v14',Left:'M20 12H4l7-7M4 12l7 7',Right:'M4 12h16l-7-7M20 12l-7 7',Rotate:'M21 10a9 9 0 1 0-2 8M21 4v6h-6',Lower:'M12 3v17l-7-7M12 20l7-7',Drop:'M5 3l7 7 7-7M5 10l7 7 7-7M4 21h16'}
function icon(k){return '<svg viewBox="0 0 24 24" fill="'+(k=='go'?'white':'none')+'" stroke="currentColor" stroke-width="'+(k=='pause'?4:2)+'" stroke-linejoin="round" stroke-linecap="round"><path d="'+icons[k]+'"/></svg>'}
document.querySelectorAll('[data-icon]').forEach(e=>e.innerHTML=icon(e.dataset.icon))
function scenery(){
let c=$('sky'),s=document.querySelector('.stars'),w=c.width=s.width=Math.ceil(innerWidth/3),h=c.height=s.height=Math.ceil(innerHeight/3),g=ctx(c),r=ctx(s),seed=82,rand=()=>((seed=seed*16807%2147483647)/2147483647),H=Math.floor(.7*h)
let grad=g.createLinearGradient(0,0,0,h);['#0c0b30','#232068','#7638af','#ff748a','#523694','#100e34'].forEach((v,i)=>grad.addColorStop([0,.28,.5,.7,.71,1][i],v));g.fillStyle=grad;g.fillRect(0,0,w,h)
for(let i=0;i<w*h/390;i++){let a=i%3?g:r,x=rand()*w|0,y=rand()*H|0;a.fillStyle=['#cbc3ff','#967ed5','#ffffff','#6555af'][i%4];a.fillRect(x,y,1,1);if(i%19==0){a.fillRect(x-1,y,3,1);a.fillRect(x,y-1,1,3)}}
let R=Math.min(w*.117,h*.145)|0,X=Math.floor(w*.75),sunY=w<h?Math.floor(h*.19):H-R
for(let y=-R;y<=R;y++){let l=Math.sqrt(R*R-y*y)|0;g.fillStyle=y<0?'#ffdc96':'#ff9c88';if(y<0||y%5>0)g.fillRect(X-l,sunY+y,l*2,1)}
for(let j=0;j<3;j++){let col=['#8642a4','#48268b','#261b60'][j],a=0;for(let x=0;x<w;x++){a=a*.95+rand()*3-1.5;let n=Math.max(0,(Math.abs(x/w-.5)*.36+.034*Math.sin(x*18/w+j*6.8)+.023*Math.cos(x*48/w+j*2)-.037*j)*h+a)|0;g.fillStyle=col;g.fillRect(x,H-n,1,n);g.fillStyle=['#70359c','#391f77','#201953'][j];g.fillRect(x,H,1,n*.56)}}
for(let i=0;i<w*1.6;i++){g.fillStyle=i%3?'#9970fc55':'#ff92bc66';g.fillRect(rand()*w|0,H+rand()*h*.29|0,rand()*14|0,1)}
for(let j=0;j<2;j++){g.fillStyle=j?'#090b27':'#191345';for(let x=0;x<w;x++){let d=Math.abs(x/w-.5),y=(h*(1.08-d*.58+j*.085)+4*Math.sin(x*.09+j))|0;g.fillRect(x,y,1,h);if(rand()<.23){let n=Math.floor((rand()+.35)*h*d*.32);for(let i=0;i<n;i++){let b=Math.floor(i*.22*(.6+(i%6)/10));g.fillRect(x-b,y-n+i,b*2+1,1)}}}}
}
scenery();addEventListener('resize',scenery)
for(let c of document.querySelectorAll('.logo')){
c.width=274;c.height=56;let g=ctx(c),font=['11111/11111/00100/00100/00100/00100/00100','11111/11111/11000/11110/11000/11111/11111','11111/11111/00100/00100/00100/00100/00100','11110/11011/11011/11110/11110/11011/11011','11111/11111/00100/00100/00100/11111/11111','01111/11000/11000/01110/00011/00011/11110']
g.setTransform(1,0,-.1,1,11,3)
for(let [d,b,color] of [[7,3,'#100d3d'],[4,3,'#100d3d'],[0,3,'#100d3d'],[6,0,'#653dc7'],[3,0,'#9671ff'],[0,0,'white']])font.forEach((f,k)=>f.split('/').forEach((row,y)=>[...row].forEach((v,x)=>{if(+v){g.fillStyle=d?color:['white','white','white','#f4f1ff','#e7e1ff','#dad2ff','#c7bdff'][y];g.fillRect(k*44+x*7-b,y*6+d-b,8+b*2,7+b*2)}})))}
const PIECES = [
    [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], // I
    [[0,2,0],[0,2,0],[0,2,2]],                   // L
    [[0,3,0],[0,3,0],[3,3,0]],                   // J
    [[4,4],[4,4]],                               // O
    [[0,0,0],[5,5,5],[0,5,0]],                   // T
    [[0,6,6],[6,6,0],[0,0,0]],                   // S
    [[7,7,0],[0,7,7],[0,0,0]]                    // Z
];
const colors=['','#36ddff','#ffab39','#588aff','#ffda42','#b879ff','#39e5a1','#ff547f']
function block(g,x,y,v,ghost=false){
g.save();g.translate(x*50,y*50);g.fillStyle=colors[v];g.strokeStyle=colors[v]
if(ghost){g.globalAlpha=.2;g.fillRect(2,2,46,46);g.globalAlpha=.85;g.lineWidth=2;g.strokeRect(3,3,44,44)}
else{g.fillRect(1,1,48,48);g.fillStyle='#00033b55';g.fillRect(1,40,48,9);g.fillRect(41,9,8,31);g.fillStyle='#ffffff52';g.fillRect(1,1,48,7);g.fillRect(1,8,7,32);g.fillStyle='#ffffff88';g.fillRect(8,8,6,6)}
g.restore()}
function cells(m,fn){m.forEach((r,y)=>r.forEach((v,x)=>{if(v)fn(x,y,v)}))}
function shape(g,m,x,y,ghost){cells(m,(i,j,v)=>block(g,i+x,j+y,v,ghost))}
function centered(g,m){let a=[],b=[];cells(m,(x,y)=>{a.push(x);b.push(y)});shape(g,m,(g.canvas.width/50-Math.min(...a)-Math.max(...a)-1)/2,(g.canvas.height/50-Math.min(...b)-Math.max(...b)-1)/2)}
;[[4,-25,6,-19],[0,102,12,32],[1,-14,61,16],[5,96,67,-15]].forEach(([k,x,y,a],i)=>{let c=document.createElement('canvas');c.width=c.height=200;c.className='float';c.style.cssText='left:'+x+'%;top:'+y+'%;transform:rotate('+a+'deg);animation-delay:-'+i+'s';centered(ctx(c),PIECES[k]);home.append(c)})
let opt={mode:1,sound:true,guide:true,effects:!reduce,best:0}
try{Object.assign(opt,JSON.parse(localStorage.dinsiiBlocks))}catch{}
function save(){try{localStorage.dinsiiBlocks=JSON.stringify(opt)}catch{}$('best').textContent=opt.best.toLocaleString();document.querySelectorAll('.choices button').forEach((b,i)=>b.setAttribute('aria-pressed',opt.mode==i));document.querySelectorAll('.float,.stars').forEach(c=>c.style.animationPlayState=opt.effects?'running':'paused')}
const modes=['Easy','Normal','Hard']
modes.forEach((name,i)=>{let b=document.createElement('button');b.innerHTML='<span class="bars" style="color:'+['#48edb8','#66dcff','#ff738b'][i]+'">'+'<i></i>'.repeat(i+1)+'</span>'+name;b.onclick=()=>{opt.mode=i;save();tone([392,523,659][i])};document.querySelector('.choices').append(b)})
save()
let audio
function tone(f,len=.1,delay=0,end=f,gain=.05){
if(!opt.sound)return
try{audio??=new AudioContext();if(audio.state=='suspended')audio.resume();let t=audio.currentTime+delay,o=audio.createOscillator(),g=audio.createGain();o.type='triangle';o.frequency.setValueAtTime(f,t);o.frequency.exponentialRampToValueAtTime(end,t+len);g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(gain,t+.007);g.gain.exponentialRampToValueAtTime(.0001,t+len);o.connect(g).connect(audio.destination);o.start(t);o.stop(t+len)}catch{}}
function melody(...notes){notes.forEach((f,i)=>tone(f,.31,i*.083))}
let field,p,next,bag,score,level,lines,mode,active=false,elapsed,ground,resets,clears=[],delay,particles=[],popup,record,repeat,last=0
const empty=()=>Array(10).fill(0)
function take(){if(!bag.length){bag=PIECES.slice();for(let i=6;i>0;i--){let j=Math.floor(Math.random()*(i+1));[bag[i],bag[j]]=[bag[j],bag[i]]}}return bag.pop()}
function fits(x,y,m=p.m){let ok=true;cells(m,(a,b)=>{if(a+x<0||a+x>=10||y+b>=20||field[y+b]?.[x+a])ok=false});return ok}
function spawn(){let m=next;next=take();p={m,x:Math.floor((10-m.length)/2),y:m[0].some(Boolean)?0:-1};ground=elapsed=resets=0;let g=ctx($('preview'));g.clearRect(0,0,250,150);centered(g,next);if(!fits(p.x,p.y))end()}
function start(){close();active=true;home.hidden=true;$('game').hidden=$('pause').hidden=false;document.body.className='playing';field=Array.from({length:20},empty);bag=[];particles=[];popup=null;clears=[];score=lines=0;level=1;mode=opt.mode;record=opt.best;next=take();spawn();stats();draw();melody(392,523,784);$('start').blur()}
function stats(){for(let [k,v] of Object.entries({score,lines,level}))$(k).textContent=v.toLocaleString();if(score>opt.best){opt.best=score;save()}}
function rotate(m){return m.map((r,i)=>m.map(row=>row[i]).reverse())}
function landing(){let y=p.y;while(fits(p.x,y+1))y++;return y}
function action(k){if(!active||modal.open||clears.length)return
if(k=='Drop'){p.y=landing();lock();return}
if(k=='Lower'){if(fits(p.x,p.y+1)){p.y++;elapsed=0}return}
let m=k=='Rotate'?rotate(p.m):p.m
for(let [dx,dy] of k=='Rotate'?[[0,0],[-1,0],[1,0],[-2,0],[2,0],[0,-1],[0,-2]]:[[k=='Left'?-1:1,0]]){
if(fits(p.x+dx,p.y+dy,m)){if(ground&&resets++<12)ground=0;p.x+=dx;p.y+=dy;p.m=m;k=='Rotate'?tone(430,.13,0,880):tone(310,.06,0,240,.026);break}}}
function lock(){
let over=false;cells(p.m,(x,y,v)=>{if(p.y+y<0)over=true;else field[p.y+y][p.x+x]=v})
if(over)return end()
tone(165,.16,0,58,.11)
field.forEach((r,i)=>{if(r.every(Boolean))clears.push(i)})
if(!clears.length){spawn();return}
let n=clears.length,points=[0,40,100,300,1200][n]*level;score+=points;lines+=n;let up=1+Math.floor(lines/10)>level;if(up)level++;stats()
melody(...(up?[523,659,784,1047,1319]:[523,659,784,1047,1319].slice(0,2+n)))
delay=opt.effects?215:1;popup={text:(up?'Level '+level+'   ':'')+'+'+points,t:950}
if(opt.effects)for(let y of clears)for(let i=0;i<50;i++)particles.push({x:i*10,y:y*50+20,dx:Math.random()*.34-.17,dy:-Math.random()*.58,t:690,c:colors[field[y][Math.floor(i/5)]]})}
function draw(){let g=ctx(board);g.clearRect(0,0,500,1000);g.fillStyle='#afa9ff20';for(let i=0;i<20;i++){g.fillRect(0,i*50,500,1.6);g.fillRect(i*50,0,1.6,1000)}
shape(g,field,0,0)
if(clears.length){g.fillStyle='#ffffffbd';clears.forEach(y=>g.fillRect(0,y*50,500,50))}
else if(active){if(opt.guide)shape(g,p.m,p.x,landing(),true);shape(g,p.m,p.x,p.y)}
for(let a of particles){g.fillStyle=a.c;g.fillRect(a.x,a.y,8,8)}
if(popup){g.textAlign='center';g.font='bold 46px Arial';g.fillStyle='white';g.lineWidth=9;g.strokeStyle='#351573';let y=420+popup.t*.08;g.strokeText(popup.text,250,y);g.fillText(popup.text,250,y)}}
function frame(t){let dt=Math.min(65,t-last);last=t
if(active&&!modal.open){
if(clears.length){delay-=dt;if(delay<=0){field=field.filter((_,i)=>!clears.includes(i));while(field.length<20)field.unshift(empty());clears=[];spawn()}}
else{elapsed+=dt;if(elapsed>=Math.max(100,[1450,1000,525][mode]-(level-1)*75)){elapsed=0;if(fits(p.x,p.y+1))p.y++}
if(!fits(p.x,p.y+1)){ground+=dt;if(ground>=430)lock()}else ground=0}
particles=particles.filter(a=>{a.x+=a.dx*dt;a.y+=a.dy*dt;a.dy+=.0012*dt;return(a.t-=dt)>0});if(popup&&(popup.t-=dt)<0)popup=null;draw()}
requestAnimationFrame(frame)}
requestAnimationFrame(frame)
function stop(){clearTimeout(repeat)}
for(let k of ['Left','Right','Rotate','Lower','Drop']){
let b=document.createElement('button');b.innerHTML=icon(k);b.setAttribute('aria-label',k);b.title=k;b.onpointerdown=e=>{e.preventDefault();b.setPointerCapture(e.pointerId);stop();action(k);if(!['Rotate','Drop'].includes(k))repeat=setTimeout(function run(){action(k);repeat=setTimeout(run,k=='Lower'?48:85)},205)};b.onlostpointercapture=stop;b.onclick=e=>{if(!e.detail)action(k)};$('pad').append(b)}
let touch
board.onpointerdown=e=>{touch=[e.clientX,e.clientY,false];board.setPointerCapture(e.pointerId)}
board.onpointermove=e=>{if(!touch||!board.clientWidth)return;let unit=board.clientWidth/10;while(Math.abs(e.clientX-touch[0])>=unit){let right=e.clientX>touch[0];action(right?'Right':'Left');touch[0]+=right?unit:-unit;touch[2]=true}while(e.clientY-touch[1]>=unit){action('Lower');touch[1]+=unit;touch[2]=true}}
board.onpointerup=()=>{if(touch&&!touch[2])action('Rotate');touch=null};board.onpointercancel=()=>touch=null
document.onkeydown=e=>{if(!active||modal.open)return;let k={ArrowLeft:'Left',ArrowRight:'Right',ArrowUp:'Rotate',ArrowDown:'Lower',' ':'Drop',p:'Pause',P:'Pause',Escape:'Pause'}[e.key];if(!k||e.key==' '&&e.target.tagName=='BUTTON')return;e.preventDefault();if(e.repeat&&['Drop','Rotate','Pause'].includes(k))return;k=='Pause'?pause():action(k)}
function close(){modal.close();if(active)document.activeElement.blur();stop()}
function show(title,html,buttons){stop();modal.innerHTML='<h2>'+title+'</h2>'+html;buttons.forEach(([name,fn],i)=>{let b=document.createElement('button');b.textContent=name;if(!i)b.className='primary';b.onclick=fn;modal.append(b)});if(!modal.open)modal.showModal();modal.scrollTop=0}
function menu(){close();active=false;home.hidden=false;$('game').hidden=$('pause').hidden=true;document.body.className=''}
function end(){active=false;draw();melody(392,330,262,196);show(score>record?'New personal best!':'Game over','<h2>'+score.toLocaleString()+' points</h2><p>'+modes[mode]+' · Level '+level+' · '+lines+' lines</p>',[['Play Again',start],['Main Menu',menu]])}
function pause(){show('Paused','<p>'+modes[mode]+' · Level '+level+' · '+score+' points</p>',[['Resume',close],['How to Play',help],['Settings',settings],['Restart',()=>confirmExit(start)],['Main Menu',()=>confirmExit(menu)]])}
function confirmExit(fn){show('End this game?','<p>Your best score will stay saved.</p>',[['Keep Playing',close],['End Game',fn]])}
function back(){active?pause():close()}
modal.oncancel=e=>{e.preventDefault();if(!active&&!home.hidden)close();else if(active)close()}
let pressed=false // a click counts in the window only if the press began there
document.addEventListener('pointerdown',e=>pressed=modal.contains(e.target),true)
modal.addEventListener('click',e=>{if(e.detail&&!pressed){e.preventDefault();e.stopImmediatePropagation()}},true)
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&modal.open&&!active&&home.hidden)e.preventDefault()},true)
function settings(){show('Settings','<div class="row">Starting speed<select aria-label="Starting speed" id="speed">'+modes.map((m,i)=>'<option '+(i==opt.mode?'selected':'')+'>'+m+'</option>').join('')+'</select></div>'+Object.entries({sound:'Sound effects',guide:'Landing guide',effects:'Motion & particles'}).map(([k,name])=>'<div class="row">'+name+'<input aria-label="'+name+'" type="checkbox" id="'+k+'" '+(opt[k]?'checked':'')+'></div>').join('')+'<p>Speed changes apply to the next game. Your choices are saved on this device.</p>',[['Done',back],['How to Play',help]])
$('speed').onchange=e=>{opt.mode=e.target.selectedIndex;save()};for(let k of ['sound','guide','effects'])$(k).onchange=e=>{opt[k]=e.target.checked;save();if(k=='sound')melody(523,784);if(active)draw()}}
function help(){show('How to Play','<p>Fill a whole row to clear it. Keep the stack below the top. Every 10 lines, the blocks speed up.</p><div class="row">Move <kbd>← →</kbd></div><div class="row">Rotate <kbd>↑</kbd></div><div class="row">Lower slowly <kbd>↓</kbd></div><div class="row">Drop instantly <kbd>Space</kbd></div><div class="row">Pause <kbd>P</kbd></div><p>On touchscreens, tap to rotate or drag sideways and down. Hold an arrow to repeat. Use the double arrow for an instant drop.</p>',[['Start Tour',()=>tour(0)],['Back',back]])}
function tour(i){
let titles=['Rotate the block','Move into position','Clear the row','Read the score','Choose your settings'],copy=['Tap Rotate to turn the long block upright.','The outline shows where the block will land. Move right into the gap.','Tap Drop to fill the gap instantly.','You cleared a line! Clear 1, 2, 3 or 4 rows at once for 40, 100, 300 or 1,200 points × your level. Next shows the upcoming block.','Easy gives you more time. Normal is the classic pace. Hard starts fast. Open the gear to change speed, sounds, the landing guide or animations. Use Pause to restart or return home.']
let buttons=[[['↻  Rotate','Move right  →','Drop  ↓↓','Next','Finish Tour'][i],()=>{tone(440+i*110);i===4?back():tour(i+1)}]]
if(i===4)buttons.push(['Open Settings',settings]);else buttons.push(['Exit Tour',back])
show(titles[i],'<div class="cap">Practice · '+(i+1)+' / 5</div><p>'+copy[i]+'</p>'+(i<4?'<canvas id="demo" width="300" height="300"></canvas>':''),buttons)
if(i<4){let g=ctx($('demo'));if(i<3){shape(g,[[5,5,2,2,0,6]],0,5);let m=i?[[1],[1],[1],[1]]:[[1,1,1,1]],x=i==2?4:i?3:1;shape(g,m,x,[4,1,2][i],true);shape(g,m,x,0)}else{shape(g,[[1],[1],[1]],4,3);g.fillStyle='#64ffdd';g.font='bold 34px Arial';g.fillText('+40 points',55,90);melody(523,659,784);if(opt.effects)$('demo').animate([{filter:'brightness(4)'},{filter:'none'}],400)}}}
$('start').onclick=start;$('help').onclick=help;$('prefs').onclick=settings;$('pause').onclick=pause
document.onvisibilitychange=()=>{if(document.hidden&&active&&!modal.open)pause()}
document.querySelector('main').inert=document.querySelector('header').inert=true
setTimeout(()=>{intro.remove();document.querySelector('main').inert=document.querySelector('header').inert=false},2000)
