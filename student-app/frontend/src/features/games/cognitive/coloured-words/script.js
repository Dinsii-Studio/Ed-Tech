
const $=s=>document.querySelector(s), dialog=$('dialog'), word=$('#word'), choices=$('#choices'), feedback=$('#feedback'), intro=$('#intro')
if(/(^|\.)dinsii\.(com|in)$/.test(location.hostname))$("#back").hidden=false;intro.prepend($('.brand').cloneNode(true))
$('.board').insertAdjacentHTML('beforeend',$('.rays').outerHTML.replace('rays','rays right'))
const colours=['Red','Blue','Green','Yellow','Purple','Orange'],inks=['#e92342','#2766ef','#00995b','#ffcf00','#9144ee','#ff7614']
let sound=true,limit=10,best=0,points=0,n=0,ink=-1,locked=true,ctx,timer,finished=false,historyList=[]
try{let data=JSON.parse(localStorage.colouredWords);sound=data.sound;limit=data.limit;best=data.best}catch{}
function save(){try{localStorage.colouredWords=JSON.stringify({sound,limit,best})}catch{}}
function play(...notes){
 if(!sound)return
 try{ctx??=new AudioContext();if(ctx.state==='suspended')ctx.resume()
 notes.forEach((f,i)=>{let t=ctx.currentTime+i*.085,o=ctx.createOscillator(),g=ctx.createGain()
 o.frequency.value=f;o.type=f<300?'triangle':'sine';g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(.115,t+.009);g.gain.exponentialRampToValueAtTime(.0001,t+.32);o.connect(g).connect(ctx.destination);o.start(t);o.stop(t+.34)})}catch{}
}
function animate(el,c='pop'){el.classList.remove(c);void el.offsetWidth;el.classList.add(c)}
function update(){
 $('#round').textContent=limit?'Word '+Math.min(n+(locked?0:1),limit)+' / '+limit:'Word '+(n+(locked?0:1))
 $('#score').textContent=points
 $('.track').innerHTML=Array.from({length:limit},(_,i)=>'<i class="'+(i<n?historyList[i]:i===n&&!locked?'now':'')+'"></i>').join('')
}
function next(){
 let prev=ink;do{ink=Math.floor(Math.random()*6)}while(ink===prev)
 let label=(ink+1+Math.floor(Math.random()*5))%6
 word.textContent=colours[label].toUpperCase();word.style.color=inks[ink];word.style.textShadow=ink===3?'0 3px #ba8100':'none';animate(word)
 feedback.textContent='';choices.replaceChildren()
 let order=[0,1,2,3,4,5]
 for(let i=5;i>0;i--){let j=Math.floor(Math.random()*(i+1));[order[i],order[j]]=[order[j],order[i]]}
 order.forEach((a,i)=>{
 let b=document.createElement('button');b.className='choice'
 b.textContent=colours[a];b.dataset.index=a;b.onclick=()=>answer(a,b);choices.append(b)
 })
 locked=false;update()
}
function answer(a,b){
 if(locked||dialog.open)return
 locked=true;n++;if(n===limit)$("header").inert=true
 let ok=a===ink;if(limit)historyList.push(ok?'done':'miss')
 for(let el of choices.children){el.disabled=true;if(+el.dataset.index===ink)el.classList.add('good')}
 if(ok){points++;animate($('.score'));play(659,988)}else{b.classList.add('bad');animate(b,'shake');play(247,185)}
 feedback.textContent=ok?'Correct! +1':'Ink colour: '+colours[ink];animate(feedback);update()
 timer=setTimeout(()=>{if(n===limit)end();else next()},ok?480:1050)
}
function reset(){clearTimeout(timer);dialog.close();finished=false;n=points=0;historyList=[];next();play(440,660)}
function show(title,html){dialog.innerHTML='<h2 id="title">'+title+'</h2>'+html;if(!dialog.open)dialog.showModal()}
function end(){
 $("header").inert=false;finished=true;best=Math.max(best,points);save()
 show(points===10?'Perfect round!':points>=7?'Great work!':'Round complete','<div class="result">'+points+' / 10</div><p>'+points*10+'% accuracy • Best '+best+'/10</p><button class="primary" onclick="reset()">Play again</button><button onclick="settings()">Settings</button>')
 if(points>=7){play(523,659,784,1047);if(!matchMedia('(prefers-reduced-motion: reduce)').matches)for(let i=0;i<65;i++){
 let s=document.createElement('i');s.style.cssText='position:fixed;pointer-events:none;top:-20px;left:'+Math.random()*100+'%;width:9px;height:15px;background:'+inks[i%6];dialog.append(s)
 s.animate([{transform:'translateY(0)'},{transform:'translateY(110vh) rotate(680deg)'}],{duration:1300+Math.random()*1300,delay:Math.random()*500,easing:'ease-in'}).onfinish=()=>s.remove()
 }}else play(392,523)
}
function settings(){
 show('Settings','<button id="sound">Sound effects '+(sound?'on':'off')+'</button><label class="row">Game mode<select><option value="10">10 words</option><option value="0">Endless</option></select></label><p id="note"></p><button class="primary" id="apply">Done</button><button onclick="reset()">Restart game</button>')
 let sel=$('select');sel.value=limit;sel.onchange=()=>{$('#apply').textContent=+sel.value===limit?'Done':'Start new game';$('#note').textContent=+sel.value===limit?'':'Changing mode resets this score.'}
 $('#sound').onclick=e=>{sound=!sound;e.target.textContent='Sound effects '+(sound?'on':'off');save();play(660,880)}
 $('#apply').onclick=()=>{if(limit!==+sel.value){limit=+sel.value;save();reset()}else if(finished)end();else dialog.close()}
}
$('#settings').onclick=settings
$('#help').onclick=()=>show('How to play','<div class="sample">RED</div><p>The word says Red, but the ink is blue. Choose <strong>Blue</strong> for one point.</p><p>Tap the colour name that matches the ink. Choices shuffle after each answer. Keys 1–6 follow the rows from left to right.</p><button class="primary" onclick="practice()">Try a practice word</button><button onclick="dialog.close()">Back to game</button>')
function practice(){show('Which ink colour?','<div class="sample" style="color:#00995b">BLUE</div><p role="status">Choose the ink colour.</p><button onclick="play(247,185);this.parentElement.querySelector(\'p\').textContent=\'Look at the ink. Try again!\'">Blue</button><button onclick="play(659,988);show(\'Correct!\',\'<p>The ink is green.</p><button class=primary onclick=dialog.close()>Back to game</button>\')">Green</button><button onclick="dialog.close()">Skip practice</button>')}
dialog.oncancel=e=>{if(finished){e.preventDefault();reset()}}
document.addEventListener('keydown',e=>{if(!dialog.open&&!locked&&!e.repeat&&!e.ctrlKey&&!e.altKey&&!e.metaKey&&/^[1-6]$/.test(e.key))choices.children[e.key-1].click()})
setTimeout(()=>{intro.remove();$('header').inert=false;$('main').inert=false;next()},2000)
