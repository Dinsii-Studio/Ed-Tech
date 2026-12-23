
const $=id=>document.getElementById(id), app=$('app'),nav=$('nav'), dirs=['up','right','down','left'], symbols=['↑','→','↓','←']
let db={best:0,rounds:0,history:[]},saved=true,mode='',r,dir,rev,start,deadline,timer,drag,practice,remaining
try{db=JSON.parse(localStorage.getItem('dinsii.arrow.v1'))||db}catch{saved=false}
const btn=(title,action,cls='')=>'<button class="'+cls+'" onclick="'+action+'">'+title+'</button>'
const tile=(d,p)=>'<div class="tile '+(p?'pink':'')+'"><svg role="img" aria-label="'+dirs[d]+'" viewBox="0 0 100 100"><path transform="rotate('+90*d+' 50 50)" d="M43 10Q50 3 57 10L91 44Q96 50 90 56L84 62Q79 67 73 61L63 51V85Q63 92 56 92H44Q37 92 37 85V51L27 61Q21 67 16 62L10 56Q4 50 9 44Z"/></svg></div>'
const metric=(name,value,cls='')=>'<div><small>'+name+'</small><b class="'+cls+'">'+value+'</b></div>'
const row=(...cells)=>'<div class="row panel">'+cells.join('')+'</div>'
const rules='<div class="panel"><div class="rule">'+tile(1,false)+'<span><b class="cyan">Blue · Same</b>Arrow points right? Swipe right.</span></div><div class="rule">'+tile(1,true)+'<span><b class="rose">Pink · Opposite</b>Arrow points right? Swipe left.</span></div></div>'
const back=btn('‹ Home','home()')
function screen(m,html,menu=back){clearInterval(timer);drag=null;mode=m;app.dataset.screen=m;nav.innerHTML=menu;app.innerHTML=html;window.scrollTo(0,0)}
function home(){screen('home','<section><div class="hero"><div class="orbit"></div>'+tile(0,false)+tile(2,true)+'</div><h1>Arrow <em>Swipe</em></h1><p>30 seconds. Two rules. How far can you go?</p></section><section>'+rules+btn('▶ &nbsp; Start round','play(false)','primary')+'<div class="row">'+btn('How to play','help()')+btn('Practice','play(true)')+'</div>'+row(metric('Best score',db.best,'gold'),metric('Last score',db.history.at(-1)?.score??'–'),metric('Rounds',db.rounds))+'</section>',btn('My progress','stats()'))}
function help(){screen('help','<h2>How to play</h2>'+rules+'<p>Swipe or drag across the card. You can also tap a direction below it or use your arrow keys.</p><div class="panel">Correct +10 &nbsp; · &nbsp; Wrong −10<p>Your score stays above or at zero. Each correct answer adds to your streak. A mistake resets the streak.</p>Try to reach 90% accuracy in 30 seconds.</div>'+btn('Try 6 practice arrows','play(true)','primary')+btn('Start round','play(false)'))}
function play(p){
 practice=p;r={score:0,hit:0,n:0,chain:0,best:0,total:[0,0],right:[0,0],ms:0,date:Date.now()}
 remaining=30000
 board()
}
function board(){
 screen('play','<div class="row">'+metric(practice?'Practice':'Time','<span id="clock"></span>','cyan')+metric(practice?'Correct':'Score','<span id="score">'+(practice?r.hit:r.score)+'</span>','gold')+metric('Streak','<span id="chain">'+r.chain+'</span>')+'</div><div class="track"><div id="bar"></div></div><div class="panel" id="pad"></div><div id="feedback" role="status">Swipe the card or use the arrows</div><div class="row keys">'+[3,0,2,1].map(i=>'<button aria-label="'+dirs[i]+'" onclick="answer('+i+')">'+symbols[i]+'</button>').join('')+'</div>',practice?back:btn('Ⅱ Pause','pause()'))
 const pad=$('pad')
 pad.onpointerdown=e=>{if(!e.isPrimary||e.button!==0)return;pad.setPointerCapture(e.pointerId);drag=e}
 pad.onpointercancel=()=>drag=null
 pad.onpointerup=e=>{if(!drag||drag.pointerId!==e.pointerId)return;let x=e.clientX-drag.clientX,y=e.clientY-drag.clientY;drag=null;if(Math.max(Math.abs(x),Math.abs(y))>=26)answer(Math.abs(x)>Math.abs(y)?x>0?1:3:y>0?2:0)}
 deadline=performance.now()+remaining
 next();tick();if(!practice)timer=setInterval(tick,40)
}
function tick(){if(mode!=='play')return
 const left=deadline-performance.now()
 if(!practice&&left<=0)return finish()
 $('clock').textContent=practice?(r.n+1)+'/6':Math.ceil(left/1000)+'s'
 $('bar').style.width=(practice?r.n/6:left/30000)*100+'%'
}
function next(){drag=null;dir=practice?[1,1,0,3,2,0][r.n]:Math.floor(Math.random()*4);rev=practice?r.n%2:Number(Math.random()<.5)
 $('pad').innerHTML='<strong class="'+(rev?'rose':'cyan')+'">'+(rev?'OPPOSITE':'SAME')+'</strong>'+tile(dir,rev)+'<small>'+(practice?'Swipe '+dirs[(dir+2*rev)%4]:'Arrow '+(r.n+1))+'</small>';start=performance.now()}
