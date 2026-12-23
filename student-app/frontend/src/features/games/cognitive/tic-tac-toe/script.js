
const $=s=>document.querySelector(s),board=$('#board'),dlg=$('dialog'),players=document.querySelectorAll('.player')
$('#intro .title').innerHTML=$('h1').innerHTML
for(let i=0;i<30;i++)$('.stars').insertAdjacentHTML('beforeend','<i style="left:'+Math.random()*98+'%;top:'+Math.random()*80+'%;animation-delay:-'+Math.random()*3+'s;font-size:'+(6+Math.random()*10)+'px">✦</i>')
function cosmos(){
 const c=document.querySelector('canvas'),w=innerWidth,h=innerHeight,p=Math.min(2,devicePixelRatio),g=c.getContext('2d')
 c.width=w*p;c.height=h*p;g.scale(p,p)
 let seed=52,r=()=> (seed=seed*16807%2147483647)/2147483647
 function grad(...colors){let a=g.createLinearGradient(0,0,0,h);colors.forEach((v,i)=>a.addColorStop(i/(colors.length-1),v));return a}
 g.fillStyle=grad('#0d1031','#221959','#57359a','#fd839f');g.fillRect(0,0,w,h)
 for(let i=0;i<w*h/2200;i++){
 let x=w*r(),y=h*r()*.86,s=r()*1.45;g.fillStyle=i%5?'#eae8ff':'#ffbf95';g.globalAlpha=.2+r()*.7
 g.beginPath();g.arc(x,y,s,0,7);g.fill()
 if(i%14===0){g.fillRect(x-.55,y-4,1.1,8);g.fillRect(x-4,y-.55,8,1.1)}
 }
 g.globalAlpha=1
 function planet(x,y,R,ring){
 g.save();g.translate(x,y);g.rotate(ring?-.36:.45);g.scale(R,R)
 function belt(a,b){g.strokeStyle='#aca0ff';g.lineWidth=.105;g.beginPath();g.ellipse(0,0,1.66,.31,0,a,b);g.stroke()}
 if(ring)belt(Math.PI,2*Math.PI)
 g.save();g.beginPath();g.arc(0,0,1,0,7);g.clip()
 let f=g.createLinearGradient(0,-1,0,1)
 ;(ring?['#ffe1ff','#b782fc','#6640c6','#342787']:['#fff2ac','#ffa372','#fb526c','#ad387a']).forEach((v,i)=>f.addColorStop(i/3,v))
 g.fillStyle=f;g.fillRect(-1,-1,2,2)
 for(let i of [-.71,-.55,-.24,.28,.49]){g.lineWidth=r()*.14+.02;g.strokeStyle='#ffffff22';g.beginPath();g.moveTo(-1,i);g.quadraticCurveTo(0,i+.24,1,i);g.stroke()}
 g.restore();if(ring)belt(0,Math.PI);g.restore()
 }
 planet(w*.13,h*.27,Math.min(w*.069,h*.105),true);planet(w*.857,h*.49,Math.min(w*.038,h*.065),false)
 for(let k=0;k<4;k++){
 g.fillStyle=['#74419f','#4b3187','#291f62','#121236'][k];g.beginPath();g.moveTo(0,h)
 for(let j=0;j<=60;j++){let t=j/60;g.lineTo(t*w,h*(.64+k*.086+.17*Math.sin(t*Math.PI)+.045*Math.sin(17*t+3*k)+r()*.045))}
 g.lineTo(w,h);g.fill()
 }
}
cosmos();addEventListener('resize',cosmos)
const icon=d=>'<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+d+'"/></svg>'
for(let [id,d] of Object.entries({again:'M3 4v6h6M3 10a9 9 0 1 1 2 8',help:'M12 2a10 10 0 1 1-.01 0M9 9a3 3 0 1 1 4 3q-1 .5-1 2m0 3v.1',settings:'M3 7h4m5 0h9M3 17h9m5 0h4M7 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M12 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',mode:'M5 20v-5m7 5V9m7 11V4'}))$('#'+id).insertAdjacentHTML('afterbegin',icon(d))
function mark(m){return '<svg class="mark '+m+'" viewBox="0 0 100 100" fill="none" stroke="currentColor" stroke-width="15" stroke-linecap="round" aria-hidden="true">'+(m==='X'?'<path pathLength="1" d="M19 19L81 81"/><path pathLength="1" d="M81 19L19 81"/>':'<circle pathLength="1" cx="50" cy="50" r="34"/>')+'</svg>'}
players[0].insertAdjacentHTML('afterbegin',mark('X'));players[2].insertAdjacentHTML('beforeend',mark('O'))
let cfg={mode:'Medium',me:'X',first:'X',sound:true,calm:matchMedia('(prefers-reduced-motion:reduce)').matches,scores:{}},ctx
try{Object.assign(cfg,JSON.parse(localStorage.dinsiiTTT3))}catch{}
function save(){document.body.classList.toggle('calm',cfg.calm);try{localStorage.dinsiiTTT3=JSON.stringify(cfg)}catch{}}
save()
function play(notes,d=.33){
 if(!cfg.sound)return
 try{ctx??=new (window.AudioContext||window.webkitAudioContext)();ctx.resume()
 notes.forEach((n,i)=>{for(let k of [1,2.01]){
 let o=ctx.createOscillator(),v=ctx.createGain(),t=ctx.currentTime+i*.093
 o.frequency.setValueAtTime(n*k*1.07,t);o.frequency.exponentialRampToValueAtTime(n*k,t+.032)
 v.gain.setValueAtTime(.0001,t);v.gain.exponentialRampToValueAtTime(k===1?.105:.017,t+.009);v.gain.exponentialRampToValueAtTime(.0001,t+d/k)
 o.connect(v).connect(ctx.destination);o.start(t);o.stop(t+d)
 }})}catch{}
}
const lines=[[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]]
let a,turn,end,timer,ready=false
const cells=Array.from({length:9},(_,i)=>{let b=document.createElement('button');b.onclick=()=>place(i);board.append(b);return b})
const bot=()=>cfg.me==='X'?'O':'X',duo=()=>cfg.mode==='2 players',score=()=>cfg.scores[cfg.mode]??=[0,0,0],free=()=>a.flatMap((m,i)=>m?[]:[i]),won=()=>lines.find(([i,j,k])=>a[i]&&a[i]===a[j]&&a[j]===a[k])
function search(cpu,depth){
 if(won())return cpu?depth-10:10-depth
 let options=free();if(!options.length)return 0
 let best=cpu?-99:99
 for(let i of options){a[i]=cpu?bot():cfg.me;let s=search(!cpu,depth+1);a[i]='';best=cpu?Math.max(s,best):Math.min(s,best)}
 return best
}
function botMove(){
 let choices=free(),pick=()=>choices[Math.floor(Math.random()*choices.length)]
 if(cfg.mode==='Easy'&&Math.random()<.8)return pick()
 if(cfg.mode==='Hard'){
 if(choices.length===9)return 4
 let values=choices.map(i=>{a[i]=bot();let v=search(false,1);a[i]='';return v})
 choices=choices.filter((_,i)=>values[i]===Math.max(...values));return pick()
 }
 for(let m of [bot(),cfg.me])for(let i of choices){a[i]=m;let w=won();a[i]='';if(w)return i}
 return !a[4]&&Math.random()<.72?4:pick()
}
function render(){
 players.forEach((e,i)=>{e.querySelector('strong').textContent=score()[i];e.classList.toggle('active',!end&&i===(turn===cfg.me?0:2))})
 $('#xname').textContent=duo()?'Player 1':'You';$('#oname').textContent=duo()?'Player 2':'Bot'
 $('#mode svg').style.display='none';$('#mode').lastChild.textContent=cfg.mode+' · Setup'
 $('#turn').innerHTML=end?end:mark(turn)+(duo()?(turn===cfg.me?'Player 1':'Player 2')+"'s turn":turn===cfg.me?'Your turn':'Bot is thinking…')
 cells.forEach((b,i)=>{b.disabled=!!(end||a[i]||(!duo()&&turn===bot()));b.setAttribute('aria-label','Row '+(1+Math.floor(i/3))+', column '+(1+i%3)+', '+(a[i]||'empty'))})
}
function schedule(){clearTimeout(timer);if(!ready||dlg.open||end||duo()||turn===cfg.me)return;timer=setTimeout(()=>place(botMove()),580)}
function reset(){
 players[0].querySelector('svg').outerHTML=mark(cfg.me)
 players[2].querySelector('svg').outerHTML=mark(bot())
 due=false;clearTimeout(timer);a=Array(9).fill('');turn=cfg.first;end='';$('#strike')?.remove()
 cells.forEach(b=>{b.innerHTML='';b.className=''});render();schedule()
}
function place(i){
 if(!ready||end||a[i]||dlg.open)return
 a[i]=turn;cells[i].innerHTML=mark(turn);play(turn==='X'?[587]:[392])
 let line=won()
 if(!line&&free().length){turn=turn==='X'?'O':'X';render();schedule();return}
 end=line?(duo()?(turn===cfg.me?'Player 1':'Player 2')+' wins!':turn===cfg.me?'You win!':'Bot wins'):"It's a draw!"
 score()[line?turn===cfg.me?0:2:1]++;save();render()
 if(line){
 line.forEach(j=>cells[j].className='win')
 let point=j=>[18.1+j%3*31.9,17.9+Math.floor(j/3)*31.4], [x,y]=point(line[0]),[u,v]=point(line[2])
 board.insertAdjacentHTML('beforeend','<svg viewBox="0 0 100 100" id=strike><line pathLength="1" x1="'+x+'" y1="'+y+'" x2="'+u+'" y2="'+v+'" stroke="white" stroke-width="1.8" stroke-linecap="round"/></svg>')
 }
 due=true;timer=setTimeout(result,850)
}
function box(title,body){
 clearTimeout(timer);dlg.innerHTML='<button class=close aria-label="Close" onclick="dlg.close()">×</button><h2 id=heading>'+title+'</h2>'+body
 if(!dlg.open)dlg.showModal()
}
let due=false // the round has ended and its result has not been shown yet
dlg.onclose=()=>{if(due&&ready){clearTimeout(timer);timer=setTimeout(result,850)}else schedule()}
function result(){
 due=false
 let win=won(),yay=win&&(duo()||turn===cfg.me)
 play(yay?[523,659,784,1047,988,1047,1319,1568]:win?[440,370,294]:[392,493,392],.55)
 box(end,(yay?'<span class=trophy aria-label="Trophy">🏆</span>':win?mark(turn):'')+'<p>'+(yay?'Three in a row! Brilliant move.':win?'Try blocking two matching marks before the bot gets a third.':'Every square is full. Try starting in a corner next time.')+'</p><button class=primary onclick="dlg.close();reset()">Play again</button><button onclick="dlg.close()">View board</button>')
 if(yay&&!cfg.calm)for(let i=0;i<95;i++){let b=document.createElement('i');b.className='conf';b.style.cssText='left:'+Math.random()*100+'%;background:'+['#50ffff','#ffe179','#ff80ae','#ad91ff'][i%4];dlg.append(b);b.animate([{transform:'translateY(-20px)'},{transform:'translate('+ (Math.random()*140-70)+'px,420px) rotate(650deg)'}],{duration:1100+Math.random()*950,delay:Math.random()*850,fill:'both'})}
}
$('#again').onclick=()=>{play([392,523]);if(end||free().length===9)return reset();box('New round?','<p>This clears the board and keeps your scores.</p><button class=primary onclick="dlg.close();reset()">Start new round</button><button onclick="dlg.close()">Keep playing</button>')}
function helpPage(){
 play([523])
 box('How to play','<p>Take turns placing a mark in an empty square. Line up three across, down or diagonally to win. A full board without a winner is a draw.</p><button class=primary id=beginTour>Start guided tour</button><p>Practice moves and explore settings without changing your scores.</p><p>Use keys 1 to 9 from top left to bottom right, or Tab and Enter.</p><button onclick="dlg.close()">Got it</button>')
 $('#beginTour').onclick=()=>{lessonMark='X';lessonLevel='Easy';tour(0)}
}
$('#help').onclick=helpPage
let lessonMark='X',lessonLevel='Easy'
function tour(step){
 const titles=['Choose a challenge','Pick your symbol','Take turns','Block a line','Find the win','Rounds and scores','Game settings']
 const other=lessonMark==='X'?'O':'X'
 const sample=step>=2&&step<=4
 const choice=(id,list)=>'<div class="choices" id="'+id+'">'+list.map(v=>'<button aria-label="'+v+'">'+(v.length===1?mark(v):v)+'</button>').join('')+'</div>'
 let body=''
 if(step===0)body='<p>Choose <strong>Vs bot</strong> to play the computer. Tap a level to see how it plays.</p>'+choice('demoLevels',['Easy','Medium','Hard'])+'<p id=tip role=status></p><p>Choose <strong>2 players</strong> to share one device with a friend. Difficulty only applies to the bot.</p>'
 if(step===1)body='<p>Pick a symbol for the practice board.</p>'+choice('demoMarks',['X','O'])+'<p id=tip role=status></p><p>On the setup screen, <strong>First move</strong> chooses which symbol starts. Press <strong>Start Game</strong> when ready. In practice, you go first.</p>'
 if(sample)body='<p>You are <strong>'+lessonMark+'</strong>. '+['Tap the centre square.','Your opponent has two marks across the top. Stop the third.','Complete a diagonal through the centre.'][step-2]+'</p><div class=practice role=group aria-label="Practice board"></div><p id=tip role=status></p>'
 if(step===5)body='<article><p><strong>Scoreboard</strong> shows wins and draws. The glowing panel shows whose turn it is.</p><p><strong>New round</strong> clears the board and keeps your scores.</p><p><strong>Setup</strong> lets you switch players, symbols or difficulty. Changing setup ends the current round.</p></article>'
 if(step===6)body='<p>Use the sliders icon beside How to play to open <strong>Settings</strong>.</p><article><p><strong>Sound effects</strong> turns move and victory sounds on or off.</p><p><strong>Reduce motion</strong> switches off animations and confetti.</p><p><strong>Save settings</strong> remembers your choices. <strong>Reset scores</strong> clears only the current mode after confirmation.</p></article><button class=exit id=visit>Open settings</button>'
 box(titles[step],'<div class=lesson><small>Tour · '+(step+1)+' of 7<span> · '+titles[step]+'</span></small>'+body+'<footer><button id=prevStep>Back</button><button class=primary id=nextStep '+(sample?'disabled':'')+'>'+(step===6?'Finish':'Next')+'</button></footer><button class=exit id=quitTour>Exit tour</button></div>')
 dlg.scrollTop=0
 const next=$('#nextStep'),tip=$('#tip')
 $('#prevStep').onclick=()=>step?tour(step-1):helpPage()
 $('#quitTour').onclick=()=>dlg.close()
 next.onclick=()=>{play([523]);if(step===6)dlg.close();else tour(step+1)}
 if(step===6)$('#visit').onclick=settings
 if(step<2){
 const group=buttons(step?'#demoMarks':'#demoLevels')
 function show(){
 const selected=step?lessonMark:lessonLevel
 group.forEach(b=>b.setAttribute('aria-pressed',b.getAttribute('aria-label')===selected))
 tip.textContent=step?'You play '+selected+'. Your opponent plays '+(selected==='X'?'O':'X')+'.':{Easy:'The bot often plays at random. Try out new moves.',Medium:'The bot looks for wins and blocks your lines.',Hard:'The bot plans ahead. Can you force a draw?'}[selected]
 }
 group.forEach(b=>b.onclick=()=>{if(step)lessonMark=b.getAttribute('aria-label');else lessonLevel=b.textContent;play([659]);show()})
 show()
 }
 if(sample){
 const grid=$('.practice'),tiles=[],target=[4,2,6][step-2]
 let phase=step===2?0:step===3?2:3
 function put(i,m){
 let b=tiles[i];b.innerHTML=mark(m);b.disabled=true;b.className='';b.setAttribute('aria-label','Square '+(i+1)+', '+m)
 }
 function hint(){tiles[target].className='guide';tiles[target].setAttribute('aria-label','Square '+(target+1)+', try here')}
 function attempt(i){
 const expected=phase===1?7:target
 if(i!==expected){tip.textContent=['Try the middle square.','Try the bottom middle square.','Block the top right square.','Look from top right to bottom left.'][phase];tiles[expected].className='guide';return}
 put(i,lessonMark);play([587])
 if(phase===0){put(0,other);phase=1;tiles[7].className='guide';tiles[7].setAttribute('aria-label','Square 8, try here');tip.textContent='Your opponent took a corner. Now tap the bottom middle square.';return}
 if(phase===1){put(1,other);tip.textContent='Good! Your opponent has two marks on the top row. Tap Next to block.'}
 if(phase===2){put(3,other);tip.textContent='Blocked! Your opponent played on the left. Now you can win.'}
 if(phase===3){[2,4,6].forEach(j=>tiles[j].className='solved');tip.textContent='You won the practice round! Three in a diagonal.';play([523,659,784,1047])}
 tiles.forEach(b=>b.disabled=true);next.disabled=false;next.focus()
 }
 for(let i=0;i<9;i++){let b=document.createElement('button');tiles.push(b);b.setAttribute('aria-label','Square '+(i+1)+', empty');b.onclick=()=>attempt(i);grid.append(b)}
 if(step>2){[4,7].forEach(j=>put(j,lessonMark));[0,1].forEach(j=>put(j,other))}
 if(step===4){put(2,lessonMark);put(3,other)}
 if(step===2)hint()
 tip.textContent=step===2?'The glowing square is your first move.':'Tap an empty square. You can try again.'
 }
}
function settings(){
 play([493]);box('Settings','<label>Sound effects<input id=sound type=checkbox '+(cfg.sound?'checked':'')+'></label><label>Reduce motion<input id=calm type=checkbox '+(cfg.calm?'checked':'')+'></label><p>Scores are saved separately for each difficulty and two-player mode.</p><button class=primary id=apply>Save settings</button><button id=clear>Reset scores</button>')
 $('#apply').onclick=()=>{
 Object.assign(cfg,{sound:$('#sound').checked,calm:$('#calm').checked});save();play([523,659]);dlg.close()
 }
 $('#clear').onclick=()=>box('Reset scores?','<p>Clear wins and draws for '+cfg.mode+' mode?</p><button class=primary onclick="delete cfg.scores[cfg.mode];save();if(ready)render();dlg.close()">Reset scores</button><button onclick="dlg.close()">Cancel</button>')
}
onkeydown=e=>{if(ready&&!dlg.open&&!e.repeat&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&/^[1-9]$/.test(e.key))cells[+e.key-1].click()}
let level=duo()?'Medium':cfg.mode,two=duo(),symbol=cfg.me
const buttons=id=>Array.from($(id).children)
buttons('#symbols').forEach((b,i)=>b.innerHTML=mark(i?'O':'X'))
function choose(){
 for(let [id,index] of [['#opponent',+two],['#levels',['Easy','Medium','Hard'].indexOf(level)],['#symbols',+(symbol==='O')]]){
 buttons(id).forEach((b,i)=>{b.setAttribute('aria-pressed',i===index);b.onclick=()=>{
 if(id==='#opponent')two=!!i
 else if(id==='#levels')level=b.textContent
 else symbol=i?'O':'X'
 play([i?659:523]);choose()
 }})
 }
 $('#difficulty').hidden=two
 $('#pick').textContent=two?'Player 1’s symbol':'Choose your symbol'
}
function lobby(){
 clearTimeout(timer);ready=false;$('main').hidden=true;$('#lobby').hidden=false
 $('#starter').value=cfg.first;choose()
}
$('#startGame').onclick=()=>{
 Object.assign(cfg,{mode:two?'2 players':level,me:symbol,first:$('#starter').value})
 save();play([392,523,659,784]);$('#lobby').hidden=true;$('main').hidden=false;ready=true;reset()
}
$('#mode').onclick=()=>{
 if(end||!a.some(Boolean))return lobby()
 box('Change setup?','<p>This ends the current round. Your scores will stay saved.</p><button class=primary onclick="dlg.close();lobby()">Change setup</button><button onclick="dlg.close()">Keep playing</button>')
}
$('#settings').onclick=settings
lobby()
setTimeout(()=>{$('#intro').remove();$('header').inert=$('#lobby').inert=false},2000)
