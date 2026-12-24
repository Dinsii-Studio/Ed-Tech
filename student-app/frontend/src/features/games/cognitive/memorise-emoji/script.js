
const $=s=>document.querySelector(s), main=$('main'), modal=$('dialog')
const paths={sound:'M11 4 5 9H2v6h3l6 5ZM15 8q4 4 0 8M18 5q7 7 0 14',mute:'M11 4 5 9H2v6h3l6 5ZM16 9l6 6m0-6-6 6',help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3q-1 .4-1 2m0 3v.1',pause:'M8 5v14M16 5v14',grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',time:'M21 14a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 10v4l3 2M10 1h4',down:'M6 9l6 6 6-6',play:'M6 4v16l13-8Z',cup:'M6 4h12v6a6 6 0 0 1-12 0ZM6 6H2q0 6 4 6m12-6h4q0 6-4 6M12 16v5m-4 0h8'}
function icon(k,w=24,c='currentColor'){return '<svg aria-hidden="true" width="'+w+'" height="'+w+'" viewBox="0 0 24 24" fill="'+(k==='play'?c:'none')+'" stroke="'+c+'" stroke-width="'+(k==='pause'?4:2.2)+'" stroke-linejoin="round" stroke-linecap="round"><path d="'+paths[k]+'"/></svg>'}
const space=$('#space')
for(let i=0;i<155;i++){let s=i%10?1+Math.random()*3:8+Math.random()*15;space.insertAdjacentHTML('beforeend', '<i class="'+(s>5?'spark':'')+'" style="left:'+Math.random()*100+'%;top:'+Math.random()*100+'%;width:'+s+'px;height:'+s+'px;animation-delay:-'+Math.random()*3+'s"></i>')}
function planet(id,pos,a,b,ring){
space.insertAdjacentHTML('beforeend',`<svg style="${pos}" viewBox="0 0 200 200"><defs><linearGradient id="${id}" x2=".4" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><clipPath id="c${id}"><circle cx="100" cy="100" r="68"/></clipPath></defs><g transform="rotate(-24 100 100)">${ring?'<ellipse cx="100" cy="100" rx="106" ry="25" fill="none" stroke="#da8cf9" stroke-width="10"/>':''}<circle cx="100" cy="100" r="68" fill="url(#${id})"/><g clip-path="url(#c${id})" fill="none" stroke="#fff" opacity=".15"><path stroke-width="16" d="M15 52Q140 90 180 52M15 124Q130 162 180 124"/><path stroke-width="5" d="M15 75Q140 113 180 75"/></g>${ring?'<path d="M-6 100a106 25 0 0 0 212 0" fill="none" stroke="#ffc7fa" stroke-width="10"/>':''}</g></svg>`)}
planet('pink','width:min(20vw,295px);left:-3%;top:19%','#ff99ce','#7422bf',true)
planet('blue','width:min(24vw,365px);right:-7%;bottom:3%','#56dfff','#3c18b1',false)
planet('tiny','width:min(7vw,90px);right:19%;top:19%','#ffd07e','#ed537f',false)
planet('violet','width:min(9vw,120px);left:16%;bottom:9%','#ae81ff','#4723ac',false)
function face(n){
let eyes=['<path d="M5 32h90v7h-4q-1 23-20 20-13 0-17-18h-8Q42 59 29 59 10 61 9 39H5Z" fill="#261d39"/><path d="M18 48l9-12m39 12 9-12" stroke="white" opacity=".35" stroke-width="5"/>','<path d="M15 44q11-17 23 0" fill="none" stroke="#492330" stroke-width="6" stroke-linecap="round"/><ellipse cx="72" cy="38" rx="16" ry="18" fill="white"/><circle cx="71" cy="39" r="9"/>',[11,54].map(x=>'<path transform="translate('+x+' 23)" fill="#f42657" d="M18 32C-18 11 9 -9 18 5 30 -10 54 12 18 32"/>').join('')][n]
return `<div class=card><svg viewBox="0 0 100 100"><defs><radialGradient id="sun${n}" cx=".42" cy=".32" r=".66"><stop stop-color="#fff67a"/><stop offset=".69" stop-color="#ffcd20"/><stop offset="1" stop-color="#ff8a04"/></radialGradient></defs><circle cx="50" cy="50" r="49" fill="url(#sun${n})"/><ellipse cx="37" cy="13" rx="13" ry="4" fill="#fff9" transform="rotate(-17 37 13)"/><g fill="#492330">${eyes}<path d="M22 60Q50 70 78 59C74 94 29 94 22 60"/></g>${n===1?'<path d="M42 73Q52 66 70 69L70 81C70 101 42 99 42 81Z" fill="#ff537f"/>':'<path d="M26 62Q50 69 74 61L70 68Q50 74 30 68Z" fill="white"/><path d="M36 79Q50 71 64 79Q50 88 36 79" fill="#fa5372"/>'}</svg></div>`}
const grids=['3×1','4×1','3×2','4×2','5×2','4×3','5×3','4×4','5×4','5×5'], counts=[12,16,20,25,25,30,30,40,40,40],times=[10,20,30,0]
const emojis=Array.from('😀😂😇😍😘😎😜😴😡😭😱😈🤔🤠🤡👻👽🤖💩😺🐶🦊🐼🐸🐵🐷🐯🐰🐨🐮🦁🐔🐧🦄🐙🐝🐢🐳🐬🐠🦋🐞🐥🐘🐲🐹🐺🐭🐻🙈')
let prefs={level:0,time:10,sound:true,bests:{}}
try{Object.assign(prefs,JSON.parse(localStorage.emojiDinsii))}catch{}
function save(){try{localStorage.emojiDinsii=JSON.stringify(prefs)}catch{}}
let audio,mode,cols,rows,count,target,pool,answers,remaining,end,frame,chosen,drag,previous
function sound(notes,delay=.09){
if(!prefs.sound)return
try{audio??=new (window.AudioContext||window.webkitAudioContext)();audio.resume()
notes.forEach((f,i)=>{let t=audio.currentTime+i*delay
for(let harmonic of [1,2]){let osc=audio.createOscillator(),gain=audio.createGain()
osc.frequency.value=f*harmonic;gain.gain.setValueAtTime(.0001,t);gain.gain.exponentialRampToValueAtTime(harmonic===1?.105:.018,t+.012);gain.gain.exponentialRampToValueAtTime(.0001,t+.34/harmonic)
osc.connect(gain).connect(audio.destination);osc.start(t);osc.stop(t+.36)}})}catch{}
}
function controls(){
let playing=mode==='study'||mode==='recall'
$('#controls').innerHTML=`<button class=icon id=sound aria-label="Turn sound ${prefs.sound?'off':'on'}">${icon(prefs.sound?'sound':'mute')}</button><button class=icon id=menu aria-label="${playing?'Pause':'How to play'}">${icon(playing?'pause':'help')}</button>`
$('#sound').onclick=()=>{prefs.sound=!prefs.sound;save();if(!prefs.sound&&audio){audio.close();audio=null};sound([550,825]);controls();$('#sound').focus()}
$('#menu').onclick=playing?pause:help
}
function help(){modal.innerHTML='<h2>How to play</h2><p>1. Remember each emoji and its spot. Choose Manual for unlimited study time.</p><p>2. Drag an emoji to its spot, or tap an emoji and then a square. Watch out for extra choices!</p><p>3. Tap a placed emoji to remove it. You can also drag to swap. Fill every spot, then check your answers.</p><button class=primary onclick="modal.close()">Got it</button>';modal.showModal()}
function pause(){
if(modal.open||!['study','recall'].includes(mode))return
cancelAnimationFrame(frame);clearDrag()
if(mode==='study'&&prefs.time)remaining=Math.max(0,end-performance.now())
main.style.visibility='hidden'
modal.innerHTML='<h2>Paused</h2><br><button class=primary onclick="resume()">Resume</button><button onclick="start()">New round</button><button onclick="home()">Home</button>';modal.showModal()}
function resume(){main.style.visibility='';modal.close();if(mode==='study'&&prefs.time)clock()}
modal.oncancel=e=>{if(main.style.visibility==='hidden'){e.preventDefault();resume()}}
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!modal.open){e.preventDefault();pause()}})
function key(){return prefs.level+'-'+prefs.time}
function setup(id,title,pic,opts,values){
return `<label>${icon(pic,24,'#83eeff')}<span><small>${title}</small><span id="${id}Val">${opts[values.indexOf(prefs[id])]}</span></span>${icon('down',16)}<select aria-label="${title}" onchange="prefs['${id}']=+this.value;save();home();document.querySelector('[aria-label=&quot;${title}&quot;]').focus()">${opts.map((o,i)=>'<option value="'+values[i]+'" '+(values[i]===prefs[id]?'selected':'')+'>'+o+'</option>').join('')}</select></label>`}
function home(){
cancelAnimationFrame(frame);modal.close();main.style.visibility='';mode='home';controls()
let best=prefs.bests[key()]
main.innerHTML=`<section id=home><div class=hero aria-hidden=true>${[0,1,2].map(face).join('')}<b class=spark></b><b class=spark></b></div><h1><strong>Emoji</strong> <span>Memory</span></h1><p class=intro>Remember the emojis and their spots!</p><button id=start class=primary onclick="start()">${icon('play',30)} Play now</button><div class="row setup">${setup('level','Grid size','grid',grids,grids.map((_,i)=>i))}${setup('time','Study time','time',['10 sec','20 sec','30 sec','Manual'],times)}</div>${best===undefined?'':'<div class=row id=best>'+icon('cup',18)+'Best on this setting · '+best+' / '+grids[prefs.level].split('×').reduce((a,b)=>a*b)+'</div>'}</section>`}
function shuffle(a){for(let i=a.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function tile(v,i,type='cell'){return `<button class="tile ${v?'':'blank'}" data-${type}="${i}" aria-label="${type==='cell'?'Spot '+(i+1)+', ':''}${v||'empty'}" ${mode==='recall'?'':'disabled'}>${v||'?'}</button>`}
function grid(id,a,type){return '<div class=grid id="'+id+'">'+a.map((v,i)=>tile(v,i,type)).join('')+'</div>'}
function start(){
modal.close();main.style.visibility='';cancelAnimationFrame(frame);mode='study';controls();sound([392,523,659])
;[cols,rows]=grids[prefs.level].split('×').map(Number);count=cols*rows
let list=shuffle([...emojis]);target=list.slice(0,count);pool=shuffle(list.slice(0,counts[prefs.level]));answers=Array(count).fill('');chosen=null
main.innerHTML=`<section id=play><h2>Remember the spots</h2><div id=status>Take your time</div>${prefs.time?'<div id=meter><div id=bar></div></div>':''}${grid('board',target)}<button class=primary onclick="recall()">I’m ready</button></section>`
fit();$('.grid').querySelectorAll('.tile').forEach((t,i)=>{t.classList.add('pop');t.style.animationDelay=i*12+'ms'})
remaining=prefs.time*1000;previous=null;if(prefs.time)clock()
}
function clock(){end=performance.now()+remaining;tick()}
function tick(){
let ms=end-performance.now(),n=Math.ceil(ms/1000)
if(ms<=0)return recall()
if(previous!==n){$('#status').textContent=n+'s';if(n<=3)sound([660]);previous=n}
$('#bar').style.transform='scaleX('+ms/(1000*prefs.time)+')';frame=requestAnimationFrame(tick)}
function recall(){
cancelAnimationFrame(frame);mode='recall';sound([784,523]);main.innerHTML=`<section id=play><h2>Put them back</h2><p id=hint aria-live=polite>Tap an emoji, then its spot. Or drag it.</p><div id=boards class=row>${grid('board',answers)}${grid('pool',pool,'option')}</div><button id=check class=primary disabled onclick="finish()"></button></section>`;refresh();fit()}
function refresh(){
document.querySelectorAll('#board button').forEach((t,i)=>{let v=answers[i];t.textContent=v||'?';t.classList.toggle('blank',!v);t.setAttribute('aria-label','Spot '+(i+1)+', '+(v||'empty'))})
document.querySelectorAll('#pool button').forEach((t,i)=>{t.disabled=answers.includes(pool[i]);t.classList.toggle('used',t.disabled);t.classList.toggle('selected',chosen===i);t.setAttribute('aria-pressed',chosen===i)})
let num=answers.filter(Boolean).length
$('#check').disabled=num<count;$('#check').textContent=num<count?num+' / '+count+' placed':'Check answers'
$('#hint').textContent=chosen!==null?'Tap a spot for '+pool[chosen]:num===count?'Tap to remove or drag to swap.':'Tap an emoji, then its spot. Or drag it.'
}
function place(i,v,from){
if(from!=null)answers[from]=answers[i]
answers[i]=v;chosen=null;refresh();sound(v?[440+answers.filter(Boolean).length*12,740]:[330])
let t=$('[data-cell="'+i+'"]');t.classList.remove('pop');void t.offsetWidth;t.classList.add('pop')
}
main.addEventListener('click',e=>{
if(mode!=='recall'||drag)return
let t=e.target.closest('.tile');if(!t||t.disabled)return
let i=+t.dataset.cell,j=+t.dataset.option
if(!isNaN(j)){chosen=chosen===j?null:j;sound([620]);refresh()}
else if(chosen!==null)place(i,pool[chosen])
else if(answers[i])place(i,'')
else $('#hint').textContent='Choose an emoji first.'
})
function clearDrag(){$('#ghost')?.remove();$('.over')?.classList.remove('over');drag=null}
main.onpointerdown=e=>{
let t=e.target.closest('.tile')
if(mode!=='recall'||!t||t.disabled||!e.isPrimary||e.button!==0||t.classList.contains('blank'))return
drag={x:e.clientX,y:e.clientY,t,v:t.textContent,id:e.pointerId}
t.setPointerCapture(e.pointerId)}
document.onpointermove=e=>{
if(!drag||e.pointerId!==drag.id)return
if(!$('#ghost')&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>8)document.body.insertAdjacentHTML('beforeend','<div id=ghost>'+drag.v+'</div>')
let g=$('#ghost');if(!g)return
g.style.left=e.clientX+'px';g.style.top=e.clientY+'px'
$('.over')?.classList.remove('over');document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-cell]')?.classList.add('over')}
document.onpointerup=e=>{
if(!drag||drag.id!==e.pointerId)return
if($('#ghost')){
let t=document.elementFromPoint(e.clientX,e.clientY),cell=t?.closest('[data-cell]'),from=drag.t.dataset.cell
if(cell)place(+cell.dataset.cell,drag.v,from)
else if(from!=null&&t?.closest('#pool'))place(+from,'')
drag.t.addEventListener('click',block,{once:true,capture:true});let src=drag.t;setTimeout(()=>src.removeEventListener('click',block,true),300)
}
clearDrag()}
function block(e){e.stopPropagation()}
document.onpointercancel=clearDrag
function finish(){
if(answers.includes(''))return
mode='results';controls()
let score=answers.filter((v,i)=>v===target[i]).length,perfect=score===count
prefs.bests[key()]=Math.max(score,prefs.bests[key()]||0);save()
sound(perfect?[523,659,784,1047,1319]:[392,494,587,784],.12)
main.innerHTML=`<section id=results><h2>${perfect?'Perfect memory!':score>=count*.7?'Great work!':'Keep practising!'}</h2><div id=status>${score} / ${count} correct</div><div id=boards class=row><div class=stack><p>Original</p>${grid('original',target)}</div><div class=stack><p>Your answers</p>${grid('board',answers)}</div></div><div class=row><button onclick="home()">Home</button><button class=primary style="min-width:0;margin:0" onclick="start()">Play again</button></div></section>`
document.querySelectorAll('#board button').forEach((t,i)=>{let ok=answers[i]===target[i];t.classList.add(ok?'right':'wrong');t.setAttribute('aria-label',t.getAttribute('aria-label')+(ok?', correct':', incorrect'))})
fit()
if(perfect&&!matchMedia('(prefers-reduced-motion: reduce)').matches)for(let i=0;i<55;i++){let d=document.createElement('i');d.style.cssText='pointer-events:none;position:fixed;top:-20px;left:'+Math.random()*100+'%;width:9px;height:15px;background:'+['#ffda33','#ff7abf','#58ffcf','#fff'][i%4];document.body.append(d);d.animate([{transform:'none'},{transform:'translate(30px,110vh) rotate(540deg)'}],{duration:1350+Math.random()*950,delay:Math.random()*450}).onfinish=()=>d.remove()}
}
function fit(){
if(mode==='home')return
let W=innerWidth-(innerWidth<=600?20:34),H=innerHeight,small=H<=480&&innerWidth>H,g=H<=680?4:W<450?5:9
function size(id,c,s){let el=$('#'+id);el.style.cssText='--cols:'+c+';--g:'+g+'px;--s:'+Math.max(32,Math.floor(s))+'px'}
const fitN=(w,n)=>(w-g*(n+1))/n
let group=$('#boards'),side=W>690||W>H, gap=group?parseFloat(getComputedStyle(group).gap):0
if(group)group.style.flexDirection=side?'row':'column'
size('board',cols,40)
if(mode==='results')size('original',cols,40)
if(mode==='recall')size('pool',5,40)
let css=getComputedStyle(main),available=H-parseFloat(css.paddingTop)-parseFloat(css.paddingBottom)-$('section').offsetHeight+(group||$('#board')).offsetHeight-5
if(mode==='study')return size('board',cols,Math.min(148,fitN(W,cols),fitN(available,rows)))
if(mode==='results'){
let extra=$('.stack').offsetHeight-$('#board').offsetHeight
if(side&&fitN((W-gap)/2,cols)<32){side=false;group.style.flexDirection='column'}
let s=Math.min(100,fitN(side?(W-gap)/2:W,cols),fitN((side?available:(available-gap)/2)-extra,rows))
size('original',cols,s);size('board',cols,s);return}
let best=-1,pick
for(let horizontal of [true,false])for(let c=4;c<=10;c++){
let r=Math.ceil(pool.length/c)
for(let f=.33;f<.69;f+=.02){
let a=Math.min(120,fitN(horizontal?(W-gap)*f:W,cols),fitN(horizontal?available:(available-gap)*f,rows))
let b=Math.min(80,fitN(horizontal?(W-gap)*(1-f):W,c),fitN(horizontal?available:(available-gap)*(1-f),r))
let score=Math.min(a/1.16,b)+Math.min(a,b*1.6)*.11-(r*c-pool.length)*.6+(horizontal===side?2:0)
if(score>best){best=score;pick=[horizontal,c,a,b]}}}
let [horizontal,c,a,b]=pick
if(!horizontal&&fitN(W,c)<32){c=Math.floor((W-g)/(32+g));b=32}
if(horizontal&&(fitN(W-gap-((Math.max(32,a)+g)*cols+g),c)<31.9)){horizontal=false;c=Math.min(7,Math.floor((W-g)/(32+g)));a=b=32}
group.style.flexDirection=horizontal?'row':'column'
size('board',cols,a);size('pool',c,b)
}
window.onresize=fit
home()
