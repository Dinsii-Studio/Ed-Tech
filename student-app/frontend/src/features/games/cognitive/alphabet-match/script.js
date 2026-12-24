
const $=id=>document.getElementById(id), board=$('board'), modal=$('modal')
const icons={
back:'M20 12H4m8-8-8 8 8 8',on:'M3 9h4l5-4v14l-5-4H3zM16 9q3 3 0 6M19 5q7 7 0 14',off:'M3 9h4l5-4v14l-5-4H3zM16 9l6 6m0-6-6 6',help:'M8 8a4 4 0 1 1 6 3.5q-2 1-2 3M12 19v.25',
reset:'M4 10a8 8 0 1 1 1 7M4 4v6h6',
pairs:'M9 7h11v14H9zM5 17H3V3h11',moves:'M9 12V4a2 2 0 0 1 4 0v6q2-2 4 0l4 2v4l-3 5h-8l-7-8q0-3 3-2l3 3',best:'M6 3h12v6a6 6 0 1 1-12 0zM6 5H2q0 7 5 7M18 5h4q0 7-5 7M12 15v5m-4 1h8'}
const icon=k=>'<svg class=ico aria-hidden=true viewBox="0 0 24 24"><path d="'+icons[k]+'"/></svg>'
for(let k of ['back','help','reset','pairs','moves','best']) (['pairs','moves','best'].includes(k)?$(k).parentNode:$(k)).insertAdjacentHTML('afterbegin',icon(k))
for(let i=0;i<52;i++){
 let path=document.createElementNS('http://www.w3.org/2000/svg','path')
 path.setAttribute('d',`M-10 ${580+i*5} C310 ${1040-i*7},500 ${665+i*8},835 ${790+i*4} S1230 ${400+i*10},1470 ${310+i*9}`)
 path.setAttribute('opacity',.12+.32*Math.sin(i/52*Math.PI)**2)
 $('waves').append(path)
}
function read(k){try{return localStorage.getItem('dinsii.letters.'+k)}catch{}}
function save(k,v){try{localStorage.setItem('dinsii.letters.'+k,v)}catch{}}
let audio,enabled=read('sound')!=='false',record=Number(read('best'))||0
function tune(notes,step=.105,length=.27){
 if(!enabled)return
 try{
 audio??=new (window.AudioContext||window.webkitAudioContext)()
 audio.resume()
 notes.forEach((hz,i)=>{
 const t=audio.currentTime+i*step
 for(let harmonic of [1,2]){
 let osc=audio.createOscillator(),g=audio.createGain()
 osc.frequency.setValueAtTime(hz*harmonic*(notes.length===1?.93:1),t)
 osc.frequency.exponentialRampToValueAtTime(hz*harmonic,t+.055)
 g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(harmonic===1?.105:.018,t+.012);g.gain.exponentialRampToValueAtTime(.0001,t+length)
 osc.connect(g).connect(audio.destination);osc.start(t);osc.stop(t+length)
 }
 })
 }catch{}
}
function speaker(){$('sound').innerHTML=icon(enabled?'on':'off');$('sound').ariaLabel=enabled?'Mute sound':'Enable sound'}
speaker()
$('sound').onclick=()=>{enabled=!enabled;save('sound',enabled);speaker();if(!enabled)audio?.suspend();else tune([523,784])}
function show(title,info,ok,action,alt,second){
 $('title').textContent=title;$('info').innerHTML=info;$('ok').textContent=ok;$('alt').hidden=!alt;$('alt').style.display=alt?'block':'none';$('alt').textContent=alt||''
 for(let [id,fn] of [['ok',action],['alt',second]])$(id).onclick=()=>{modal.close();fn?.()}
 modal.showModal()
}
$('help').onclick=()=>show('How to play','<span class=sample>A</span><span class=sample>A</span><p>Flip two cards to find the same letter. Matching letters stay open. Remember the others for your next turn.</p><p>Each pair you try costs one move. Find all eight pairs in as few moves as you can!</p>','Got it')
$('back').onclick=()=>show('Leave game?','<p>Leaving ends this round.</p>','Keep playing',null,'Leave game',()=>{if(history.length>1)history.back();else if(location.pathname.includes('/games/')&&location.protocol.startsWith('http'))location.href='../../games.php';else show('Standalone game','<p>Close this tab to leave the game.</p>','Return to game')})
let first,locked,moves,pairs,round=0
function stats(){$('pairs').innerHTML=pairs+'<small> / 8</small>';$('moves').textContent=moves;$('best').textContent=record||'–'}
function start(play=true){
 round++;locked=false;first=null;moves=pairs=0;stats();board.replaceChildren();$('live').textContent='New round. Flip two cards.'
 let deck=[...'ABCDEFGHABCDEFGH']
 for(let i=15;i>0;i--){let j=Math.floor(Math.random()*(i+1));[deck[i],deck[j]]=[deck[j],deck[i]]}
 deck.forEach((letter,i)=>{
 let c=document.createElement('button')
 c.className='card';c.ariaLabel='Card '+(i+1);c.style.animationDelay=i*20+'ms'
 c.innerHTML='<i aria-hidden=true><span class=back><svg viewBox="0 0 100 100"><use href="#mark"/></svg></span><span class=face>'+letter+'</span></i>'
 c.onclick=()=>flip(c,letter);board.append(c)
 })
 if(play)tune([294,392,494])
}
$('reset').onclick=()=>moves===0&&!first||pairs===8?start():show('New game?','<p>This will shuffle the cards and reset your moves.</p>','Keep playing',null,'Start new game',start)
function later(fn,ms){let token=round;setTimeout(()=>{if(round===token)fn()},ms)}
function burst(el,n){
 if(matchMedia('(prefers-reduced-motion: reduce)').matches||!el.animate)return
 let r=el.getBoundingClientRect()
 for(let i=0;i<n;i++){
 let a=Math.random()*6.28,d=(n>20?300:65)*(.6+Math.random()),p=document.createElement('span')
 p.textContent='·';p.style.cssText='position:fixed;pointer-events:none;color:'+['#99b6ff','#fff','#7dffde','#8f87ff'][i%4]+';left:'+(r.x+r.width/2)+'px;top:'+(r.y+r.height/2)+'px;font-size:21px'
 document.body.append(p)
 p.animate([{transform:'scale(.3)'},{opacity:1,offset:.6},{transform:'translate('+Math.cos(a)*d+'px,'+Math.sin(a)*d+'px) rotate(160deg)',opacity:0}],n>20?830:490).onfinish=()=>p.remove()
 }
}
function flip(c,l){
 if(locked||c.classList.contains('open'))return
 c.classList.add('open');c.ariaLabel=l;tune([first?392:330],0,.12)
 if(!first){first=c;$('live').textContent=l;return}
 let prev=first;first=null;locked=true;moves++;stats()
 later(()=>{
 let both=[prev,c]
 if(prev.ariaLabel!==l){
 tune([330,262],.09,.2);$('live').textContent=prev.ariaLabel+' and '+l+'. Try again.'
 both.forEach(x=>{x.style.animationDelay='0s';x.classList.add('miss')})
 later(()=>{both.forEach(x=>{x.className='card';x.style.animation='none';x.ariaLabel='Card '+([...board.children].indexOf(x)+1)});locked=false},650)
 return
 }
 pairs++;locked=false;stats();if(pairs<8)tune([392,587,784],.07,.38);$('live').textContent=l+' matched! '+pairs+' of 8 pairs.'
 both.forEach(x=>{x.classList.add('good');x.ariaLabel=l+' matched';x.setAttribute('aria-disabled','true');burst(x,10)})
 if(pairs===8){
 let pb=!record||moves<record
 if(pb){record=moves;save('best',moves);stats()}
 burst(board,65);tune([392,494,587,880],.14,.65)
 later(()=>{if(modal.open)modal.close();show(moves===8?'Perfect round':'Round complete','<p>You found all 8 pairs in <strong>'+moves+' moves</strong>.</p><p>'+(pb?'New personal best!':'Personal best • '+record+' moves')+'</p>','Play again',start,'View board')},850)
 }
 },270)
}
start(false)
