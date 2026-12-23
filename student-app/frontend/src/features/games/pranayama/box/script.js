const $=s=>document.querySelector(s)
const route=$('#route'), trail=route.cloneNode(), lengthPx=route.getTotalLength()
trail.id='trail'
trail.setAttribute('stroke','#79fff0')
trail.setAttribute('stroke-dasharray',lengthPx)
trail.setAttribute('stroke-dashoffset',lengthPx)
$('#trail').replaceWith(trail)
for(let i=0;i<155;i++){
 const dot=document.createElement('i'), size=Math.random()*2.6+1
 dot.style.cssText='width:'+size+'px;height:'+size+'px;left:'+Math.random()*99+'%;top:'+Math.random()*92+'%;animation-delay:-'+Math.random()*6+'s'
 $('#sky').append(dot)
}
let rounds=5, state='idle', elapsed=0, origin, frame, last=-1, audio, enabled=true
const cue=['Breathe in','Hold gently','Breathe out','Rest']
const playTone=f=>{
 if(!enabled || !audio)return
 const o=audio.createOscillator(), g=audio.createGain(), now=audio.currentTime
 o.connect(g).connect(audio.destination)
 o.frequency.value=f
 g.gain.setValueAtTime(0,now)
 g.gain.linearRampToValueAtTime(.065,now+.05)
 g.gain.exponentialRampToValueAtTime(.0001,now+1.25)
 o.start();o.stop(now+1.3)
}
function unlock(){
 try{if(enabled){audio??=new AudioContext();audio.resume()}}catch{}
}
function summary(){
 const sec=rounds*16
 $('#hint').textContent=isFinite(sec)?rounds+' rounds · '+(sec>=60?Math.floor(sec/60)+' min ':'')+sec%60+' sec':'Continuous · Stop whenever you like'
}
for(const button of document.querySelectorAll('#choices button')){
 button.onclick=()=>{
  $('#choices [aria-pressed=true]').setAttribute('aria-pressed','false')
  button.setAttribute('aria-pressed','true')
  rounds=Number(button.textContent)||Infinity
  if(tour)tour.choice=rounds
  summary()
 }
}
function controls(){
 const idle=state==='idle'
 $('#settings').hidden=!idle
 $('#stats').hidden=idle
 $('#reset').hidden=idle
 $('#go').textContent={idle:'▶  Start breathing',running:'Ⅱ  Pause',paused:'▶  Resume',done:'▶  Go again'}[state]
 if(idle)summary()
 else $('#hint').textContent=state==='running'?'Follow the light · Skip holds if needed':'Breathe normally'
}
function draw(){
 const phase=Math.floor(elapsed/4000)%4, part=elapsed%4000/4000
 const done=state==='done', idle=state==='idle'
 const progress=done?1:(phase+part)/4
 const point=route.getPointAtLength((progress*lengthPx+lengthPx-8)%lengthPx)
 $('#star').setAttribute('cx',point.x)
 $('#star').setAttribute('cy',point.y)
 trail.setAttribute('stroke-dashoffset',(1-progress)*lengthPx)
 document.body.dataset.phase=state==='running'?phase:state
 $('.buddy').style.setProperty('--size',idle||done?1:.88+.19*[part,1,1-part,0][phase])
 const message=idle?'Ready?':done?'Well done!':state==='paused'?'Paused':cue[phase]
 if($('#cue').textContent!==message)$('#cue').textContent=message
 $('#count').textContent=idle?'4 seconds per side':done?'Session complete':state==='paused'?'Take your time':Math.ceil(4-part*4)+' s'
 const seconds=Math.floor(elapsed/1000)
 $('#elapsed').textContent=[Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':')
 $('#round').textContent=done?rounds+' rounds complete':'Round '+(1+Math.floor(seconds/16))+(isFinite(rounds)?' of '+rounds:'')
 if(state==='running'&&phase!==last){last=phase;playTone([523,659,392,330][phase])}
}
function tick(){
 elapsed=Math.min(performance.now()-origin,rounds*16000)
 if(tour&&step===7&&elapsed>=rounds*16000){elapsed=rounds*16000-1;pause();showStep(8);return}
 if(elapsed>=rounds*16000){state='done';controls();playTone(784)}
 else frame=requestAnimationFrame(tick)
 draw()
 if(tour)practiceCue()
}
function pause(){
 if(state!=='running')return
 cancelAnimationFrame(frame)
 state='paused';controls();draw()
}
function reset(){
 cancelAnimationFrame(frame)
 elapsed=0;last=-1;state='idle';controls();draw()
}
$('#go').onclick=()=>{
 if(tour&&step===4)return showStep(5)
 if(tour&&step===9)return showStep(5)
 if(tour&&step===7){
   if(state==='running'){
     pause();say('Paused','The clock has stopped. Tap Resume to keep going from here.')
   }else{
     say('Back in motion','The clock is running again. You can pause as often as you like.')
     unlock();state='running';origin=performance.now()-elapsed;controls();tick()
   }
   return
 }
 if(state==='running')return pause()
 if(state==='done')reset()
 unlock();state='running';origin=performance.now()-elapsed;controls();tick()
}
$('#reset').onclick=()=>{
 reset()
 if(tour){
   say('Back to the beginning','The example timer is clear. Now you can choose a new length.')
   highlight('#settings')
   $('#next').focus({preventScroll:true})
 }
}
function syncSound(){
 $('#sound').setAttribute('aria-pressed',enabled)
 $('#waves').setAttribute('d',enabled?'M16 9q3 3 0 6m3-9q6 6 0 12':'M16 9l6 6m0-6-6 6')
}
$('#sound').onclick=()=>{
 enabled=!enabled;syncSound();unlock();playTone(523)
 if(tour)say(enabled?'Sound on':'Sound off','Tap again to switch. Your original sound setting returns when you exit the tour.')
}
$('#help').onclick=()=>{pause();$('dialog').showModal()}
$('#ok').onclick=()=>$('dialog').close()
$('#back').onclick=()=>{
 if(state!=='idle')reset()
 else if(history.length>1)history.back()
 else $('#hint').textContent='You can close this tab to exit.'
}
document.addEventListener('visibilitychange',()=>{if(document.hidden){if(tour)endTour();pause()}})
// Guided practice uses the same clock, controls and cat as a real session.
const helpBox=$('dialog'), coach=$('#coach'), spot=$('#spot')
const steps=[
 ['#help','Meet your space cat','Tap ? anytime for help or to replay this tour. We’ll try the controls together. Your real session stays safe.'],
 ['#sound','Listen for the chime','Tap the speaker to turn sound on or off. A soft note marks each new side. You can also follow the light in silence.'],
 ['#settings','Choose your rounds','Try 3, 5 or 10. One round is a full trip around the square. Choose ∞ to keep going until you stop.'],
 ['#hint','Check the time','This shows how long your choice takes. Each round lasts 16 seconds. Continuous mode has no finish time.'],
 ['#go','Ready for one lap?','Sit comfortably. Tap Start breathing to try one practice round. You can just watch. Skip any hold that feels uncomfortable.'],
 ['section','Follow the light','Watch the cat and the seconds under it.'],
 ['#stats','Track your progress','This example shows round 2 of 5. The clock counts time spent practising. It stops while you’re paused.'],
 ['#go','Take a break','Try Pause, then Resume. The light continues from the same spot. Breathe normally while paused.'],
 ['#reset','Start fresh','Try the round arrow. It clears the timer and brings back the round choices. Here it only resets the example.'],
 ['.actions','Celebrate the finish','After your last round, the cat celebrates. Go again repeats your session. The round arrow lets you pick a different length.'],
 ['#back','Find your way back','During a session, the top arrow stops it and returns to round choices. From there it goes to the previous page, if there is one.'],
 ['#help','You’re ready!','Tap ? to revisit the guide. Stop and breathe normally if you feel dizzy.']
]
const coachCues=[
 ['Breathe in →','Follow the top edge. Breathe in slowly through your nose as the cat grows.'],
 ['Hold gently ↓','The light moves down the right side. Hold only if comfortable. It’s fine to breathe normally.'],
 ['Breathe out ←','Follow the bottom edge. Let the air out slowly through your mouth with the cat.'],
 ['Rest ↑','The light goes up the left side. Rest gently, or take your next breath whenever you need it.']
]
let tour=null, step=0, focusTarget, currentCue=-1
const appButtons=[...document.querySelectorAll('header button,main button')]
function placeCoach(){
 if(!tour)return
 const w=innerWidth,h=innerHeight
 const rect=focusTarget.getBoundingClientRect()
 const card=coach.getBoundingClientRect()
 const gap=20, pad=7
 // Keep the square visible even on short screens.
 let x=rect.left+rect.width/2-card.width/2, y
 if(rect.right+gap+card.width<=w-10){
   x=rect.right+gap;y=rect.top+(rect.height-card.height)/2
 }else if(rect.left>=card.width+gap+10){
   x=rect.left-gap-card.width;y=rect.top+(rect.height-card.height)/2
 }else{
   const below=h-rect.bottom, above=rect.top
   y=below>=card.height+gap+10||below>above?rect.bottom+gap:rect.top-card.height-gap
 }
 coach.style.left=Math.max(8,Math.min(w-card.width-8,x))+'px'
 coach.style.top=Math.max(8,Math.min(h-card.height-8,y))+'px'
 Object.assign(spot.style,{left:rect.left-pad+'px',top:rect.top-pad+'px',width:rect.width+pad*2+'px',height:rect.height+pad*2+'px'})
}
function highlight(selector){
 focusTarget=$(selector)
 for(const b of appButtons)b.inert=!(focusTarget.contains(b)&&[1,2,4,7,8,9].includes(step))
 if(step===9)$('#reset').inert=true
 const r=focusTarget.getBoundingClientRect()
 if(r.top<12||r.bottom>innerHeight-12||Math.max(innerHeight-r.bottom,r.top)<coach.offsetHeight+35){
   const top=step===5?18:Math.max(14,(innerHeight-r.height)/2)
   window.scrollBy(0,r.top-top)
 }
 placeCoach()
}
function say(title,body){
 $('#tourTitle').textContent=title
 $('#tourBody').textContent=body
}
function practiceCue(){
 if(!tour||step!==5)return
 const phase=state==='done'?4:Math.floor(elapsed/4000)%4
 if(phase===currentCue)return
 currentCue=phase
 if(phase===4){
  say('One lap complete!','That’s one round. You can replay it or move on to the controls.')
  $('#tryAgain').hidden=false
  $('#next').textContent='Next'
 }else say(...coachCues[phase])
 placeCoach()
}
function showStep(n){
 if(n>=steps.length)return endTour()
 cancelAnimationFrame(frame)
 step=n
 currentCue=-1
 const [selector,title,copy]=steps[n]
 $('#stepNumber').textContent='CAT TOUR  ·  '+(n+1)+' / '+steps.length
 $('#meter').style.width=(n+1)/steps.length*100+'%'
 $('#prev').disabled=n===0
 $('#next').textContent=n===4?'Try it':n===5?'Skip lap':n===steps.length-1?'Finish':'Next'
 $('#tryAgain').hidden=true
 say(title,n===11&&tour.state==='paused'?'Your session is still paused. Tap Resume when you’re ready. You can always open ? to practise again.':copy)
 rounds=tour.choice
 reset()
 if(n===5){
   rounds=1
   unlock();state='running';origin=performance.now();controls()
 }else if(n===6||n===7||n===8||n===9){
   rounds=5;elapsed=n===9?80000:22000
   state=n===9?'done':n===7?'running':'paused'
   origin=performance.now()-elapsed;controls();draw()
 }
 highlight(selector)
 if(n===5||n===7)tick()
 $('#tourTitle').focus({preventScroll:true})
}
function endTour(){
 if(!tour)return
 cancelAnimationFrame(frame)
 const saved=tour
 tour=null
 coach.hidden=spot.hidden=true
 document.body.classList.remove('touring')
 for(const b of appButtons)b.inert=false
 ;({state,rounds,elapsed,last,enabled}=saved)
 syncSound()
 for(const b of document.querySelectorAll('#choices button'))b.setAttribute('aria-pressed',(Number(b.textContent)||Infinity)===rounds)
 controls();draw()
 window.scrollTo(0,saved.scroll)
 $('#help').focus({preventScroll:true})
}
$('#tourStart').onclick=()=>{
 helpBox.close()
 tour={state,rounds,choice:rounds,elapsed,last,enabled,scroll:window.scrollY}
 coach.hidden=spot.hidden=false
 document.body.classList.add('touring')
 showStep(0)
}
$('#prev').onclick=()=>showStep(Math.max(0,step-1))
$('#next').onclick=()=>showStep(step+1)
$('#skip').onclick=endTour
$('#tryAgain').onclick=()=>showStep(5)
window.addEventListener('keydown',e=>{
 if(!tour)return
 if(e.key==='Escape'){e.preventDefault();endTour()}
 if(e.key==='Tab'){
   const buttons=[...appButtons.filter(b=>!b.inert),...coach.querySelectorAll('button:not([hidden]):not(:disabled)')]
   let i=buttons.indexOf(document.activeElement)
   e.preventDefault()
   buttons[(i<0?(e.shiftKey?buttons.length-1:0):i+(e.shiftKey?-1:1)+buttons.length)%buttons.length].focus({preventScroll:true})
 }
})
window.addEventListener('resize',()=>{if(tour)highlight(step===8&&state==='idle'?'#settings':steps[step][0])})
window.addEventListener('scroll',placeCoach)
if(typeof ResizeObserver!=='undefined')new ResizeObserver(placeCoach).observe(coach)


reset()
setTimeout(()=>$('#intro').remove(),2000)
