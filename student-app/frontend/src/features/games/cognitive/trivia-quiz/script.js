
const questions = [
    {
        question: "Which planet is the largest in the Solar System?",
        optionA: "Earth",
        optionB: "Jupiter",
        optionC: "Saturn",
        optionD: "Neptune",
        correctOption: "optionB"
    },
    {
        question: "Which planet is known as the hottest in the Solar System?",
        optionA: "Mercury",
        optionB: "Venus",
        optionC: "Mars",
        optionD: "Jupiter",
        correctOption: "optionB"
    },
    {
        question: "What type of planets are Mercury, Venus, Earth, and Mars?",
        optionA: "Gas giants",
        optionB: "Rocky planets",
        optionC: "Dwarf planets",
        optionD: "Ice giants",
        correctOption: "optionB"
    },
    {
        question: "Which planet is farthest from the Sun?",
        optionA: "Uranus",
        optionB: "Saturn",
        optionC: "Jupiter",
        optionD: "Neptune",
        correctOption: "optionD"
    },
    {
        question: "What is the only planet in the Solar System known to support life?",
        optionA: "Venus",
        optionB: "Mars",
        optionC: "Earth",
        optionD: "Neptune",
        correctOption: "optionC"
    },
    {
        question: "What is the center of the Solar System?",
        optionA: "Moon",
        optionB: "Sun",
        optionC: "Earth",
        optionD: "Jupiter",
        correctOption: "optionB"
    },
    {
        question: "Which planet has the Great Red Spot, a massive storm?",
        optionA: "Neptune",
        optionB: "Jupiter",
        optionC: "Uranus",
        optionD: "Saturn",
        correctOption: "optionB"
    },
    {
        question: "Which planet is called the 'Red Planet'?",
        optionA: "Venus",
        optionB: "Mars",
        optionC: "Mercury",
        optionD: "Earth",
        correctOption: "optionB"
    },
    {
        question: "What type of planets are Jupiter, Saturn, Uranus, and Neptune?",
        optionA: "Rocky planets",
        optionB: "Gas giants",
        optionC: "Dwarf planets",
        optionD: "Terrestrial planets",
        correctOption: "optionB"
    },
    {
        question: "Which planet is the smallest in the Solar System?",
        optionA: "Mars",
        optionB: "Mercury",
        optionC: "Venus",
        optionD: "Earth",
        correctOption: "optionB"
    }
];




