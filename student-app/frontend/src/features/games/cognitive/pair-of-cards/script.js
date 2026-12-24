
const $=id=>document.getElementById(id),svg=(s,v='0 0 100 100')=>'<svg aria-hidden="true" viewBox="'+v+'">'+s+'</svg>',icon=d=>svg('<path stroke="currentColor" fill="none" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" d="'+d+'"/>','0 0 24 24')
const path=(d,c)=>'<path d="'+d+'" fill="'+c+'"/>',oval=(x,y,w,h,c)=>'<ellipse cx="'+x+'" cy="'+y+'" rx="'+w+'" ry="'+h+'" fill="'+c+'"/>',mirror=s=>s+'<g transform="translate(100 0) scale(-1 1)">'+s+'</g>',cream='#fff6db',dark='#241c2a'
const ink='#201937',popNames=['Star','Heart','Flower','Bolt','Cloud','Diamond','Sun','Moon','Ghost','Crown','Drop','Apple']
const shapes=[
'M50 5L64 33L96 38L72 61L78 93L50 78L22 93L28 61L4 38L36 33Z',
'M50 91Q-10 48 11 22Q27 4 50 25Q73 4 89 22Q110 48 50 91Z',
'M32 22C30-3 70-3 68 22C92 9 106 47 82 51C107 66 81 95 65 79C65 101 35 101 35 79C19 95-7 66 18 51C-6 47 8 9 32 22Z',
'M54 5H85L61 38H88L30 96L41 61H12Z',
'M26 80C0 80 0 43 19 42C17 9 66 4 74 36C102 36 104 80 75 80Z',
'M6 39L28 12H72L94 39L50 93Z',
'M50 4L61 21L82 16L80 36L96 49L79 61L82 83L61 79L50 96L36 79L16 82L20 62L4 50L20 38L16 16L38 21Z',
'M68 7C33 7 8 25 8 52C8 94 65 111 93 66C62 75 46 33 68 7Z',
'M13 89V45C13-5 87-5 87 45V89L69 77L50 91L31 77Z',
'M17 82L7 24L33 40L50 8L67 40L93 24L83 82Z',
'M50 5Q13 40 13 59C13 107 87 107 87 59Q87 40 50 5Z',
'M50 27C8 7-4 60 27 89Q35 95 50 89Q65 95 73 89C104 60 92 7 50 27Z']
function pop(i){
let color=['#ffdb32','#ff709d','#8eebbc','#ffa13c','#99eaff','#cc99ff','#ff884a','#ffdf93','#ffffff','#f9bd30','#77bbff','#ff6662'][i]
let s='<g stroke="'+ink+'" stroke-width="4" stroke-linejoin="round">'+path(shapes[i],color)
if(i===2)s+=oval(50,50,26,26,'#ffda31')
if(i===11)s+=path('M50 26Q51 3 74 7Q72 27 50 26','#59cb85')
s+='</g>'
if(i===3||i===5)return svg(s+path(i===3?'M47 29L28 53H37Z':'M17 37L31 18H41L34 37Z','white'))
let x=i===7?34:50,y=[52,48,50,0,54,0,49,54,49,60,58,56][i]
return svg(s+'<g transform="translate('+x+' '+y+')">'+oval(-9,-4,3.5,7,ink)+(i%2?'<path stroke="'+ink+'" stroke-width="4" fill="none" stroke-linecap="round" d="M5-3q4-8 9 0"/>':oval(9,-4,3.5,7,ink))+'<path stroke="'+ink+'" stroke-width="3.5" stroke-linecap="round" fill="none" d="M-9 7Q0 18 9 7"/></g>')
}
const logo=pop(0)
const paw=svg('<path fill="white" d="M42 10Q48 46 80 53Q48 60 42 95Q36 60 4 53Q36 46 42 10Z"/><path fill="#ffe6a8" d="M79 2Q81 18 97 21Q81 24 79 40Q76 24 61 21Q76 18 79 2Z"/><circle cx="77" cy="78" r="5" fill="white"/>')
$('brand').innerHTML=$('splash').innerHTML=logo+'DINSII'
$('help').innerHTML=icon('M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0M9.6 10a2.5 2.5 0 1 1 4 2L12 13.3v.6M12 16h.01')
$('leave').innerHTML=icon('M8 5v14M16 5v14')
const animals=['Fox','Bear','Panda','Rabbit','Cat','Tiger','Frog','Koala','Pig','Mouse','Dog','Raccoon']
function animal(i){
let color=['#f57626','#a86742','#fffcf1','#fffdf5','#8098bb','#ffad28','#79c643','#98aaba','#ff98a0','#b5a4ca','#e5a959','#8293a1'][i],ear=[2,5].includes(i)?dark:color
let a=mirror(oval(21,31,16,17,ear)+oval(21,31,10,10,i===2?dark:'#ffbb9f'))
if([0,4,5].includes(i))a=mirror(path('M12 53Q3 22 9 10Q12 5 39 29Z',color)+path('M15 41L13 17L32 30Z',i===0?'#633443':'#ffb49d'))
if(i===3)a=mirror(oval(31,26,11,25,color)+oval(31,27,6,20,'#ffabb2'))
if(i===9)a=mirror(oval(23,30,22,22,color)+oval(23,30,16,16,'#f5aeb9'))
if(i===10)a=mirror(oval(15,49,12,29,'#814334'))
if(i===6)a=mirror(oval(29,34,19,19,color))
a+=path('M50 21Q83 21 89 57L95 65Q81 87 50 90Q19 87 5 65L11 57Q17 21 50 21',color)
if([0,5,11].includes(i))a+=mirror(path('M50 90Q22 88 5 65Q33 60 50 74Z',cream))
if(i===5||i===4)a+=mirror(path('M46 21L47 39L37 23M11 51L26 56L9 59M8 62L24 65L11 70',i===5?dark:'#455987'))
if(i===2||i===11)a+=mirror(oval(31,54,15,14,dark))
if(i===10)a+=oval(31,50,16,17,'#995631')
if(i===6)a+=mirror(oval(30,38,13,13,cream))
let y=i===6?38:54
a+=mirror(oval(31,y,6,7.5,'#141829')+oval(29,y-2,2.3,2.3,'white')+oval(23,y+11,6,3,'#ff877d'))
if(i===6)a+='<path d="M32 59Q50 77 68 59" fill="none" stroke="#244d27" stroke-width="3"/>'
else if(i===8)a+=oval(50,68,17,12,'#ef6381')+mirror(oval(44,68,3,5,dark))
else if(i===7)a+=oval(50,61,9,14,dark)
else a+=oval(50,71,16,11,cream)+mirror('<path d="M50 69Q48 78 41 73" fill="none" stroke="#4b2930" stroke-width="2"/>')+path('M43 65Q43 61 50 61Q57 61 57 65Q51 76 43 65',i===3||i===9?'#f1817a':dark)
if([4,9].includes(i))a+=mirror('<path d="M4 65L25 68M7 75L25 72" stroke="#433546" stroke-width="2"/>')
return svg(a)
}
let pref={}
function save(){try{localStorage.setItem('dinsii.pairs.v2',JSON.stringify(pref))}catch{}}
try{pref=JSON.parse(localStorage.getItem('dinsii.pairs.v2'))||{}}catch{}
let total=pref.level||3,ctx,master,active=false,locked=false,first,count,found,combo,base,since,pending,finished=false
function audio(){
if(pref.mute)return
try{if(!ctx){ctx=new (window.AudioContext||window.webkitAudioContext)();master=ctx.createGain();master.connect(ctx.destination)}ctx.resume()}catch{}
}
function tune(notes,len=.36,step=.085){
if(!master||pref.mute)return
notes.forEach((f,i)=>{
const t=ctx.currentTime+i*step
for(let k of [1,2]){
let o=ctx.createOscillator(),v=ctx.createGain()
o.frequency.setValueAtTime(f*k,t);if(len<.15)o.frequency.exponentialRampToValueAtTime(f*k*.42,t+len)
v.gain.setValueAtTime(.0001,t);v.gain.exponentialRampToValueAtTime(.105/(k*k),t+.009);v.gain.exponentialRampToValueAtTime(.0001,t+len)
o.connect(v);v.connect(master);o.start(t);o.stop(t+len+.01)
}
})
}
function soundIcon(){
$('sound').innerHTML=icon('M3 9h4l5-4v14l-5-4H3Z'+(pref.mute?'M16 10l5 5m0-5-5 5':'M16 8q4 4 0 8M19 5q7 7 0 14'))
$('sound').innerHTML+=pref.mute?'Off':'On'
$('sound').setAttribute('aria-pressed',String(!pref.mute))
}
function wireSound(){soundIcon()
$('sound').onclick=()=>{pref.mute=!pref.mute;audio();if(master)master.gain.value=pref.mute?0:1;tune([523,784]);save();soundIcon()}}
const clock=t=>[Math.floor(t/60000),Math.floor(t/1000)%60].map(v=>String(v).padStart(2,'0')).join(':')
const sizes=[2,3,6,8,10,12], grids=['2 × 2','2 × 3','3 × 4','4 × 4','4 × 5','4 × 6']
let names
function styleGame(){
document.documentElement.dataset.color=pref.color||'Lilac'
document.body.classList.toggle('reduce',!!pref.reduce)
$('clock').hidden=!!pref.hideTime
names=pref.deck==='Animals'?animals:popNames
$('fan').innerHTML=[1,2,0].map(i=>'<div>'+picture(i)+'</div>').join('')+'<i style="top:1%;left:6%">'+paw+'</i><i style="right:7%;top:-3%">'+pop(3)+'</i>'
}
function picture(id){return pref.deck==='Animals'?animal(id):pop(id)}
function choose(n){
total=n;pref.level=n;save()
const index=sizes.indexOf(n)
$('current').textContent='Level '+(index+1)+' · '+grids[index]
$('preview').style.setProperty('--unit',[18,16,12,10,9,8][index]+'px')
$('preview').style.gridTemplateColumns='repeat('+grids[index].split(' × ')[1]+',auto)'
$('preview').innerHTML=('<i>'+paw+'</i>').repeat(2*n)
$('record').textContent=n+' pairs'+(pref[n]?' · Best '+pref[n].moves+' moves · '+clock(pref[n].time):' · '+2*n+' cards')
}
styleGame();choose(total)
$('settings').innerHTML=icon('M3 7h4m4 0h10M3 17h10m4 0h4M7 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M13 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0')
$('settings').onclick=()=>{
if(active&&finished)return
let running=since!==null
if(active){stop();$('board').style.visibility='hidden'}
let menu=(label,key,items)=>'<label>'+label+'<select id="'+key+'">'+items.map(v=>'<option '+(v===pref[key]?'selected':'')+'>'+v+'</option>').join('')+'</select></label>'
let check=(label,key)=>'<label>'+label+'<input type=checkbox id="'+key+'" '+(pref[key]?'checked':'')+'></label>'
dialog.innerHTML='<h2 id=title>Settings</h2><span id=settingsLabel>Level</span><div id=choices role=group aria-labelledby=settingsLabel></div><div id=warning hidden>Changing levels starts a new round.</div>'+menu('Color','color',['Lilac','Mint','Peach'])+(active?'':menu('Card deck','deck',['Stickers','Animals']))+menu('Mismatch delay','delay',['Normal','Short','Long'])+'<div class=soundRow>Sound effects<button id=sound aria-label="Sound effects"></button></div>'+check('Hide timer','hideTime')+check('Reduce motion','reduce')+'<button id=done class=primary>Done</button>'
let selected=total
function selectLevel(n){
selected=n
Array.from($('choices').children).forEach((el,i)=>el.setAttribute('aria-pressed',sizes[i]===n))
$('warning').hidden=!active||n===total
$('done').textContent=active&&n!==total?'Start level '+(sizes.indexOf(n)+1):'Save settings'
}
sizes.forEach((n,i)=>{
let b=document.createElement('button')
b.innerHTML='Level '+(i+1)+'<b>'+grids[i]+'</b>'+(pref[n]?'<i aria-label="Completed">✓</i>':'')
b.onclick=()=>{audio();tune([392+i*65],.19);selectLevel(n)}
$('choices').append(b)
})
selectLevel(total)
wireSound();dialog.onchange=()=>{
for(let el of dialog.querySelectorAll('input,select'))pref[el.id]=el.type==='checkbox'?el.checked:el.value
styleGame();save();fit()
}
cancel=()=>{dialog.close();dialog.onchange=null;$('board').style.visibility='';if(running)since=performance.now()}
$('done').onclick=()=>{
let changed=selected!==total
cancel()
if(changed){choose(selected);if(active)start()}
}
dialog.showModal();dialog.scrollTop=0
}
function fit(){
if(!active)return
let wide=matchMedia('(max-height:510px) and (orientation:landscape)').matches,
W=$('play').clientWidth-(wide?168:32),H=innerHeight-(wide?28:Math.max(151,$('hud').offsetHeight+92)+(innerWidth<=900?60:0)),gap=parseFloat(getComputedStyle($('board')).gap)
let best=0,layout
for(let cols of [2,3,4,5,6]){
let rows=2*total/cols;if(rows%1||rows<2||Math.min(rows,cols)!==parseInt(grids[sizes.indexOf(total)]))continue
let w=Math.min(158,(W-gap*(cols-1))/cols),h=Math.min(185,(H-gap*(rows-1))/rows)
w=Math.min(w,h*1.2);h=Math.min(h,w*1.3)
let score=w*h*(w>h?.88:1)*Math.min(1,2.2*rows/cols)*Math.min(1,1.55*cols/rows)
if(score>best){best=score;layout=[cols,w,h]}
}
let [c,w,h]=layout||[4,42,42]
$('board').style.cssText='--cols:'+c+';--w:'+Math.max(36,Math.floor(w))+'px;--h:'+Math.max(36,Math.floor(h))+'px'
}
onresize=()=>{fit()}
function shuffle(arr){for(let i=arr.length-1;i;i--){let j=Math.floor(Math.random()*(i+1));[arr[i],arr[j]]=[arr[j],arr[i]]}return arr}
function screen(on){
active=on;document.body.classList.toggle('playing',on)
$('brand').hidden=$('home').hidden=on;$('leave').hidden=$('play').hidden=!on
}
function stats(){$('pairs').textContent=found+' / '+total;$('moves').textContent=count}
function start(){
clearTimeout(pending);screen(true);audio();tune([392,523,659])
first=since=null;locked=finished=false;found=count=combo=base=0;stats()
$('message').textContent='Flip two cards to find a pair';$('time').textContent='00:00'
let ids=shuffle(names.map((_,i)=>i)).slice(0,total)
$('board').replaceChildren()
shuffle(ids.concat(ids)).forEach((id,i)=>{
let b=document.createElement('button');b.className='card';b.value=id;b.label='Card '+(i+1);b.ariaLabel=b.label;b.style.animationDelay=i*17+'ms'
b.innerHTML='<span><b class=back>'+paw+'</b><b class=face>'+picture(id)+'</b></span>';b.onclick=()=>flip(b);$('board').append(b)
});fit()
}
$('start').onclick=start
function elapsed(){return base+(since===null?0:performance.now()-since)}
function stop(){base=elapsed();since=null;$('time').textContent=clock(base)}
setInterval(()=>{if(since!==null)$('time').textContent=clock(elapsed())},160)
function flip(b){
if(locked||b===first||b.disabled||!active||$('modal').open)return
if(since===null)since=performance.now()
audio();tune([first?650:510],.105)
b.ariaLabel=b.label+', '+names[b.value];b.classList.add('open')
if(!first){first=b;$('message').textContent='Find the other '+names[b.value].toLowerCase();return}
let a=first;first=null;locked=true;count++;stats()
let match=a.value===b.value
if(match&&found+1===total){stop();finished=true}
$('message').textContent=''
pending=setTimeout(()=>{
if(!match){
combo=0;tune([294,247],.23);$('message').textContent='Try another pair'
pending=setTimeout(()=>{for(let el of [a,b]){el.classList.remove('open');el.ariaLabel=el.label}locked=false},({Long:1300,Short:300})[pref.delay]||620)
return
}
found++;combo++;stats()
for(let el of [a,b]){el.disabled=true;el.classList.add('found')}
$('message').textContent=combo>1?combo+'× combo!':'Match found!'
tune([523,659,784].map(v=>v*Math.pow(2,Math.min(combo-1,5)/12)),.48)
locked=finished
if(finished)pending=setTimeout(win,600)
},310)
}
const dialog=$('modal')
let cancel
function popup(title,body,actions){
dialog.innerHTML='<h2 id=title>'+title+'</h2><p>'+body+'</p>'
actions.forEach(([label,fn],i)=>{let b=document.createElement('button');b.className=i?'alt':'primary';b.textContent=label;b.onclick=()=>{dialog.close();fn()};dialog.append(b);if(!i)cancel=()=>b.click()})
if(finished&&active)cancel=()=>{dialog.close();home()}
dialog.showModal()
}
dialog.oncancel=e=>{e.preventDefault();cancel()}
function home(){clearTimeout(pending);since=null;screen(false);choose(total)}
function win(){
let prev=pref[total],record=prev&&(count<prev.moves||base<prev.time)
let best=pref[total]={moves:Math.min(prev?.moves??Infinity,count),time:Math.min(prev?.time??Infinity,base)};save()
tune([523,659,784,1047,1319],.75,.115)
let next=sizes[sizes.indexOf(total)+1]
popup(record?'New record!':next?'Level complete!':'Final level cleared!', 'You matched all '+total+' pairs!<br>'+count+' moves · '+clock(base)+'<br><br>Fewest moves · '+best.moves+'<br>Fastest time · '+clock(best.time),[['Play again',start],['Home',home]])
celebrate()
}
function celebrate(){
if(pref.reduce||matchMedia('(prefers-reduced-motion: reduce)').matches)return
const canvas=document.createElement('canvas')
canvas.id='confetti';canvas.ariaHidden='true';dialog.append(canvas)
const g=canvas.getContext('2d'),rand=Math.random,colors=['#ff519b','#ffc425','#47efce','#966aff','#ff7852','#45caff']
let w=innerWidth,h=innerHeight,d=Math.min(devicePixelRatio,2)
canvas.width=w*d;canvas.height=h*d;g.scale(d,d)
const bits=Array.from({length:w<600?95:170},(_,i)=>({
 side:i%2,dx:.12+rand()*.65,dy:1.45+rand()*.93,
 spin:rand()*12+6,size:5+rand()*6,delay:rand()*.28,
 color:colors[Math.floor(rand()*colors.length)],round:i%5===0
}))
let startTime=performance.now()
function paint(now){
if(!dialog.open||!canvas.isConnected||now-startTime>3000){canvas.remove();return}
g.clearRect(0,0,w,h)
for(const b of bits){
const t=(now-startTime)/1000-b.delay
if(t<0)continue
let x=(b.side?w:0)+(b.side?-1:1)*w*b.dx*(1-Math.exp(-1.6*t))+Math.sin(t*7+b.spin)*18
let y=h*(.86-b.dy*t+1.12*t*t)
if(y>h+15)continue
g.save();g.translate(x,y);g.rotate(b.spin*t);g.scale(1,Math.cos(t*b.spin*.7));g.fillStyle=b.color
g.globalAlpha=Math.min(1,Math.max(0,2.3-t))*(x>w*.23&&x<w*.77&&y>h*.28&&y<h*.72?.52:1)
if(b.round){g.beginPath();g.arc(0,0,b.size*.55,0,Math.PI*2);g.fill()}
else g.fillRect(-b.size/2,-b.size*.8,b.size,b.size*1.6)
g.restore()
}
requestAnimationFrame(paint)
}
requestAnimationFrame(paint)
}
function tour(resume){
dialog.innerHTML='<h2 id=title>Practice round</h2><div id=progress></div><p id=hint role=status></p><div id=demo></div><button id=exitTour class=alt>Exit tour</button>'
let step=0,wait
const finish=()=>{clearTimeout(wait);dialog.close();resume()}
cancel=finish;$('exitTour').onclick=finish
const order=[0,1,3,1,0,2],ids=[0,1,0,1]
let a=names[0].toLowerCase(),b=names[1].toLowerCase()
const tips=['Tap the highlighted card to flip it.','Remember the '+a+'. Now flip the next card.','Different pictures! Both cards flip back. Tap the highlighted card to try again.','Where was the other '+b+'? Tap it to make a pair.','A match stays face up! Flip either remaining card.','Flip the last card to finish your second pair.']
const cards=ids.map((id,i)=>{
let el=document.createElement('button')
el.className='card';el.ariaLabel='Practice card '+(i+1)
el.innerHTML='<span><b class=back>'+paw+'</b><b class=face>'+picture(id)+'</b></span>'
el.onclick=()=>pick(i);$('demo').append(el);return el
})
function guide(){
$('progress').textContent='Step '+(step+1)+' of 6'
$('hint').textContent=tips[step]
cards.forEach((c,i)=>{
let ok=i===order[step]||(step===4&&(i===0||i===2))
c.disabled=!ok;c.classList.toggle('target',ok&&step<3)
})
cards[order[step]].focus({preventScroll:true})
}
function pick(i){
audio();tune([520],.12)
let c=cards[i];c.classList.add('open');c.ariaLabel=names[ids[i]]
cards.forEach(k=>{k.disabled=true;k.classList.remove('target')})
if(step===4)order[5]=i===0?2:0
step++
if(step===2){
$('hint').textContent='No match. Remember where each picture is before they flip back.'
wait=setTimeout(()=>{
cards.forEach((k,j)=>{k.classList.remove('open');k.ariaLabel='Practice card '+(j+1)})
guide()
},1650);return
}
if(step===4||step===6){
tune([523,659,784])
for(const k of cards)if(k.classList.contains('open'))k.classList.add('found')
if(step===6){
$('progress').textContent='2 pairs · 3 moves'
$('hint').textContent='You did it! Two matches in a row make a combo. Try to finish in as few moves as you can.'
$('exitTour').textContent=active?'Resume game':'Back to home';$('exitTour').className='primary';$('exitTour').focus()
celebrate();return
}
}
guide()
}
dialog.showModal();guide()
}
function pause(help=false){
if(dialog.open||finished&&active||$('home').hidden&&!active)return
let running=since!==null
if(active){stop();$('board').style.visibility='hidden'}
let resume=()=>{if(running)since=performance.now();$('board').style.visibility=''}
let actions=[[active?'Resume':'Got it',resume]]
if(help)actions.unshift(['Start tour',()=>tour(resume)])
else if(active)actions.push(['Restart',()=>{$('board').style.visibility='';start()}],['Home',()=>{$('board').style.visibility='';home()}])
popup(help?'How to play':'Paused',help?'Flip two cards at a time. Matching cards stay visible. Remember where the others hide.<br><br>Each pair of flips counts as one move. Match pairs in a row for a combo. The clock starts on your first flip.':found+' of '+total+' pairs · '+count+' moves · '+clock(base),actions)
if(help)cancel=()=>{dialog.close();resume()}
}
$('help').onclick=()=>pause(true);$('leave').onclick=()=>pause()
document.onvisibilitychange=()=>{if(document.hidden&&active)pause()}
document.onkeydown=e=>{if(e.key==='Escape'&&active&&!dialog.open){e.preventDefault();pause()}}
document.querySelector('header').inert=true
setTimeout(()=>{$('splash').style.opacity=0},1800)
setTimeout(()=>{$('splash').remove();document.querySelector('header').inert=false;screen(false);$('intro').style.animation='rise .38s'},2000)
