
const $=id=>document.getElementById(id), reduced=matchMedia('(prefers-reduced-motion:reduce)'), box=$('box')
document.querySelector('header').inert=$('home').inert=true
setTimeout(()=>{$('splash').remove();document.querySelector('header').inert=$('home').inert=false},2000)
function landscape(){
let c=$('sky'),g=c.getContext('2d'),w=innerWidth,h=innerHeight,d=Math.min(2,devicePixelRatio),seed=227,r=()=> (seed=seed*16807%2147483647)/2147483647
c.width=w*d;c.height=h*d;g.scale(d,d)
for(let i=0;i<w*h/3200;i++){
let x=r()*w,y=r()*h*.92,a=r()*1.4
g.fillStyle='rgba(214,229,255,'+(.2+r()*.7)+')';g.beginPath();g.arc(x,y,a,0,7);g.fill()
if(i%16==0){g.beginPath();for(let j=0;j<8;j++){let t=j*Math.PI/4,l=j%2?1:5;g.lineTo(x+l*Math.cos(t),y+l*Math.sin(t))}g.fill()}}
for(let [x,y] of [[.14,.19],[.79,.15],[.92,.56]]){
let grad=g.createLinearGradient(x*w,y*h,x*w+90,y*h-37);grad.addColorStop(0,'#ccdfffaa');grad.addColorStop(1,'#9899ff00');g.strokeStyle=grad;g.beginPath();g.moveTo(x*w,y*h);g.lineTo(x*w+90,y*h-37);g.stroke()}
for(let k=0;k<4;k++){
g.fillStyle=['#434380','#292f61','#151e46','#090f2c'][k];g.beginPath();g.moveTo(0,h)
let pts=[],step=w/18
for(let i=0;i<=18;i++)pts.push(h*(.79+.052*k+.1*Math.sin(i*Math.PI/18)-.095*r()))
for(let x=0;x<=w;x+=2){let i=Math.min(17,Math.floor(x/step)),y=pts[i]+(pts[i+1]-pts[i])*(x/step-i)+r()*3;g.lineTo(x,y)
if(k>1&&r()<.55){let a=(.01+r()**3*.095)*h*(.23+Math.abs(x/w-.5)*1.7);for(let j=0;j<3;j++){let b=a*(.17-j*.03);g.lineTo(x-b,y-j*a*.23);g.lineTo(x,y-(.54+j*.23)*a);g.lineTo(x+b,y-j*a*.23)}g.lineTo(x,y)}}
g.lineTo(w,h);g.fill()}}
landscape();addEventListener('resize',landscape)
let opt={size:5,mode:'numbers',style:'classic',shuffleOnClick:false,sound:true},records={},seq,index,errors,elapsed,stamp,interval,state='home',audio
try{Object.assign(opt,JSON.parse(localStorage.schulteGameSettings||'{}'));records=JSON.parse(localStorage.schulteBest||'{}')}catch{}
function save(){try{localStorage.schulteGameSettings=JSON.stringify(opt);localStorage.schulteBest=JSON.stringify(records)}catch{}}
const key=()=>[opt.size,opt.mode,opt.shuffleOnClick].join('-'),format=ms=>(ms/1000).toFixed(2)+' s'
function sound(...notes){
if(!opt.sound)return
try{audio??=new AudioContext();audio.resume();notes.forEach((hz,i)=>{
let o=audio.createOscillator(),v=audio.createGain(),t=audio.currentTime+i*.096
o.frequency.value=hz;o.type=hz<220?'triangle':'sine';v.gain.setValueAtTime(0,t);v.gain.linearRampToValueAtTime(.11,t+.009);v.gain.exponentialRampToValueAtTime(.0001,t+.38);o.connect(v).connect(audio.destination);o.start(t);o.stop(t+.4)})}catch{}}
function mix(a){for(let i=a.length-1;i;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function board(el,list,action,style='classic'){
el.className='board '+style;el.style.setProperty('--n',Math.sqrt(list.length));el.replaceChildren()
return list.map(v=>{let b=document.createElement(action?'button':'div');b.className='tile';b.textContent=v;if(action)b.onclick=()=>action(b,v);el.append(b);return b})}
$('mode').value=opt.mode
function change(delta){
let n=opt.size=Number(opt.size)+delta;opt.mode=$('mode').value;save()
$('size').textContent=n+' × '+n;$('minus').disabled=n===3;$('plus').disabled=n===10
let letter=opt.mode.includes('letters')
seq=Array.from({length:n*n},(_,i)=>letter?(i>=26?String.fromCharCode(64+Math.floor(i/26)):'')+String.fromCharCode(65+i%26):i+1)
if(opt.mode.startsWith('rev'))seq.reverse()
$('intro').textContent='Tap the '+(letter?'letters':'numbers')+' in order from '+seq[0]+' to '+seq.at(-1)+'.'
$('best').lastChild.textContent='Personal best  ·  '+(records[key()]?format(records[key()]):'—')
let a=mix(seq.slice(3)),pos=[n+1,Math.floor(n/2)*n+n-2,(n-1)*n+1];if(n===3)pos=[0,5,7]
pos.forEach((p,i)=>a.splice(p,0,seq[i]))
let tiles=board($('sample'),a,null,opt.style);pos.forEach(i=>tiles[i].classList.add('lit'))
$('sample').insertAdjacentHTML('beforeend','<svg style="left:'+(5+142/n)+'%;top:'+(5+(n-.5)*94/n)+'%" viewBox="0 0 32 34"><path d="M3 2L29 17L18 19L13 30Z"/></svg>')
}
change(0)
function modal(title,body){box.innerHTML='<h2 id=title>'+title+'</h2>'+body;if(!box.open)box.showModal();box.scrollTop=0}
function btn(label,fn,primary=false){return '<button class="'+(primary?'primary':'')+'" onclick="'+fn+'">'+label+'</button>'}
function settings(){
modal('Settings','<label class=row>Board style<select id=theme><option value=classic>Classic</option><option value=neon-glow>Neon glow</option><option value=candy-pop>Candy pop</option><option value=space-theme>Space</option><option value=rounded-dynamic>Round</option><option value=scaling-cells>Zoom</option></select></label><label class=row><span>Shuffle after each hit<small>Tiles move after every correct tap.</small></span><input type=checkbox id=shuffle></label><label class=row>Sound effects<input type=checkbox id=sound></label>'+btn('Save settings','apply()',true)+btn('Cancel','box.close()'))
$('theme').value=opt.style;$('shuffle').checked=opt.shuffleOnClick;$('sound').checked=opt.sound}
function apply(){opt.style=$('theme').value;opt.shuffleOnClick=$('shuffle').checked;opt.sound=$('sound').checked;change(0);box.close();sound(523,784)}
function help(){modal('How to play','<p>Look near the centre of the grid. Scan for the item shown under <b>Find next</b> and tap it. Keep going until every tile is cleared.</p><p>A wrong tap flashes red. Try again with the same target. Finish quickly and accurately to beat your best time.</p>'+btn('Take a tour','tour(0)',true)+btn('Close','box.close()'))}
function tour(i){
const steps=[['Choose your grid','Use − and + on the home screen to choose 3 × 3 through 10 × 10. Start with 3 × 3 for nine tiles.'],['Pick a sequence','Choose numbers or letters. ↑ starts at 1 or A. ↓ starts at the last item and goes backwards. Larger grids continue after Z with AA, AB and so on.'],['Try three taps',''],['Race the clock','Start game begins the timer. Found shows your progress. Pause hides the board and stops the clock until you resume.'],['Make it yours','Open the sliders in the top right to change the board style, mute sounds or turn on shuffle. Shuffle moves the tiles after each correct tap.']]
modal(steps[i][0],'<small>STEP '+(i+1)+' OF 5</small><p id=tip>'+steps[i][1]+'</p>'+(i===2?'<div id=demo></div>':'')+btn(i===4?'Finish tour':'Next',i===4?'box.close()':'tour('+(i+1)+')',true)+(i?btn('Back','tour('+(i-1)+')'):'')+btn('Exit tour','box.close()'))
if(i===2){let t=1,b=box.querySelector('.primary');b.hidden=true
let tiles=board($('demo'),[6,3,5,1,8,9,4,7,2],(node,v)=>{
if(v!==t){miss(node);return}
hit(node,t++);guide()
})
function guide(){tiles.forEach(el=>el.classList.toggle('hint',+el.textContent===t&&t<4));$('tip').textContent=t===4?'Great! In a real round, find each tile without the glow.':'Tap '+t+' on the practice grid. The clock is off.';b.hidden=t<4}guide()}}
function animate(el,frames,ms){if(!reduced.matches)el.animate(frames,{duration:ms,easing:'ease-out'})}
function hit(b,i){b.classList.add('done');b.disabled=true;sound([523,587,659,784,880,1047][i%6]);animate(b,[{background:'#68ffd2',color:'#16314c',transform:'scale(1.09)'},{transform:'scale(.92)'},{transform:'scale(1)'}],330)}
function miss(b){sound(170,125);b.animate([{background:'#d23a60',transform:reduced.matches?'none':'translateX(-3px)'},{background:'#d23a60',transform:reduced.matches?'none':'translateX(3px)'},{}],320)}
function update(){$('next').textContent=seq[index]??'✓';$('count').textContent=index+' / '+seq.length;$('bar').max=seq.length;$('bar').value=index}
function toggle(active){$('home').hidden=$('menu').hidden=active;$('play').hidden=$('pause').hidden=!active;document.body.classList.toggle('active',active)}
function start(){
box.close();toggle(true);index=errors=elapsed=0;update()
board($('grid'),mix(seq.slice()),choose,opt.style);sound(392,523);resume()
}
function resume(){box.close();state='playing';stamp=performance.now();clearInterval(interval);tick();interval=setInterval(tick,32)}
function tick(){$('time').textContent=format(elapsed+performance.now()-stamp)}
function stop(){elapsed+=performance.now()-stamp;clearInterval(interval);$('time').textContent=format(elapsed)}
function homeScreen(){state='home';box.close();toggle(false);change(0)}
function pauseGame(){if(state!=='playing')return;stop();state='paused';modal('Game paused','<p>'+index+' of '+seq.length+' found · '+format(elapsed)+'</p>'+btn('Resume','resume()',true)+btn('Restart','start()')+btn('Main menu','homeScreen()'))}
box.oncancel=e=>{if(state==='paused'||state==='finished'){e.preventDefault();state==='paused'?resume():homeScreen()}}
document.addEventListener('visibilitychange',()=>{if(document.hidden)pauseGame()})
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&state==='playing'){e.preventDefault();pauseGame()}})
function choose(b,v){
if(state!=='playing'||b.disabled)return
if(v!==seq[index]){errors++;miss(b);return}
hit(b,index++);update()
if(index===seq.length){stop();finish();return}
if(opt.shuffleOnClick){
let cells=[...$('grid').children],before=cells.map(c=>c.getBoundingClientRect())
mix(cells.slice()).forEach(c=>$('grid').append(c))
let after=cells.map(c=>c.getBoundingClientRect())
cells.forEach((c,i)=>animate(c,[{transform:'translate('+(before[i].x-after[i].x)+'px,'+(before[i].y-after[i].y)+'px)'},{transform:'none'}],175))}
}
function finish(){
state='finished';let best=records[key()],won=!best||elapsed<best
if(won){records[key()]=elapsed;save()}
sound(392,523,659,784,659,784,1047,1319,1568)
modal(won?'New personal best!':'You did it!','<h1 style="color:var(--mint)">'+format(elapsed)+'</h1><p>'+Math.round(index/(index+errors)*100)+'% accuracy · '+errors+' wrong tap'+(errors===1?'':'s')+'</p><small>'+(best?'Previous best · '+format(best):'First finish for this challenge')+'</small>'+btn('Play again','start()',true)+btn('Main menu','homeScreen()'))

box.insertAdjacentHTML('afterbegin',`<svg class="cup" viewBox="0 0 120 106" aria-hidden="true">
<defs><linearGradient id="gold"><stop stop-color="#f39411"/><stop offset=".36" stop-color="#fff39a"/><stop offset=".68" stop-color="#ffcb30"/><stop offset="1" stop-color="#e68704"/></linearGradient></defs>
<path d="M33 20H11Q12 53 44 54M87 20H109Q108 53 76 54" stroke="#ffca44" stroke-width="7"/>
<path fill="url(#gold)" d="M27 10H93Q92 60 66 66V75Q67 82 80 84V90H40V84Q53 82 54 75V66Q28 60 27 10"/>
<rect x="24" y="7" width="72" height="7" rx="3" fill="#ffec89"/><rect x="33" y="89" width="54" height="11" rx="4" fill="#ae6315"/><rect x="37" y="88" width="46" height="7" rx="3" fill="#ffda58"/>
<path fill="#cb7006" d="M60 21L65 31L77 33L68 41L70 53L60 47L50 53L52 41L43 33L55 31Z"/>
<path fill="#fff7ae" d="M12 49L15 58L24 61L15 64L12 73L9 64L0 61L9 58ZM103 61L106 70L115 73L106 76L103 85L100 76L91 73L100 70Z"/></svg>`)
if(!reduced.matches)celebrate()
}
function celebrate(){
 const canvas=document.createElement('canvas')
 canvas.id='burst';canvas.setAttribute('aria-hidden','true');box.append(canvas)
 const ctx=canvas.getContext('2d'),colors=['#ffce32','#ff658b','#55ffd1','#60ccff','#d9a0ff','#fff6be','#ff9549']
 if(!ctx){canvas.remove();return}
 const pieces=[],amount=innerWidth<600?55:95
 for(let wave=0;wave<3;wave++)for(let side of [-1,1])for(let i=0;i<amount;i++){
  const rain=wave===2
  pieces.push({delay:wave*.57+Math.random()*.24,x:rain?Math.random():side<0?1.02:-.02,y:rain?-.06:.84,
   vx:rain?(Math.random()-.5)*.15:side*(.12+Math.random()*.54),vy:rain?.08:-.86-Math.random()*.8,
   gravity:rain?.34:1.24,spin:Math.random()*10+3,angle:Math.random()*6,size:5+Math.random()*7,color:colors[i%colors.length],star:i%9===0})
 }
 const begin=performance.now()
 function frame(now){
  const time=(now-begin)/1000
  if(time>4.1||!box.open||!canvas.isConnected||reduced.matches){canvas.remove();return}
  const w=innerWidth,h=innerHeight,d=Math.min(devicePixelRatio,2)
  if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){canvas.width=Math.round(w*d);canvas.height=Math.round(h*d)}
  ctx.setTransform(d,0,0,d,0,0);ctx.clearRect(0,0,w,h)
  const rect=box.getBoundingClientRect()
  for(const p of pieces){
   const t=time-p.delay;if(t<0)continue
   const x=w*(p.x+p.vx*t)+Math.sin(p.angle+t*6)*15,y=h*(p.y+p.vy*t+p.gravity*t*t/2)
   if(y>h+20||y< -20||x< -20||x>w+20)continue
   ctx.save();ctx.translate(x,y);ctx.rotate(p.angle+p.spin*t*.55)
   ctx.globalAlpha=Math.min(1,(4.1-time)*2)*(x>rect.left+12&&x<rect.right-12&&y>rect.top+90&&y<rect.bottom?.18:1)
   ctx.fillStyle=p.color
   const a=p.size*(w<600?.8:1)
   if(p.star){ctx.beginPath();for(let j=0;j<10;j++){const r=j%2?a*.44:a;ctx.lineTo(Math.cos(j*.6283)*r,Math.sin(j*.6283)*r)}ctx.fill()}
   else{ctx.scale(Math.cos(p.spin*t+p.angle),1);ctx.fillRect(-a*.36,-a*.65,a*.72,a*1.3)}
   ctx.restore()
  }
  requestAnimationFrame(frame)
 }
 requestAnimationFrame(frame)
}