function answer(i){
 if(mode!=='play')return
 let now=performance.now()
 if(!practice&&now>=deadline)return finish()
 const goal=(dir+rev*2)%4,ok=i===goal,old=r.score
 r.n++;r.total[rev]++
 if(ok){r.hit++;r.chain++;r.right[rev]++;r.ms+=now-start;r.best=Math.max(r.best,r.chain)}else r.chain=0
 r.score=Math.max(0,old+(ok?10:-10))
 $('score').textContent=practice?r.hit:r.score;$('chain').textContent=r.chain
 $('feedback').className=ok?'cyan':'rose'
 $('feedback').textContent=ok?(practice?'✓ Correct!':'✓ Correct  +10'):'Last answer was '+dirs[goal]+(practice||!old?'':'  −10')
 if(practice&&r.n===6)return finish()
 next();tick()
}
document.addEventListener('keydown',e=>{let i=dirs.indexOf(e.key.replace('Arrow','').toLowerCase());if(mode==='play'&&i>=0){e.preventDefault();if(!e.repeat)answer(i)}})
function pause(){if(mode!=='play'||practice)return
 remaining=deadline-performance.now();if(remaining<=0)return finish()
 screen('pause','<h2>Round paused</h2><p>Resume with a fresh arrow. Your score and time are saved for this round.</p>'+btn('Resume','board()','primary')+btn('Leave round','home()'),'')}
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
const pct=(n,t)=>t?Math.round(100*n/t)+'%':'–'
function breakdown(x){return '<div class="panel"><div class="row">'+['Same','Opposite'].map((name,i)=>metric(name+' correct',x.right[i]+' / '+x.total[i],i?'rose':'cyan')).join('')+'</div></div>'}
function finish(){
 if(mode!=='play')return
 if(practice)return screen('done','<h2>Practice complete</h2><p>'+r.hit+' of 6 correct. Practice does not affect your scores.</p>'+breakdown(r)+btn('Start 30-second round','play(false)','primary')+btn('Practice again','play(true)'))
 if(!r.n)return screen('done','<h2>Time’s up</h2><p>No answers yet. Try the guided arrows first.</p>'+btn('Practice','play(true)','primary')+btn('Retry','play(false)'))
 let last=db.history.at(-1),record=r.score>db.best
 db.best=Math.max(db.best,r.score);db.rounds++;db.history.push(r);db.history=db.history.slice(-10)
 try{localStorage.setItem('dinsii.arrow.v1',JSON.stringify(db));saved=true}catch{saved=false}
 let tip=r.hit/r.n>=.9?'You reached 90% accuracy! Try one more correct swipe at the same accuracy.':r.total[1]-r.right[1]>r.total[0]-r.right[0]?'Pink caused more misses. Say “opposite” before you move. Up becomes down.':'Read the rule first. For blue, follow the arrow. Aim for 9 correct out of 10.'
 screen('done','<small class="gold">'+(record?'★ Personal best':'Round complete')+'</small><h1>'+r.score+' <em>pts</em></h1><p>'+(last?'Previous score '+last.score+' &nbsp; · &nbsp; ':'')+'Best '+db.best+'</p>'+row(metric('Accuracy',pct(r.hit,r.n)),metric('Best streak',r.best),metric('Avg correct',r.hit?Math.round(r.ms/r.hit)+' ms':'–'))+breakdown(r)+'<p>'+tip+'</p>'+warning()+btn('Play again','play(false)','primary')+btn('My progress','stats()'))
}
function warning(){return saved?'':'<p>Storage unavailable. Scores may disappear when you close the game.</p>'}
function stats(){
 let h=db.history,max=Math.max(10,...h.map(x=>x.score)),sum={right:[0,0],total:[0,0]}
 for(let x of h)for(let i of [0,1]){sum.right[i]+=x.right[i];sum.total[i]+=x.total[i]}
 screen('stats','<h2>My progress</h2>'+row(metric('Best score',db.best,'gold'),metric('Rounds',db.rounds))+(h.length?'<div class="panel"><small>Recent scores · Newest on right</small><div class="history">'+h.map(x=>'<div style="height:'+x.score/max*76+'%"><span>'+x.score+'</span></div>').join('')+'</div></div><small>Last '+h.length+' round'+(h.length===1?'':'s')+'</small>'+breakdown(sum)+'<p>Accuracy &nbsp; '+pct(sum.right[0],sum.total[0])+' same &nbsp; · &nbsp; '+pct(sum.right[1],sum.total[1])+' opposite</p>':'<p>Finish a timed round to see your scores here.</p>')+warning()+btn('Start round','play(false)','primary')+'<small>Stored in this browser only</small>')
}
home()
