
const $=q=>document.querySelector(q), panel=$('#panel'),grid=$('#grid'),modal=$('dialog'),main=$('main')
const icons={help:'M9 9a3 3 0 1 1 4 3q-1 .5-1 2M12 17v.2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',settings:'M10 2h4l.7 2.5 2 .9 2.4-1.2 2 3.5-1.9 2 .2 2.3 2.5 1.6-1.3 4-2.8-.1-1.6 1.5-.3 2.8h-7l-.5-2.9L6.7 17l-2.9.5-1.6-4 2.3-1.7.1-2.2-1.8-2 2.1-3.4 2.5 1.1 2-.9ZM15.6 12a3.6 3.6 0 1 1-7.2 0 3.6 3.6 0 1 1 7.2 0',play:'M6 4v16l13-8Z',photo:'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',pause:'M8 5v14M16 5v14',undo:'M9 5l-6 6 6 6M3 11h12q6 0 6 8',eye:'M2 12Q12-4 22 12 12 28 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',close:'M6 6l12 12M6 18L18 6'}
function icon(k){return '<svg aria-hidden=true viewBox="0 0 24 24" fill="'+(k=='play'?'currentColor':'none')+'" stroke=currentColor stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[k]+'"/></svg>'}
$('#help').insertAdjacentHTML('afterbegin',icon('help'));$('#settings').innerHTML=icon('settings')
function canvas(w){let c=document.createElement('canvas');c.width=c.height=w;return c}
let sky=canvas(1300);sky.id='sky';document.body.prepend(sky)
for(let i=0;i<340;i++){let c=sky.getContext('2d');c.fillStyle='rgba(198,190,255,'+Math.random()*.65+')';c.fillRect(Math.random()*1300,Math.random()*1300,2,3)}
// Seeded landscapes with separate mountain, water and foreground layers
function paint(k){
let a=canvas(900),c=a.getContext('2d'),seed=387+k*127,R=()=>((seed=seed*16807%2147483647)/2147483647)
let [top,mid,light,far,near,ink]=[['#3932a6','#ff7189','#ffd067','#ab5086','#473787','#130f44'],['#072771','#02a7bc','#a0ffd5','#368fba','#184580','#081941'],['#f54c54','#ff9750','#fff29b','#dc623a','#923449','#391439'],['#170f58','#713fea','#ffa9d6','#823fa2','#39319a','#120e3d']][k]
function grad(y,h,...colors){let g=c.createLinearGradient(0,y,0,h);colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));return g}
function rect(f,...p){c.fillStyle=f;c.fillRect(...p)}
function poly(f,...p){c.fillStyle=f;c.beginPath();for(let i=0;i<p.length;i+=2)c.lineTo(p[i],p[i+1]);c.closePath();c.fill()}
function dot(f,x,y,r){c.fillStyle=f;c.beginPath();c.arc(x,y,r,0,7);c.fill()}
rect(grad(0,0+536,top,mid,light),0,0,900,900)
for(let i=0;i<145;i++)dot('#ffffffaa',R()*900,R()*240,R()*2)
let x=[548,360,650,450][k],y=[302,205,235,260][k]
c.shadowBlur=75;c.shadowColor=light;dot('#fffad6',x,y,94);c.shadowBlur=0
if(k==3){c.strokeStyle='#ffcefe';c.lineWidth=10;c.beginPath();c.ellipse(x,y,155,19,-.36,0,7);c.stroke()}
for(let i=0;i<19;i++){let l=R()*960-70,h=R()*280+65;for(let j=0;j<6;j++)poly('#fff2db40',l-50+R()*80,h+j*4,l+R()*90,h-15+j*4,l+R()*205,h+j*4)}
for(let i=0;i<7;i++){let l=100+R()*290,h=130+R()*120;poly(ink,l-18,h-5,l,h,l+18,h-9,l,h+6)}
for(let j=0;j<2;j++)for(let l=-50;l<1100;l+=145+R()*110){
let h=260+j*100+R()*130,w=130+R()*140,f=j?near:far
poly(f,l-w,550,l-40,h+38,l,h,l+48,h+55,l+w,550)
poly('#170d5355',l,h,l-15,h+59,l+15,h+80,l-35,550,l-w,550,l-40,h+38)
poly(j?mid:light,l-40,h+38,l,h,l+48,h+55,l+12,h+31,l+20,h+55,l-9,h+24,l-57,h+66)}
rect(grad(533,900,light,mid,near,ink),0,533,900,367)
for(let i=0;i<900;i++){let h=R()*365;rect(i%2?'#fff9ca38':'#31137730',R()*900,533+h,R()*90,1+R()*4);if(i<180)rect('#fffddd99',x+(R()-.5)*(65+h*.6),533+h,R()*60,3)}
function pine(l,h,s,f){rect(f,l-s*.022,h-s,s*.044,s);for(let i=1;i<=10;i++){let w=s*i*.019;poly(f,l-w,h-s+i*s*.094,l,h-s+(i-1)*s*.078,l+w,h-s+i*s*.094,l,h-s+i*s*.087)}}
for(let side=0;side<2;side++){c.save();if(side){c.translate(900,0);c.scale(-1,1)}
for(let j=0;j<2;j++){let w=290+R()*110,h=565+j*95,f=j?ink:near;poly(f,0,h-135,w,h,0,h+16);for(let i=0;i<65;i++){let t=R();pine(t*w,h-126*(1-t),12+R()*155*(1-t),f)}}
poly(ink,0,680,230,800,460,900,0,900);for(let i=0;i<12;i++)pine(R()*240,890,90+R()*350,ink)
for(let i=0;i<180;i++){let l=R()*380;dot(i%3?mid:light,l,795+l*.29+R()*100,R()*6)}
c.restore()}
let b=k%2?530:400;poly(ink,b-55,713,b+76,713,b+51,735,b-31,735);rect(ink,b+5,588,5,130);poly('#fff7d6',b,588,b,703,b-55,703);poly(light,b+16,621,b+16,703,b+64,703)
return a.toDataURL('image/jpeg',.94)}
const pics=[0,1,2,3].map(paint),names=['Sunset Lake','Glacier Bay','Amber Peaks','Planet Cove','My photo'],levels=['Starter','Easy','Medium','Hard','Expert','Master'],title='<h1>Sliding <em>Puzzle</em></h1>'
let opt={sound:true,numbers:false,size:3,pic:0}
try{Object.assign(opt,JSON.parse(localStorage.dinsiiSlide))}catch{}
function save(){try{localStorage.dinsiiSlide=JSON.stringify({...opt,pic:opt.pic==4?0:opt.pic})}catch{}}
let audio
function tone(type){
if(!opt.sound)return
try{audio??=new (window.AudioContext||window.webkitAudioContext)();audio.resume()
let notes={tap:[560],slide:[330,490],place:[525,790],start:[392,523,659],win:[523,659,784,1047,1319],bad:[155]}[type]
notes.forEach((f,i)=>{let t=audio.currentTime+i*(type=='win'?.115:type=='start'?.08:.038),o=audio.createOscillator(),g=audio.createGain();o.type=type=='bad'?'triangle':'sine';o.frequency.setValueAtTime(f,t);o.frequency.exponentialRampToValueAtTime(type=='bad'?90:f*1.03,t+.08);g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(.115,t+.007);let end=t+(type=='win'?.7:.18);g.gain.exponentialRampToValueAtTime(.0001,end);o.connect(g).connect(audio.destination);o.start(t);o.stop(end)})}catch{}}
let state='home',n,a,initial,moves,historyList,elapsed,since,practice,wonTimer
function ordered(s){return Array.from({length:s*s},(_,i)=>i)}
function neighbors(i,s){return [i-1,i+1,i-s,i+s].filter(j=>j>=0&&j<s*s&&Math.abs(i%s-j%s)+Math.abs(Math.floor(i/s)-Math.floor(j/s))==1)}
function swap(arr,i,j){[arr[i],arr[j]]=[arr[j],arr[i]]}
function shuffled(s){
let arr=ordered(s),z=arr.length-1,prev=-1
for(let i=0;i<(s==2?5:s*s*5);i++){let choices=neighbors(z,s).filter(v=>v!=prev),j=choices[Math.floor(Math.random()*choices.length)];swap(arr,j,z);prev=z;z=j}
return arr.filter((v,i)=>v!=i).length<s?shuffled(s):arr}
function draw(board,arr,showAll=false,nums=opt.numbers){
let s=Math.sqrt(arr.length)
board.innerHTML=ordered(s).slice(0,showAll?arr.length:-1).map(v=>'<button class=tile aria-label="Tile '+(v+1)+'" data-v="'+v+'" style="width:'+100/s+'%;height:'+100/s+'%"><b></b>'+(nums?'<span>'+(v+1)+'</span>':'')+'</button>').join('')
Array.from(board.children).forEach((el,v)=>{let b=el.firstChild.style;b.backgroundImage='url('+pics[opt.pic]+')';b.backgroundSize=s*100+'% '+s*100+'%';b.backgroundPosition=(v%s)*100/(s-1)+'% '+Math.floor(v/s)*100/(s-1)+'%'})
position(board,arr)}
function position(board,arr){let s=Math.sqrt(arr.length);Array.from(board.children).forEach((el,v)=>{let i=arr.indexOf(v);el.style.transform='translate('+i%s*100+'%,'+Math.floor(i/s)*100+'%)'})}
function home(){
clearTimeout(wonTimer);modal.close();state='home';main.className='';grid.inert=true;$('#frame').className='preview'
panel.innerHTML=title+'<p>Slide the tiles to put the picture back together.</p><div class="row between caption">Choose a picture<small id=scene></small></div><div id=pics></div><div class="row between caption">Grid size<small id=level></small></div><div id=sizes></div><button class=primary onclick="start()">'+icon('play')+'Start Game</button>'
$('#pics').innerHTML=names.map((t,i)=>'<button aria-label="'+(i==4?'Upload photo':t)+'" title="'+(i==4?'Upload photo':t)+'" onclick="'+(i==4?"document.querySelector(\'#file\').click()":'choose('+i+')')+'">'+(i==4?icon('photo'):'')+'</button>').join('')
$('#sizes').innerHTML=levels.map((l,i)=>'<button onclick="size('+(i+2)+')">'+(i+2)+'×'+(i+2)+'</button>').join('')
choose(opt.pic,true);size(opt.size,true)}
function mark(id,i){Array.from($(id).children).forEach((b,j)=>{b.classList.toggle('selected',j==i);b.setAttribute('aria-pressed',j==i)})}
function choose(i,silent){opt.pic=i;save();if(!silent)tone('tap');mark('#pics',i);$('#scene').textContent=names[i];pics.forEach((p,j)=>$('#pics').children[j].style.backgroundImage='url('+p+')');draw(grid,ordered(3),true,false)}
function size(s,silent){opt.size=s;save();if(!silent)tone('tap');mark('#sizes',s-2);$('#level').textContent=levels[s-2]}
$('#file').onchange=async e=>{let f=e.target.files[0];if(!f)return;e.target.value=''
try{let img=await createImageBitmap(f),d=Math.min(img.width,img.height),c=canvas(1024);c.getContext('2d').drawImage(img,(img.width-d)/2,(img.height-d)/2,d,d,0,0,1024,1024);img.close();pics[4]=c.toDataURL('image/jpeg',.94);if(state=='home')choose(4)}catch{alert('Please try a JPG or PNG photo.')}}
function time(){let t=Math.floor((elapsed+(since==null?0:performance.now()-since))/1000);return [Math.floor(t/60),t%60].map(v=>String(v).padStart(2,'0')).join(':')}
function freeze(){if(since!=null){elapsed+=performance.now()-since;since=null}}
function update(){if(state!='play')return;$('#clock').textContent=time();$('#moves').textContent=moves;$('#undo').disabled=!historyList.length;$('#undo').style.opacity=historyList.length?1:.45}
setInterval(()=>{if(since!=null)update()},250)
function start(retry=false){
modal.close();state='play';main.className='playing';$('#frame').className='';grid.inert=false;n=opt.size;if(!retry)initial=shuffled(n);a=initial.slice();moves=elapsed=0;historyList=[];draw(grid,a)
panel.innerHTML=title+'<div class="row between stats"><div><small>Time</small><span id=clock></span></div><div><small>Moves</small><span id=moves></span></div><div><small>'+levels[n-2]+'</small>'+n+'×'+n+'</div></div><div class="row tools"><button id=undo onclick="undo()">'+icon('undo')+'Undo</button><button onclick="reference()">'+icon('eye')+'Picture</button><button onclick="pause()">'+icon('pause')+'Pause</button></div><img id=ref alt="Original picture">'
$('#ref').src=pics[opt.pic];since=performance.now();update();tone('start')}
function move(v,back=false){
if(state!='play'||modal.open)return
let z=a.indexOf(n*n-1),i=a.indexOf(v)
if(!neighbors(z,n).includes(i)){tone('bad');let b=grid.children[v]?.firstChild;if(b&&!reduced)b.animate([{translate:'-3px'},{translate:'3px'},{translate:'0'}],160);return}
if(!back)historyList.push(v);swap(a,i,z);moves++;position(grid,a);update()
if(a.every((v,i)=>i==v)){freeze();state='won';grid.inert=true;wonTimer=setTimeout(win,260)}else tone(v==z?'place':'slide')}
function undo(){if(historyList.length)move(historyList.pop(),true)}
function bind(board,act){
let drag
board.onpointerdown=e=>{let t=e.target.closest('.tile');if(t&&e.isPrimary){drag=[e.clientX,e.clientY,+t.dataset.v];t.setPointerCapture(e.pointerId)}}
board.onpointercancel=()=>drag=null
board.onpointerup=e=>{if(!drag||!e.isPrimary)return;let [x,y,v]=drag;drag=null;x=e.clientX-x;y=e.clientY-y
if(Math.hypot(x,y)>10){let arr=board===grid?a:practice,s=Math.sqrt(arr.length),d=Math.abs(x)>Math.abs(y)?Math.sign(x):Math.sign(y)*s
if(arr.indexOf(v)+d!==arr.indexOf(arr.length-1)){tone('bad');return}}
act(v)}
board.onclick=e=>{let t=e.target.closest('.tile');if(t&&e.detail===0)act(+t.dataset.v)}}
bind(grid,move)
function show(t,html,locked=false){freeze();modal.innerHTML='<div class="row between"><h2>'+t+'</h2>'+(locked?'':'<button class=square aria-label=Close onclick="dismiss()">'+icon('close')+'</button>')+'</div>'+html;if(!modal.open)modal.showModal();modal.scrollTop=0}
function dismiss(){if(state=='won'){home();return}modal.close();if(state=='play')since=performance.now()}
modal.oncancel=e=>{e.preventDefault();dismiss()}
function pause(){show('Paused','<button class=primary onclick="dismiss()">Resume</button><button onclick="start(true)">Restart same puzzle</button><button onclick="home()">End game & return home</button>')}
function reference(){show('Original picture','<img alt="Complete scene"><button onclick="dismiss()">Back to puzzle</button>');$('dialog img').src=pics[opt.pic]}
$('#settings').onclick=()=>{if(state=='won')return;tone('tap');show('Settings','<label>Sound effects<input type=checkbox id=sound></label><label>Tile numbers<input type=checkbox id=numbers></label><p>Numbers show where each tile belongs, starting at the top left. Choose the picture and grid size on the home screen.</p><button class=primary onclick="dismiss()">Done</button>')
for(let key of ['sound','numbers']){let el=$('#'+key);el.checked=opt[key];el.onchange=()=>{opt[key]=el.checked;save();tone('tap');if(state=='play')draw(grid,a)}}}
$('#help').onclick=()=>{if(state=='won')return;tone('tap');show('How to play','<p>Rebuild the picture with the empty space at the bottom right.</p><p>Tap a tile beside the gap or swipe it into the gap. Arrow keys move tiles in the direction you press. Diagonal moves don’t count.</p><button class=primary onclick="tour(0)">Take the tour →</button>')}
function tour(i){tone('tap')
let pages=[['Choose your puzzle','Pick a scene or upload a photo. Start with 2×2 for practice. Larger grids have more pieces. Press Start Game when you’re ready.'],['Try a slide','Tap tile 3 or swipe it left into the empty space. This practice move won’t change your game.'],['Picture complete!','Picture shows the full image. Undo reverses your last slide and counts as a move. Pause lets you resume, restart or go home.'],['Make it yours','Open Settings with the gear to turn sounds or tile numbers on and off. Arrange the numbers from left to right, one row at a time.']]
show((i+1)+'/4 · '+pages[i][0],'<p>'+pages[i][1]+'</p>'+(i==1||i==2?'<div id=practice class=board></div>':'')+(i==1?'':'<button class=primary onclick="'+(i==3?'dismiss()':'tour('+(i+1)+')')+'">'+(i==3?'Finish tour':'Next →')+'</button>')+(i?'<button onclick="tour('+(i-1)+')">Back</button>':''))
if(i==1||i==2){practice=i==1?[0,1,3,2]:ordered(2);let b=$('#practice');draw(b,practice,i==2,true);if(i==2){b.inert=true;return}
bind(b,v=>{if(v!=2){tone('bad');$('dialog p').textContent='Try the bottom-right tile marked 3. Slide it left.';return}practice=ordered(2);b.inert=true;position(b,practice);tone('place');setTimeout(()=>{if(modal.open&&b.isConnected)tour(2)},300)})}}
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
function win(){
draw(grid,a,true,false);tone('win');let key='slideBest'+n,best=0;try{best=+localStorage[key]||0;if(!best||moves<best)localStorage[key]=moves}catch{}
show('Puzzle solved!','<img alt="Completed picture"><div class="row between stats"><div><small>Time</small>'+time()+'</div><div><small>Moves</small>'+moves+'</div><div><small>Best · '+n+'×'+n+'</small>'+(best?Math.min(best,moves):moves)+'</div></div><button class=primary onclick="start()">Play again</button><button onclick="home()">Choose another puzzle</button>',true);$('dialog img').src=pics[opt.pic]
if(!reduced)for(let i=0;i<75;i++){let b=document.createElement('i');b.style.cssText='position:fixed;pointer-events:none;top:-20px;left:'+Math.random()*100+'vw;background:'+['#f6ce59','#83ffff','#ff779e','#997aff'][i%4]+';width:8px;height:14px';modal.append(b);b.animate([{transform:'translateY(0)'},{transform:'translate('+ (Math.random()*240-120)+'px,110vh) rotate(650deg)'}],{duration:1500+Math.random()*1300,delay:Math.random()*450}).onfinish=()=>b.remove()}}
document.onkeydown=e=>{if(state!='play'||modal.open)return;if(e.key=='Escape'){e.preventDefault();return pause()}
let d={ArrowLeft:1,ArrowRight:-1,ArrowUp:n,ArrowDown:-n}[e.key];if(d){e.preventDefault();let z=a.indexOf(a.length-1);if(neighbors(z,n).includes(z+d))move(a[z+d])}}
document.onvisibilitychange=()=>{if(document.hidden&&state=='play'&&!modal.open)pause()}
$('header').inert=true;home()
setTimeout(()=>{$('#intro').remove();main.inert=false;$('header').inert=false},2000)
