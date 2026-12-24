// SPDX-License-Identifier: Apache-2.0
const $=id=>document.getElementById(id)
const reef=`<svg viewBox="0 0 530 500" class="reef" aria-hidden="true">
<g fill="#003665" opacity=".42">
${[ [66,38,1],[117,78,.68],[36,111,.6],[157,23,.48],[205,59,.38]].map(([x,y,s])=>'<path transform="translate('+x+' '+y+') scale('+s+')" d="M0 0Q25 -24 56 0Q25 24 0 0L-19 11V-11Z"/>').join('')}
<path d="M0 122Q90 151 110 286T241 376T409 500H0"/></g>
${[0,1,2,3,4,5,6].map((i)=>'<path fill="'+['#056694','#0a8ca0','#00668a'][i%3]+'" transform="translate('+(18+i*13)+' 437) rotate('+(i*11-32)+') scale('+(1-i*.065)+')" d="M0 0C-80-115 25-137 -10-248C78-159 -25-113 0 0"/>').join('')}
<path fill="#023562" d="M0 295Q80 300 127 397Q220 364 263 440Q372 411 389 500H0"/>
<g stroke="#fb8b8e" fill="none" stroke-linecap="round" stroke-width="13" opacity=".9"><path d="M109 455Q120 411 98 385T86 321M106 401Q59 397 59 346M98 385Q128 368 119 333M86 353Q64 339 69 310M120 357Q148 348 143 320"/></g>
<path fill="#08264f" d="M0 358Q66 354 92 418Q165 389 219 454Q286 410 343 469Q408 450 530 500H0"/>
${[0,1,2,3,4].map(i=>'<path transform="translate(183 485) rotate('+(i*26-51)+')" fill="'+['#128d9c','#036688'][i%2]+'" d="M0 0Q-37-40 0 -91Q33-44 0 0"/>').join('')}
<path fill="#051c40" d="M0 416Q89 400 122 459T270 479T420 500H0"/></svg>`
$('sea').innerHTML=reef+reef.replace('class="reef"','class="reef right"')
for(let i=0;i<58;i++){
 const b=document.createElement('div'),d=i%4?3+i%5:12+i%22
 b.className='bubble'
 b.style.cssText=i<6?'animation-delay:-'+i/3+'s;margin-left:'+Math.sin(i*5)*11+'px':'left:'+(i%2?75+i*13%25:i*13%24)+'%;top:'+i*37%100+'%;opacity:'+(i%4?.3:.65)+';width:'+d+'px;height:'+d+'px;animation-delay:-'+i+'s'
 $(i<6?'stream':'sea').append(b)
}
let duration=60000,elapsed=0,origin,frame,mode='idle',last='',audio,sound=false
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
function tone(freq){
 if(!sound||!audio)return
 const o=audio.createOscillator(),g=audio.createGain(),t=audio.currentTime
 o.frequency.value=freq;o.connect(g);g.connect(audio.destination)
 g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(.08,t+.035);g.gain.exponentialRampToValueAtTime(.0001,t+.65)
 o.start();o.stop(t+.7)
}
$('sound').onclick=()=>{
 try{audio??=new AudioContext();audio.resume()}catch{return alert('Sound is unavailable in this browser.')}
 sound=!sound;$('sound').setAttribute('aria-pressed',sound)
 $('waves').setAttribute('d',sound?'M17 8q4 4 0 8m3-11q6 7 0 14':'m17 10 4 4m0-4-4 4')
 tone(523)
}
const options=[...$('choices').children]
options.forEach((button,i)=>button.onclick=()=>{
 duration=[30000,60000,120000][i]
 options.forEach(b=>b.setAttribute('aria-pressed',b===button))
 reset()
})
function render(state,t){
 const active=state==='running'||state==='paused',cycle=t%6000,out=cycle>=2000
 const key=state==='running'?(out?'out':'in'):state
 const fraction=out?(cycle-2000)/4000:cycle/2000
 const scale=active&&!reduced.matches?.79+.34*(out?1-fraction:fraction):1
 $('puff').style.transform='scale('+scale+')'
 $('stage').classList.toggle('out',key==='out')
 $('arc').setAttribute('stroke-dasharray',(active?fraction*100:state==='done'?100:0)+' 101')
 $('bar').value=t/duration
 const left=Math.ceil((duration-t)/1000)
 $('clock').textContent=Math.floor(left/60)+':'+String(left%60).padStart(2,'0')
 $('count').textContent='Breath '+Math.min(Math.floor(t/6000)+1,duration/6000)+' of '+duration/6000
 if(last===key)return
 last=key
 const copy={
 idle:['Meet Pippin!','Breathe in through your nose.<br>Blow out gently as if you’re whistling.','<span>▶</span> Start session'],
 in:['Breathe in','Through your nose for 2 seconds.<br>Keep your lips closed.','Ⅱ　Pause'],
 out:['Breathe out','Round your lips like Pippin.<br>Blow gently for 4 seconds.','Ⅱ　Pause'],
 paused:['Paused','Breathe normally.<br>Resume when you’re ready.','▶　Resume'],
 done:['Nicely done!','You finished '+t/6000+' guided breaths.<br>Let your breathing return to normal.','Go again']
 }[key]
 $('phase').textContent=copy[0];$('hint').innerHTML=copy[1];$('mainBtn').innerHTML=copy[2]
 $('choices').hidden=active;$('progress').hidden=!active;$('stop').hidden=!active
 if(!$('guide').open&&['in','out','done'].includes(key))tone({in:523,out:392,done:659}[key])
}
function tick(){
 elapsed=Math.min(duration,performance.now()-origin)
 if(elapsed>=duration)mode='done'
 render(mode,elapsed)
 if(mode==='running')frame=requestAnimationFrame(tick)
}
function pause(){
 if(mode!=='running')return
 cancelAnimationFrame(frame);mode='paused';render(mode,elapsed)
}
function reset(){cancelAnimationFrame(frame);mode='idle';elapsed=0;render(mode,0)}
$('mainBtn').onclick=()=>{
 if(mode==='running')return pause()
 if(mode!=='paused')elapsed=0
 origin=performance.now()-elapsed;mode='running';tick()
}
$('stop').onclick=reset
$('back').onclick=()=>{
 if(mode!=='idle')reset()
 else if(history.length>1)history.back()
 else $('info').showModal()
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
window.addEventListener('pagehide',pause)
const info=$('info'),guide=$('guide')
$('help').onclick=()=>{pause();info.showModal()}
info.querySelector('button').onclick=()=>info.close()
const steps=[
 ['choices','Choose your time','Try 30 seconds for 5 breaths, 1 minute for 10 or 2 minutes for 20. You can change this before starting.'],
 ['sound','Listen for the change','Tap the speaker for a higher note as you breathe in and a lower one as you breathe out. Tap again for silence.'],
 ['mainBtn','Start when ready','Sit comfortably. Tap Start session to hide the time choices and begin. This tour is only a preview.'],
 ['stage','Breathe in','Close your mouth and breathe in gently through your nose for 2 seconds. Watch the ring fill around Pippin.','running',1400],
 ['stage','Breathe out','Round your lips as if whistling. Breathe out gently for 4 seconds. No need to push or hold your breath.','running',4600],
 ['progress','Follow your session','See the current breath, seconds remaining and how much time has passed. The timer can’t check your breathing.','running',8400],
 ['mainBtn','Take a break','Tap Pause whenever you need a break. Switching tabs also pauses the session.','running',8500],
 ['mainBtn','Continue at your pace','Tap Resume to continue from the same point. Stop if you feel dizzy or uncomfortable.','paused',8500],
 ['stop','End early','End clears the timer and brings back the time choices.','paused',8500],
 ['cue','Finish a session','When the timer ends, you’ll see your guided breath count. Choose a time and tap Go again to repeat.','done'],
 ['back','Go back','During practice, the arrow returns to the start. From there it opens the previous page, or help if there’s no previous page.'],
 ['help','Need a reminder?','Tap ? for instructions or to replay this tour. Opening help pauses a live session. Close with × when you’re ready.']
]
let index=0,preview
const card=guide.querySelector('article')
function place(){
 if(!guide.open)return
 const target=$(steps[index][0])
 target.scrollIntoView({block:'center',behavior:'instant'})
 const r=target.getBoundingClientRect(),h=innerHeight,w=innerWidth
 const above=r.top>h-r.bottom,space=above?r.top:h-r.bottom
 card.style.maxHeight=Math.max(125,space-22)+'px'
 card.style.top=(above?Math.max(4,r.top-card.offsetHeight-16):Math.min(h-card.offsetHeight-4,r.bottom+16))+'px'
 $('spot').style.cssText='left:'+Math.max(3,r.left-5)+'px;top:'+(r.top-5)+'px;width:'+Math.min(w-6,r.width+10)+'px;height:'+(r.height+10)+'px;'
}
function showStep(){
 cancelAnimationFrame(preview)
 const [id,title,tip,state='idle',time=0]=steps[index]
 $('topic').textContent=title;$('tip').textContent=tip;$('step').textContent='TOUR  '+(index+1)+' / '+steps.length
 $('prev').hidden=!index;$('next').textContent=index===steps.length-1?'Finish':'Next →'
 render(state,state==='done'?duration:time)
 if(id==='stage'){
 const start=performance.now(),ex=index===4
 function animate(){
 render('running',(ex?2000:0)+(performance.now()-start)%(ex?4000:2000))
 preview=requestAnimationFrame(animate)
 }
 animate()
 }
 card.scrollTop=0;place();$('next').focus({preventScroll:true})
}
$('tour').onclick=()=>{info.close();index=0;guide.showModal();showStep()}
$('prev').onclick=()=>{index--;showStep()}
$('next').onclick=()=>{if(index===steps.length-1)guide.close();else{index++;showStep()}}
guide.querySelector('button').onclick=()=>guide.close()
guide.onclose=()=>{cancelAnimationFrame(preview);render(mode,elapsed);$('mainBtn').scrollIntoView({block:'nearest'})}
window.addEventListener('resize',place)
reset()
