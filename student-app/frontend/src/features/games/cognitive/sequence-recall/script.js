
const $=s=>document.querySelector(s),icon=d=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+d+'"/></svg>';
$('#intro').append($('.art').cloneNode(true),$('.brand').cloneNode(true));document.querySelector('header').inert=$('main').inert=true;
setTimeout(()=>{$('#intro').remove();document.querySelector('header').inert=$('main').inert=false},2000)
let cfg={gridSize:2,timerDuration:5,contentType:'numbers',tableStyle:'classic',audio:true},ctx
try{Object.assign(cfg,JSON.parse(localStorage.memoiseRecallSettings||'{}'))}catch{}
function save(){
 try{localStorage.setItem('memoiseRecallSettings',JSON.stringify(cfg));return true}
 catch{return false}
}
const statusBox=$('#savedStatus')
let noticeTimer
function clearNotice(){clearTimeout(noticeTimer);statusBox.textContent=''}
function notifySave(ok){
 clearNotice()
 statusBox.classList.toggle('warn',!ok)
 statusBox.textContent=ok?'Settings saved':'Settings applied for this session only. Browser storage is unavailable.'
 noticeTimer=setTimeout(clearNotice,ok?2000:4500)
}
document.addEventListener('click',clearNotice,true)
function play(notes,d=.28,v=.065){
 if(!cfg.audio)return
 try{ctx??=new (window.AudioContext||window.webkitAudioContext)();ctx.resume()
 notes.forEach((f,i)=>{for(let k of [1,2]){
 const t=ctx.currentTime+i*.105,o=ctx.createOscillator(),g=ctx.createGain()
 o.frequency.value=f*k;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(v/(k*k),t+.012);g.gain.exponentialRampToValueAtTime(.0001,t+d/k)
 o.connect(g).connect(ctx.destination);o.start(t);o.stop(t+d)
 }})}catch{}
}
let draftAudio
function volume(){
 const sound=$('#sound')
 sound.setAttribute('aria-checked',String(draftAudio))
 sound.innerHTML=icon('M3 9h4l5-4v14l-5-4H3z '+(draftAudio?'M16 8q4 4 0 8M19 5q7 7 0 14':'M16 9l6 6m0-6-6 6'))+(draftAudio?'On':'Off')
}
$('#sound').onclick=()=>{draftAudio=!draftAudio;volume()}
$('#settings').innerHTML=icon('M3 6h4m4 0h10M3 18h10m4 0h4M3 12h11m4 0h3M7 4h4v4H7zM14 10h4v4h-4zM13 16h4v4h-4z')
$('#pause').innerHTML=icon('M7 5h3v14H7zM15 5h3v14h-3z')
$('#start').insertAdjacentHTML('afterbegin','<svg viewBox="0 0 24 24"><path fill="currentColor" d="M6 4v16l13-8z"/></svg>')
$('#how').insertAdjacentHTML('afterbegin',icon('M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2.2Q12 12 12 14m0 3v.1'))
const size=$('#size'),mode=$('#mode'),board=$('#board'),rest=$('#rest'),config=$('#config')
const grids=['2x2','2x3','3x3','4x2','4x3','4x4']
for(let i=5;i<=10;i++)grids.push(i+'x'+(i-1),i+'x'+i)
function dimensions(key){
 const [rows,cols=rows]=String(key).split('x').map(Number)
 return {rows,cols,count:rows*cols}
}
for(const key of grids)size.add(new Option(key.replace('x',' × '),key))
if(typeof cfg.gridSize==='number')cfg.gridSize=cfg.gridSize+'x'+cfg.gridSize
if(!grids.includes(cfg.gridSize))cfg.gridSize=grids[0]
function letter(i){return (i>26?letter(Math.floor((i-1)/26)):'')+String.fromCharCode(65+(i-1)%26)}
function seq(type,n){let a=Array.from({length:dimensions(n).count},(_,i)=>type.endsWith('letters')?letter(i+1):String(i+1));return type.startsWith('rev')?a.reverse():a}
function order(type,n){let a=seq(type,n);return a[0]+' → '+a.at(-1)}
function summary(){
 let n=cfg.gridSize
 $('.details').innerHTML='<span>'+icon('M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z') +n.replace('x',' × ')+'</span><span>'+icon('M21 13a9 9 0 1 1-18 0 9 9 0 1 1 18 0M10 1h4m-2 7v5l3 2')+cfg.timerDuration+'s</span><span>'+order(cfg.contentType,n)+'</span>'
}
summary();size.onchange=()=>{for(let o of mode.options)o.text=order(o.value,size.value)}
$('#settings').onclick=$('.details').onclick=()=>{size.value=cfg.gridSize;size.onchange();mode.value=cfg.contentType;$('#seconds').value=cfg.timerDuration;$('#stylePick').value=cfg.tableStyle;draftAudio=cfg.audio;volume();config.showModal()}
$('.close').onclick=()=>config.close()
config.querySelector('form').onsubmit=e=>{
 e.preventDefault()
 const seconds=$('#seconds').valueAsNumber
 Object.assign(cfg,{gridSize:size.value,contentType:mode.value,tableStyle:$('#stylePick').value,audio:draftAudio,
 timerDuration:Number.isFinite(seconds)?Math.max(1,Math.min(60,Math.round(seconds))):cfg.timerDuration})
 const saved=save()
 config.close();summary();notifySave(saved);play([494,659])
}
$('#how').onclick=()=>$('#guide').showModal();$('.closeGuide').onclick=()=>$('#guide').close()
let state='home',answers,step,remaining,end,frame,prior,last
const practice=$('#practice'),demo=$('#demo'),advance=$('#advance'),tip=$('#tip')
let orderDemo,found
function lesson(n,title,msg,action,fn){
 $('#stage').textContent='TOUR  ·  '+n+' / 3'
 $('#lesson').textContent=title;tip.textContent=msg
 advance.textContent=action;advance.onclick=fn
}
function tour(){
 $('#guide').close();found=0;orderDemo=seq(cfg.contentType,2)
 demo.replaceChildren()
 for(const i of [2,0,3,1]){
  const tile=document.createElement('button')
  tile.textContent=tile.value=orderDemo[i];tile.disabled=true
  tile.onclick=()=>tryTile(tile);demo.append(tile)
 }
 lesson(1,'Remember the tiles','Follow the order '+orderDemo.join(' → ')+'. Notice where each tile sits.','Hide tiles',()=>{
  Array.from(demo.children).forEach((t,i)=>{
   t.disabled=false;t.textContent='•';t.className='hiddenTile';t.ariaLabel=['Top left','Top right','Bottom left','Bottom right'][i]
  })
  lesson(2,'Find '+orderDemo[0],'Tap the tile outlined in gold.','Show hint',hint)
  hint();play([659,880])
 })
 practice.showModal();advance.focus()
}
function hint(){
 const target=Array.from(demo.children).find(t=>t.value===orderDemo[found])
 if(!target)return
 target.classList.add('hint')
 tip.textContent='Tap '+orderDemo[found]+' in the '+target.ariaLabel.toLowerCase()+'. Look for the gold outline.'
}
function tryTile(tile){
 if(tile.disabled)return
 if(tile.value!==orderDemo[found]){
  tile.classList.add('oops');setTimeout(()=>tile.classList.remove('oops'),400)
  play([330,247]);hint();tip.textContent='Try again. '+tip.textContent;return
 }
 play([[523,659,784,1047][found]])
 reveal(tile,'solved');found++
 if(found===4){
  lesson(3,'You got all four!','In a real round, the timer hides the tiles. A wrong tap ends the round and gold shows the correct tile.','Start game',()=>{practice.close();start()})
  advance.focus();return
 }
 $('#lesson').textContent='Find '+orderDemo[found]
 tip.textContent='Correct! Tap '+orderDemo[found]+' next. Use Show hint if you need help.'
}
$('#tour').onclick=tour
$('#leave').onclick=()=>practice.close()
practice.onclose=()=>{if(state==='home')$('#how').focus()}
function screen(active){clearCelebration();$('#game').classList.remove('won');$('#home').hidden=$('#settings').hidden=active;$('#game').hidden=$('#pause').hidden=!active;board.style.visibility='visible';rest.close();cancelAnimationFrame(frame)}
function home(){state='home';screen(false)}
function start(){
 screen(true);state='look';step=0;last=0;$('#actions').hidden=true;play([392,523,659])
 let n=cfg.gridSize;answers=seq(cfg.contentType,n);let tiles=[...answers]
 for(let i=tiles.length-1;i;i--){let j=Math.floor(Math.random()*(i+1));[tiles[i],tiles[j]]=[tiles[j],tiles[i]]}
 board.replaceChildren();board.className=cfg.tableStyle;const {rows,cols}=dimensions(n)
 board.style.setProperty('--n',Math.max(rows,cols))
 board.style.setProperty('--rows',rows)
 board.style.setProperty('--cols',cols)
 tiles.forEach((value,i)=>{
 let b=document.createElement('button');b.textContent=b.value=value;b.disabled=true;b.style.setProperty('--hue','hsl('+Math.floor(Math.random()*360)+' 85% 79%)');b.onclick=()=>tap(b);board.append(b)
 })
 $('#note').textContent='Remember the positions  ·  '+order(cfg.contentType,n)
 end=performance.now()+cfg.timerDuration*1000;tick()
}
function bar(f){$('#fill').style.transform='scaleX('+f+')'}
function tick(){
 if(state!=='look')return
 remaining=Math.max(0,end-performance.now());bar(remaining/(cfg.timerDuration*1000))
 if(remaining>0){let s=Math.ceil(remaining/1000);if(s!==last){if(last&&s<=3)play([740],.12,.025);last=s;$('#prompt').innerHTML='Memorize · <em>'+s+'s</em>'}frame=requestAnimationFrame(tick);return}
 state='recall';play([659,880])
 const {cols}=dimensions(cfg.gridSize)
 Array.from(board.children).forEach((b,i)=>{b.textContent='•';b.className='cover';b.disabled=false;b.ariaLabel='Row '+(1+Math.floor(i/cols))+', column '+(1+i%cols)})
 ask()
}
function ask(){$('#prompt').innerHTML='Find <em>'+answers[step]+'</em>';$('#note').textContent=step+' of '+answers.length+' found';bar(step/answers.length)}
function reveal(b,cl){b.textContent=b.value;b.className=cl;b.disabled=true;b.removeAttribute('aria-label')}
let celebrationFrame,celebrationLayer
function clearCelebration(){
 cancelAnimationFrame(celebrationFrame)
 celebrationLayer?.remove()
 celebrationLayer=null
}
function celebrate(){
 const motion=matchMedia('(prefers-reduced-motion: reduce)')
 if(motion.matches)return
 const layer=celebrationLayer=document.createElement('canvas')
 layer.id='confetti';layer.setAttribute('aria-hidden','true')
 const c=layer.getContext('2d')
 if(!c)return
 document.body.append(layer)
 const palette=['#7241ed','#ff624e','#ffb600','#00ba99','#2186ff','#ef4699','#9b6aff']
 const rand=Math.random,pieces=[],startTime=performance.now()
 const count=Math.min(94,Math.round(37+innerWidth/20))
 // Launch from opposite sides, then add a second wave on the final chime.
 for(const side of [-1,1])for(let i=0;i<count;i++){
  const late=i%3===0
  pieces.push({side,delay:(late?.42:0)+rand()*.095,
   speed:.16+rand()*.83,lift:1.46+rand()*.89,
   spin:(rand()-.5)*15,phase:rand()*6.28,scale:.65+rand()*.8,
   color:palette[i%palette.length],kind:i%10})
 }
 const star=new Path2D()
 for(let i=0;i<10;i++){
  const a=i*Math.PI/5-Math.PI/2,r=i%2?.46:1
  star.lineTo(Math.cos(a)*r,Math.sin(a)*r)
 }
 star.closePath()
 let w,h,dpr
 function draw(now){
  const age=(now-startTime)/1000
  if(age>3.4||motion.matches){clearCelebration();return}
  if(w!==innerWidth||h!==innerHeight){
   w=innerWidth;h=innerHeight;dpr=Math.min(devicePixelRatio||1,1.6,Math.sqrt(3500000/(w*h)))
   layer.width=Math.ceil(w*dpr);layer.height=Math.ceil(h*dpr)
  }
  c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h)
  const unit=Math.min(7,Math.max(4,Math.min(w,h)/87))
  for(const p of pieces){
   const t=age-p.delay
   if(t<0)continue
   const travel=1-Math.exp(-1.65*t)
   const x=w*(.5+p.side*(.517-p.speed*travel))+Math.sin(t*6+p.phase)*unit*t*2
   const y=h*(.83-p.lift*travel/1.65+.79*(t-travel/1.65))
   if(x<-20||x>w+20||y<-20||y>h+20)continue
   const size=unit*p.scale,angle=p.phase+t*p.spin
   c.save();c.translate(x,y);c.rotate(angle)
   c.globalAlpha=Math.min(1,(3.4-age)*2)
   c.fillStyle=p.color
   if(p.kind===0){
    c.scale(size*1.65,size*1.65);c.fillStyle='#ffcb28';c.fill(star)
    c.strokeStyle='#ad5b0b';c.lineWidth=.1;c.stroke(star)
   }else if(p.kind===1){
    c.beginPath();c.arc(0,0,size*.75,0,Math.PI*2);c.fill()
   }else{
    const flip=Math.cos(t*10+p.phase)
    c.scale(size*(.13+.87*Math.abs(flip)),size)
    c.fillRect(-.64,-1.2,1.28,2.4)
    if(flip<0){c.fillStyle='#ffffff58';c.fillRect(-.64,-1.2,1.28,2.4)}
   }
   c.restore()
  }
  celebrationFrame=requestAnimationFrame(draw)
 }
 celebrationFrame=requestAnimationFrame(draw)
}