const $=q=>document.querySelector(q),main=$('main'),modal=$('dialog')
function read(k,d){try{return JSON.parse(localStorage.getItem('dinsii.trivia.'+k))??d}catch{return d}}
function save(k,v){try{localStorage.setItem('dinsii.trivia.'+k,JSON.stringify(v))}catch{}}
let sound=read('sound',true),reduce=read('reduce',matchMedia('(prefers-reduced-motion: reduce)').matches),best=read('best',null),audio
document.body.classList.toggle('reduce',reduce)
function play(notes=[530],len=.09){
 if(!sound)return
 try{audio??=new AudioContext();audio.resume();notes.forEach((f,i)=>{
 let t=audio.currentTime+i*len*.7,o=audio.createOscillator(),g=audio.createGain()
 o.frequency.value=f;g.gain.setValueAtTime(.001,t);g.gain.exponentialRampToValueAtTime(.105,t+.012);g.gain.exponentialRampToValueAtTime(.001,t+len*1.7);o.connect(g).connect(audio.destination);o.start(t);o.stop(t+len*1.8)
 })}catch{}
}
function sky(){
 const el=$('#sky');let c=el.getContext('2d');const w=innerWidth,h=innerHeight,d=Math.min(devicePixelRatio,2),mobile=w<650
 el.width=w*d;el.height=h*d;c.scale(d,d)
 let seed=444,rand=()=>((seed=seed*16807%2147483647)/2147483647)
 const grad=(g,...colors)=>{colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));return g}
 function glow(x,y,r,col){c.fillStyle=grad(c.createRadialGradient(x,y,0,x,y,r),col,'transparent');c.fillRect(x-r,y-r,r*2,r*2)}
 c.fillStyle=grad(c.createLinearGradient(0,0,0,h),'#070c2a','#1a1a5b','#5034a9','#f88dbc');c.fillRect(0,0,w,h)
 glow(.16*w,.57*h,h*.6,'#265ae6');glow(.87*w,.49*h,h*.62,'#8a34fc');glow(w*.5,h*.45,h*.48,'#14144d')
 for(let i=0;i<w*h/1500;i++){
 let x=rand()*w,y=rand()*h,r=rand()**4*1.6+.35;c.fillStyle='rgba(225,237,255,'+(.25+.75*rand())+')';c.beginPath();c.arc(x,y,r,0,7);c.fill()
 if(i%22===0){glow(x,y,12,'#a0cfff88');for(let a of [0,Math.PI/2]){c.save();c.translate(x,y);c.rotate(a);c.fillStyle='#ffffffdb';c.beginPath();c.moveTo(-6,0);c.lineTo(0,-1);c.lineTo(6,0);c.lineTo(0,1);c.fill();c.restore()}}
 }
 let stars=''
 for(let i=0;i<Math.min(56,Math.max(14,w*h/20000));i++){
 stars+='<i class="star" style="left:'+((i*67.31+4)%99)+'%;top:'+((i*43.75+9)%78)+'%;animation-duration:'+(2.6+i%6*.54)+'s;animation-delay:-'+i*.73+'s"></i>'
 }
 $('#stars').innerHTML=stars
 for(let i=0;i<10;i++)rand()
 function planet(x,y,r,warm){
 const layer=$(warm?'#amber':'#azure'),size=Math.ceil(r*(warm?4.2:3.4)),base=c
 Object.assign(layer.style,{left:x-size/2+'px',top:y-size/2+'px',width:size+'px',height:size+'px'})
 layer.width=layer.height=Math.ceil(size*d)
 c=layer.getContext('2d');c.scale(d,d);x=y=size/2
 c.save();c.translate(x,y);c.rotate(warm?-.34:.38);c.scale(r,r);glow(0,0,1.65,warm?'#ff9959':'#40dafa')
 function rings(front){for(let [a,b,col] of [[1.63,.31,'#f49b82'],[1.88,.07,'#ffdcb2'],[2,.026,'#ffbb89'],[1.39,.045,'#af7194']]){c.beginPath();c.ellipse(0,0,a,.235*a,0,front?0:Math.PI,front?Math.PI:2*Math.PI);c.lineWidth=b;c.strokeStyle=col;c.stroke()}}
 if(warm)rings(false)
 c.save();c.beginPath();c.arc(0,0,1,0,7);c.clip();c.fillStyle=warm?'#f98650':'#32cffa';c.fillRect(-1,-1,2,2)
 for(let i=0;i<70;i++){let j=rand()*2-1;c.strokeStyle=rand()>.48?'#fff5b62b':'#6e1e7928';c.lineWidth=rand()**3*.19+.005;c.beginPath();c.moveTo(-1,j);c.bezierCurveTo(-.6,j+.19,.6,j+.15,1,j);c.stroke()}
 c.fillStyle=grad(c.createRadialGradient(-.51,-.65,.05,-.5,-.6,1.64),warm?'#fff697cc':'#b9ffffcc','transparent','#431376b0','#130b4d');c.fillRect(-1,-1,2,2);c.restore()
 if(warm)rings(true);c.restore();c=base}
 planet(w*.12,h*(mobile?.73:.52),Math.min(w*.082,h*.12),false)
 planet(w*.895,h*(mobile?.204:.34),Math.min(w*(mobile?.105:.09),h*.14),true)
 for(let i=0;i<4;i++){let base=h*(.83+i*.046),step=w/34;c.beginPath();c.moveTo(0,h);for(let j=0;j<=34;j++){let x=step*j,y=base+h*(.075*Math.sin(j/34*Math.PI)-rand()*.066);c.lineTo(x,y);c.lineTo(x+step*.4,y+rand()*h*.025)}c.lineTo(w,h);c.fillStyle=['#8256c2','#563ca1','#302471','#11143f'][i];c.fill()}
}
sky();window.addEventListener('resize',sky)
const facts=['Jupiter is so big that more than 1,300 Earths could fit inside it.','Venus has a thick atmosphere that traps heat, making it hotter than Mercury.','The four inner planets have solid, rocky surfaces.','Neptune is the eighth planet from the Sun.','Earth is the only world where scientists have confirmed life so far.','All eight planets orbit the Sun.','The Great Red Spot is a storm on Jupiter that has lasted for centuries.','Iron minerals in Martian dust rust, giving Mars its red colour.','Jupiter and Saturn are gas giants. Uranus and Neptune are ice giants.','Mercury is only a little larger than Earth’s Moon.']
questions[8].optionB='Giant planets'
questions.forEach((q,i)=>q.fact=facts[i])
let deck,historyList,selected,score,choices,stage
function shuffle(a){for(let i=a.length-1;i>0;i--){let j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function show(content,style='panel'){
 main.innerHTML='<section tabindex="-1" class="'+style+'">'+content+'</section>';main.firstChild.style.outline='none';main.firstChild.focus({preventScroll:true});window.scrollTo(0,0)
}
function home(){
 document.body.classList.remove('reading');stage='home'
 show(`<div class=label>Solar System</div><h1>TRIVIA <span>QUIZ</span></h1>
 <p>10 questions &nbsp; • &nbsp; No time limit</p>
 <button id=launch class=primary onclick="start()"><svg viewBox="0 0 24 24" style="fill:currentColor"><path d="M6 4L20 12 6 20Z"/></svg>Start quiz</button>
 <div class="row best"><svg viewBox="0 0 24 24"><path d="M6 3h12v6a6 6 0 0 1-12 0ZM6 5H2q0 7 5 7M18 5h4q0 7-5 7M12 15v5M7 21h10"/></svg>Personal best &nbsp; ${best??'–'} / 10</div>`,'hero')
}
setTimeout(()=>{$('#intro').remove();home()},2000)
function popup(title,body,close='Done'){modal.innerHTML='<h2>'+title+'</h2>'+body+'<button class=primary onclick="modal.close()">'+close+'</button>';modal.showModal()}
function help(){popup('How to play','<p>Choose one of four answers. You can change your choice until you press <b>Check answer</b>.</p><p>Each correct answer earns one point. Read the explanation and move on when you’re ready.</p><p>Use A–D or 1–4 to select an answer and Enter to check it. Review all ten answers at the end.</p>','Got it')}
function settings(){popup('Settings',`<label>Sound effects<input type=checkbox ${sound?'checked':''} onchange="sound=this.checked;save('sound',sound);play([540,810])"></label><label>Reduce motion<input type=checkbox ${reduce?'checked':''} onchange="reduce=this.checked;save('reduce',reduce);document.body.classList.toggle('reduce',reduce)"></label>`)}
function quit(){popup('Leave quiz?', '<p>Your score for this round will be lost.</p><button onclick="modal.close();home()">Leave quiz</button>','Keep playing')}
function start(){play([392,523,659,784],.15);deck=shuffle([...questions]);historyList=[];score=0;ask()}
function ask(){
 document.body.classList.add('reading');stage='ask';selected=null
 let n=historyList.length,q=deck[n];choices=shuffle(['optionA','optionB','optionC','optionD'])
 show(`<div class="row spread"><button id=home aria-label="Leave quiz" onclick="quit()">‹</button><small>Question ${n+1} / 10</small><strong>★ ${score} / 10</strong></div>
 <div class=track>${deck.map((_,i)=>'<i class="'+(i<n?historyList[i].ok?'yes':'no':i===n?'now':'')+'"></i>').join('')}</div>
 <h2>${q.question}</h2><div class=options>${choices.map((key,i)=>`<button aria-pressed=false onclick="pick(${i})"><b>${'ABCD'[i]}</b>${q[key]}</button>`).join('')}</div>
 <div class=answer aria-live=polite><button class=primary disabled onclick="check()">Check answer</button></div>`)
}
function pick(i){if(stage!=='ask')return;selected=i;play([440+i*55]);[...$('.options').children].forEach((b,j)=>{b.classList.toggle('picked',i===j);b.setAttribute('aria-pressed',i===j)});$('.answer button').disabled=false}
function check(){
 if(stage!=='ask'||selected===null)return
 stage='feedback';let n=historyList.length,q=deck[n],ok=choices[selected]===q.correctOption
 historyList.push({ok,choice:q[choices[selected]]});if(ok)score++
 play(ok?[523,659,784,1047]:[330,247],.14)
 $('strong').textContent='★ '+score+' / 10';$('.track').children[n].className=ok?'yes':'no'
 ;[...$('.options').children].forEach((b,j)=>{b.disabled=true;if(choices[j]===q.correctOption){b.className='yes';b.firstChild.textContent='✓'}else if(j===selected){b.className='no';b.firstChild.textContent='✕'}})
 $('.answer').innerHTML=`<h3 style="color:${ok?'#73ffcb':'#ffbfbe'}">${ok?'Correct! +1 point':'Answer: '+q[q.correctOption]}</h3><p>${q.fact}</p><button class=primary onclick="advance()">${n===9?'See results':'Next question'} →</button>`
 $('.answer button').focus({preventScroll:true});$('.answer').scrollIntoView({block:'nearest',behavior:reduce?'instant':'smooth'})
}
function advance(){if(stage!=='feedback')return;if(historyList.length<10)ask();else finish()}
function finish(){
 document.body.classList.remove('reading');stage='done';const record=best!==null&&score>best;best=Math.max(best||0,score);save('best',best)
 play([392,494,587,784,988,1175],.19)
 show(`<small>${record?'New personal best':'Quiz complete'}</small><h2>${score===10?'Perfect score!':score>=7?'Great work!':'Keep exploring!'}</h2><div class=score>${score*10}%</div><p>${score} correct &nbsp; • &nbsp; ${10-score} missed &nbsp; • &nbsp; Best ${best}/10</p><button class=primary onclick="start()">Play again</button><br><div class=row><button onclick="review()">Review answers</button><button onclick="home()">Home</button></div>`)
 if(score>=7&&!reduce)for(let i=0;i<95;i++){let s=document.createElement('div');s.style.cssText='position:fixed;pointer-events:none;top:-18px;width:9px;height:14px;background:'+['#ffe351','#80eaff','#fa759b','#8bffbf'][i%4]+';left:'+Math.random()*100+'%';document.body.append(s);s.animate([{}, {transform:'translate('+ (Math.random()-.5)*230+'px,110vh) rotate(670deg)'}],{duration:1300+Math.random()*1400,delay:Math.random()*550}).onfinish=()=>s.remove()}
}
function review(){popup('Answer review',deck.map((q,i)=>`<div class=review>${i+1}. ${q.question}<p style="color:${historyList[i].ok?'aquamarine':'pink'}">Your answer: ${historyList[i].choice}</p>${historyList[i].ok?'':'Correct answer: '+q[q.correctOption]}<p>${q.fact}</p></div>`).join(''));modal.scrollTop=0}
document.addEventListener('keydown',e=>{
 if(modal.open||e.altKey||e.ctrlKey||e.metaKey)return
 if(e.repeat){if(e.key==='Enter')e.preventDefault();return}
 let i='abcd1234'.indexOf(e.key.toLowerCase())
 if(stage==='ask'&&i>=0)pick(i%4)
 if(e.key==='Enter'&&stage==='ask'&&selected!==null&&!e.target.closest('header,#home')){e.preventDefault();check()}
})
