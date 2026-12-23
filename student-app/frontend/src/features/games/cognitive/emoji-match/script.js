
const $=id=>document.getElementById(id)
for(const [x,y,w] of [[-6,13,29],[72,24,32],[3,54,17],[83,58,23],[50,6,10],[29,34,9]]){
 $('sky').insertAdjacentHTML('afterbegin',`<svg class="cloud" style="left:${x}%;top:${y}%;--w:${w}%;opacity:.78;animation-delay:-${x%10+6}s" viewBox="0 0 240 80"><path fill="white" d="M0 75Q10 48 41 51Q55 19 85 35C108 -17 174 -4 177 41Q210 30 218 59Q237 61 240 75Z"/></svg>`)
}
for(let i=0;i<32;i++)$('sky').insertAdjacentHTML('beforeend',`<i class="spark" style="left:${i*37%99}%;top:${i*23%78}%;width:${7+i%5*5}px;animation-delay:-${i%4}s;${i%3?'':'background:#fff48e'}"></i>`)
for(let i=0;i<45;i++)$('land').insertAdjacentHTML('beforeend',`<g transform="translate(${i*193%1440} ${219+i*43%78})"><path fill="#4dc65e" d="M0 0l-7 -11 9 7 5 -12 -2 16"/>${i%4?'':'<circle cy="-14" r="7" fill="white"/><circle cy="-14" r="3.5" fill="orange"/>'}</g>`)
const pool=[...new Set(Array.from('😀😂😍🥳😎😭🤔😴😇🤩😜😈🥶🤡🍕🍔🍟🍓🍉🍎🚀🚗🚂⚽🏀🎸🎺🎁🎉🎈💡💻📱⌚💎👑🦄🦖🐙🦀🐠🌞🌙⭐☔⛄💛🔥👻👽🤖🐶🐱🐭🐹🐰🦊🐻🐼🐨🐯🦁🐮🐷🐸🐵🦋🐞🐢🐍🦞🦜🐛🐝🌻🌹🍄🌵🌲🌴🌍🧭🏰🗽🗼🏠🍩🥝🍒🍇🍋🍌🍍🥕🥦🍭🍦🎂🍪🌽🥑🥨🥞🍿🥁🎧🎨🎯🎲🎮🧸🧁🛴🚁🚲🛸🚢🚦🚜🏆🔑📚🎒🧲🧩🔔🎩👓👟🐳🐬🐌🐘🐧🐊🦉🦒'))]
let data={}
try{data=JSON.parse(localStorage.emojiMania2)||{}}catch{}
function save(){try{localStorage.emojiMania2=JSON.stringify(data)}catch{}}
let n=data.size||4,ctx,phase='home',score,tries,hints,target,first,pending,deadline,left,frame,last,master
const paths={on:'M3 9H7L12 5V19L7 15H3Z M16 9Q19 12 16 15 M19 5Q25 12 19 19',off:'M3 9H7L12 5V19L7 15H3Z M16 10L21 15M21 10L16 15',pause:'M8 5V19 M16 5V19',settings:'M3 7H8 M12 7H21 M3 17H13 M17 17H21 M8 7a2 2 0 1 0 4 0a2 2 0 1 0 -4 0 M13 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0'}
function icon(key){return `<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="${key==='pause'?4:2.2}" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="${paths[key]}"/></svg>`}
function refresh(){
 $('size').textContent=n+' × '+n;$('minus').disabled=n===3;$('plus').disabled=n===10
 $('best').textContent='🏆 Best '+(data[n]||0)
 $('sound').innerHTML=icon(data.muted?'off':'on');$('sound').ariaLabel=data.muted?'Turn sound on':'Mute sound'
 $('menu').innerHTML=icon(phase==='play'?'pause':'settings');$('menu').ariaLabel=phase==='play'?'Pause':'Settings'
}
function music(notes,duration=.18,volume=.085){
 if(data.muted)return
 try{
 if(!ctx){ctx=new AudioContext();master=ctx.createGain();master.connect(ctx.destination)}
 ctx.resume()
 notes.forEach((freq,i)=>{
 let start=ctx.currentTime+i*.085
 for(const k of [1,2]){
 let o=ctx.createOscillator(),g=ctx.createGain()
 o.frequency.setValueAtTime(freq*k*1.04,start);o.frequency.exponentialRampToValueAtTime(freq*k,start+.04)
 g.gain.setValueAtTime(.0001,start);g.gain.exponentialRampToValueAtTime(volume/(k===1?1:5),start+.009);g.gain.exponentialRampToValueAtTime(.0001,start+duration)
 o.connect(g).connect(master);o.start(start);o.stop(start+duration+.01)
 }
 })
 }catch{}
}
$('sound').onclick=()=>{data.muted=!data.muted;if(master)master.gain.value=data.muted?0:1;music([660,880]);save();refresh()}
for(let step of [-1,1])$(step===1?'plus':'minus').onclick=()=>{data.size=n+=step;music([340+n*45]);save();refresh()}
function screen(name){
 cancelAnimationFrame(frame);phase=name;$("board").style.visibility="";document.body.classList.toggle('play',name==='play')
 for(let id of ['home','game','result'])$(id).hidden=id!==(name==='play'?'game':name)
 refresh()
}
function popup(title,body,actions){
 let d=$('modal');d.innerHTML='<h2>'+title+'</h2>'+body
 for(let [label,action] of actions){
 let b=document.createElement('button');b.className=d.querySelector('button')?'secondary':'cta';b.textContent=label;b.onclick=()=>{d.close();action?.()};d.append(b)
 }
 d.showModal()
}
$('help').onclick=()=>{
 music([523,659]);popup('How to play','<p>Only one emoji appears twice. Tap both copies to score a point and get a fresh board.</p><div class="row" id="practice"></div><p id="tip">Try tapping both foxes.</p><p>Find as many pairs as you can in 60 seconds. One hint per board shows which emoji to find.</p>',[['Got it']])
 for(let emoji of ['🦊','🍉','🦊']){
 let b=document.createElement('button');b.textContent=emoji;b.style.fontSize='27px';$('practice').append(b)
 b.onclick=()=>{if(emoji==='🍉'){music([310,240]);$('tip').textContent='Look for another fox.';return}
 b.disabled=true;b.style.background='#6cffa1';let done=$('practice').querySelectorAll(':disabled').length===2
 if(done)$('practice').children[1].disabled=true
 $('tip').textContent=done?'Perfect! That’s one point.':'Now tap the other fox.';music(done?[523,659,784]:[490])}
 }
}
$('menu').onclick=()=>{
 if(phase==='play')return pause()
 music([440]);popup('Settings','<p>Choose your grid size on the main menu. Each size has its own best score on this device.</p>',[[data.quiet?'Enable countdown sounds':'Silence countdown sounds',()=>{data.quiet=!data.quiet;save();music([520])}],[data.still?'Enable celebrations':'Disable celebrations',()=>{data.still=!data.still;save()}],['Done']])
}
function shuffle(a){for(let i=a.length-1;i;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function round(){
 first=pending=null;let a=shuffle([...pool]).slice(0,n*n-1);target=a[0];a.push(target)
 $('hint').disabled=false;$('hint').textContent='💡 Hint';$('feedback').textContent='Find the pair'
 let board=$('board'),focus=board.contains(document.activeElement);board.replaceChildren();board.style.setProperty('--n',n)
 for(let e of shuffle(a)){
 let b=document.createElement('button');b.className='tile';b.textContent=e;b.onclick=()=>pick(b);board.append(b)
 }
 if(focus)board.firstChild.focus({preventScroll:true})
}
function burst(el,count){
 if(data.still||matchMedia('(prefers-reduced-motion:reduce)').matches)return
 let r=el.getBoundingClientRect()
 for(let i=0;i<count;i++){
 let p=document.createElement('i');p.style.cssText=`pointer-events:none;position:fixed;left:${r.x+r.width/2}px;top:${r.y+r.height/2}px;background:${['#ffda28','#ff508a','#7853ff','#38d0ba'][i%4]};width:8px;height:12px;border-radius:3px;z-index:5`
 document.body.append(p);let x=(Math.random()-.5)*(count>20?660:165),y=Math.random()*(count>20?320:100)
 p.animate([{transform:'translate(0,0)'},{transform:`translate(${x*.7}px,${-y}px) rotate(200deg)`},{transform:`translate(${x}px,${y*.7}px) rotate(460deg)`,opacity:0}],{duration:count>20?1250:490,easing:'ease-out'}).onfinish=()=>p.remove()
 }
}
function pick(b){
 if(phase!=='play'||pending||performance.now()>=deadline)return
 if(first===b){first=null;b.classList.remove('selected');$('feedback').textContent='Find the pair';music([350]);return}
 if(!first){first=b;b.classList.add('selected');$('feedback').textContent='Find its twin';music([500],.14);return}
 tries++;let ok=b.textContent===first.textContent
 first.classList.remove('selected');for(let t of [first,b])t.classList.add(ok?'yes':'no')
 if(ok){$('score').textContent=++score;music([587,740,880],.32);burst(b,12);$('feedback').textContent='Great match! +1'}
 else{music([310,230],.21,.06);$('feedback').textContent='Try again'}
 pending={ok,b,at:deadline-performance.now()-(ok?310:390)}
}
$('hint').onclick=()=>{if(phase==='play'&&!pending){hints++;$('hint').disabled=true;$('hint').textContent='Find '+target;music([740,988])}}
function tick(){
 left=deadline-performance.now()
 if(left<=0)return finish()
 let sec=Math.ceil(left/1000)
 if(last!==sec){last=sec;$('time').textContent=sec;if(sec<=5&&!data.quiet)music([650],.1,.04)}
 $('bar').style.transform='scaleX('+left/60000+')';$('bar').style.background=sec<=10?'#ff425c':'#7552e8'
 if(pending&&left<=pending.at){
 if(pending.ok)round()
 else{first.classList.remove('no');pending.b.classList.remove('no');first=pending=null;$('feedback').textContent='Find the pair'}
 }
 frame=requestAnimationFrame(tick)
}
function start(){screen('play');score=tries=hints=last=0;$('score').textContent=0;round();music([392,523,659]);deadline=performance.now()+60000;tick()}
function pause(){
 if(phase!=='play')return
 cancelAnimationFrame(frame);left=deadline-performance.now();if(left<=0)return finish()
 phase='paused';$('board').style.visibility='hidden'
 popup('Game paused','<p>'+Math.ceil(left/1000)+' seconds left</p>',[['Resume',resume],['Restart',start],['Main menu',()=>screen('home')]])
}
function resume(){$("board").style.visibility="";phase='play';deadline=performance.now()+left;tick()}
$('modal').addEventListener('cancel',()=>{if(phase==='paused')resume()})
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&phase==='play'){e.preventDefault();pause()}})
function finish(){
 let record=score>(data[n]||0);if(record){data[n]=score;save()}screen('result')
 $('title').textContent=record?'New personal best!':score?'Nice work!':'Time’s up!'
 $('award').textContent=record?'🏆':score?'🌟':'💪';$('points').textContent=score
 $('stats').innerHTML=[['Best',data[n]||0],['Accuracy',tries?Math.round(score/tries*100)+'%':'–'],['Hints',hints]].map(([label,val])=>'<div><small>'+label+'</small>'+val+'</div>').join('')
 music(score?[523,659,784,1047]:[523,392],.45);if(score)requestAnimationFrame(()=>burst($('points'),55))
}
$('again').onclick=$('start').onclick=start;$('homeBtn').onclick=()=>screen('home')
refresh()
