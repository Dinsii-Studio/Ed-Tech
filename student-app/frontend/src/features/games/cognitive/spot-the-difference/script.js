
const $=s=>document.querySelector(s),pics=[...document.querySelectorAll('main .pic')],modal=$('dialog')
const paths={search:'M17 17l5 5M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 1 1 17 0M7 10l3 3 5-5',help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2.3Q12 12 12 14M12 17h.01',settings:'M10 2h4l.7 2.6 2 .9 2.5-1 2 3.5-2 2v4l2 2-2 3.5-2.5-1-2 .9L14 22h-4l-.7-2.6-2-.9-2.5 1-2-3.5 2-2v-4l-2-2 2-3.5 2.5 1 2-.9ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',play:'M6 4v16l14-8Z',pause:'M8 5v14M16 5v14',time:'M21 13a9 9 0 1 1-18 0 9 9 0 1 1 18 0M10 1h4M12 8v5l3 2',star:'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z',hint:'M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9ZM10 21h4'}
function icon(k,w=21){return '<svg width="'+w+'" height="'+w+'" viewBox="0 0 24 24" fill="'+(k=='play'?'currentColor':'none')+'" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[k]+'"/></svg>'}
document.querySelectorAll('.logo').forEach((e,i)=>e.innerHTML=icon('search',i?64:25))
$('#help').insertAdjacentHTML('afterbegin',icon('help'));$('#settings').innerHTML=icon('settings')
setTimeout(()=>$('#intro').remove(),2000)
const W='#fff9e7',N='#193c54',R='#ed5343',Y='#ffbc39',G='#15786e'
const c=(x,y,r,f)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+f+'"/>',p=(d,f,s='none',w=3)=>'<path d="'+d+'" fill="'+f+'" stroke="'+s+'" stroke-width="'+w+'"/>',b=(x,y,w,h,f,r=0)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+f+'"/>',rep=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('')
function art(theme,changes=[],id='a'){
let sea=theme==0,night=theme==2,has=i=>changes.includes(i),alt=(i,a,d)=>has(i)?d:a
let s='<svg viewBox="0 0 600 420" stroke-linecap="round" stroke-linejoin="round"><linearGradient id="'+id+'" x2="0" y2="1"><stop stop-color="'+['#55c9f1','#ff9982','#242858'][theme]+'"/><stop offset="1" stop-color="'+['#fff2c4','#ffe3ac','#a47ace'][theme]+'"/></linearGradient>'+b(0,0,600,300,'url(#'+id+')')
if(night)s+=rep(65,i=>c(i*97%600,i*i*11%197,1+i%2,W))
s+=c(468,84,52,'#ffffff38')+c(468,84,43,alt(0,night?W:'#ffcd49',night?Y:'#ff8951'))
function cloud(x,y,k){return '<g transform="translate('+x+' '+y+') scale('+k+')" opacity=".9">'+b(0,0,118,19,W,10)+c(34,0,18,W)+c(62,-7,26,W)+c(88,1,16,W)+'</g>'}
s+=cloud(-21,83,1.2)+cloud(279,109,.78)+cloud(535,144,.95)+cloud(65,167,.62)
for(let [i,x,y] of [[1,346,51],[2,404,144],[3,541,46]])if(!has(i))s+=p('M'+(x-15)+' '+(y-5)+'q11 -1 15 7q6 -9 16 -8','none',night?W:N,4)
s+=p('M0 238L97 196 163 220 275 170 354 229 452 189 481 197 553 162 600 189V260H0',night?'#635196':'#75b4bc')+p('M0 224Q45 183 124 231Q213 205 337 242Q394 206 480 231L600 193V266H0',night?'#463f80':'#378e9e')
if(!sea)s+=rep(21,i=>p('M'+(i*31)+' 254l16 -'+(30+i*13%54)+' 16 '+(30+i*13%54),night?'#2a305f':'#236964'))
s+=b(0,250,600,170,night?'#465296':'#26bfc7')+p('M0 302Q180 282 341 313T600 287V420H0',night?'#32407e':'#159aaa')+p('M0 354Q145 319 384 368T600 335V420H0',night?'#212c5b':'#107889')
s+=rep(39,i=>b(i*79%598,254+i*37%121,11+i*7%38,3,'#ffffff72',2))
s+=p('M0 227L70 215 196 232 254 258 279 285 314 298 323 318 0 345',N)+p('M0 230L113 222 234 252 269 269 206 277 153 258 123 288 62 268 0 294','#507085')+p('M0 214Q67 199 115 217T216 223L253 253Q185 247 157 240T58 253L0 244','#69b958')
if(sea){
s+=p('M125 237L149 102H201L224 237Z',W)+p('M141 146H208L214 180H135Z',R)+p('M151 111H201L224 237H196L182 111','#29375826')+b(150,67,50,39,N)+b(157,72,36,26,alt(4,Y,'#6ad9e9'))+b(173,70,5,31,N)+p('M141 67L175 43 209 67Z',R,N)+b(173,14,4,34,N)+p('M177 14l39 10-39 11Z',alt(5,R,Y))+b(136,103,78,10,N,4)+b(161,201,28,37,N,12)+b(161,220,28,18,N)+c(182,221,2,Y)
}else{
s+=b(84,145,172,90,'#d48449')+rep(6,i=>b(84,151+i*14,172,3,'#a45136'))+b(210,82,24,61,N)+b(205,78,34,10,alt(5,R,Y),3)+p('M61 149L168 65 274 149Z',night?'#5862ad':R,N,6)+p('M67 145L168 65 268 145','none',W,9)+b(157,184,37,51,N,5)+b(102,169,37,35,Y)+b(209,169,33,35,Y)+c(169,114,17,N)+c(169,114,12,alt(4,Y,'#6ad9e9'))
}
if(!has(6))s+=c(174,161,11,N)+c(174,161,6,'#86ddeb')
s+=b(428,191,5,112,N)+p('M424 200L366 284H424Z',alt(7,W,Y))+p('M438 216L483 284H438Z',alt(8,R,W))+p('M357 291H496L473 316H379Z',N)+p('M363 297H489L483 304H370Z',R)+p('M429 189l-33 9 33 9Z',alt(9,Y,R))
s+=p('M0 301Q83 314 136 364T315 420H0M600 326Q520 323 462 420H600',N)
for(let i=0;i<24;i++){let x=i<14?i*18:467+(i-14)*17,y=i<14?324+i*8:425-(i-14)*9;s+=c(x,y,22+i%4*4,[G,'#57ad52','#24895d'][i%3])}
for(let [i,x,y] of [[10,57,339],[11,134,383],[12,546,375],[13,592,342],[14,13,392]])s+=rep(6,j=>c(x+10*Math.cos(j*1.047),y+10*Math.sin(j*1.047),7,alt(i,W,R)))+c(x,y,7,Y)
s+=p('M325 389q39 6 76 0','none','#83e5dc',4)+c(360,369,15,alt(15,R,Y))+b(345,367,30,7,W)+b(358,342,4,14,N)
return s+'</svg>'}
const spots=[[468,84,45],[346,51,22],[404,144,22],[541,46,22],[175,85,21],[193,24,22],[174,161,18],[399,259,34],[457,261,29],[415,198,20],[57,339,21],[134,383,21],[546,375,21],[587,342,21],[16,392,21],[360,369,21]]
let prefs={mode:1,sound:true,motion:!matchMedia('(prefers-reduced-motion: reduce)').matches,level:1}
try{Object.assign(prefs,JSON.parse(localStorage.dinsiiSpot))}catch{}
function save(){document.body.classList.toggle('still',!prefs.motion);try{localStorage.dinsiiSpot=JSON.stringify(prefs)}catch{}}
save()
let ctx
function chime(notes=[440],duration=.21){
if(!prefs.sound||!window.AudioContext)return
ctx??=new AudioContext();ctx.resume()
notes.forEach((f,i)=>{let o=ctx.createOscillator(),g=ctx.createGain(),t=ctx.currentTime+i*.095;o.type=f<200?'triangle':'sine';o.frequency.value=f;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.095,t+.012);g.gain.exponentialRampToValueAtTime(.0001,t+duration);o.connect(g).connect(ctx.destination);o.start(t);o.stop(t+duration+.02)})
}
const modes=['Relaxed','Classic','Expert'],names=['Sunny Coast','Sunset Cabin','Moonlit Lake']
let phase,targets,found,hints,left,deadline,theme,points,waiting=false
function button(label,fn,primary=false,k='',parent=$('footer')){
let el=document.createElement('button');el.innerHTML=(k?icon(k):'')+label;el.onclick=fn;if(primary)el.className='primary';parent.append(el);return el}
function board(){
phase='ready';document.body.classList.remove('playing');theme=(prefs.level-1)%3;spots[4]=theme?[169,114,21]:[175,85,21];spots[5]=theme?[222,83,22]:[193,24,22]
targets=[];found=[];hints=[3,2,1][prefs.mode];left=[Infinity,60000,45000][prefs.mode];points=0
let pool=Array.from({length:16},(_,i)=>i)
while(targets.length<[3,5,7][prefs.mode]){
let k=pool.splice(Math.floor(Math.random()*pool.length),1)[0]
if(!targets.some(j=>Math.hypot(spots[j][0]-spots[k][0],spots[j][1]-spots[k][1])<75))targets.push(k)
}
pics.forEach((e,i)=>e.innerHTML=art(theme,[],i?'right':'left'))
$('#instruction').textContent='Find '+targets.length+' differences. Tap either picture to mark them.'
$('#scene').textContent='Level '+prefs.level+'   •   '+names[theme]+'   •   '+modes[prefs.mode]
$('footer').replaceChildren();button('Start Game',start,true,'play');hud()}
function hud(){
$('#count').textContent=found.length+' / '+targets.length
$('#dots').innerHTML=rep(targets.length,i=>'<i class="'+(i<found.length?'on':'')+'"></i>')
$('#score').innerHTML=icon('star')+points+' <small>Points</small>';clock()}
function clock(){
let t=Math.ceil(left/1000),el=$('#clock');el.style.color=t<=10?'#c43740':''
el.innerHTML=icon('time')+(isFinite(t)?Math.floor(t/60)+':'+String(t%60).padStart(2,'0'):'∞')}
function start(){
chime([392,523,659]);pics[1].innerHTML=art(theme,targets,'right');document.body.classList.add('playing')
$('footer').replaceChildren();button('Pause',pause,false,'pause');button('Hint ('+hints+')',hint,false,'hint').id='hint'
resume()}
function resume(){modal.close();phase='play';deadline=performance.now()+left}
function tick(){
if(phase!='play')return
let prev=Math.ceil(left/1000);left=Math.max(0,deadline-performance.now())
if(prev!=Math.ceil(left/1000)){clock();if(left<=5000&&left>0)chime([330],.09)}
if(!left)finish(false)}
setInterval(tick,80)
function mark(e,x,y,r,type='',duration=0){
let m=document.createElement('div');m.className='mark '+type
m.style.left=x/6+'%';m.style.top=y/4.2+'%';if(type=='miss')m.textContent='×';else m.style.width=r/3+'%'
e.append(m);if(duration)setTimeout(()=>m.remove(),duration);return m}
function clearHint(){document.querySelectorAll('.hint').forEach(e=>e.remove())}
function hint(){
tick();if(phase!='play'||!hints||$('.hint'))return
hints--;$('#hint').innerHTML=icon('hint')+'Hint ('+hints+')';$('#hint').disabled=!hints
let [x,y,r]=spots[targets.find(k=>!found.includes(k))];pics.forEach(e=>mark(e,x,y,r+8,'hint',2000));chime([587,784])}
function coords(ev){let a=ev.currentTarget.querySelector('svg').getBoundingClientRect();return [(ev.clientX-a.left)*600/a.width,(ev.clientY-a.top)*420/a.height,a.width]}
pics.forEach(e=>e.onclick=ev=>{
tick();if(phase!='play')return
let [x,y,w]=coords(ev),dist=k=>Math.hypot(spots[k][0]-x,spots[k][1]-y)
let k=targets.slice().sort((a,b)=>dist(a)-dist(b)).find(j=>dist(j)<=Math.max(spots[j][2]+10,Math.min(38,11500/w)))
if(k===undefined){mark(e,x,y,0,'miss',460);chime([155],.16);return}
if(found.includes(k))return
clearHint();found.push(k);points+=10;pics.forEach(el=>mark(el,...spots[k]));hud();chime([523,659+found.length*33])
if(found.length==targets.length)finish(true)})
function show(title,info){
modal.innerHTML='<h2>'+title+'</h2><p>'+info+'</p>';if(!modal.open)modal.showModal()}
function action(s,f,primary=true){return button(s,f,primary,'',modal)}
function freeze(){if(phase=='play'){tick();if(phase!='play')return false;phase='paused';clearHint()}return true}
function home(){modal.close();board()}
function pause(){
if(!freeze())return
show('Game paused',found.length+' of '+targets.length+' found · '+points+' points');action('Resume',resume);action('Settings',settings,false);action('End round',home,false)}
function back(){if(phase=='paused')pause();else modal.close()}
function finish(win){
phase='end';clearHint();chime(win?[523,659,784,1047]:[392,330,262],.45)
show(win?'You spotted them all!':'Time’s up!',found.length+' of '+targets.length+' found · '+points+' points')
if(win){
prefs.level++;save();action('Next level',home)
if(prefs.motion)for(let i=0;i<80;i++){let a=document.createElement('div');a.className='conf';a.style.cssText='left:'+Math.random()*98+'%;background:'+[Y,R,'#3dd7bb','#9379ee'][i%4]+';animation-delay:'+Math.random()*.85+'s';modal.append(a);setTimeout(()=>a.remove(),3400)}
}else{action('Try again',home);action('Show missed spots',()=>{modal.close();pics.forEach(e=>targets.filter(j=>!found.includes(j)).forEach(j=>{let m=mark(e,...spots[j]);m.style.boxShadow='0 0 0 3px #ffb900'}));$('footer').replaceChildren();button('Try again',board,true);$('#instruction').textContent='Yellow rings show the differences you missed.';phase='review'},false)}}
function settings(){
if(!freeze())return
show('Settings',phase=='paused'?'End this round to change difficulty.':'Choose how you want to play.')
modal.insertAdjacentHTML('beforeend','<label class=line>Difficulty<select '+(phase=='paused'?'disabled':'')+'>'+modes.map((m,i)=>'<option '+(i==prefs.mode?'selected':'')+'>'+m+'</option>').join('')+'</select></label><p id=rules></p><label class=line>Sound effects<input type=checkbox id=sound></label><label class=line>Animations<input type=checkbox id=motion></label>')
let sel=$('select');(sel.onchange=()=>$('#rules').textContent=['3 differences · No timer · 3 hints','5 differences · 60 seconds · 2 hints','7 differences · 45 seconds · 1 hint'][sel.selectedIndex])()
for(let k of ['sound','motion']){let el=$('#'+k);el.checked=prefs[k];el.onchange=()=>{prefs[k]=el.checked;save();if(k=='sound')chime([523,784])}}
action('Done',()=>{if((phase=='ready'||phase=='review')&&prefs.mode!=sel.selectedIndex){prefs.mode=sel.selectedIndex;save();board()}back()})}
function help(){
if(!freeze())return
show('How to play','Press Start Game to reveal the changes. Compare the two pictures and tap a difference on either side. Each find earns 10 points. Find them all before time runs out, or choose Relaxed for unlimited time.')
action('Take the tour',()=>tour(0));action('Close',back,false)}
function tour(n){
let titles=['Try a practice round','Track your finds','Use a hint','Make it yours']
show(titles[n],['Tap the sun in either picture. Look closely at its colour.','A green ring appears on both pictures. Each filled dot is one find. A red × means try again.','Press Hint to briefly circle a difference in yellow. Try it below, then tap the difference.','Open Settings with the gear. Relaxed has no timer, Classic gives you 60 seconds and Expert gives you 45. You can turn sound and animations on or off anytime.'][n])
modal.insertAdjacentHTML('afterbegin','<small>Step '+(n+1)+' of 4</small>')
if(n==0||n==2){
modal.insertAdjacentHTML('beforeend','<div id=demo><div class=pic></div><div class=pic></div></div>')
let k=n?7:0,els=[...document.querySelectorAll('#demo .pic')],allowed=!n,done=false
if(n)action('Hint',ev=>{els.forEach(e=>mark(e,...spots[k],'hint',2400));allowed=true;ev.currentTarget.disabled=true;chime([587,784])},false)
els.forEach((e,i)=>{e.innerHTML=art(0,i?[k]:[],'demo'+i);e.onclick=ev=>{
if(!allowed||done)return
let [x,y]=coords(ev);if(Math.hypot(x-spots[k][0],y-spots[k][1])>73){mark(e,x,y,0,'miss',400);return}
done=true;clearHint();els.forEach(el=>mark(el,...spots[k]));chime([523,784]);$('dialog p').textContent='Great find! +10 practice points.';action('Next',()=>tour(n+1))}})
}else{modal.insertAdjacentHTML('beforeend',n==1?'<div class=row>1 / 3 <i class=on></i><i></i><i></i></div>':'<div class=row>'+icon('settings',38)+'</div>');action(n==3?'Finish tour':'Next',n==3?back:()=>tour(n+1));if(n==3)action('Open settings',settings,false)}
if(n<3)action('Exit tour',back,false)}
$('#help').onclick=help;$('#settings').onclick=settings
modal.oncancel=e=>{e.preventDefault();if(phase=='end')home();else back()}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&modal.open&&phase=='paused')modal.oncancel(e)},true)
document.addEventListener('visibilitychange',()=>{if(document.hidden&&phase=='play')pause()})
document.onkeydown=e=>{if(e.key=='Escape'&&phase=='play'){e.preventDefault();pause()}}
board()