function tap(b){
 if(state!=='recall'||b.disabled)return
 let correct=b.value===answers[step]
 reveal(b,correct?'good':'bad')
 if(correct){step++;if(step<answers.length){play([[392,440,494,523,587,659,784,880][(step-1)%8]]);ask();return}}
 state='result';$('#pause').hidden=true;$('#actions').hidden=false;bar(step/answers.length)
 if(correct){
 $('#prompt').textContent='Perfect recall!';$('#note').textContent=step+' of '+step+' tiles in order';play([523,659,784,1047,1319],.65)
 $('#game').classList.add('won');celebrate()
 }else{
 play([330,247],.4);$('#prompt').textContent=step+' of '+answers.length+' found'
 $('#note').innerHTML='You tapped <strong style="color:#b22e29">'+b.value+'</strong>. Look for <strong style="color:#875600">'+answers[step]+'</strong> in gold.'
 for(let t of board.children)if(!t.disabled)reveal(t,t.value===answers[step]?'target':'dim')
 }
}
function pause(){
 if(!['look','recall'].includes(state))return
 prior=state;remaining=Math.max(0,end-performance.now());state='paused';cancelAnimationFrame(frame);board.style.visibility='hidden';rest.showModal()
}
function resume(){rest.close();board.style.visibility='visible';state=prior;if(state==='look'){end=performance.now()+remaining;tick()}}
$('#start').onclick=$('#restart').onclick=$('#next').onclick=start
$('#pause').onclick=pause;$('#resume').onclick=resume;$('#menu').onclick=$('#quit').onclick=home
rest.oncancel=e=>{e.preventDefault();resume()}
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('dialog[open]')){e.preventDefault();pause()}})
