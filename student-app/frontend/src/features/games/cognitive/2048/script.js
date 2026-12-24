
const $=s=>document.querySelector(s),board=$('#board'),modal=$('#modal'),splash=$('#splash')
const icon=d=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+d+'"/></svg>'
for(let [id,d] of Object.entries({cup:'M6 3h12v6a6 6 0 0 1-12 0zM6 5H2q0 6 5 6m11-6h4q0 6-5 6M12 15v5m-5 1h10',fresh:'M3 4v6h6M3 10a9 9 0 1 1 2 8',undo:'M9 4 3 10l6 6M3 10h11q7 0 7 9',helpBtn:'M12 2a10 10 0 1 1-.01 0M9 9a3 3 0 1 1 4 3q-1 .5-1 2m0 3v.1',gear:'M3 7h4m5 0h9M3 17h9m5 0h4M7 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M12 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0'}))$('#'+id).insertAdjacentHTML('afterbegin',icon(d))
const dirs=['Left','Up','Right','Down']
$('.hint').innerHTML=dirs.map((d,i)=>'<button aria-label="Move '+d+'" onclick="move('+i+')">'+icon('M20 12H4m7-7-7 7 7 7').replace('<svg','<svg style="transform:rotate('+90*i+'deg)"')+'</button>').join('')+'<span>or swipe to move</span>'
let digits=[[62,127,99,3,15,60,112,127,127],[62,127,99,99,99,99,99,127,62],[6,14,30,54,102,127,127,6,6],[62,127,99,99,62,99,99,127,62]],path=''
digits.forEach((a,k)=>a.forEach((n,y)=>{for(let x=0;x<7;x++)if(n&(64>>x))path+='M'+(x+k*8)+' '+y+'h1v1h-1z'}))
function title(id){return '<svg viewBox="0 0 31 10.2" aria-hidden="true"><defs><linearGradient id="'+id+'" x2="0" y2="1"><stop stop-color="#fffbe1"/><stop offset=".48" stop-color="#ffdf99"/><stop offset=".49" stop-color="#ffbf79"/><stop offset="1" stop-color="#ff8078"/></linearGradient></defs>'+['#bc3479','#f85678','url(#'+id+')'].map((c,i)=>'<path transform="translate(0 '+(1.2-i*.6)+')" fill="'+c+'" d="'+path+'"/>').join('')+'</svg>'}
$('h1').innerHTML=title('a');splash.firstElementChild.insertAdjacentHTML('beforebegin',title('b'))
let s,prev,best=0,sound=true,calm=matchMedia('(prefers-reduced-motion:reduce)').matches,ctx,busy=false,queue=[],ready=false
try{let x=JSON.parse(localStorage.dinsii2048v2);if(x?.s?.a?.length===16)({s,prev,best,sound,calm}=x)}catch{}
function save(){try{localStorage.dinsii2048v2=JSON.stringify({s,prev,best,sound,calm})}catch{}}
function landscape(){
const canvas=$('#sky'),c=canvas.getContext('2d'),w=canvas.width=Math.ceil(innerWidth/2),h=canvas.height=Math.ceil(innerHeight/2)
let seed=456,r=()=>((seed=seed*16807%2147483647)/2147483647)
function grad(y,end,colors){let g=c.createLinearGradient(0,y,0,end);colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));return g}
c.fillStyle=grad(0,h*.85,['#0d0c2b','#191346','#382070','#86358f','#ff7882']);c.fillRect(0,0,w,h)
for(let i=0;i<w*h/750;i++){let x=Math.floor(r()*w),y=Math.floor(r()*h*.78);c.fillStyle='rgba(245,225,255,'+(.12+r()*.65)+')';c.fillRect(x,y,1,1);if(i%13===0){c.fillRect(x-2,y,5,1);c.fillRect(x,y-2,1,5)}}
let X=w*.074,Y=h*.75,R=Math.min(w*.074,h*.125)
let halo=c.createRadialGradient(X,Y,R*.5,X,Y,R*2.3);halo.addColorStop(0,'#ff704ea0');halo.addColorStop(1,'#ff598100');c.fillStyle=halo;c.fillRect(0,0,w,h)
c.fillStyle=grad(Y-R,Y+R,['#fff49b','#ffad68','#ff4780'])
for(let y=-R;y<=R;y++){let a=Math.sqrt(R*R-y*y);if(y<-.28*R||y%6<4&&y%6>=0||y%6< -2)c.fillRect(Math.round(X-a),Math.floor(Y+y),Math.ceil(2*a),1)}
for(let i=0;i<34;i++){let x=r()*w,y=h*(.45+r()*.35);c.fillStyle='#ff96cc1c';for(let j=0;j<5;j++)c.fillRect(x+r()*28,y+j*2,12+r()*45,2)}
for(let k=0;k<3;k++){
let base=h*(.77+k*.056),v=0
for(let x=0;x<w;x+=2){v=v*.94+r()*3-1.5;let y=Math.floor(base+h*(.035*Math.sin(x*.032+k*4)+.018*Math.cos(x*.077+k)-.085*Math.cos(x*.021+2*k)*Math.pow(Math.abs(2*x/w-1),3))+v)
c.fillStyle=['#74337e','#412264','#191437'][k];c.fillRect(x,y,2,h-y)
if(!k){c.fillStyle='#ff85a576';c.fillRect(x,y,2,2)}
if(k===2&&r()<.24){let t=6+r()*h*.13*Math.pow(Math.abs(2*x/w-1),2);for(let j=0;j<t;j+=2){let a=Math.floor(j*.16+(j%8)*.33);c.fillRect(x-a,y-t+j,2*a+1,3)}}
}}
c.fillStyle=grad(.89*h,h,['#28164b','#100e2d']);c.fillRect(0,h*.89,w,h*.11)
c.strokeStyle='#ab62fc48';c.lineWidth=.65;c.beginPath();for(let i=-24;i<=24;i++){c.moveTo(w/2+i*w*.022,h*.89);c.lineTo(w/2+i*w*.075,h)}for(let j=0;j<9;j++){let y=h*(.89+j*j*.0017);c.moveTo(0,y);c.lineTo(w,y)}c.stroke()
}
onresize=landscape;landscape()
function audio(){if(!sound)return;try{ctx??=new (window.AudioContext||window.webkitAudioContext)();if(ctx.state==='suspended')ctx.resume()}catch{}}
function tone(f,t=0,d=.16,vol=.055,end=f){if(!sound||!ctx)return;let o=ctx.createOscillator(),g=ctx.createGain(),a=ctx.currentTime+t;o.type='sine';o.frequency.setValueAtTime(f,a);o.frequency.exponentialRampToValueAtTime(end,a+d);g.gain.setValueAtTime(.0001,a);g.gain.exponentialRampToValueAtTime(vol,a+.008);g.gain.exponentialRampToValueAtTime(.0001,a+d);o.connect(g).connect(ctx.destination);o.start(a);o.stop(a+d)}
function chord(ns){ns.forEach((n,i)=>tone(n,i*.095,.38))}
const palette=['#67f5d8','#ffda7b','#ff997c','#ff80b4','#bc9aff','#7cc7ff','#ccf482','#ffa353','#ff7393','#8bf4ff','#ffef54']
function spawn(){let empty=s.a.flatMap((n,i)=>n?[]:[i]),i=empty[Math.floor(Math.random()*empty.length)];s.a[i]=Math.random()<.9?2:4;return i}
function reset(){s={a:Array(16).fill(0),score:0,moves:0,won:false};prev=null;spawn();spawn();save();draw();chord([392,523,659])}
function el(i,cls){let e=document.createElement('div');e.className=cls;e.style.setProperty('--r',1+(i>>2));e.style.setProperty('--c',1+i%4);board.append(e);return e}
for(let i=0;i<16;i++)el(i,'cell')
function animate(e,frames,d){if(!calm)e.animate(frames,{duration:d,easing:'ease-out'})}
function draw(newTile=-1,merged=[],gain=0){
board.querySelectorAll('.tile').forEach(e=>e.remove())
s.a.forEach((n,i)=>{if(!n)return;let e=el(i,'tile');e.id='t'+i;e.textContent=n;e.style.setProperty('--bg',palette[(Math.log2(n)-1)%11]);e.style.setProperty('--size',[0,.115,.098,.084,.073,.059,.049][String(n).length])
if(merged.includes(i))animate(e,[{transform:'scale(.91)'},{transform:'scale(1.09)'},{transform:'scale(1)'}],174)
else if(i===newTile||!s.moves)animate(e,[{transform:'scale(.25)',opacity:.1},{transform:'scale(1)'}],165)})
$('#score').textContent=s.score;$('#best').textContent=best;$('#moves').textContent=s.moves;$('#undo').disabled=!prev
if(gain&&!calm){let e=document.createElement('b');e.textContent='+'+gain;e.style='position:absolute;left:50%;top:0;font-size:20px;pointer-events:none';$('#score').after(e);animate(e,[{transform:'translateY(0)'},{transform:'translateY(-55px)',opacity:0}],610);setTimeout(()=>e.remove(),605)}
}
function slide(a,d){
let out=Array(16).fill(0),merged=[],paths=[],gain=0
for(let l=0;l<4;l++){
let idx=[0,1,2,3].map(x=>d%2?x*4+l:l*4+x);if(d>1)idx.reverse()
let src=idx.filter(i=>a[i]),k=0
while(src.length){let i=src.shift(),to=idx[k++];paths.push([i,to]);out[to]=a[i]
if(src.length&&a[src[0]]===a[i]){paths.push([src.shift(),to]);merged.push(to);gain+=out[to]*=2}}
}return {out,merged,paths,gain,changed:paths.some(([i,j])=>i!==j)}}
function dead(){return !s.a.includes(0)&&!slide(s.a,0).changed&&!slide(s.a,1).changed}
function move(d){
if(!ready||modal.open)return
audio();if(busy){if(queue.length<3)queue.push(d);return}
let {out,merged,paths,gain,changed}=slide(s.a,d)
if(!changed){animate(board,[{translate:'0'},{translate:['-4px','0 -4px','4px','0 4px'][d]},{translate:'0'}],110);return}
busy=true;prev=s;s={...s,a:out,score:s.score+gain,moves:s.moves+1};best=Math.max(best,s.score)
let fresh=spawn();save();tone(245,0,.09,.027,92)
if(gain){let f=[330,392,440,523,587,659,784,880,1047,1175][(Math.log2(Math.max(...merged.map(i=>out[i])))-2)%10];tone(f,.065,.22);tone(f*1.5,.107,.23,.025)}
let cells=board.children
for(let [i,j] of paths)if(i!==j&&!calm){let x=cells[j].offsetLeft-cells[i].offsetLeft,y=cells[j].offsetTop-cells[i].offsetTop
$('#t'+i).animate([{transform:'none'},{transform:'translate('+x+'px,'+y+'px)'}],{duration:104,fill:'forwards',easing:'ease-out'})}
setTimeout(()=>{draw(fresh,merged,gain);busy=false;if(check())queue=[];else if(queue.length)move(queue.shift())},calm?0:105)
}
function back(){if(busy||!prev)return;audio();s=prev;prev=null;save();draw();tone(460,0,.19,.05,230)}
function popup(html){if(busy)return;modal.innerHTML=html;modal.showModal();animate(modal,[{opacity:0,transform:'translateY(12px)'},{opacity:1,transform:'none'}],185)}
function closeBox(){modal.close();modal.innerHTML=''}
function restart(){if(busy)return;audio();if(!s.moves)return reset();popup('<h2>Start over?</h2><p>Your current board will be cleared. Your best score stays saved.</p><button class=primary onclick="closeBox();reset()">New game</button><button onclick="closeBox()">Keep playing</button>')}
function help(){popup('<h2>How to play</h2><p>Swipe, drag or press an arrow to slide every tile in that direction.</p><div class=example><b>2</b> + <b>2</b> → <b>4</b></div><p>Matching tiles merge once per move. The new value adds to your score. Each valid move adds a 2 or a 4.</p><p>Build a <b>2048</b> tile before you run out of moves. Try keeping your biggest tile in a corner.</p><button class=primary onclick="closeBox()">Got it</button>')}
function settings(){popup('<h2>Settings</h2><label>Sound effects<input type=checkbox '+(sound?'checked':'')+' onchange="sound=this.checked;audio();chord([523,659]);save()"></label><label>Reduce motion<input type=checkbox '+(calm?'checked':'')+' onchange="calm=this.checked;save()"></label><button class=primary onclick="closeBox()">Done</button>')}
function check(){
let win=!s.won&&Math.max(...s.a)>=2048
if(!win&&!dead())return false
if(win){s.won=true;save();chord([392,523,659,784,1047])}else chord([392,330,262])
popup('<h2>'+(win?'You made 2048!':'No moves left')+'</h2><p>You scored <b>'+s.score+'</b> in '+s.moves+' moves. Your highest tile was <b>'+Math.max(...s.a)+'</b>.</p>'+(win?'<button class=primary onclick="closeBox();check()">Keep playing</button>':'')+'<button class="'+(win?'':'primary')+'" onclick="closeBox();reset()">New game</button>'+(!win&&prev?'<button onclick="closeBox();back()">Undo last move</button>':''))
if(win&&!calm){modal.insertAdjacentHTML('beforeend','<div id=party></div>');for(let i=0;i<64;i++){let e=document.createElement('i');$('#party').append(e);e.style='left:'+Math.random()*100+'%;top:-14px;background:'+palette[i%11];e.animate([{transform:'none'},{transform:'translateY(400px) rotate(650deg)'}],{duration:1300+Math.random()*900,delay:Math.random()*700})}}
return true}
modal.oncancel=e=>{if(dead())e.preventDefault()}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&modal.open&&dead())e.preventDefault()},true)
let start
board.onpointerdown=e=>{if(!e.isPrimary)return;audio();board.setPointerCapture(e.pointerId);start=[e.clientX,e.clientY]}
board.onpointercancel=()=>start=null
board.onpointerup=e=>{if(!start||!e.isPrimary)return;let x=e.clientX-start[0],y=e.clientY-start[1];start=null;if(Math.max(Math.abs(x),Math.abs(y))>15)move(Math.abs(x)>Math.abs(y)?x<0?0:2:y<0?1:3)}
onkeydown=e=>{if(!ready||modal.open||e.metaKey||e.ctrlKey||e.altKey)return;let d=dirs.indexOf(e.key.slice(5));if(d<0)d=['a','w','d','s'].indexOf(e.key.toLowerCase());if(d>=0){e.preventDefault();move(d)}else if(e.key==='z')back()}
setTimeout(()=>{splash.remove();$('#game').style.visibility='visible';ready=true;if(s){draw();check()}else reset()},2000)
