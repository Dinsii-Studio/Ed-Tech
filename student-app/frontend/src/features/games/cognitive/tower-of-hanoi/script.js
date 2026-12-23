
const $=id=>document.getElementById(id), board=$('board'),panel=$('panel'),motion=!matchMedia('(prefers-reduced-motion:reduce)').matches
$('intro').innerHTML=document.querySelector('.brand').outerHTML+document.querySelector('h1').outerHTML
document.querySelector('header').inert=true
setTimeout(()=>{$('intro').remove();document.querySelectorAll('header,main').forEach(e=>e.inert=false)},2000)
function scenery(){
let c=$('sky'),x=c.getContext('2d'),w=innerWidth,h=innerHeight,d=Math.min(devicePixelRatio,2),s=78,r=()=> (s=s*16807%2147483647)/2147483647
c.width=w*d;c.height=h*d;x.scale(d,d)
let g=x.createLinearGradient(0,0,0,h);['#0c1135','#292864','#6251ab','#fc98a2','#311948'].forEach((a,i)=>g.addColorStop(i/4,a));x.fillStyle=g;x.fillRect(0,0,w,h)
for(let i=0;i<w*.23;i++){let a=r()*w,b=r()*h*.66,k=r()**5*2+.6;x.fillStyle='rgba(235,233,255,'+(.2+r()*.7)+')';x.fillRect(a,b,k,k);if(k>2){x.fillRect(a-3,b+.7,9,1);x.fillRect(a+.7,b-3,1,9)}}
let m=Math.min(w,h)*.049;x.save();x.translate(w<656?w*.68:w*.83,w<656&&h>520?h*.45:h*.25);x.rotate(-.45);x.fillStyle='#fff5cc';x.shadowColor='#ffe194';x.shadowBlur=30;x.beginPath();x.arc(0,0,m,-Math.PI/2,Math.PI/2,true);x.bezierCurveTo(-m*.59,m*.64,-m*.59,-m*.64,0,-m);x.fill();x.restore()
for(let j=0;j<5;j++){
let color=['#6f549e','#513e88','#352e6b','#201f50','#101331'][j],y=h*(.67+j*.073),step=w/12
x.fillStyle=color;x.beginPath();x.moveTo(0,h)
for(let i=0;i<=12;i++){let a=i*step,b=y-h*(.15*Math.pow(Math.abs(i-6)/6,2)+r()*.13);x.lineTo(a,b)}
x.lineTo(w,h);x.fill()
if(j>=2)for(let i=0;i<w/4;i++){let a=r()*w,t=Math.abs(2*a/w-1)**3,b=h*(.86+.065*(j-2)-.15*t),k=h*(.025+r()*.065+t*r()*.16);x.fillRect(a-1,b-k*.55,2,h-b+k*.55);for(let z=0;z<5;z++){let l=k*(.06+.026*z),u=b-k+z*k*.16;x.beginPath();x.moveTo(a,u);x.lineTo(a-l,u+.34*k);x.lineTo(a+l,u+.34*k);x.fill()}}
}}
onresize=scenery;scenery()
let n=4,sound=true,ctx,stacks,historyList,selected,started,won,busy=false,discs,drag
try{n=+localStorage.hanoiN||4;sound=localStorage.hanoiSound!=='off'}catch{}
const names='ABC',colors=['#ffbf29','#ff6177','#ae76ff','#408fff','#18d8c3','#ff8244','#e55bc5']
function play(notes,delay=.08){
if(!sound)return
try{ctx??=new (window.AudioContext||window.webkitAudioContext)();ctx.resume()
notes.forEach((f,i)=>{let t=ctx.currentTime+i*delay
for(let k of [1,2]){let o=ctx.createOscillator(),g=ctx.createGain();o.frequency.value=f*k;o.frequency.exponentialRampToValueAtTime(f*k*.97,t+.23);g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.115/k**3,t+.011);g.gain.exponentialRampToValueAtTime(.0001,t+.39);o.connect(g).connect(ctx.destination);o.start(t);o.stop(t+.4)}})}catch{}
}
const pegs=[0,1,2].map(i=>{let b=document.createElement('button');b.className='peg';b.innerHTML='<span class=base></span><span class=pole></span>'+(i===2?'<span class=flag></span>':'')+'<span class=tag>'+names[i]+(i===2?' · GOAL':'')+'</span>';board.append(b);b.onclick=e=>{if(!e.detail)tap(i)};b.onpointerdown=e=>{
 if(!active||busy||won||drag||e.button!==0||!e.isPrimary)return
 drag={id:e.pointerId,i,x:e.clientX,y:e.clientY}
 b.setPointerCapture(e.pointerId)
}
b.onpointermove=track
b.onpointerup=e=>finishDrag(e,false)
b.onpointercancel=b.onlostpointercapture=e=>finishDrag(e,true)
return b})
let active=false
function track(e){
 let g=drag
 if(!g||g.id!==e.pointerId)return
 if(!g.d){
  if(Math.hypot(e.clientX-g.x,e.clientY-g.y)<7)return
  let v=stacks[g.i].at(-1)
  if(!v)return
  selected=g.i;g.d=discs[v-1];g.v=v
  g.d.getAnimations().forEach(a=>a.cancel())
  draw('Drag to another tower.');play([440,660],.045)
 }
 let r=board.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top,d=g.d
 let half=d.offsetWidth/2
 d.style.left=Math.max(half,Math.min(r.width-half,x))+'px'
 d.style.bottom=Math.max(r.height*.22,Math.min(r.height-d.offsetHeight,r.height-y+(e.pointerType==='touch'?42:12)))+'px'
 let j=g.to=x<0||x>r.width||y< -45||y>r.height+65?-1:Math.min(2,Math.floor(x*3/r.width))
 g.valid=j>=0&&j!==g.i&&!(stacks[j].at(-1)<g.v)
 pegs.forEach((p,k)=>{p.classList.toggle('target',k===j&&g.valid);p.classList.toggle('blocked',k===j&&k!==g.i&&!g.valid)})
 $('msg').textContent=g.valid?'Release to drop on '+names[j]+'.':j<0||j===g.i?'Drag to another tower.':'That disc is too large for '+names[j]+'.'
}
function finishDrag(e,cancel){
 if(!drag||drag.id!==e.pointerId)return
 if(!cancel)track(e)
 let g=drag;drag=null
 pegs.forEach(p=>p.classList.remove('target','blocked'))
 if(!g.d){if(!cancel)tap(g.i);return}
 if(!cancel&&g.valid){move(g.i,g.to,false,true);return}
 let d=g.d,left=d.style.left,bottom=d.style.bottom
 selected=null
 let bad=!cancel&&g.to>=0&&g.to!==g.i
 if(bad)play([196,147])
 draw(bad?'Larger discs can’t go on smaller ones.':'Disc returned. Try another tower.')
 if(motion)d.animate([{left,bottom},{left:d.style.left,bottom:d.style.bottom}],{duration:210,easing:'ease-out'})
}
function home(){
 active=false;document.body.classList.add('ready');board.inert=true
 start();$('msg').textContent=n+' discs · '+(2**n-1)+' moves for a perfect solve'
}
$('begin').onclick=()=>{
 active=true;document.body.classList.remove('ready');board.inert=false
 start();play([392,523,659],.07)
}
function start(){
panel.close();stacks=[Array.from({length:n},(_,i)=>n-i),[],[]];historyList=[];selected=started=null;won=false;$('min').textContent=2**n-1;$('time').textContent='00:00'
board.querySelectorAll('.disc').forEach(d=>d.remove())
discs=colors.slice(0,n).map((c,i)=>{let d=document.createElement('div');d.className='disc';d.style.setProperty('--color',c);d.style.width=(29-18*(n-i-1)/(n-1))+'%';d.style.height=Math.min(11,53/n)+'%';board.append(d);return d})
started=active?Date.now():null;draw('Drag a disc or tap two towers.')
}
function draw(msg){
$('msg').textContent=msg;$('undo').disabled=!historyList.length||won;$('count').textContent=historyList.length
stacks.forEach((s,i)=>{pegs[i].classList.toggle('selected',i===selected);pegs[i].ariaLabel='Tower '+names[i]+(s.length?', discs from bottom to top '+s.join(', '):', empty')
s.forEach((v,k)=>{let d=discs[v-1],up=selected===i&&k===s.length-1;d.classList.toggle('lift',up);d.style.left=(i+.5)*100/3+'%';d.style.bottom=(up?85:23+k*Math.min(11,53/n))+'%';d.style.zIndex=up?12:k+1})})
}
function tap(i){
if(!active||drag||busy||won||panel.open||$('intro'))return
let s=stacks[i],v=s.at(-1)
if(selected===null){
if(!v)return draw('This tower is empty. Pick a disc first.')
started??=Date.now();selected=i;play([440,660],.045);draw('Choose a destination or tap '+names[i]+' to put it back.')
let d=discs[v-1];if(motion)d.animate([{bottom:23+(s.length-1)*Math.min(11,53/n)+'%'},{bottom:'85%'}],{duration:180,easing:'ease-out'})
}else if(selected===i){selected=null;draw('Pick a top disc.')}
else if(v<stacks[selected].at(-1)){draw('A larger disc can’t go on a smaller one.');play([196,147]);if(motion)pegs[i].animate([0,-6,6,-4,0].map(a=>({translate:a+'px'})),220)}
else move(selected,i)
}
async function move(a,b,reverse=false,dropped=false){
busy=true;let v=stacks[a].pop(),d=discs[v-1],left=d.style.left,bottom=d.style.bottom;stacks[b].push(v);selected=null;if(!reverse)historyList.push([a,b])
draw('');d.getAnimations().forEach(x=>x.cancel());d.style.zIndex=15
if(motion&&dropped)await d.animate([{left,bottom},{left:d.style.left,bottom:d.style.bottom}],{duration:155,easing:'ease-out'}).finished
else if(motion)await d.animate([{left,bottom},{left,bottom:'85%',offset:reverse?.25:.08},{left:d.style.left,bottom:'85%',offset:.57},{bottom:d.style.bottom}],{duration:reverse?385:310,easing:'ease-in-out'}).finished
busy=false;won=stacks[2].length===n;draw(won?'Tower complete!':reverse?'Move undone.':'Pick another top disc.')
if(!won)return play([880*2**(-v/8),440*2**(-v/8)],.03)
play([392,494,587,784,988,1175],.11)
let moves=historyList.length,best=moves
try{let key='hanoiBest'+n;best=Math.min(+localStorage[key]||moves,moves);localStorage[key]=best}catch{}
show(moves===2**n-1?'Perfect solve!':'Tower complete!', '<p>'+n+' discs · '+moves+' moves · '+$('time').textContent+'</p><p>Best for this level: '+best+' moves<br>Minimum possible: '+(2**n-1)+'</p><div class=row><button id=again>Play again</button>'+(n<7?'<button class=primary id=next>Try '+(n+1)+' discs</button>':'')+'</div>')
$('again').onclick=start;if($('next'))$('next').onclick=()=>change(n+1)
if(motion)for(let i=0;i<80;i++){let p=document.createElement('i');p.style='position:absolute;pointer-events:none;top:0;left:'+Math.random()*100+'%;width:6px;height:11px;background:'+colors[i%7];panel.append(p);p.animate([{transform:'translateY(-22px)'},{transform:'translateY(350px) rotate(640deg)'}],{duration:900+Math.random()*1000,delay:Math.random()*400,fill:'both'}).onfinish=()=>p.remove()}
}
setInterval(()=>{if(started&&!won){let t=Math.floor((Date.now()-started)/1000);$('time').textContent=[Math.floor(t/60),t%60].map(v=>String(v).padStart(2,'0')).join(':')}},200)
$('undo').onclick=()=>{if(!drag&&!busy&&!won&&historyList.length){let [a,b]=historyList.pop();move(b,a,true)}}
$('hint').onclick=()=>{
if(drag||busy||won)return
let target=2
for(let v=n;v;v--){let from=stacks.findIndex(s=>s.includes(v));if(from===target)continue
if(v===1||stacks[3-from-target].filter(x=>x<v).length===v-1){selected=from;started??=Date.now();draw('Hint: Move the top disc from '+names[from]+' to '+names[target]+'.');play([523,784]);break}
target=3-from-target}
}
function show(title,html){$('content').innerHTML='<h2>'+title+'</h2>'+html;panel.showModal()}
$('close').onclick=()=>panel.close()
panel.onclose=()=>{if(won)home()}
$('help').onclick=()=>{if(drag||busy)return;show('How to play','<p>Build the same stack on tower C.</p><p>Tap a tower to lift its top disc. Tap another tower to drop it there. Or slide your thumb from the source tower toward the destination. Release when the base glows green.</p><p>Move one disc at a time. Put it on an empty tower or a larger disc.</p><p>Use A, B and C on a keyboard. Try to match the minimum move count.</p><button class=primary id=ok>Got it</button>');$('ok').onclick=()=>panel.close()}
function change(value){n=value;try{localStorage.hanoiN=n}catch{}home()}
$('settings').onclick=()=>{
if(drag||busy)return
show('Settings','<label>Discs<select id=level>'+[3,4,5,6,7].map(v=>'<option '+(n===v?'selected':'')+' value='+v+'>'+v+' discs</option>').join('')+'</select></label><label>Sound effects<input id=audio type=checkbox '+(sound?'checked':'')+'></label><p>Choose your disc count, then press Start Game. Changing it clears the current puzzle.</p><button class=primary id=apply>Save settings</button>')
$('apply').onclick=()=>{sound=$('audio').checked;try{localStorage.hanoiSound=sound?'on':'off'}catch{}play([523,659]);if(n!==+$('level').value)change(+$('level').value);else panel.close()}}
$('reset').onclick=()=>{if(drag||busy)return;if(!historyList.length)return start();show('Restart puzzle?','<p>Your current moves will be cleared.</p><div class=row><button id=cancel>Keep playing</button><button class=primary id=yes>Restart</button></div>');$('yes').onclick=start;$('cancel').onclick=()=>panel.close()}
onkeydown=e=>{if(e.repeat||e.ctrlKey||e.metaKey||e.altKey)return;let i=names.indexOf(e.key.toUpperCase());if(i>=0)tap(i)}
home()
