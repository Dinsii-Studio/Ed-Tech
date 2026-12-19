function guidedPractice(){
 const lessons=[
  {title:"Watch and listen",n:1,steps:[[0,"K"]],hint:"Remember the lit square and the letter K. The first turn is for remembering.",target:"board"},
  {title:"Same square",n:1,steps:[[0,"K"],[0,"R"]],hint:"The letter changed. The square stayed in the same place. Tap Position."},
  {title:"Same letter",n:1,steps:[[0,"R"],[7,"R"]],hint:"You heard R twice. The square moved. Tap Sound."},
  {title:"A double match",n:1,steps:[[7,"R"],[7,"R"]],hint:"The square and R both repeated. Tap both buttons in either order."},
  {title:"Let it pass",n:1,steps:[[7,"R"],[2,"H"]],hint:"Both clues changed. Leave both buttons alone until the bar runs out."},
  {title:"Look back two turns",n:2,steps:[[6,"K"],[4,"H"],[6,"L"]],hint:"Compare with the first turn. Skip the middle one. Which clue repeated?"},
  {title:"Look back three turns",n:3,steps:[[0,"R"],[4,"K"],[8,"H"],[6,"R"]],hint:"Compare with the first turn. Skip the two in between. Which clue repeated?"}
 ];
 const play=$("play"),status=$("status"),panel=document.querySelector(".card");
 document.body.classList.add("guided");
 document.querySelector(".edition").textContent="Tutor";
 document.querySelector("header").insertAdjacentHTML("beforeend",'<button id="leave" class="quiet">Exit tour</button>');
 document.querySelector(".level").textContent="1-back";
 $("start").hidden=true;
 $("pause").hidden=false;
 $("menu").querySelector("p").textContent="Play restarts this example. You can switch the feedback sounds on or off here.";
 $("exit").textContent="Exit tour";
 $("cue").hidden=true;
 status.innerHTML='<span class="bee" aria-hidden="true"></span><div><b id="topic"></b><div id="say"></div></div>';
 play.insertAdjacentHTML("beforeend",`<div class="lessonNav"><button class="quiet" id="backStep">Back</button><button class="quiet" id="repeat">↻ Replay</button><button id="advance" class="primary">Next</button></div>`);
 const react=parent.createBee(status.querySelector(".bee"));
 const say=text=>{$("say").textContent=text};
 const level=document.querySelector(".level");
 let lesson=0,stageName="",pending,selected,expected,quiz=0,correctTurns=0,failed=false;
 const timed=[[1,"K"],[1,"H"],[5,"H"],[8,"R"],[8,"R"]];
 const highlight=(...ids)=>{
  panel.querySelectorAll(".lit").forEach(el=>el.classList.remove("lit"));
  for(const id of ids)$(id).classList.add("lit")
 };
 function clear(){
  clearTimeout(pending);clearTimeout(fade);parent.stopLetter();highlight();
  document.body.classList.remove("good","bad");
  $("progress").style.transition="none";
  $("progress").style.width="0%";
  selected=new Set();buttons(false);
  for(const k of lanes)$(k).setAttribute("aria-pressed","false")
 }
 function wait(ms,fn){clearTimeout(pending);pending=setTimeout(fn,ms)}
 function mark(ok,text,miss=false){
  react(ok?"happy":"think");
  clearTimeout(fade);
  document.body.classList.remove("good","bad");
  document.body.classList.add(ok?"good":"bad");say(text);
  playTone(ok?[620,820]:miss?[265,200,155]:[220,160]);
  fade=setTimeout(()=>document.body.classList.remove("good","bad"),540)
 }
 function showClue(pair){
  board(pair[0]);parent.sayLetter(pair[1]);react(lesson===0?"hello":"listen")
 }
 function matches(a,b){
  return lanes.filter((key,i)=>a[i]===b[i])
 }
 function countDown(ms){
  const bar=$("progress");bar.style.transition="none";bar.style.width="100%";
  bar.getBoundingClientRect();
  bar.style.transition=`width ${ms}ms linear`;bar.style.width="0%"
 }
 function finishStep(){
  stageName="done";buttons(false);highlight();
  $("advance").hidden=false;$("advance").textContent=lesson===lessons.length-1?"Try a round":"Next";
  $("progress").style.width="100%";
  $("advance").focus({preventScroll:true})
 }
 function showStep(){
  clear();stageName="watch";paused=false;
  play.hidden=false;$("end").hidden=true;
  const item=lessons[lesson];
  $("topic").textContent=item.title;
  level.textContent=item.n+"-back";
  $("round").textContent=`Lesson ${lesson+1} of ${lessons.length}`;
  $("backStep").disabled=lesson===0;$("advance").hidden=true;
  $("repeat").textContent="↻ Replay";
  let i=0;
  function reveal(){
   const pair=item.steps[i];showClue(pair);
  if(lesson===0){finishStep();highlight("board");say(item.hint);return}
   if(i<item.n){
    say(i===0?`Remember ${pair[1]} and the square. Watch for ${item.n===1?"the next turn":"turn "+(item.n+1)}.`:`Turn ${i+1}. Keep the first pair in mind.`);
    $("progress").style.width=(i+1)/(item.n+1)*100+"%";
    i++;wait(1400,()=>{board(null);wait(300,reveal)});return
   }
   expected=matches(item.steps[0],pair);
   stageName="respond";buttons(true);say(item.hint);
   if(lesson<=3){highlight(...expected);react("point")}else react("focus");
   if(!expected.length){
    countDown(3000);wait(3000,()=>{mark(true,"Exactly. When neither clue matches, just wait.");finishStep()})
   }
  }
  reveal()
 }
 function practiceAnswer(key){
  if(stageName!=="respond"||paused||selected.has(key))return;
  if(!expected.includes(key)){
   if(!expected.length){
    stageName="retry";buttons(false);mark(false,"Both clues changed. Try again and let this turn pass.");wait(1600,showStep);return
   }
   mark(false,key==="sound"?"The letter changed. Check the square.":"The square moved. Listen for the same letter.");
   highlight(...expected.filter(k=>!selected.has(k)));return
  }
  selected.add(key);$(key).disabled=true;$(key).setAttribute("aria-pressed","true");
  const left=expected.filter(k=>!selected.has(k));
  if(left.length){mark(true,"Yes! Now tap "+(left[0]==="sound"?"Sound.":"Position."));highlight(...left);return}
  mark(true,expected.length===2?"You caught both matches!":key==="sound"?"Correct. The letter repeated.":"Correct. The square repeated.");
  finishStep()
 }
 function startMini(){
  clear();quiz=0;correctTurns=0;paused=false;play.hidden=false;$("end").hidden=true;
  level.textContent="1-back";$("advance").hidden=true;$("backStep").disabled=false;
  $("repeat").textContent="Restart";miniTurn()
 }
 function miniTurn(){
  clear();failed=false;stageName="mini";
  $("round").textContent=`Practice ${quiz+1} of ${timed.length}`;
  $("topic").textContent=quiz===0?"Your turn":"What matches?";
  say(quiz===0?"Remember this pair. Compare each new turn with the last one.":"Tap each repeat. If neither repeats, wait.");
  showClue(timed[quiz]);expected=quiz?matches(timed[quiz-1],timed[quiz]):[];
  buttons(quiz>0);countDown(2550);
  wait(2550,()=>{
   stageName="gap";buttons(false);board(null);
   const missing=expected.filter(k=>!selected.has(k));
   if(missing.length)mark(false,"Missed "+missing.join(" and ")+".",true);
   else if(quiz&&!failed){correctTurns++;if(!expected.length)mark(true,"Good wait. Neither repeated.")}
   quiz++;wait(450,quiz===timed.length?summary:miniTurn)
  })
 }
 function summary(){
  clear();stageName="summary";play.hidden=true;$("end").hidden=false;
  $("end").innerHTML=`<h2>Practice complete</h2><strong>${correctTurns} / 4</strong><p>turns with both decisions correct</p><p>${correctTurns===4?"You caught every clue.":"You can repeat this round at any time."} Only real games update your level and XP.</p><p>In a game, use Pause to take a break. After the round, compare your results with your last game.</p><button id="real" class="primary">Play the real game</button><button id="retryMini" class="quiet">Practice again</button><button id="homeTour" class="quiet">Home</button>`;
  $("end").insertAdjacentHTML("afterbegin",'<span class="bee finale" aria-hidden="true"></span>');
  parent.createBee($("end").querySelector(".bee"),correctTurns>=3?"happy":"hello");
  $("real").onclick=()=>parent.playAfterTour();
  $("retryMini").onclick=startMini;$("homeTour").onclick=leave;
  $("real").focus({preventScroll:true})
 }
 function press(key){
  if(paused||$(key).disabled||selected.has(key))return;
  if(stageName!=="mini"){practiceAnswer(key);return}
  selected.add(key);$(key).disabled=true;$(key).setAttribute("aria-pressed","true");
  if(expected.includes(key))mark(true,"Correct "+key+" match.");
  else{failed=true;mark(false,key==="sound"?"The letter changed.":"The square moved.")}
 }
 function mini(){return stageName==="mini"||stageName==="gap"}
 function pauseLesson(){
  if(paused||stageName==="summary")return;
  paused=true;clear();board(null);
  $("menu").querySelector("p").textContent=mini()?"Play restarts the short practice round.":"Play restarts this example. Feedback sounds can be switched off here.";
  $("menu").showModal();$("resume").focus()
 }
 function resumeLesson(){$("menu").close();if(mini())startMini();else showStep()}
 function leave(){clear();parent.leaveTraining()}
 $("leave").onclick=leave;$("exit").onclick=leave;$("pause").onclick=pauseLesson;
 $("resume").onclick=resumeLesson;$("menu").oncancel=e=>{e.preventDefault();resumeLesson()};
 $("mute").textContent=enabled?"Feedback sounds on":"Feedback sounds off";$("mute").setAttribute("aria-pressed",enabled);
 $("mute").onclick=()=>{enabled=!enabled;$("mute").textContent=enabled?"Feedback sounds on":"Feedback sounds off";$("mute").setAttribute("aria-pressed",enabled)};
 $("backStep").onclick=()=>{if(!mini())lesson=Math.max(0,lesson-1);showStep()};
 $("repeat").onclick=()=>{if(mini())startMini();else showStep()};
 $("advance").onclick=()=>{if(lesson===lessons.length-1)startMini();else{lesson++;showStep()}};
 for(const k of lanes)$(k).onclick=()=>press(k);
 document.addEventListener("visibilitychange",()=>{if(document.hidden)pauseLesson()});
 document.addEventListener("keydown",e=>{
  if(e.repeat||e.altKey||e.ctrlKey||e.metaKey||paused)return;
  const key=e.key.toLowerCase();
  if(key==="escape"){e.preventDefault();pauseLesson()}
  if(key==="p"||key==="s")press(key==="p"?"position":"sound")
 });
 showStep();window.focus()
}
