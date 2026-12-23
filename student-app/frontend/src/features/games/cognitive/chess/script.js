
(()=>{
const $=id=>document.getElementById(id),board=$('board'),modal=$('modal'),reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const icons={redo:"M15 5l6 6-6 6M21 11h-11q-7 0-7 8",help:'M12 3a9 9 0 1 0 .01 0 M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2 M12 17h.01',settings:'M4 7h4m4 0h8M4 17h9m4 0h3 M8 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0M13 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0',undo:'M9 5l-6 6 6 6M3 11h11q7 0 7 8',hint:'M9 17C9 13 5 13 5 9a7 7 0 1 1 14 0c0 4-4 4-4 8ZM10 21h4',historyBtn:'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',newGame:'M12 4v16M4 12h16',close:'M6 6l12 12M18 6L6 18'};
function icon(k){return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[k]+'"/></svg>'}
for(const k in icons)if($(k))$(k).insertAdjacentHTML('afterbegin',icon(k))
const names=['Pip','Nova','Axel','Orion'],levels=['Beginner','Easy','Medium','Hard'],colors=['#55e8bd','#6abbff','#ffad61','#c498ff','#a69aff'];
function avatar(i,size=46){
 const c=colors[i],ears=['M32 20V8','M17 24L9 9L24 17M47 24L55 9L40 17','M14 24L4 17L10 36M50 24L60 17L54 36','M16 24L11 6L25 14L32 4L40 14L53 6L48 24','M12 32a20 22 0 0 1 40 0'][i];
 return `<svg width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="20" fill="${c}" opacity=".15"/><g fill="${c}" stroke="#171932" stroke-width="2"><path d="${ears}" stroke="${c}" stroke-width="3" stroke-linejoin="round"/>${i===0?'<circle cx="32" cy="8" r="5"/>':''}<rect x="4" y="30" width="56" height="15" rx="6"/><rect x="9" y="17" width="46" height="38" rx="${i===4?19:15}"/><rect x="13" y="25" width="38" height="24" rx="11" fill="#151932"/></g><path d="M21 21h15" stroke="white" opacity=".6" stroke-width="3" stroke-linecap="round"/><path d="${i===2?'M21 33l5 3M43 33l-5 3':'M24 34v4M40 34v4'}" stroke="${i===4?'white':c}" stroke-width="4" stroke-linecap="round"/><path d="M29 41q3 3 6 0" stroke="${c}" stroke-width="2" fill="none"/></svg>`
}
const shapes={
p:'M14 43H50Q50 36 41 33L37 24A10 10 0 1 0 27 24L23 33Q14 36 14 43Z',
r:'M15 44L19 38V25L13 20V8H21V14H28V8H36V14H43V8H51V20L45 25V38L49 44Z',
n:'M13 45Q14 36 29 29L30 25L18 31L9 25L21 11L20 4L31 9L37 5L38 11Q53 20 49 45Z',
b:'M14 44Q16 39 25 36Q8 24 32 7Q56 24 39 36Q48 39 50 44Z',
q:'M16 44L8 16L22 29L20 10L32 26L44 10L42 29L56 16L48 44Z',
k:'M16 44Q17 38 12 31Q3 12 25 19L32 23L39 19Q61 12 52 31Q47 38 48 44Z'};
function piece(t,w=true){
 const ink='#19182d',fill=w?'#fffdf3':'#292941',line=w?ink:'#cfceec';
 return `<svg class="piece" viewBox="0 0 64 64" aria-hidden="true"><g stroke="${ink}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" fill="${fill}">${t==='k'?'<path d="M29 22V13H23V8H29V3H35V8H41V13H35V22Z"/>':''}<path d="${shapes[t]}"/>${t==='q'?[8,20,44,56].map(x=>'<circle cx="'+x+'" cy="'+(x===8||x===56?16:10)+'" r="3.2"/>').join(''):''}<path d="M14 44H50L55 53Q57 57 52 57H12Q7 57 9 53Z"/><path d="M15 52H49" stroke="${line}" opacity=".6" stroke-width="2"/><path d="${({n:'M24 17h1M39 22Q44 33 32 39',k:'M32 24V34M20 38Q32 34 44 38',q:'M19 38Q32 34 45 38',b:'M39 16L30 26M26 36H38',r:'M20 25H44M20 38H44',p:'M26 25H38'})[t]}" stroke="${line}" fill="none" stroke-width="2.6"/></g></svg>`
}
$('brand').insertAdjacentHTML('afterbegin',piece('n').replace('class="piece"','width="34"'));$('splash').insertAdjacentHTML('afterbegin',piece('n'))
const sky=$('sky'),ctx=sky.getContext('2d');
function scenery(){
 let W=sky.width=innerWidth,H=sky.height=innerHeight,seed=87,rand=()=>((seed=seed*16807%2147483647)/2147483647);
 for(let i=0;i<W*.28;i++){let x=rand()*W,y=rand()*H,r=rand();ctx.fillStyle='rgba(230,221,255,'+(.2+rand()*.65)+')';ctx.beginPath();ctx.arc(x,y,r*1.45,0,7);ctx.fill();if(r>.95){ctx.fillRect(x-4,y,8,1);ctx.fillRect(x,y-4,1,8)}}
 for(let i=0;i<4;i++){ctx.fillStyle=['#59488e','#3b3472','#25234f','#141730'][i];ctx.beginPath();ctx.moveTo(0,H);for(let x=0;x<W+100;x+=65)ctx.lineTo(x,H*(.73+i*.078+.08*Math.sin(x*.009+i)+rand()*.09));ctx.lineTo(W,H);ctx.fill()}
}scenery();addEventListener('resize',scenery)
let audio,opts={sound:true,dots:true,motion:!reduced,duels:true},game=new Chess(),side='w',level=1,log=[],sel,legal=[],tip,worker,timer,over='',ready=false;
function sound(type){
 if(!opts.sound||!window.AudioContext)return;
 try{audio??=new AudioContext();audio.resume();
 const tones={move:[410,240],capture:[300,165,120],check:[660,880],win:[523,659,784,1047],loss:[440,330,262],select:[720],draw:[523,659,523]}[type];
 tones.forEach((f,i)=>{let o=audio.createOscillator(),g=audio.createGain(),short=['move','capture'].includes(type),t=audio.currentTime+i*(short?.03:.115),len=short?.095:.32;o.type=short?'triangle':'sine';o.frequency.setValueAtTime(f,t);o.frequency.exponentialRampToValueAtTime(f*(short?.45:.997),t+len);g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(.14,t+.005);g.gain.exponentialRampToValueAtTime(.0001,t+len);o.connect(g).connect(audio.destination);o.start(t);o.stop(t+len)})
 }catch{}
}
function save(){try{localStorage.setItem('dinsii.chess.v1',JSON.stringify({level,side,opts,moves:log.map(m=>m.san)}))}catch{}}
try{let data=JSON.parse(localStorage.getItem('dinsii.chess.v1'));if(data){let g=new Chess(),list=data.moves.map(m=>g.move(m));if(names[data.level]&&['w','b'].includes(data.side)){game=g;log=list;side=data.side;level=data.level;Object.assign(opts,data.opts)}}}catch{}
let notice;
function note(s){$('note').textContent=s;clearTimeout(notice);notice=setTimeout(()=>$('note').textContent='',2700)}
const types={p:'pawn',r:'rook',n:'knight',b:'bishop',k:'king',q:'queen'},color=c=>c==='w'?'White':'Black';
function result(){return game.isCheckmate()?(game.turn()===side?'Bot wins':'You win!'):game.isStalemate()?'Stalemate':game.isInsufficientMaterial()?'Insufficient material':game.isThreefoldRepetition()?'Threefold repetition':game.isDrawByFiftyMoves()?'50-move rule':''}
function clear(){sel=null;legal=[];tip=null}
function render(){
 over=result();let mine=game.turn()===side,check=game.isCheck(),last=log.at(-1);
 for(let human of [true,false]){
 let active=mine===human&&!over,c=human?side:side==='w'?'b':'w';
 $(human?'me':'op').innerHTML=avatar(human?4:level,40)+'<b>'+(human?'You':names[level])+'</b><small>'+color(c)+'</small><div class="badge '+(active?'live':'')+'">'+(active?(check?'Check · ':'')+(rewinding?'Rewinding…':pendingReply?'Replaying…':human?'Your turn':'Thinking…'):over?(human?'Game over':''):human?'':levels[level])+'</div>'
 }
 $('redo').disabled=!future.length||!!pendingReply||(!over&&game.turn()!==side);$('undo').disabled=!log.some(m=>m.color===side);$('hint').disabled=!!over||!mine;
 $('newGame').innerHTML=icon('newGame')+(over?'Play again':'New game')
 $('bots').innerHTML=names.map((n,i)=>`<button class="bot" aria-pressed="${i===level}" data-i="${i}">${avatar(i)}<div>${n}<small>${levels[i]}</small></div><div class="meter">${[0,1,2,3].map(j=>'<i style="height:'+(6+4*j)+'px;background:'+(j<=i?colors[i]:'#ffffff24')+'"></i>').join('')}</div></button>`).join('')
 let html='';
 for(let j=0;j<64;j++){
 let i=side==='w'?j:63-j,f='abcdefgh'[i%8],r=8-(i>>3),s=f+r,p=game.get(s),m=legal.find(m=>m.to===s);
 let cl=['sq',(j%8+(j>>3))%2?'dark':'',last&&[last.from,last.to].includes(s)?'last':'',sel===s?'pick':'',m&&opts.dots?'target '+(m.captured?'take':''):'',tip&&[tip.from,tip.to].includes(s)?'hint':'',check&&p?.type==='k'&&p.color===game.turn()?'check':''].join(' ');
 html+=`<button class="${cl}" data-s="${s}" aria-label="${s} ${p?color(p.color)+' '+types[p.type]:'empty'}">${j%8?'':'<i>'+r+'</i>'}${j<56?'':'<span>'+f+'</span>'}${p?piece(p.type,p.color==='w'):''}</button>`
 }board.innerHTML=html
}
function show(title,content){
 modal.scrollTop=0;modal.innerHTML='<div class="bar"><h2>'+title+'</h2><button aria-label="Close" id="close">'+icon('close')+'</button></div>'+content;
 $('close').onclick=()=>modal.close();if(!modal.open)modal.showModal()
}
function ending(){
 let win=over==='You win!',mate=game.isCheckmate();
 show(mate?over:'Draw','<p>'+(mate?'Checkmate':over)+' · '+log.length+' half-moves against '+names[level]+'.</p><div class="row"><button id="review">View board</button><button class="primary" id="again">Play again</button></div>');
 $('review').onclick=()=>modal.close();$('again').onclick=()=>setup(level);
 if(win&&opts.motion)for(let i=0;i<70;i++){let a=document.createElement('i');a.style.cssText='position:absolute;pointer-events:none;width:6px;height:10px;top:0;left:'+Math.random()*100+'%;background:'+colors[i%5];modal.append(a);a.animate([{transform:'translateY(-15px)'},{transform:'translateY(240px) rotate(540deg)',opacity:0}],{duration:1000+Math.random()*950,delay:Math.random()*400,fill:'forwards'})}
}
function burst(cell,t,delay){
 const fx=document.createElement('div');fx.className='fx';cell.append(fx);
 const hue={p:'#00f7c1',n:'#6edbff',b:'#d691ff',r:'#ff904e',q:'#ff5fbc',k:'#ffcc39'}[t];
 function effect(css,frames,duration=600,offset=0){
  const a=document.createElement('div');fx.append(a);a.style.cssText=css+';filter:drop-shadow(0 0 4px '+hue+')';
  a.animate(frames.map((transform,i)=>({transform,opacity:i===frames.length-1?0:1})),{duration,delay:delay+offset,fill:'both',easing:'cubic-bezier(.17,.65,.32,1)'})
 }
 const ring='width:84%;height:84%;border:3px solid '+hue+';border-radius:50%';
 const ray='background:linear-gradient(white,'+hue+');border-radius:4px;';
 if(t==='p')effect(ring,['scale(.1)','scale(1.7)'],470)
 if(t==='n')for(let i=0;i<3;i++)effect(ring+';border-color:transparent transparent '+hue+' '+hue,['rotate(-38deg) scale(.35)','translateY(-30%) rotate(160deg) scale(1.8)'],560,i*65)
 if(t==='b')for(let d of [-45,45])effect(ray+'width:7%;height:180%',['rotate('+d+'deg) scaleY(.05)','rotate('+d+'deg) scaleY(1)','rotate('+d+'deg) scaleX(.05)'],490,d+45)
 if(t==='r')for(let i=0;i<2;i++)effect(ring+';border-radius:10%',['scale(.4)','scale(1.8)'],490,i*95)
 if(t==='q')for(let i=0;i<8;i++)effect(ray+'width:9%;height:47%',['rotate('+45*i+'deg) translateY(-75%) scale(.3)','rotate('+(45*i+38)+'deg) translateY(-235%)'],660)
 if(t==='k'){
  effect(ring,['scale(.4)','scale(2.1)'],740)
  effect('width:92%;height:62%;background:linear-gradient(#fff9c4,#ffb700);clip-path:polygon(0 10%,30% 47%,50% 0,70% 47%,100% 10%,85% 95%,15% 95%)',['scale(.2)','translateY(-65%)','translateY(-140%) scale(1.2)'],810)
 }
 for(let i=0;i<(t==='q'?22:12);i++){
  let deg=i*137,rad=deg*Math.PI/180,dist=.72+Math.random()*.62;
  effect(ray+'width:10%;height:'+(t==='r'?10:18)+'%;border-radius:'+(t==='p'?'50%':'2px'),['scale(.5)','translate('+Math.sin(rad)*dist*1000+'%,'+Math.cos(rad)*dist*560+'%) rotate('+deg+'deg) scale(.1)'],410+Math.random()*330)
 }
 setTimeout(()=>fx.remove(),delay+950)
}
// A shared reversible timeline for the moving piece, impact and captured piece.
let clearStrike=()=>{};
function strike(m,reverse,dragged){
 const at=s=>board.querySelector('[data-s="'+s+'"]'),from=at(m.from),to=at(m.to),victim=m.isEnPassant()?at(m.to[0]+m.from[1]):to;
 const rect=to.getBoundingClientRect(),delta=el=>{const r=el.getBoundingClientRect();return [(r.x-rect.x)/rect.width,(r.y-rect.y)/rect.height]};
 const [x,y]=delta(from),[vx,vy]=delta(victim),dist=Math.hypot(vx-x,vy-y),u=(vx-x)/dist,v=(vy-y)/dist;
 const t=m.piece,hue={p:'#00eac6',n:'#31cfff',b:'#b66aff',r:'#ff833c',q:'#ff4aae',k:'#ffce39'}[t];
 const duration=reverse?920:dragged?900:m.color===side?1150:1280;
 const hidden=[(reverse?from:to).querySelector('.piece')];if(reverse)hidden.push(victim.querySelector('.piece'));
 hidden.forEach(el=>el.style.visibility='hidden');
 const nodes=[];
 function layer(cell,z,html=''){
  const el=document.createElement('div');el.className='fx strike';el.style.zIndex=z;el.innerHTML=html;cell.append(el);nodes.push(el);return el
 }
 to.style.zIndex=11;if(to!==victim)victim.style.zIndex=10;
 clearStrike=()=>{nodes.forEach(el=>el.remove());hidden.forEach(el=>el.style.visibility='');to.style.zIndex=victim.style.zIndex='';clearStrike=()=>{}};
 const play=(el,frames)=>el.animate(frames,{duration,direction:reverse?'reverse':'normal',fill:'both'});
 const pose=(offset,a,b,z=1,roll=0,tilt=0,opacity=1)=>({offset,transform:'translate('+100*a+'%,'+100*b+'%) perspective(32cqw) rotateZ('+roll+'deg) rotateX('+tilt+'deg) scale('+z+')',opacity,easing:'cubic-bezier(.32,0,.24,1)'});
 const front=layer(to,6,piece(t,m.color==='w')),back=layer(victim,3,piece(m.captured,m.color!=='w'));
 const dx=dragged?vx-u*.68:x,dy=dragged?vy-v*.68:y,dir=u<0?-1:1;
 const arc={p:.09,n:.85,b:.22,r:0,q:.38,k:.18}[t],spin={p:9,n:25,b:24,r:0,q:36,k:14}[t]*dir;
 const stage=Math.min(.92,dist*.8),px=vx-u*stage,py=vy-v*stage;
 const travel=[pose(0,dx,dy),pose(.14,dx-u*.14,dy-v*.14,1.1,-spin*.5,-10),pose(.38,px,py-arc,1.26,-spin,12),pose(.53,vx-u*.37,vy-v*.37,t==='r'?1.31:1.15,spin*.62,-9),pose(.61,vx-u*.52,vy-v*.52,1.09,-spin*.3),pose(.88,0,0,1.04),pose(1,0,0)];
 play(front,travel);
 play(front.querySelector('svg'),[ {filter:'drop-shadow(0 2px 1px #15133440)'},{offset:.38,filter:'drop-shadow(0 6px 3px #18133488) drop-shadow(0 0 4px '+hue+')'},{offset:.56,filter:'drop-shadow(0 0 5px '+hue+')'},{filter:'drop-shadow(0 2px 1px #15133440)'} ]);
 const brace=[pose(0,0,0),pose(.31,0,0),pose(.46,-u*.1,-v*.1,1.08,-dir*9),pose(.53,0,0)];
 play(back,[...brace,pose(.59,u*.19,v*.19,.96,dir*17,20),pose(.6,u*.19,v*.19,.96,dir*17,20,0),pose(1,0,0,1,0,0,0)]);
 // Fragments use the defender's own artwork and reassemble during Undo.
 const edge=[[0,0],[50,0],[100,0],[100,50],[100,100],[50,100],[0,100],[0,50],[0,0]];
 for(let i=0;i<8;i++){
  const part=layer(victim,4,piece(m.captured,m.color!=='w')),a=edge[i],b=edge[i+1];
  part.style.clipPath='polygon(49% 46%,'+a.join('% ')+'%,'+b.join('% ')+'%)';
  let h=(a[0]+b[0]-100)/100,k=(a[1]+b[1]-100)/100;
  play(part,[pose(0,0,0,1,0,0,0),pose(.585,u*.19,v*.19,.96,dir*17,20,0),pose(.595,u*.19,v*.19,.96,dir*17,20),pose(.75,u*.39+h*.29,v*.39+k*.29-.1,.78,dir*(28+5*i),35,.93),pose(.96,u*.55+h*.68,v*.55+k*.68+.2,.2,dir*130,135,0),pose(1,0,0,1,0,0,0)])
 }
 const blade=layer(victim,8);
 const paths={p:'M-54 -5L5 0L-54 5L-43 0Z',n:'M-51 22Q-22 -53 25 -19Q-19 -25 -51 22',b:'M-55 -38L36 28L-48 -24Z M-38 40L25 -40L-32 26Z',r:'M-53 -4H-24V-21H-4V21H-24V4H-53Z',q:'M-38 0L-10 -6L0 -38L8 -7L38 0L8 8L0 38L-8 8Z',k:'M-47 -4H-39V-16H-33V-5L12 0L-33 5V16H-39V4H-47Z'};
 blade.innerHTML='<svg viewBox="-50 -50 100 100" width="100%" height="100%" style="overflow:visible;filter:drop-shadow(0 0 3px '+hue+')"><path d="'+paths[t]+'" fill="white" stroke="'+hue+'" stroke-width="3" stroke-linejoin="round"/></svg>';
 const angle=Math.atan2(v,u)*180/Math.PI;
 play(blade,[pose(0,0,0,0,0,0,0),pose(.35,-u*.55,-v*.55,.3,angle-55,0,0),pose(.53,0,0,1.22,angle),pose(.65,u*.24,v*.24,1.35,angle+48,0,0),pose(1,0,0,0,0,0,0)]);
 const wave=layer(victim,7);
 wave.style.cssText+=';border:0.42cqw solid white;box-shadow:inset 0 0 9px '+hue+',0 0 9px '+hue+';border-radius:'+(t==='r'?'10%':'50%');
 play(wave,[pose(0,0,0,0,0,0,0),pose(.51,0,0,.1,0,0,0),pose(.56,0,0,.75),pose(.8,0,0,1.78,0,0,0),pose(1,0,0,2,0,0,0)]);
 for(let i=0;i<13;i++){
  const spark=layer(victim,8),a=i*2.4,d=.78+(i%4)*.15;
  spark.style.cssText+=';inset:47% 40%;border-radius:50%;background:white;box-shadow:0 0 3px 2px '+hue;
  play(spark,[pose(0,0,0,0,0,0,0),pose(.51,0,0,0,0,0,0),pose(.58,2.5*Math.cos(a),8*Math.sin(a),1,a*57.3),pose(.85,d*5*Math.cos(a),d*16*Math.sin(a),.1,a*57.3,0,0),pose(1,0,0,0,0,0,0)])
 }
 impactTimer=setTimeout(()=>clash(t,reverse),duration*(reverse?.47:.53));
 return duration
}
function animateMove(m,dragged=false,reverse=false,replay=false){
 if(!opts.motion)return 0;
 const at=s=>board.querySelector('[data-s="'+s+'"]'),battle=m.captured&&opts.duels;
 if(battle)return strike(m,reverse,dragged);
 const slide=dragged&&!reverse?0:reverse?395:replay?510:m.color===side?310:535;
 const duration=slide;
 function glide(from,to,jump){
  if(reverse)[from,to]=[to,from];
  let a=at(from).getBoundingClientRect(),b=at(to),r=b.getBoundingClientRect(),x=a.x-r.x,y=a.y-r.y;
  let frames=[{transform:'translate('+x+'px,'+y+'px)'}];
  if(jump)frames.push({transform:'translate('+x/2+'px,'+(y/2-r.height*.44)+'px) scale(1.24) rotate(-9deg)'})
  frames.push({transform:'none'});b.style.zIndex=3;
  b.querySelector('svg').animate(frames,{duration:slide,fill:'backwards',easing:'cubic-bezier(.33,0,.2,1)'})
 }
 if(slide){
  glide(m.from,m.to,m.piece==='n');let rank=m.from[1];
  if(m.isKingsideCastle())glide('h'+rank,'f'+rank,false);
  if(m.isQueensideCastle())glide('a'+rank,'d'+rank,false)
 }
 if(m.captured){
  const target=at(m.to),victim=at(m.isEnPassant()?m.to[0]+m.from[1]:m.to);
  if(reverse){
   victim.querySelector('svg').animate([{opacity:0,transform:'scale(.1) rotate(30deg)'},{opacity:1,transform:'none'}],{delay:75,duration:295,fill:'backwards'})
  }else{
   let ghost=document.createElement('div');ghost.className='fx';ghost.innerHTML=piece(m.captured,m.color!=='w');victim.append(ghost);
   ghost.animate([{transform:'none',opacity:1},{transform:'scale(.25) rotate(42deg)',opacity:0}],{delay:Math.max(0,slide-80),duration:220,fill:'forwards'}).onfinish=()=>ghost.remove();
   burst(target,m.piece,Math.max(0,duration-110))
  }
  impactTimer=setTimeout(()=>clash(m.piece,reverse),Math.max(0,slide-70))
 }else impactTimer=setTimeout(()=>sound(reverse?'select':'move'),Math.max(0,slide-65))
 return duration
}
function clash(t,reverse){
 sound(reverse?'select':'capture');if(!opts.sound||!audio)return;
 let pitch={p:420,n:320,b:740,r:155,q:600,k:255}[t];
 for(let [ratio,vol] of [[.32,.18],[1,.09],[2.72,.035],[4.16,.02]]){
 let o=audio.createOscillator(),v=audio.createGain(),now=audio.currentTime;
 o.type=ratio<1?'triangle':'sine';o.frequency.setValueAtTime(pitch*ratio,now);o.frequency.exponentialRampToValueAtTime(pitch*ratio*(reverse?1.5:ratio<1?.3:.88),now+.28);
 v.gain.setValueAtTime(vol,now);v.gain.exponentialRampToValueAtTime(.0001,now+.48);o.connect(v).connect(audio.destination);o.start();o.stop(now+.5)
 }
}
let pendingReply=null,future=[],impactTimer,unlockTimer,rewinding=false;
function lock(value){
 board.inert=value;document.querySelector('aside').inert=value;document.querySelector('header').inert=value;
}
function cancel(){
 clearTimeout(timer);clearTimeout(impactTimer);clearTimeout(unlockTimer);
 clearStrike();lock(false);worker?.terminate();worker=null
}
function move(m,dragged=false,replay=false,reply=null){
 cancel();if(!replay)future=[];pendingReply=reply;
 let played=game.move(m);log.push(played);clear();render();save();
 const duration=animateMove(played,dragged,false,replay);
 if(!duration)sound(played.captured?'capture':'move')
 lock(true);
 function complete(){
  clearStrike();lock(false);
  if(over){sound(game.isCheckmate()?game.turn()===side?'loss':'win':'draw');timer=setTimeout(ending,400)}
  else{
   if(game.isCheck())sound('check')
   if(reply)timer=setTimeout(()=>move(reply,false,true),480)
   else if(game.turn()!==side)bot()
  }
 }
 unlockTimer=setTimeout(complete,duration+15)
}
function rewind(){
 if(rewinding||!log.some(m=>m.color===side))return;
 cancel();clean();clear();rewinding=true;lock(true);
 let pair=[];
 function step(){
  game.undo();let m=log.pop();pair.unshift(m);render();
  let delay=animateMove(m,false,true);
  if(!delay)sound('select');
  timer=setTimeout(()=>{
   clearStrike();
   if(log.length&&game.turn()!==side){step();return}
   if(pendingReply)pair.push(pendingReply);pendingReply=null;
   future.push(pair);rewinding=false;save();render();lock(false)
  },delay+(delay?65:0))
 }
 step()
}
function bot(){
 if(!ready||over||game.turn()===side)return;
 const fen=game.fen(),startTime=performance.now();
 function finish(m){
  if(fen!==game.fen())return;
  clearTimeout(timer);worker?.terminate();worker=null;timer=setTimeout(()=>{if(fen===game.fen())move(m)},Math.max(0,1100-(performance.now()-startTime)))
 }
 function fallback(){finish(choose(fen,Math.min(level,2)))}
 try{
 let url=URL.createObjectURL(new Blob([$('rules').textContent,$('engine').textContent,'\nonmessage=e=>postMessage(choose(...e.data))'],{type:'text/javascript'}));
 worker=new Worker(url);URL.revokeObjectURL(url);worker.onmessage=e=>finish(e.data);worker.onerror=fallback;timer=setTimeout(fallback,4500);worker.postMessage([fen,level])
 }catch{fallback()}
}
function select(s){
 if(!ready||over||game.turn()!==side)return;
 let p=game.get(s),m=legal.filter(x=>x.to===s);
 if(m.length>1){
 show('Promote pawn','<p>Choose your new piece.</p><div class="row">'+m.map(x=>'<button class="promote" aria-label="'+types[x.promotion]+'">'+piece(x.promotion,side==='w')+'</button>').join('')+'</div>');
 modal.querySelectorAll('.promote').forEach((b,i)=>b.onclick=()=>{modal.close();move(m[i])});return
 }
 if(m.length)return move(m[0],!!drag?.ghost);
 if(p?.color===side&&sel!==s){sel=s;tip=null;legal=game.moves({square:s,verbose:true})}else clear();render()
}
let drag;
function clean(){if(drag){drag.ghost?.remove();drag.svg.style.opacity='';drag=null}}
board.onpointerdown=e=>{
 if(e.button!==0||!e.isPrimary||!ready||over||game.turn()!==side)return;
 let s=e.target.closest('button')?.dataset.s;if(!s)return;
 if(!audio&&opts.sound)sound('select');
 if(game.get(s)?.color!==side){select(s);return}
 let same=s===sel;if(!same)select(s);
 let svg=board.querySelector('[data-s="'+s+'"] svg');drag={s,same,svg,x:e.clientX,y:e.clientY};board.setPointerCapture(e.pointerId)
}
board.onpointermove=e=>{
 if(!drag||!e.isPrimary)return;
 if(!drag.ghost&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>6){
 let g=drag.ghost=drag.svg.cloneNode(true),sz=board.clientWidth/8;
 g.style.cssText='position:fixed;z-index:10;width:'+sz+'px;height:'+sz+'px;transform:translate(-50%,-50%);pointer-events:none';document.body.append(g);drag.svg.style.opacity=.2
 }if(drag.ghost){drag.ghost.style.left=e.clientX+'px';drag.ghost.style.top=e.clientY+'px'}
}
board.onpointerup=e=>{if(!drag||!e.isPrimary)return;let s=document.elementFromPoint(e.clientX,e.clientY)?.closest('.sq')?.dataset.s;if(drag.ghost){if(s&&s!==drag.s)select(s)}else if(drag.same)select(drag.s);clean()}
board.onpointercancel=clean;window.onblur=clean;
board.onclick=e=>{if(!e.detail){let s=e.target.closest('button')?.dataset.s;if(s){select(s);board.querySelector('[data-s="'+s+'"]').focus()}}}
function start(i,c){
 ready=true;pendingReply=null;modal.close();cancel();clean();level=i;side=c;game=new Chess();log=[];future=[];clear();render();save();sound('select');bot()
}
let draft,backToSetup=false;
function setup(i,c=side){
 draft={i,c};backToSetup=true;
 show('Set up your game','<b>Choose a bot</b><div class="lineup">'+names.map((n,j)=>'<button data-bot="'+j+'">'+avatar(j,40)+'<div>'+n+'<small>'+levels[j]+'</small></div></button>').join('')+'</div><b>Play as</b><div class="row" style="margin-top:9px"><button id="white">White</button><button id="black">Black</button></div><p class="sub">'+(log.length&&!over?'Starting a new game replaces your current match.':'White moves first.')+'</p><button class="primary" id="begin">Start game</button>'+(!ready&&log.length?'<button class="wide" id="resume">'+(over?'Review':'Resume')+' · '+names[level]+' · '+color(side)+'</button>':'')+'<button class="wide link" id="learn">How to play &amp; tour</button>');
 $('close').hidden=!ready;$('close').style.display=ready?'':'none';
 function mark(){
  modal.querySelectorAll('[data-bot],#white,#black').forEach(b=>{
   let active=b.dataset.bot!=null?+b.dataset.bot===draft.i:b.id===(draft.c==='w'?'white':'black');
   b.classList.toggle('chosen',active);b.setAttribute('aria-pressed',active)
  })
 }
 modal.querySelectorAll('[data-bot]').forEach(b=>b.onclick=()=>{draft.i=+b.dataset.bot;mark();sound('select')})
 $('white').onclick=()=>{draft.c='w';mark()};$('black').onclick=()=>{draft.c='b';mark()};mark();
 $('begin').onclick=()=>{backToSetup=false;start(draft.i,draft.c)}
 if($('resume'))$('resume').onclick=()=>{ready=true;backToSetup=false;modal.close();render();sound('select');if(over)ending();else bot()}
 $('learn').onclick=()=>help(true)
}
modal.oncancel=e=>{if(!ready){e.preventDefault();setup(draft.i,draft.c)}}
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&modal.open&&!ready)modal.oncancel(e)},true)
$('bots').onclick=e=>{let b=e.target.closest('button');if(b)setup(+b.dataset.i)}
$('newGame').onclick=()=>setup(level)
$('undo').onclick=rewind;
$('redo').onclick=()=>{
 let pair=future.pop();if(!pair)return;
 move(pair[0],false,true,pair[1])
}
$('hint').onclick=()=>{clear();tip=choose(game.fen(),1);render();note('Try '+types[game.get(tip.from).type]+' '+tip.from+' → '+tip.to+(tip.promotion?' · '+types[tip.promotion]:''))}
$('historyBtn').onclick=()=>{
 let html='';for(let i=0;i<log.length;i+=2)html+='<p>'+(i/2+1)+'. &nbsp; '+log[i].san+' &nbsp; '+(log[i+1]?.san||'…')+'</p>';
 show('Moves',(over?'<b>'+over+'</b>':'')+(html||'<p>No moves yet. White starts.</p>'))
}
function leaveGuide(){if(backToSetup)setup(draft.i,draft.c);else modal.close()}
function tour(step=0){
 const instructions=['Tap your white pawn on e2. Teal shows where to tap in this practice board.','Move to e4. A pawn can advance two squares on its first move.','The bot replied d5. Tap your pawn on e4 to prepare a capture.','Capture diagonally. Tap the black pawn on d5.','You captured a pawn! Press Undo to see the position before the capture.','Press Redo to replay the capture. In a match, Redo also restores the bot’s reply.','Ready to play! Use Hint for a suggested move and Moves to review the game. Checkmate the king to win.'];
 let goal=['e2','e4','e4','d5'][step],taken=step===4||step===6;
 let cells='';
 for(let j=0;j<16;j++){
  let s='cdef'[j%4]+(5-(j>>2)),white=s===(taken?'d5':step<2?'e2':'e4'),black=s==='d5'&&step>=2&&!taken;
  cells+='<button data-cell="'+s+'" aria-label="'+s+'" class="'+((j+(j>>2))%2?'deep ':'')+(s===goal?'aim':'')+'" '+(s===goal?'':'disabled')+'>'+(white||black?piece('p',white):'')+'</button>'
 }
 show('Practice tour · '+(step+1)+'/7','<small>Practice only · Your match stays safe</small><div id="mini">'+cells+'</div><p id="step">'+instructions[step]+'</p><div class="row"><button id="exitTour">Exit tour</button>'+(step>=4?'<button class="primary" id="advance">'+['Undo','Redo','Finish'][step-4]+'</button>':'')+'</div>');
 $('close').onclick=$('exitTour').onclick=leaveGuide;
 if(step===2&&opts.motion)$('mini').querySelector('[data-cell=d5] svg').animate([{transform:'translateY(-110%)'},{transform:'none'}],{duration:530})
 if(taken){sound('capture');if(opts.motion)burst($('mini').querySelector('[data-cell=d5]'),'p',0)}
 let next=()=>{if(step===6)return leaveGuide();sound('select');tour(step+1)}
 if(goal)$('mini').querySelector('.aim').onclick=next;else $('advance').onclick=next
}
$('help').onclick=()=>help(false)
function help(fromSetup){
 backToSetup=fromSetup;
 show('How to play','<button class="primary" id="tour">Start guided tour</button><p>Trap the rival king in check with no legal escape to win. Tap a piece, then a marked square, or drag it. Rings mark captures. Gold shows the last move.</p><p><b>Pawn</b> · Forward one, or two on its first move. Capture diagonally. Reach the last rank to promote.<br><b>Knight</b> · Jump two squares and one across.<br><b>Bishop</b> · Diagonals.<br><b>Rook</b> · Straight lines.<br><b>Queen</b> · Straight lines and diagonals.<br><b>King</b> · One safe square.</p><p>To castle, move the king two squares toward the rook when legal. For en passant, capture behind a pawn immediately after it advances two squares beside yours.</p><p>Choose a bot to change difficulty or colour. Use Hint for a suggestion and Undo to take back your last turn. Redo replays that turn, including the same bot reply. Playing a different move clears Redo. Threefold repetition and the 50-move rule automatically end the game in a draw.</p>')
 $('tour').onclick=()=>tour();$('close').onclick=leaveGuide;modal.scrollTop=0
}
$('settings').onclick=()=>{
 show('Settings',['Sound effects','Show legal moves','Move animations','On-board battles'].map((s,i)=>'<label>'+s+'<input type="checkbox" data-key="'+['sound','dots','motion','duels'][i]+'"></label>').join('')+'<details><summary>Chess.js 1.4.0 licence</summary><pre id="license"></pre></details>');
 $('license').textContent=$('rules').textContent.split('*/')[0].slice(2);
 modal.querySelectorAll('input').forEach(b=>{let k=b.dataset.key;b.checked=opts[k];b.onchange=()=>{opts[k]=b.checked;save();render();if(k==='sound')sound('select')}})
}
render();document.querySelector('main').inert=document.querySelector('header').inert=true;
setTimeout(()=>{$('splash').remove();document.querySelector('main').inert=document.querySelector('header').inert=false;setup(level)},2000)
})();
