
const $=s=>document.querySelector(s), icons={
help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 5 2.2Q12 12 12 14 M12 17v.2',
gear:'M9 3l1-2h4l1 2 2 1 2.5-.3 2 3.5L20 10v4l1.5 2.8-2 3.5L17 20l-2 1-1 2h-4l-1-2-2-1-2.5.3-2-3.5L4 14v-4L2.5 7.2l2-3.5L7 4Z M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
time:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 6v6l4 2',pause:'M8 6v12M16 6v12',undo:'M8 4L2 10l6 6M3 10h11q7 0 7 6v3',pen:'M3 21l1-5L17 3q1-1 2 0l2 2q1 1 0 2L8 20Z M14 6l4 4',hint:'M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9Z M10 20h4m-3 3h2',plus:'M12 4v16M4 12h16',down:'M6 9l6 6 6-6'};
const icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="'+(k==='pause'?4:2)+'" fill="none" stroke-linejoin="round" stroke-linecap="round"><path d="'+icons[k]+'"/></svg>';
document.querySelectorAll('[data-i]').forEach(e=>e.insertAdjacentHTML('afterbegin',icon(e.dataset.i)));
$('#splash').insertAdjacentHTML('afterbegin',$('.brand').outerHTML+$('h1').outerHTML);
function landscape(){
let dots=Array.from({length:160},(_,i)=>'<circle class="star" cx="'+(i*277%1000)+'" cy="'+((i*i*77+i*19)%700)+'" r="'+(.4+i%5*.25)+'" opacity="'+(.2+i%7*.1)+'" style="animation-delay:-'+i*.12+'s"/>').join('');
$('#sky').innerHTML='<svg viewBox="0 0 1000 700" fill="white" preserveAspectRatio="none">'+dots+'<g stroke="#9adfff" opacity=".42"><path d="M110 96l-54 38m770 435l-52 37M914 106l-28 20"/></g></svg><div class="moon"></div><svg class="planet" viewBox="0 0 400 240"><defs><radialGradient id="orb" cx=".35" cy=".14" r=".84"><stop stop-color="#ffd689"/><stop offset=".5" stop-color="#fa7c62"/><stop offset="1" stop-color="#882f88"/></radialGradient></defs><ellipse cx="200" cy="120" rx="189" ry="36" fill="none" stroke="#a677b7" stroke-width="14"/><circle cx="200" cy="120" r="105" fill="url(#orb)"/><path d="M11 120a189 36 0 0 0 378 0" stroke="#ffcc92" stroke-width="14" fill="none"/><path d="M1 120a199 48 0 0 0 398 0" stroke="#ffdaab" stroke-width="2" fill="none"/></svg>'
}
landscape();
const levels={Beginner:[4,2,2,10,'#61f2cd'],Junior:[6,2,3,22,'#68caff'],Easy:[9,3,3,48,'#bf98ff'],Medium:[9,3,3,36,'#ffc367'],Hard:[9,3,3,28,'#ff7f9b']};
let N,H,W,ids,digits,near,cells,keys;
const row=i=>Math.floor(i/N),box=i=>Math.floor(row(i)/H)*H+Math.floor(i%N/W);
function configure(level){
 [N,H,W]=levels[level];
 ids=Array.from({length:N*N},(_,i)=>i);digits=ids.slice(1,N+1);
 near=ids.map(i=>ids.filter(j=>row(i)==row(j)||i%N==j%N||box(i)==box(j)));
}
function shuffle(a){a=a.slice();for(let i=a.length-1;i;i--){let j=Math.floor(Math.random()*(i+1));[a[j],a[i]]=[a[i],a[j]]}return a}
function unique(a){
let masks=Array(N*3).fill(0),count=0;
function flip(i,n){for(let k of [row(i),N+i%N,2*N+box(i)])masks[k]^=1<<n}
for(let i of ids)if(a[i])flip(i,a[i]);
function solve(){
let pick=-1,best=10,bits;
for(let i of ids)if(!a[i]){
let m=((2<<N)-2)&~(masks[row(i)]|masks[N+i%N]|masks[2*N+box(i)]),n=0;
if(!m)return;
for(let b=m;b;b&=b-1)n++;
if(n<best){pick=i;best=n;bits=m;if(n==1)break}}
if(pick<0){count++;return}
for(let d of digits)if(bits&1<<d){a[pick]=d;flip(pick,d);solve();flip(pick,d);a[pick]=0;if(count>1)return}}
solve();return count===1}
function generate(level){
 configure(level);
 const order=size=>shuffle(ids.slice(0,N/size)).flatMap(b=>shuffle(ids.slice(0,size)).map(i=>size*b+i)),r=order(H),c=order(W),d=shuffle(digits);
 let answer=ids.map(i=>d[(r[row(i)]*W+Math.floor(r[row(i)]/H)+c[i%N])%N]),given=answer.slice(),left=N*N;
for(let i of shuffle(ids)){given[i]=0;if(!unique(given))given[i]=answer[i];else if(--left===levels[level][3])break}
return {answer,given,values:given.slice(),marks:ids.map(()=>0),moves:[],level,seconds:0,hints:0,errors:0,selected:given.indexOf(0),done:false}}
let game,sound=true,ctx,writing=false,ready=false,toastTimer,badTimer;
try{let saved=JSON.parse(localStorage.getItem('dinsii.sudoku.v2'));if(saved){game=saved.game;sound=saved.sound}}catch{}
let choice=levels[game?.level]?game.level:'Beginner';
function save(){try{localStorage.setItem('dinsii.sudoku.v2',JSON.stringify({game,sound}))}catch{}}
function play(kind){
if(!sound)return;
try{ctx??=new (window.AudioContext||window.webkitAudioContext)();ctx.resume();
let tones={tap:[470],note:[830],yes:[660,988],no:[265,210],hint:[587,740,880],win:[523,659,784,1047,1319,1568],start:[392,523,659]}[kind];
tones.forEach((hz,i)=>{let osc=ctx.createOscillator(),gain=ctx.createGain(),t=ctx.currentTime+i*(kind==='win'?.13:.075),len=kind==='tap'?.075:kind==='win'?.65:.26;
osc.type=kind==='no'?'triangle':'sine';osc.frequency.value=hz;gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(kind==='tap'?.035:.085,t+.012);gain.gain.exponentialRampToValueAtTime(.0001,t+len);osc.connect(gain).connect(ctx.destination);osc.start(t);osc.stop(t+len)})}catch{}}
const dialog=$('dialog'),clock=$('time'),board=$('#board'),reduce=matchMedia('(prefers-reduced-motion: reduce)');
function toast(t){clearTimeout(toastTimer);$('#toast').textContent=t;toastTimer=setTimeout(()=>$('#toast').textContent='',1700)}
function mount(){
board.replaceChildren();$('#pad').replaceChildren();$('#pad').dataset.size=N;
for(let [k,v] of Object.entries({n:N,h:H,w:W}))board.style.setProperty('--'+k,v);
cells=ids.map(i=>{let b=document.createElement('button');if((i+1)%N===0)b.style.borderRight='none';else if((i+1)%W===0)b.style.borderRight='2.5px solid #514b81';
if(row(i)===N-1)b.style.borderBottom='none';else if((row(i)+1)%H===0)b.style.borderBottom='2.5px solid #514b81';
b.onclick=()=>select(i);board.append(b);return b});
keys=digits.map(n=>{let b=document.createElement('button');b.className='key';b.onclick=()=>enter(n);$('#pad').append(b);return b});
}
function timer(){clock.textContent=[Math.floor(game.seconds/60),game.seconds%60].map(n=>String(n).padStart(2,'0')).join(':')}
function render(){
let {values:v,given,marks,selected:s}=game;
timer();$('#level').innerHTML=game.level+icon('down');$('#notes').setAttribute('aria-pressed',writing);$('#undo').disabled=!game.moves.length;
cells.forEach((b,i)=>{
b.className='cell'+(near[s].includes(i)?' peer':'')+(v[i]&&v[i]===v[s]?' same':'')+(v[i]&&!given[i]?' filled':'')+(s===i?' sel':'');
b.tabIndex=s===i?0:-1;b.setAttribute('aria-label','Row '+(row(i)+1)+', column '+(i%N+1)+', '+(v[i]||(marks[i]?'notes '+digits.filter(n=>marks[i]&1<<n).join(' '):'blank'))+(given[i]?', clue':''));
b.innerHTML=v[i]||(marks[i]?'<small>'+digits.map(n=>'<span>'+(marks[i]&1<<n?n:'')+'</span>').join('')+'</small>':'')});
keys.forEach((b,i)=>{let n=i+1,left=N-v.filter(x=>x===n).length;b.innerHTML=n+'<small>'+left+'</small>';b.disabled=!left;b.setAttribute('aria-label',n+', '+left+' left')})}
function select(i){game.selected=i;play('tap');render()}
function animate(el,frames,duration){if(!reduce.matches)el.animate(frames,{duration,easing:'ease-out'})}
function enter(n,hint=false){
if(!ready||dialog.open||game.done||n>N)return;
const i=game.selected,b=cells[i],v=game.values;
if(v[i])return toast('Select an empty square');
if(!hint&&n&&keys[n-1].disabled)return;
if(!hint&&!writing&&n&&game.answer[i]!==n){
game.errors++;save();play('no');render();b.textContent=n;b.classList.add('bad');animate(b,[0,-3,3,-2,2,0].map(x=>({translate:x+'px'})),310);clearTimeout(badTimer);badTimer=setTimeout(()=>{if(b.classList.contains('bad'))render()},570);return}
if(!n&&!game.marks[i])return;
game.moves.push({i,marks:game.marks.slice()});if(game.moves.length>150)game.moves.shift();
if(!n){game.marks[i]=0;play('tap')}
else if(writing&&!hint){game.marks[i]^=1<<n;play('note')}
else{v[i]=n;game.marks[i]=0;near[i].forEach(j=>game.marks[j]&=~(1<<n));if(hint)game.hints++;play(hint?'hint':'yes')}
render();animate(b,[{scale:'.78',background:'#86efce'},{scale:'1'}],330);
if(v.every(Boolean)){game.done=true;finish()}save()}
function undo(){let m=game.moves.pop();if(!m)return;game.selected=m.i;game.marks=m.marks;game.values[m.i]=0;play('tap');render();save()}
$('#undo').onclick=undo;
$('#notes').onclick=()=>{writing=!writing;play('note');render();toast(writing?'Notes on · Tap a digit twice to remove it':'Notes off')};
$('#hint').onclick=()=>{if(game.values[game.selected])game.selected=game.values.indexOf(0);enter(game.answer[game.selected],true)};
function modal(title,content,primary,action=()=>dialog.close(),secondary=''){
toast('');dialog.innerHTML='<h2 id="title">'+title+'</h2>'+content+'<button class="btn primary">'+primary+'</button>'+(secondary?'<button class="btn cancel">'+secondary+'</button>':'');
dialog.querySelector('.primary').onclick=action;if(secondary)dialog.querySelector('.cancel').onclick=()=>dialog.close();if(!dialog.open)dialog.showModal()}
const menu=$('#home'),resume=$('#resume');
menu.insertAdjacentHTML('afterbegin','<div class="hero">'+$('main h1').outerHTML+'<div class="art" aria-hidden="true">'+[8,2,6,4,5,9,3,7,1].map(n=>'<b>'+n+'</b>').join('')+'</div></div>');
function choose(level){
 choice=level;
 document.querySelectorAll('.choice').forEach(b=>b.setAttribute('aria-pressed',b.dataset.level===level));
}
Object.entries(levels).forEach(([level,[size,h,w,count,color]],i)=>{
 let b=document.createElement('button');b.className='choice';b.dataset.level=level;
 b.innerHTML='<span aria-hidden="true" class="mini" style="--ink:'+color+'">'+[0,1,2,3,4].map(x=>'<i style="opacity:'+(x<=i?1:.18)+'"></i>').join('')+'</span><span>'+level+'<small>'+size+' × '+size+' grid · '+h+' × '+w+' boxes</small></span>';
 b.onclick=()=>{choose(level);play('tap')};$('#choices').append(b)
});
let tick;
function home(){
 ready=false;clearInterval(tick);dialog.close();$('main').hidden=true;menu.hidden=false;
 choose(choice);resume.hidden=!game||game.done;
 if(!resume.hidden){timer();resume.textContent='Resume '+game.level+' · '+clock.textContent}
 animate(menu,[{opacity:0,translate:'0 12px'},{opacity:1,translate:'0 0'}],270);
 window.scrollTo(0,0)
}
function launch(fresh){
 if(fresh)game=generate(choice);else configure(game.level);
 choice=game.level;writing=false;dialog.close();menu.hidden=true;$('main').hidden=false;ready=true;
 mount();render();save();play('start');window.scrollTo(0,0);
 cells.forEach((b,i)=>{if(!reduce.matches)b.animate([{opacity:0,scale:'.84'},{opacity:1,scale:1}],{duration:200,delay:(row(i)+i%N)*17,fill:'backwards'})});
 clearInterval(tick);tick=setInterval(()=>{if(ready&&!dialog.open&&!document.hidden&&!game.done){game.seconds++;timer();if(game.seconds%5===0)save()}},1000)
}
resume.onclick=()=>launch(false);
$('#start').onclick=()=>{
 if(game&&!game.done&&(game.moves.length||game.errors||game.hints))modal('Replace saved puzzle?','<p>Starting a new game will clear your unfinished '+game.level+' puzzle.</p>','Start '+choice,()=>launch(true),'Cancel');
 else launch(true);
};
$('#level').onclick=$('#new').onclick=()=>{save();home()};
$('#settings').onclick=()=>{
 modal('Settings','<label>Sound effects<input type="checkbox" '+(sound?'checked':'')+'></label>','Done');
 $('input').onchange=e=>{sound=e.target.checked;save();play('yes')};
 if(ready){dialog.insertAdjacentHTML('beforeend','<button class="btn" id="change">Choose difficulty</button>');$('#change').onclick=home}
};
$('#help').onclick=()=>{
 let [size,h,w]=levels[ready?game.level:choice];
 modal('How to play','<p>Use 1 to '+size+' exactly once in every row, column and '+h+' × '+w+' box.</p><p>Select an empty square, then tap a number. Its small counter shows how many are left. Tap a filled square to see matching numbers.</p><p>Use Notes to pencil in possibilities. Tap a digit again to remove it. Turn Notes off to answer. Hint fills one square.</p><p>Keyboard · Arrows to move, digits to answer, N for notes and Z to undo.</p>','Take the tour',tour,'Close')
};
$('#learn').onclick=tour;
function tour(){
 const solution=[1,2,3,4,3,4,1,2,2,1,4,3,4,3,2,1],targets=[2,8,15],
 groups=[[0,1,2,3],[0,4,8,12],[10,11,14,15]],labels=['row','column','box'];
 let step=0;
 function show(){
 const target=targets[step],answer=solution[target],label=labels[step];
 dialog.innerHTML='<h2 id="title">'+(step+1)+' of 3 · '+['Rows','Columns','Boxes'][step]+'</h2><div id="practice"></div><p id="guide" role="status"></p><div id="try"></div><button id="exit">Exit tour</button>';
 $('#exit').onclick=()=>dialog.close();
 if(!dialog.open)dialog.showModal();
 let active=false,locked=false,guide=$('#guide');
 guide.textContent=['Each row needs 1–4. Tap the gold square in the top row.','Each column needs 1–4. Tap the gold square in the first column.','Each 2 × 2 box needs 1–4. Tap the gold square in the last box.'][step];
 solution.forEach((n,i)=>{
 let b=document.createElement('button');b.textContent=targets.slice(step).includes(i)?'':n;
 if(groups[step].includes(i))b.className='lit';
 if(i===target){b.className='target';b.textContent='?';b.setAttribute('aria-label','Select highlighted square');
 b.onclick=()=>{if(locked)return;active=true;play('tap');b.classList.add('chosen');guide.textContent='Which number is missing from this '+label+'? Choose below.';document.querySelectorAll('#try button').forEach(e=>e.disabled=false)}}
 else b.tabIndex=-1;
 $('#practice').append(b)
 });
 for(let n=1;n<=4;n++){
 let b=document.createElement('button');b.className='btn';b.textContent=n;b.disabled=true;
 b.onclick=()=>{if(!active||locked)return;
 if(n!==answer){play('no');guide.textContent=n+' is already in this '+label+'. Try another number.';animate(b,[{translate:'-4px'},{translate:'4px'},{translate:'0'}],220);return}
 locked=true;play(step===2?'win':'yes');let square=$('.target');square.textContent=n;square.style.background='#16866c';animate(square,[{scale:'.7'},{scale:'1'}],240);
 guide.textContent=step===2?'You solved it! Larger boards use the same rule with 1–6 or 1–9.':'Correct! This '+label+' now has 1, 2, 3 and 4.';
 $('#try').innerHTML='<button class="btn primary" style="color:white;font-size:17px">'+(step===2?(ready?'Return to game':'Choose difficulty'):'Next · '+labels[step+1])+'</button>';
 $('#try button').onclick=()=>{if(++step===3)dialog.close();else show()};$('#try button').focus()
 };$('#try').append(b)}
 $('.target').focus()
 }
 show()
}
function pause(){if(ready&&!dialog.open&&!game.done){save();modal('Paused','<p>'+game.level+' · '+clock.textContent+'</p>','Resume')}}
$('#pause').onclick=pause;document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});window.addEventListener('pagehide',save);
function finish(){
play('win');modal('Puzzle solved!','<p>'+game.level+' · '+clock.textContent+'</p><p>Hints used · '+game.hints+'<br>Incorrect attempts · '+game.errors+'</p>','Choose difficulty',home);
if(reduce.matches)return;
for(let i=0;i<85;i++){let p=document.createElement('i');p.style.cssText='position:fixed;pointer-events:none;top:-20px;left:'+Math.random()*100+'vw;width:9px;height:15px;background:'+['#795aff','#28c9bb','#ffc743','#ff718c'][i%4];dialog.append(p);p.animate([{transform:'rotate(0)'},{transform:'translate(40px,110vh) rotate(760deg)'}],{duration:1600+Math.random()*1200,delay:Math.random()*620}).onfinish=()=>p.remove()}}
dialog.oncancel=e=>{if(ready&&game.done)e.preventDefault()};
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&dialog.open&&ready&&game.done)e.preventDefault()},true);
document.addEventListener('keydown',e=>{
if(!ready||dialog.open||e.altKey||e.metaKey||e.ctrlKey)return;
let k=e.key.toLowerCase(),i=game.selected,move={arrowright:1,arrowleft:-1,arrowup:-N,arrowdown:N}[k];
if(move){e.preventDefault();select((i+move+N*N)%(N*N));cells[game.selected].focus({preventScroll:true})}
else if(/^[1-9]$/.test(k))enter(+k);else if(k==='z')undo();else if(k==='n')$('#notes').click();else if(k==='escape'){e.preventDefault();pause()}else if(k==='backspace'||k==='delete'){e.preventDefault();enter(0)}});
$('header').inert=true;
setTimeout(()=>{$('#splash').remove();$('header').inert=false;home()},2000);
