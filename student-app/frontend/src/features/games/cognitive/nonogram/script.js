
const $=id=>document.getElementById(id),arr=(n,f)=>Array.from({length:n},(_,i)=>f(i)),rand=n=>Math.floor(Math.random()*n)
const icons={sound:'M3 9h4l5-4v14l-5-4H3z M16 9q3 3 0 6 M19 5q6 7 0 14',mute:'M3 9h4l5-4v14l-5-4H3z M16 9l6 6m0-6-6 6',help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2q-2 1-2 3M12 17v.2',custom:'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z',pause:'M8 5v14M16 5v14',undo:'M8 4 3 9l5 5M3 9h11a6 6 0 1 1 0 12h-3',hint:'M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9zM10 21h4',fill:'M5 5H19V19H5Z',mark:'M5 5l14 14M19 5 5 19',play:'M6 4 20 12 6 20Z',home:'M3 10 12 3 21 10V21H3Z'}
function icon(k){return '<svg viewBox="0 0 24 24" fill="'+(['play','fill'].includes(k)?'currentColor':'none')+'" stroke="currentColor" stroke-width="'+(k=='pause'?4:2.3)+'" stroke-linejoin="round" stroke-linecap="round"><path d="'+icons[k]+'"/></svg>'}
for(let k of ['help','pause','undo','hint','fill','mark'])$(k).insertAdjacentHTML('afterbegin',icon(k))
$('start').insertAdjacentHTML('afterbegin',icon('play'))
function paint(canvas,w,h){canvas.width=w;canvas.height=h;return canvas.getContext('2d')}
function rect(c,color,x,y,w=1,h=1){c.fillStyle=color;c.fillRect(Math.round(x),Math.round(y),Math.ceil(w),Math.ceil(h))}
const letters={N:[99,115,123,127,111,103,99],O:[62,99,99,99,99,99,62],G:[62,99,96,111,99,99,62],R:[126,99,99,126,108,102,99],A:[28,54,99,99,127,99,99],M:[99,119,127,107,99,99,99]}
let title=paint($('titleArt'),146,22)
for(let [color,offset,pad] of [['#321e58',3,2],['#321e58',0,2],['#aa6297',2,0],['#ffdc98',1,0],['#fff9de',0,0]]){
 Array.from('NONOGRAM').forEach((l,i)=>letters[l].forEach((bits,y)=>{for(let j=0;j<7;j++)if(bits&(64>>j))rect(title,color,3+i*18+j*2-pad,2+y*2+offset-pad,2+2*pad,2+2*pad)}))
}
const fox=[
'...##..........##','...#o#........#o#','...#yo#......#oy#','...#yro######ory#','...#yroyyyyyyory#','...#oooyyyyyyooo#','..#oyyyyyyyyyyyyo#','..#oyyyyyyyyyyyyo#','.#ooyy##yyyy##yyoo#....###','.#owwy##yyyy##ywwo#...#ww#','.#wwppyyyyyyy yppww#..#www#'.replace(' ',''),'.#wwwwwyy##yywwwww#.#wwww#','..#wwwwwwwwwwwwww#.#owwow#','...##wwwwwwwwww##.#oyoyyo#','.....##########..#oyyyyyyo#','.....#tttttttt###oyyyyyyyo#','....#oo#ttt#ooo#oyyyyyyyo#','....#oyw#t#woyo#oyyyyyyro#','....#oywwwwwoyo#ooooorro#','....#or#www#oro#rrrrrr##','....#rr#www#rr######','....############']
function mascot(){
 let c=paint($('fox'),32,26),pal={'#':'#35204c',o:'#fa7936',y:'#ffae44',r:'#c54339',w:'#fff3cf',p:'#fa8370',t:'#39d3bf'}
 fox.forEach((row,y)=>Array.from(row).forEach((k,x)=>{if(pal[k])rect(c,pal[k],x+2,y+1)}))
 for(let x of [8,14])rect(c,'white',x,9)
 for(let i=0;i<3;i++)rect(c,['#372054','#8ff3be','#358f8b'][i],i+1,23+i,29-2*i)
}
mascot()
function landscape(){
 let h=270,w=Math.ceil(innerWidth/innerHeight*h),c=paint($('sky'),w,h),seed=7654
 function r(){seed=seed*16807%2147483647;return seed/2147483647}
 let g=c.createLinearGradient(0,0,0,h);['#3e3288','#895cce','#f398ac','#ffcc8f','#a671b3','#533786','#281f59'].forEach((s,i)=>g.addColorStop([0,.29,.56,.68,.69,.87,1][i],s));rect(c,g,0,0,w,h)
 for(let i=0;i<w*.52;i++){let x=r()*w,y=r()*126;rect(c,'#fff6d5aa',x,y);if(i%13==0){rect(c,'#fff8d6',x-1,y,3);rect(c,'#fff8d6',x,y-2,1,5)}}
 for(let i=0;i<21;i++){let x=r()*w,y=65+r()*99;if(Math.abs(x-w/2)<w*.23)continue
 for(let j=0;j<8;j++){let a=x+r()*60,b=3+r()*11;for(let k=0;k<b;k+=2)rect(c,k<3?'#ffdec659':'#ffbbca50',a-k*1.4,y-b+k,9+k*3,2)}rect(c,'#ffd5ba88',x-7,y,80,2)}
 function pine(x,y,s,p){rect(c,p,x-1,y-s,2,s);for(let j=2;j<s*.9;j++){let b=Math.floor((j%s*1.05)*(0.12+0.09*(j%(s/5))/(s/5)));rect(c,p,x-b,y-s+j,b*2+1)}}
 for(let d=0;d<4;d++){
 let p=['#a669ab','#704996','#4b357b','#30235e'][d],noise=0
 for(let x=0;x<w;x++){
 let a=Math.abs(2*x/w-1);noise=noise*.94+r()*2-1
 let y=Math.round(184+d*11-(a**1.7)*(51+d*4)+Math.sin(x*.065+d*2)*7+Math.sin(x*.14)*3+noise)
 if(d>0&&a<.2+d*.095)continue
 rect(c,p,x,y,1,Math.max(1,185+d*9-y));if(d>0&&r()<.24)pine(x,y+2,3+Math.floor(r()*a*d*8),p)
 }}
 for(let i=0;i<w;i++)rect(c,r()<.5?'#ffe1ac66':'#ec98b64a',r()*w,186+r()*80,2+r()*16)
 for(let side of [0,1])for(let x=0;x<w*.43;x++){let a=side?w-1-x:x,y=208+Math.round(69*x/(w*.43)+4*Math.sin(x*.12));rect(c,'#201943',a,y,1,90);if(r()<.1)pine(a,y+4,Math.floor(12+r()*70*(1-x/(w*.43))),'#201943');if(r()<.45){rect(c,'#69519a',a,y-2,2,3);rect(c,r()<.5?'#fb8bad':'#ffc275',a,y-3,2,2)}}
}
landscape()
let audio,enabled=true,playing=false,paused=false,W=5,H=5,mode=1,historyList=[],cells=[],answer=[],rows=[],cols=[],zoom=1,elapsed=0,since=0,round=0,hints=0,drag=null
function tone(freq=440,length=.14,delay=0){
 if(!enabled)return
 try{audio??=new (window.AudioContext||window.webkitAudioContext)();if(audio.state=='suspended')audio.resume()
 let t=audio.currentTime+delay
 for(let n of [1,2]){let o=audio.createOscillator(),g=audio.createGain();o.frequency.value=freq*n;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.09/n**3,t+.009);g.gain.exponentialRampToValueAtTime(.0001,t+length/n);o.connect(g).connect(audio.destination);o.start(t);o.stop(t+length)}
 }catch{}
}
function chord(notes){notes.forEach((v,i)=>tone(v,.54,i*.095))}
function sound(){ $('sound').innerHTML=icon(enabled?'sound':'mute');$('sound').setAttribute('aria-label',enabled?'Mute':'Enable sound')}
sound();$('sound').onclick=()=>{enabled=!enabled;sound();tone(740)}
function menu(){ $('menu').innerHTML=icon(playing?'home':'custom');$('menu').setAttribute('aria-label',playing?'Game menu':'Custom grid')}
menu()
function sizes(){
 $('sizes').replaceChildren()
 for(let n of [5,10,15,20,0]){let b=document.createElement('button');b.innerHTML=n?n+'×'+n:icon('custom');if(!n)b.setAttribute('aria-label','Custom dimensions');b.setAttribute('aria-pressed',n?W==n&&H==n:W!=H||![5,10,15,20].includes(W));b.onclick=()=>{if(n){W=H=n;round=0;sizes();tone(380+n*20)}else custom()};$('sizes').append(b)}
 $('label').textContent=W==H&&[5,10,15,20].includes(W)?'GRID SIZE':'CUSTOM GRID · '+W+' × '+H
}
sizes()
let modal=$('modal')
function popup(title,body,actions){
 if(playing&&!paused){elapsed+=performance.now()-since;paused=true}
 modal.innerHTML='<h2>'+title+'</h2>'+body
 for(let [s,action] of actions){let b=document.createElement('button');b.textContent=s;if(!modal.querySelector('button'))b.className='primary';b.onclick=()=>{closeModal();action?.()};modal.append(b)}
 modal.showModal()
}
function closeModal(){modal.close();if(playing){since=performance.now();paused=false}}
modal.oncancel=e=>{e.preventDefault();if(playing||!$('home').hidden)closeModal();else home()}
let pressed=false // a click counts in the window only if the press began there
document.addEventListener('pointerdown',e=>pressed=modal.contains(e.target),true)
modal.addEventListener('click',e=>{if(e.detail&&!pressed){e.preventDefault();e.stopImmediatePropagation()}},true)
function custom(){tone();popup('Custom grid',['Width','Height'].map((v,i)=>'<label>'+v+' <output>'+(i?H:W)+'</output><input type=range min=5 max=30 value='+(i?H:W)+'></label>').join(''),[['Apply size',()=>{[W,H]=Array.from(modal.querySelectorAll('input'),e=>+e.value);round=0;sizes()}],['Cancel']]);modal.querySelectorAll('input').forEach(i=>i.oninput=()=>i.previousElementSibling.value=i.value)}
$('help').onclick=()=>{tone();popup('How to play','<p>Each number tells you how many squares to fill in a row or column. Leave at least one gap between groups.</p><div id=example><b>3 &nbsp; 1 &nbsp;</b><i></i><i></i><i></i><i>×</i><i></i></div><p>Start with a full line. A 5 on a five-square row means fill every square. A 0 means leave it empty.</p><p>Tap or drag to fill. Choose Mark or right-click to flag empty squares. Repeat to erase. Green clues match your line.</p><p>Use the bulb to reveal one square. Zoom in with + and scroll from the clues. Fit resets the view.</p>',[['Got it']])}
function pause(){if(!playing||paused)return;popup('Paused','',[['Resume'],['Restart puzzle',()=>start(true)],['New puzzle',()=>start()],['Main menu',home]])}
$('pause').onclick=pause;$('menu').onclick=()=>playing?pause():custom()
function home(){playing=false;paused=false;modal.close();$('game').hidden=$('veil').hidden=true;$('home').hidden=false;menu()}
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()})
const patterns=['01010/11111/11111/01110/00100','00100/01110/11111/01110/00100','00100/01110/00100/11111/01110','00100/01110/11111/00100/00100','11111/10001/10101/10001/11111','00100/01110/11111/10101/11111','10001/10001/11111/00100/00100','11111/10001/10001/01010/00100','01110/10001/11111/10101/11111','00100/00110/11111/00110/00100']
function generate(){
 let n=round++%patterns.length
 if(W==5&&H==5&&round<=10)return patterns[n].replaceAll('/','').split('').map(Number)
 let m=8+rand(8),offset=Math.random()*3
 return arr(W*H,i=>{
 let x=(i%W+.5)/W,y=(Math.floor(i/W)+.5)/H
 if(Math.min(W,H)>=9&&round<=10){
 let u=Math.abs((x-.5)*2),v=2*y-1
 if(n==0)return +(u<1.13-y*1.08&&y>.01+Math.abs(u-.52)**2*.75)
 if(n==1)return +(u+Math.abs(v)<1.055&&u+Math.abs(v)>.29)
 if(n==2)return +(y>.7&&u<1-(y-.7)*2||u<1/W+.001||y>.1&&y<.63&&x>.53&&x<.51+y*.7)
 if(n==3)return +(y<.8&&u<.14+((y+.12)%.265)*1.15+y*.68||y>=.8&&u<.23)
 if(n==4)return +(u*u+v*v<1&&!(v<-.14&&v>-.46&&u>.22&&u<.55)&&!(Math.abs(v-.57+u*u)<.12&&u<.59))
 }
 if(n<patterns.length&&round<=patterns.length)return +patterns[n].split('/')[Math.floor(y*5)][Math.floor(x*5)]
 return +(Math.abs(x-.5)<.1+.39*Math.abs(Math.sin(y*m+offset)))
 })
}
function clue(line){return line.map(v=>v==1?1:0).join('').split(/0+/).filter(Boolean).map(a=>a.length).join(' ')||'0'}
const row=(a,y)=>a.slice(y*W,y*W+W),col=(a,x)=>arr(H,y=>a[y*W+x])
let state=[],board=$('board'),view=$('viewport'),rw,ch,total
function start(restart=false){
 if(!restart)answer=generate();view.scrollTo(0,0)
 state=answer.map(()=>0);total=answer.reduce((a,b)=>a+b);historyList=[];hints=0;drag=null
 playing=true;paused=false;zoom=1;elapsed=0;since=performance.now();menu();tick()
 $('home').hidden=true;$('game').hidden=$('veil').hidden=false
 rows=arr(H,y=>clue(row(answer,y)));cols=arr(W,x=>clue(col(answer,x)))
 board.replaceChildren()
 function add(tag,cl,s){let b=document.createElement(tag);b.className=cl;b.textContent=s;board.append(b);return b}
 add('div','','').id='corner'
 cols.forEach(c=>add('div','clue col',c.replaceAll(' ','\n')))
 cells=[];rows.forEach((r,y)=>{add('div','clue row',r);arr(W,x=>{let b=add('button','cell','');b.dataset.i=cells.length;b.setAttribute('aria-label','Row '+(y+1)+', column '+(x+1));if((x+1)%5==0&&x<W-1)b.style.borderRight='2px solid #8676a6';if((y+1)%5==0&&y<H-1)b.style.borderBottom='2px solid #8676a6';cells.push(b)})})
 rw=Math.max(...rows.map(s=>s.length));ch=Math.max(...cols.map(s=>s.split(' ').length));setMode(1);fit();refresh();chord([392,523,659])
}
$('start').onclick=()=>start()
function fit(){
 if(!playing)return
 let a=view.clientWidth-12,b=view.clientHeight-12
 let s= Math.min(80,Math.floor(a/W),Math.floor(b/H))
 function dims(z){let f=Math.max(10,Math.min(23,Math.floor(z*.53)));return [Math.ceil(f*.73*rw)+14,Math.ceil(f*1.15*ch)+10,f]}
 while(s>10&&(s*W+dims(s)[0]>a||s*H+dims(s)[1]>b))s--
 s=Math.round(Math.max(16,s)*zoom)
 let [l,t,f]=dims(s)
 l=Math.min(l,Math.floor(a*.53));t=Math.min(t,Math.floor(b*.53));f=Math.min(f,Math.floor((l-9)/(.63*rw)),Math.floor((t-6)/(1.12*ch)))
 board.style.gridTemplateColumns=l+'px repeat('+W+','+s+'px)'
 board.style.gridTemplateRows=t+'px repeat('+H+','+s+'px)'
 board.style.setProperty('--f',Math.max(6,f)+'px')
 $('minus').disabled=zoom<=1;$('plus').disabled=zoom>=3
}
onresize=()=>{landscape();fit()}
for(let [id,n] of [['plus',.5],['minus',-.5],['fit',0]])$(id).onclick=()=>{zoom=n?Math.max(1,Math.min(3,zoom+n)):1;fit();tone(350*zoom)}
function setMode(n){mode=n;$('fill').setAttribute('aria-pressed',n==1);$('mark').setAttribute('aria-pressed',n==2)}
$('fill').onclick=()=>{setMode(1);tone(523)};$('mark').onclick=()=>{setMode(2);tone(330)}
function refresh(){
 $('undo').disabled=!historyList.length
 let matches=0
 for(let [list,cl,fn] of [[rows,'.row',row],[cols,'.col',col]])board.querySelectorAll(cl).forEach((b,i)=>{let ok=clue(fn(state,i))==list[i];b.classList.toggle('done',ok);matches+=+ok})
 $('count').textContent=matches+' / '+(W+H)+' lines';$('bar').style.width=matches*100/(W+H)+'%'
 if(matches==W+H)win()
}
function write(i,v){state[i]=v;cells[i].dataset.v=v;cells[i].setAttribute('aria-pressed',v==1);cells[i].setAttribute('aria-description',['Empty','Filled','Marked'][v])}
function change(i,v){if(state[i]==v)return;write(i,v);tone(v==1?[392,440,523,587,659][i%5]:v==2?294:220);refresh()}
function save(){historyList.push(state.slice());if(historyList.length>150)historyList.shift()}
function highlight(i){board.querySelectorAll('.hot').forEach(b=>b.classList.remove('hot'));if(i>=0){board.querySelectorAll('.row')[Math.floor(i/W)].classList.add('hot');board.querySelectorAll('.col')[i%W].classList.add('hot')}}
board.oncontextmenu=e=>e.preventDefault()
board.onpointerdown=e=>{
 if(!e.target.matches('.cell')||drag||!playing||paused)return
 let i=+e.target.dataset.i,v=e.button==2?2:mode
 drag={id:e.pointerId,i,v:state[i]==v?0:v};save();highlight(i);change(i,drag.v)
}
board.onpointermove=e=>{
 let b=document.elementFromPoint(e.clientX,e.clientY)
 if(!b?.matches('.cell'))return
 let i=+b.dataset.i;highlight(i)
 if(!drag||drag.id!=e.pointerId||!playing||paused)return
 let dx=i%W-drag.i%W,dy=Math.floor(i/W)-Math.floor(drag.i/W),steps=Math.max(Math.abs(dx),Math.abs(dy))
 for(let j=1;j<=steps&&playing;j++)change(drag.i+Math.round(dx*j/steps)+Math.round(dy*j/steps)*W,drag.v)
 if(drag)drag.i=i
}
board.onpointerleave=()=>highlight(-1)
window.onpointerup=window.onpointercancel=()=>{drag=null;highlight(-1)}
board.onclick=e=>{if(e.detail===0&&e.target.matches('.cell')&&playing){let i=+e.target.dataset.i;save();change(i,state[i]==mode?0:mode)}}
$('undo').onclick=()=>{if(historyList.length){historyList.pop().forEach((v,i)=>{if(v!=state[i])write(i,v)});tone(247);refresh()}}
$('hint').onclick=()=>{let i=state.findIndex((v,i)=>v==1&&!answer[i]||v==2&&answer[i]);if(i<0)i=answer.findIndex((v,i)=>v&&!state[i]);if(i<0)return;save();hints++;cells[i].scrollIntoView({block:'center',inline:'center'});cells[i].animate([{outline:'4px solid #ffaf33',outlineOffset:'-4px'},{outline:'0px solid transparent'}],900);change(i,answer[i]?1:2)}
function tick(){if(playing&&!paused){let sec=Math.floor((elapsed+performance.now()-since)/1000);$('clock').textContent=[Math.floor(sec/60),sec%60].map(v=>String(v).padStart(2,'0')).join(':')}}
setInterval(tick,200)
function win(){
 tick();playing=false;drag=null;chord([523,659,784,1047,1319])
 popup('Puzzle solved!','<canvas id=result></canvas><div>'+W+' × '+H+' &nbsp; · &nbsp; '+$('clock').textContent+' &nbsp; · &nbsp; '+hints+' hints</div>',[['Next puzzle',()=>start()],['Main menu',home]])
 let c=paint($('result'),W,H);$('result').style.width=150*W/Math.max(W,H)+'px';state.forEach((v,i)=>{if(v==1)rect(c,'#633eb0',i%W,Math.floor(i/W))})
 if(!matchMedia('(prefers-reduced-motion: reduce)').matches)for(let i=0;i<34;i++){let p=document.createElement('i');p.style='position:absolute;pointer-events:none;width:7px;height:10px;left:'+rand(100)+'%;top:-14px;background:'+['#ff8058','#52d7c6','#9061df','#ffcb34'][i%4];modal.append(p);p.animate([{transform:'translateY(0)'},{transform:'translateY(400px) rotate(480deg)',opacity:0}],1000+rand(900)).onfinish=()=>p.remove()}
}
document.body.inert=true;setTimeout(()=>{$('splash').remove();document.body.inert=false},2000)
