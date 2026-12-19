function startTour(){
 const stops=[
  ["home",".xp-tag","Your XP","Each completed game earns 1 to 10 XP. The tour is free practice."],
  ["home",".hero .micro","Your level","The game adjusts your challenge as you play. Your level and the number of turns to remember can change separately."],
  ["home","[data-go=about]","The rules","About this game explains when to press Position, Sound or both."],
  ["home","[data-go=tutor]","Meet your tutor","Come back here whenever you want to practice again."],
  ["home","[data-go=stats]","See your progress","Open View stats to check your training history."],
  ["stats",".panel .metrics","Your training history","Here you can see your XP, completed games and personal best."],
  ["stats","[data-time='Today']","Find a time period","Switch between today, this week, this month and your full history."],
  ["home","[data-go=game]","Ready to practice?","In a real game, Play starts your round. Let’s use the same board and buttons together first."]
 ];
 let index=0,spot,box;
 sample=false;
 const controls=new AbortController();
 const bind=(event,fn)=>window.addEventListener(event,fn,{signal:controls.signal});
 function close(){
  controls.abort();box?.remove();spot?.classList.remove("spotlight");document.body.classList.remove("showGuide");
  $("#app").inert=false;$("#top").inert=false
 }
 function place(){
  const rect=spot.getBoundingClientRect(),w=box.offsetWidth,h=box.offsetHeight;
  const x=Math.min(innerWidth-w-10,Math.max(10,rect.left+rect.width/2-w/2));
  let below=innerHeight-rect.bottom>h+20;
  if(!below&&rect.top<h+20){
   below=rect.top<innerHeight/2;
   const shift=below?rect.bottom+h+24-innerHeight:rect.top-h-24;
   if(Math.abs(shift)>2)window.scrollBy(0,shift)
  }
  const anchor=spot.getBoundingClientRect();
  box.classList.toggle("below",below);
  box.style.left=x+"px";box.style.top=Math.max(8,Math.min(innerHeight-h-8,below?anchor.bottom+16:anchor.top-h-16))+"px";
  box.style.setProperty("--tip",Math.max(18,Math.min(w-28,anchor.left+anchor.width/2-x))+"px")
 }
 function show(){
  box?.remove();spot?.classList.remove("spotlight");
  const [dest,selector,title,copy]=stops[index];
  if(page!==dest)render(dest);
  spot=$(selector);
  spot.classList.add("spotlight");spot.scrollIntoView({block:"center",behavior:"instant"});
  box=document.createElement("section");box.className="guideBox";box.setAttribute("role","dialog");box.setAttribute("aria-label",title);
  box.innerHTML=`<div class="guideText"><span class="bee" aria-hidden="true"></span><div><small>Tour ${index+1} of ${stops.length}</small><h2>${title}</h2><p>${copy}</p></div></div>
  <div class="actions"><button data-quit>Exit</button>${index?'<button data-prev>Back</button>':""}<button class="primary" data-next>${index===stops.length-1?"Practice":index===4?"View stats":"Next"}</button></div>
  ${index===stops.length-1?"":'<button class="skipIntro" data-playlesson>Go to practice</button>'}`;
  document.body.append(box);
  createBee(box.querySelector(".bee"),index===0?"hello":index===stops.length-1?"happy":"point");
  box.querySelector("[data-quit]").onclick=()=>{close();render("home")};
  if(index)box.querySelector("[data-prev]").onclick=()=>{index--;show()};
  box.querySelector("[data-next]").onclick=()=>{if(index===stops.length-1)practice();else{index++;show()}};
  if(index<stops.length-1)box.querySelector("[data-playlesson]").onclick=practice;
  place();box.querySelector("[data-next]").focus({preventScroll:true})
 }
 async function practice(){
  try{await unlockVoice()}catch{box.querySelector("p").textContent="Enable browser audio to hear the spoken letters.";return}
  if(controls.signal.aborted)return;
  close();render("tutor")
 }
 document.body.classList.add("showGuide");
 $("#app").inert=true;$("#top").inert=true;
 bind("resize",place);bind("scroll",place);
 bind("keydown",e=>{if(e.key==="Escape"){close();render("home")}});
 show()
}
