/* Role workspaces for Dinsii Studio CMS. Loaded after the CMS script's globals exist (called from WS.install()).
   PROTOTYPE ONLY: role comes from the URL / sessionStorage and the checks below only shape the UI.
   Real authorization must happen on the server (Supabase Auth + Row Level Security). */
const WS=(()=>{
  const MAP={ce:'ce',sa:'sa',mn:'mn'},TAG={ce:'Content Manager',sa:'Super Admin',mn:'Admin / Mentor'};
  const S0={q:'',a:'all',b:'all',s:'name',st:'all'};let S={...S0},last='';
  const demo='<span class="bd rev">Demo data</span>',bad='color:#d4533f;border-color:currentColor';
  const att=c=>c==='p'?'<span class="bd pub">Present</span>':c==='a'?`<span class="bd" style="${bad}">Absent</span>`:'<span class="bd">Not marked</span>';
  const bar=p=>`<div class="pbar" title="${p}%"><i style="width:${p}%"></i></div>`;
  const ap=s=>DD.pct(s.att.filter(x=>x==='p').length,s.att.filter(x=>x!=='n').length);
  const xp14=s=>DD.sum(s.xp),qa=s=>Math.round(DD.avg(s.quiz));
  const stBd=s=>`<span class="bd ${s==='Active'||s==='On track'?'pub':s==='Paused'||s==='Invited'||s==='Needs support'?'rev':''}" ${s==='At risk'?`style="${bad}"`:''}>${esc(s)}</span>`;
  const mine=()=>role==='mn'?DD.students.filter(s=>s.mentor===DD.demoMentor):DD.students;
  const canSee=id=>{const s=DD.student(id);return !!s&&(role==='sa'||(role==='mn'&&s.mentor===DD.demoMentor))};
  /* dk (optional): makes the card a Super Admin dashboard drill-down (see DRILL below). Cards without it stay informational. */
  const kpi=(l,v,sub,dk)=>`<div class="cd ws-k${dk?' ws-kl':''}"${dk?` data-dk="${dk}" role="button" tabindex="0" aria-label="${l}: ${v}. Open details"`:''}><div class="eb">${l}</div><b>${v}</b><small>${sub||''}</small></div>`;
  const trows=(h,r)=>`<div class="cd tw"><table class="tb"><thead><tr>${h.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${r.map(x=>`<tr class="wsr" tabindex="0" data-ws="${x[0]}">${x[1].map(c=>`<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const empty=t=>`<div class="cd emp"><h3 style="font:400 28px 'Instrument Serif'">${t}</h3><p class="lead" style="margin:6px auto">Try a different search or filter.</p></div>`;
  const sq=s=>`<div class="ws-sq" role="img" aria-label="Attendance, last ${DD.DAYS} days">${s.att.map((c,i)=>`<i class="${c}" title="${DD.dayLabel(i)}: ${c==='p'?'Present':c==='a'?'Absent':'Not marked'}"></i>`).join('')}</div>`;
  const trend=(v,l)=>`<div class="bars" style="height:170px">${v.map((x,i)=>`<div title="${DD.dayLabel(i)}: ${x}%"><em>${x}</em><i style="height:${Math.max(4,x)*.76}%;animation-delay:${i*40}ms"></i><span>${i%3===0?DD.dayLabel(i).replace(/ .*/,''):''}</span></div>`).join('')}</div>`;
  const rs=()=>{if(last!==view){S={...S0};last=view}};
  /* ---------- Super Admin dashboard drill-downs ----------
     Each clickable dashboard card opens an existing Super Admin view with a filter applied.
     drill holds the view opened from the dashboard; it adds a "Back to dashboard" button there and is cleared on any other navigation. */
  let drill=null;
  const DRILL={
    students:{v:'allstu',S:{}},
    mentors:{v:'staff',stf:'mn'},
    content:{v:'staff',stf:'ce'},
    batches:{v:'batches'},
    present:{v:'attendance',S:{a:'p'}},
    absent:{v:'attendance',S:{a:'a'}}};
  function openDrill(k){const d=DRILL[k];if(!d||role!=='sa')return;
    if(d.S){S={...S0,...d.S};last=d.v}
    if(d.stf)stf=d.stf;
    drill=d.v;go(d.v)}
  const backBar=()=>drill&&drill===view?`<button class="bt o" data-v="dashboard" style="margin:0 0 18px">← Back to dashboard</button>`:'';

  /* ---------- shared sections ---------- */
  function attSec(list,showBatches){const t=DD.stats(list);
    return `<div class="cd"><div class="ch"><h3>Attendance today</h3>${demo}</div>
    <div class="stk" role="img" aria-label="${t.present} present, ${t.absent} absent, ${t.notMarked} not marked"><i style="flex:${t.present};background:var(--ok)"></i><i style="flex:${t.absent};background:#d4533f"></i><i style="flex:${t.notMarked};background:var(--ln)"></i></div>
    <p class="note" style="margin-top:10px">${t.present} present · ${t.absent} absent · ${t.notMarked} not marked · <b>${t.attPct}%</b> of marked students</p>
    <div class="ch" style="margin-top:22px"><h3>14-day trend</h3></div>${trend(DD.trend(list))}
    ${showBatches?`<div class="ch" style="margin-top:22px"><h3>By batch</h3></div>${DD.batches.map(b=>{const x=DD.stats(DD.students.filter(s=>s.batch===b.id));return `<div class="dr"><span>${b.id}</span>${bar(x.attPct)}<b>${x.attPct}%</b></div>`}).join('')}`:''}</div>`}
  function progSec(list){const t=DD.stats(list),imp=list.filter(s=>DD.avg(s.quiz.slice(-2))>DD.avg(s.quiz.slice(0,4))+5).length,na=list.filter(s=>DD.attn(s).length).length;
    return `<div class="cd"><div class="ch"><h3>Learning progress</h3>${demo}</div>
    <div class="dr"><span>Completion</span>${bar(t.progress)}<b>${t.progress}%</b></div><div class="dr"><span>Avg quiz</span>${bar(t.avgQuiz)}<b>${t.avgQuiz}%</b></div>
    <div class="dr"><span>Daily goal</span>${bar(DD.pct(list.filter(s=>s.lessons[DD.T]>=DD.goal).length,list.length))}<b>${list.filter(s=>s.lessons[DD.T]>=DD.goal).length}</b></div>
    <p class="note">Avg XP (14 days) ${t.avgXp} · lessons today ${t.lessonsToday} · <b>${imp}</b> improving · <b>${na}</b> need attention</p>
    <div class="ch" style="margin-top:20px"><h3>XP earned by day</h3></div>${(()=>{const v=Array.from({length:DD.DAYS},(_,d)=>DD.sum(list.map(s=>s.xp[d]))),m=Math.max(...v,1);return trend(v.map(x=>Math.round(x/m*100)))})()}</div>`}
  /* take=true only on Admin / Mentor → My Students: adds the ACTION column with a Take Attention button per student. */
  function attnSec(take){const need=mine().map(s=>[s,DD.attn(s)]).filter(o=>o[1].length);take=take&&role==='mn';
    return `<div class="cd" style="margin-top:16px"><div class="ch"><h3>Students needing attention</h3><small class="note" style="margin:0">Low attendance (&lt; 60%), daily goal missed, quiz decline, or inactive 3+ days</small></div>${need.length?(take?'<div class="ws-ah"><span>Student</span><span>Action</span></div>':'')+need.map(([s,f])=>`<div class="li${take?' ws-al':''}" data-ws="stu:${s.id}" tabindex="0" style="cursor:pointer"><div><b>${esc(s.name)}</b><small>${f.map(esc).join(' · ')}</small></div>${take?`<button class="bt o" data-ta="${s.id}" aria-label="Take attention for ${esc(s.name)}">Take Attention</button>`:''}</div>`).join(''):'<p class="note">Nobody needs attention today.</p>'}</div>`}

  /* ---------- tables ---------- */
  function stuTable(){const L=mine().filter(s=>(!S.q||(s.name+s.id).toLowerCase().includes(S.q.toLowerCase()))&&(S.b==='all'||s.batch===S.b)&&(S.a==='all'||s.att[DD.T]===S.a)&&(S.st==='all'||(S.st==='low'?s.progress<60:s.progress>=60)));
    const K={name:(a,b)=>a.name.localeCompare(b.name),progress:(a,b)=>b.progress-a.progress,att:(a,b)=>ap(b)-ap(a),xp:(a,b)=>xp14(b)-xp14(a),quiz:(a,b)=>qa(b)-qa(a)};L.sort(K[S.s]);
    if(!L.length)return empty('No students match');
    const sa=role==='sa',ct=role==='mn'&&view==='mystu',sc=sa&&view==='allstu';return `<p class="note" style="margin:0 0 10px">${L.length} students · ${demo}</p>`+trows(['Student','ID',...(sa?['Batch','Mentor']:[]),'Today','Progress','Lessons','XP','Quiz','Last active',...(sa?['Status']:[]),...(ct||sc?['Contact']:[])],
      L.map(s=>['stu:'+s.id,[`<b>${esc(s.name)}</b>`,s.id,...(sa?[s.batch,esc(DD.mentor(s.mentor).name)]:[]),att(s.att[DD.T]),`<div style="min-width:90px">${bar(s.progress)}<small>${s.progress}%</small></div>`,DD.sum(s.lessons),xp14(s),qa(s)+'%',esc(s.lastActive),...(sa?[stBd(s.status)]:[]),
      ...(ct?[`<button class="bt o ws-cb" data-ct="${s.id}" aria-label="Contact details for ${esc(s.name)}">${CI.phone}Contact</button>`]:[]),
      ...(sc?[`<button class="bt o ws-cb" data-sc="${s.id}" aria-label="View contact for ${esc(s.name)}">${CI.phone}View contact</button>`]:[])]]))}
  function admTable(){const L=DD.mentors.map(m=>({m,x:DD.mStats(m)})).filter(o=>(!S.q||(o.m.name+o.m.email).toLowerCase().includes(S.q.toLowerCase()))&&(S.st==='all'||o.m.status===S.st));
    const K={name:(a,b)=>a.m.name.localeCompare(b.m.name),students:(a,b)=>b.x.total-a.x.total,att:(a,b)=>b.x.attPct-a.x.attPct,progress:(a,b)=>b.x.progress-a.x.progress};L.sort(K[S.s]);
    if(!L.length)return empty('No admins match');
    return trows(['Admin / mentor','Email','Batch','Students','Present','Absent','Attendance','Progress','Status','Contact'],L.map(o=>['adm:'+o.m.id,[`<b>${esc(o.m.name)}</b>`,esc(o.m.email),o.x.batch.id,o.x.total,o.x.present,o.x.absent,o.x.attPct+'%',`<div style="min-width:90px">${bar(o.x.progress)}<small>${o.x.progress}%</small></div>`,stBd(o.m.status),
      `<button class="bt o ws-cb" data-ac="${o.m.id}" aria-label="View contact for ${esc(o.m.name)}">${CI.phone}View contact</button>`]]))}
  const sel=(k,o)=>`<select data-wf="${k}" aria-label="${k}">${o.map(x=>`<option value="${x[0]}" ${S[k]===x[0]?'selected':''}>${x[1]}</option>`).join('')}</select>`;
  const ctl=(ph_,html)=>`<div class="ws-c"><input id="wq" data-wf="q" placeholder="${ph_}" value="${esc(S.q)}" aria-label="${ph_}">${html}</div>`;

  /* ---------- sheets ---------- */
  const shell=(eb,t,sub,body)=>{$('#ov').innerHTML=`<div class="scr" data-x></div><div class="sh" role="dialog" aria-label="${esc(t)}"><div style="display:flex;justify-content:space-between;gap:10px;align-items:start"><div class="eb">${eb}</div><button class="bt o" data-x style="padding:4px 12px" aria-label="Close">✕</button></div><h2 style="font-size:40px;line-height:1.05">${esc(t)}</h2><p class="lead" style="font-size:14px;margin:8px 0 18px">${sub}</p>${body}</div>`};
  function stuSheet(id){if(!canSee(id))return toast('Your role can’t open that student');const s=DD.student(id),b=DD.batch(s.batch),m=DD.mentor(s.mentor),fl=DD.attn(s);
    shell(`${s.id} · ${b.name}`,s.name,`Mentor: ${esc(m.name)} · Last active ${esc(s.lastActive)} · ${demo}`,
    `<div class="ws-g">${kpi('Attendance',ap(s)+'%','14 days')}${kpi('Progress',s.progress+'%','overall')}${kpi('XP',xp14(s),'14 days')}${kpi('Avg quiz',qa(s)+'%',s.quiz.length+' quizzes')}</div>
    ${fl.length?`<div class="cd" style="padding:16px;margin:14px 0"><div class="eb">Needs attention</div>${fl.map(f=>`<div>• ${esc(f)}</div>`).join('')}</div>`:''}
    <div class="eb" style="margin-top:18px">Attendance history</div>${sq(s)}
    <div class="eb" style="margin-top:18px">Quiz performance</div><div class="ws-q">${s.quiz.map((v,i)=>`<div title="Quiz ${i+1}: ${v}%"><i style="height:${v}%"></i><span>${v}</span></div>`).join('')}</div>
    <div class="eb" style="margin:18px 0 6px">Lessons and XP, last 7 days</div>${trows(['Day','Attendance','Lessons','XP'],s.att.slice(-7).map((c,i)=>{const d=DD.DAYS-7+i;return ['',[DD.dayLabel(d),att(c),s.lessons[d],s.xp[d]]]})).replace(/ tabindex="0" data-ws=""/g,'').replace(/wsr/g,'')}`)}
  /* ---------- contact popup (Admin / Mentor → My Students) ----------
     Reads only DD.student / DD.profile / DD.rank, so a backend can supply the same shapes later. */
  const CI={phone:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>',
    chat:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.5L3 21l1.9-5.7A8.4 8.4 0 1 1 21 11.5z"/></svg>'};
  const digits=p=>String(p||'').replace(/\D/g,'');
  const telHref=p=>'tel:+'+digits(p),waHref=p=>'https://wa.me/'+digits(p);   // wa.me wants country code + number, digits only
  function mentorNote(s,p,r){const f=s.name.split(' ')[0],sub=[...p.subjects].sort((a,b)=>b.pct-a.pct),top=sub.slice(0,2),low=sub[sub.length-1],a=ap(s),
      d=DD.avg(s.quiz.slice(-2))-DD.avg(s.quiz.slice(0,4)),qt=d>5?'quiz scores are improving':d<-8?'quiz scores have dipped recently':'quiz scores are steady';
    return `${f} is strongest in ${top[0].name} (${top[0].pct}%) and ${top[1].name} (${top[1].pct}%). `+
      (low.pct<60?`${low.name} (${low.pct}%) needs focused practice. `:`${low.name} (${low.pct}%) is the area with the most room to grow. `)+
      `Attendance is ${a}% over ${DD.DAYS} days and ${qt}. `+
      (a<60?`Low attendance is the main concern; a check-in with parents would help ${f} attend regularly and build on ${s.progress}% lesson completion.`
       :s.progress>=75?`With ${s.progress}% of lessons complete and rank ${r.rank} of ${r.total}, ${f} is well ahead; keep the challenge level up.`
       :s.progress>=60?`At ${s.progress}% lesson completion ${f} is on track; regular revision will lift the weaker subject.`
       :`At ${s.progress}% lesson completion ${f} is behind the batch; a short daily lesson goal and a check-in with parents would help.`)}
  function contactSheet(id){if(!canSee(id))return toast('Your role can’t open that student');const s=DD.student(id),p=DD.profile(id),r=DD.rank(id);
    if(!p)return toast('No contact details for this student yet');
    const lp=DD.pct(p.lessonsDone,p.lessonsTotal),q=r.rank/r.total,rl=q<=.25?'Top quarter':q<=.5?'Upper half':q<=.75?'Lower half':'Bottom quarter';
    const card=(lbl,name,phone,act)=>`<div class="ws-cc"><div class="eb">${lbl}</div>${name?`<b>${esc(name)}</b>`:''}<small>${esc(phone)}</small>${act}</div>`;
    const call=ph_=>`<a class="bt o" href="${telHref(ph_)}">${CI.phone}Call</a>`;
    $('#ov').innerHTML=`<div class="ws-cm" data-x><div class="ws-cm-b" role="dialog" aria-modal="true" aria-labelledby="ws-cm-t">
      <div class="ws-cm-h"><div><div class="eb">Contact · ${s.id}</div><h2 id="ws-cm-t">${esc(s.name)}</h2></div><div style="display:flex;gap:8px;align-items:center">${demo}<button class="bt o" data-x style="padding:4px 12px" aria-label="Close">✕</button></div></div>
      <div class="ws-cm-s"><div class="eb">Parent contact</div><div class="ws-cg ws-ct">
        ${card("Father",p.father.name,p.father.phone,call(p.father.phone))}
        ${card("Mother",p.mother.name,p.mother.phone,call(p.mother.phone))}
        ${card('WhatsApp · '+p.whatsapp.of,'',p.whatsapp.phone,`<a class="bt o" href="${waHref(p.whatsapp.phone)}" target="_blank" rel="noopener noreferrer">${CI.chat}Open WhatsApp</a>`)}
      </div></div>
      <div class="ws-cm-s"><div class="eb">Student</div><dl class="ws-dl">
        <div><dt>Name</dt><dd>${esc(s.name)}</dd></div><div><dt>Student ID</dt><dd>${s.id}</dd></div><div><dt>School</dt><dd>${esc(p.school)}</dd></div><div><dt>Class</dt><dd>${esc(p.cls)}</dd></div><div><dt>Board</dt><dd>${esc(p.board)}</dd></div>
      </dl></div>
      <div class="ws-cm-s"><h3 class="ws-cm-h3">Student Performance Overview</h3>
        <div class="eb" style="margin-top:10px">Subject performance</div>${p.subjects.map(x=>`<div class="dr"><span>${esc(x.name)}</span>${bar(x.pct)}<b>${x.pct}%</b></div>`).join('')}
        <div class="ws-cg" style="margin-top:14px">
          <div class="ws-cc"><div class="eb">Lessons</div><b class="ws-n">${lp}%</b><small>${p.lessonsDone} of ${p.lessonsTotal} completed</small>${bar(lp)}</div>
          <div class="ws-cc"><div class="eb">Quizzes</div><b class="ws-n">${qa(s)}%</b><small>${p.quizAttempted} attempted · ${p.quizCompleted} completed</small>${bar(qa(s))}</div>
          <div class="ws-cc"><div class="eb">Batch rank</div><b class="ws-n">#${r.rank}<span> of ${r.total}</span></b><small>${rl}</small>${bar(Math.round((r.total-r.rank+1)/r.total*100))}</div>
        </div>
        <div class="eb" style="margin-top:16px">Mentor’s overview</div><p class="ws-mo">${esc(mentorNote(s,p,r))}</p>
      </div>
      <p class="note" style="margin:4px 0 0">Demo numbers (+91 00000 …) are placeholders and can’t reach anyone. Real parent numbers will come from the backend.</p>
    </div></div>`;
    $('#ov').querySelector('.ws-cm-h button[data-x]')?.focus()}
  /* ---------- take attention popup (Admin / Mentor → My Students → Students needing attention) ----------
     Reads DD.student / DD.profile / DD.attnDetail; the message goes to the parent's WhatsApp number via wa.me?text=. */
  const WARN='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>';
  function attnMessage(s,p,R){const f=s.name.split(' ')[0],to=p.whatsapp.of==='Mother'?p.mother.name:p.father.name,has=t=>R.find(r=>r.type===t);
    const line={attendance:r=>`Attendance: ${f} has had low attendance recently (${r.attPct}% over the last ${r.days} days${r.inactiveDays?`, with no attendance in the last ${r.inactiveDays} days`:''}). Regular attendance makes sure ${f} does not miss important learning activities.`,
      goals:r=>`Daily learning goals: ${f} has not been consistently completing the daily goal of ${r.goal} lessons (${r.doneToday} of ${r.goal} today; goal missed on ${r.missedDays} of the last ${r.days} days). A regular learning routine at home would help a lot.`,
      academic:r=>`Academic performance: ${f}'s recent quiz scores have dropped (from about ${r.quizEarly}% to ${r.quizRecent}%), and ${r.subject} (${r.subjectPct}%) needs extra practice. ${r.lessonsLeft} lessons are still to be completed.`};
    let body;
    if(R.length===1){const r=R[0];
      body=r.type==='attendance'?`We would like to bring to your attention that ${s.name} has had low attendance recently (${r.attPct}% over the last ${r.days} days).\n\nWe kindly request your support in encouraging regular attendance so that your child does not miss important learning activities.`
        :r.type==='goals'?`We noticed that ${s.name} has not been consistently completing their daily learning goals (goal missed on ${r.missedDays} of the last ${r.days} days).\n\nWe encourage your support in helping your child maintain a regular learning routine. Together, we can help improve their learning progress.`
        :`We noticed that ${s.name}'s recent quiz scores have dropped (from about ${r.quizEarly}% to ${r.quizRecent}%), and ${r.subject} needs extra practice.\n\nWe encourage your support in helping your child revise regularly and complete the remaining lessons. Together, we can help improve their learning progress.`}
    else body=`We would like to bring a few things to your attention regarding ${s.name}:\n\n${R.map(r=>'• '+line[r.type](r)).join('\n\n')}\n\nWe kindly request your support at home. Together, we can help ${f} get back on track.`;
    return `Hello ${to},\n\n${body}\n\nPlease feel free to contact us if you would like to discuss this further.\n\nRegards,\nDinsii Academic Team`}
  function attnSheet(id){if(!canSee(id))return toast('Your role can’t open that student');const s=DD.student(id),p=DD.profile(id),R=DD.attnDetail(id);
    if(!p)return toast('No contact details for this student yet');
    const fact=(k,v)=>`<div><dt>${k}</dt><dd>${v}</dd></div>`;
    const detail={attendance:r=>fact('Attendance',r.attPct+'%')+fact('Absent days',`${r.absentDays} of ${r.days}`)+fact('Concern',esc(r.concern)),
      goals:r=>fact('Daily goal',r.goal+' lessons')+fact('Completed today',r.doneToday)+fact('Remaining today',r.remaining)+fact('Days goal missed',`${r.missedDays} of ${r.days}`),
      academic:r=>fact('Weakest subject',`${esc(r.subject)} · ${r.subjectPct}%`)+fact('Quiz performance',`${r.quizAvg}% avg · ${r.quizEarly}% → ${r.quizRecent}%`)+fact('Incomplete lessons',`${r.lessonsLeft} of ${r.lessonsTotal}`)};
    const ppl=[['Father',p.father],['Mother',p.mother]],prim=p.whatsapp.of==='Mother'?1:0,msg=attnMessage(s,p,R);
    $('#ov').innerHTML=`<div class="ws-cm" data-x><div class="ws-cm-b" role="dialog" aria-modal="true" aria-labelledby="ws-cm-t">
      <div class="ws-cm-h"><div><div class="eb">Take attention · ${s.id}</div><h2 id="ws-cm-t">${esc(s.name)}</h2></div><div style="display:flex;gap:8px;align-items:center">${demo}<button class="bt o" data-x style="padding:4px 12px" aria-label="Close">✕</button></div></div>
      <div class="ws-cm-s"><h3 class="ws-cm-h3">Student attention details</h3>
        <dl class="ws-dl" style="margin-top:10px">${fact('Name',esc(s.name))}${fact('Student ID',s.id)}${fact('Class',esc(p.cls)+' · '+esc(p.board))}${fact('School',esc(p.school))}</dl>
        <div class="eb" style="margin-top:16px">Reasons for attention · ${R.length}</div>
        ${R.length?R.map(r=>`<div class="ws-ar"><div class="ws-ar-t">${WARN}<b>${r.title}</b></div><dl class="ws-dl">${detail[r.type](r)}</dl></div>`).join(''):'<p class="note" style="margin:0">No open concerns for this student today.</p>'}
      </div>
      <div class="ws-cm-s"><h3 class="ws-cm-h3">Parent contact information</h3><div class="ws-cg ws-ct" style="margin-top:10px">
        ${ppl.map(([l,x])=>`<div class="ws-cc"><div class="eb">${l}</div><b>${esc(x.name)}</b><small>${esc(x.phone)}</small></div>`).join('')}
        <div class="ws-cc"><div class="eb">Primary WhatsApp · ${p.whatsapp.of}</div><small>${esc(p.whatsapp.phone)}</small></div>
      </div></div>
      <div class="ws-cm-s"><h3 class="ws-cm-h3">Contact actions</h3>
        <div class="ws-ca"><label class="eb" for="ws-ta-who" style="margin:0">Call</label>
          <select id="ws-ta-who" aria-label="Parent to call">${ppl.map(([l,x],i)=>`<option value="${esc(x.phone)}" ${i===prim?'selected':''}>${l} · ${esc(x.name)}</option>`).join('')}</select>
          <a class="bt o" id="ws-ta-call" href="${telHref(ppl[prim][1].phone)}">${CI.phone}Call Parent</a></div>
        <label class="eb" for="ws-ta-msg" style="display:block;margin:16px 0 6px">WhatsApp message · review and edit before sending</label>
        <textarea id="ws-ta-msg" rows="9">${esc(msg)}</textarea>
        <div class="ws-ca" style="margin-top:10px"><small class="note" style="margin:0;flex:1">Opens WhatsApp to ${esc(p.whatsapp.phone)} with this message filled in. Nothing is sent until you press send in WhatsApp.</small>
          <a class="bt" id="ws-ta-wa" target="_blank" rel="noopener noreferrer" href="${waHref(p.whatsapp.phone)}?text=${encodeURIComponent(msg)}">${CI.chat}Send WhatsApp Message</a></div>
      </div>
      <p class="note" style="margin:4px 0 0">Demo numbers (+91 00000 …) are placeholders and can’t reach anyone. Real parent numbers will come from the backend.</p>
    </div></div>`;
    const who=$('#ws-ta-who'),ta=$('#ws-ta-msg'),wa=$('#ws-ta-wa');
    who.onchange=()=>{$('#ws-ta-call').href=telHref(who.value)};
    ta.oninput=()=>{wa.href=waHref(p.whatsapp.phone)+'?text='+encodeURIComponent(ta.value)};
    $('#ov').querySelector('.ws-cm-h button[data-x]')?.focus()}
  function admSheet(id){if(role!=='sa')return toast('Only a super admin can open admin details');const m=DD.mentor(id),x=DD.mStats(m);
    shell(`${m.id} · ${x.batch.id}`,m.name,`${esc(m.email)} · ${esc(x.batch.name)} · ${demo}`,
    `<div class="ws-g">${kpi('Students',x.total)}${kpi('Present today',x.present)}${kpi('Absent today',x.absent)}${kpi('Attendance',x.attPct+'%')}${kpi('Progress',x.progress+'%')}${kpi('Lessons today',x.lessonsToday)}</div>
    <p class="note">Performance status: ${stBd(x.status)} (attendance ≥ 80% and progress ≥ 65% is on track; attendance ≥ 65% needs support; below that is at risk)</p>
    <div class="eb" style="margin:16px 0 6px">Assigned students</div>${trows(['Student','Today','Progress'],x.students.map(s=>['stu:'+s.id,[esc(s.name),att(s.att[DD.T]),s.progress+'%']]))}`)}

  /* ---------- Super Admin contact popups (Admin Management → View contact, All Students → View contact) ----------
     Super Admin only. Read DD.mentor / DD.mentorContact / DD.mStats and DD.student / DD.profile / DD.guardians / DD.rank,
     so a Supabase repository can supply the same shapes later. A missing number shows "Not available" and its action is disabled. */
  const NA='<span class="ws-pm">Not available</span>';
  const fct=(k,v)=>`<div><dt>${k}</dt><dd>${v}</dd></div>`;
  const ph_=p=>p?esc(p):NA;
  const callBt=(p,l)=>p?`<a class="bt o" href="${telHref(p)}">${CI.phone}${l}</a>`:`<button class="bt o" disabled title="No number available">${CI.phone}${l}</button>`;
  const waBt=(p,l)=>p?`<a class="bt o" href="${waHref(p)}" target="_blank" rel="noopener noreferrer">${CI.chat}${l}</a>`:`<button class="bt o" disabled title="No WhatsApp number available">${CI.chat}${l}</button>`;
  const popup=(eb,t,body,cls='')=>{$('#ov').innerHTML=`<div class="ws-cm ws-sc ${cls}" data-x><div class="ws-cm-b" role="dialog" aria-modal="true" aria-labelledby="ws-cm-t">
      <div class="ws-cm-h"><div><div class="eb">${eb}</div><h2 id="ws-cm-t">${esc(t)}</h2></div><div style="display:flex;gap:8px;align-items:center">${demo}<button class="bt o" data-x style="padding:4px 12px" aria-label="Close">✕</button></div></div>
      ${body}
      <p class="note" style="margin:4px 0 0">Demo numbers (+91 00000 …) are placeholders and can’t reach anyone. Real numbers will come from the backend.</p>
    </div></div>`;$('#ov').querySelector('.ws-cm-h button[data-x]')?.focus()};
  function admContact(id){if(role!=='sa')return toast('Only a super admin can view admin contact details');const m=DD.mentor(id);if(!m)return;const c=DD.mentorContact(id),x=DD.mStats(m);
    popup(`Contact · ${m.id}`,m.name,`
      <div class="ws-cm-s"><h3 class="ws-cm-h3">Personal information</h3><dl class="ws-dl" style="margin-top:10px">
        ${fct('Full name',esc(m.name))}${fct('Email',`<a href="mailto:${esc(m.email)}" style="color:inherit">${esc(m.email)}</a>`)}${fct('Mobile',ph_(c.phone))}${fct('WhatsApp',ph_(c.whatsapp))}</dl></div>
      <div class="ws-cm-s"><h3 class="ws-cm-h3">Professional information</h3><dl class="ws-dl" style="margin-top:10px">
        ${fct('Assigned batch',`${x.batch.id} · ${esc(x.batch.name)}`)}${fct('Assigned students',x.total)}${fct('Present today',x.present)}${fct('Absent today',x.absent)}${fct('Attendance',x.attPct+'%')}</dl>
        <div class="dr" style="margin-top:12px"><span>Learning progress</span>${bar(x.progress)}<b>${x.progress}%</b></div></div>
      <div class="ws-cm-s"><h3 class="ws-cm-h3">Account information</h3><dl class="ws-dl" style="margin-top:10px">
        ${fct('Account status',stBd(m.status))}${fct('Account role',esc(c.role))}</dl></div>
      <div class="ws-cm-s"><h3 class="ws-cm-h3">Contact actions</h3><div class="ws-ca" style="margin-top:10px">${callBt(c.phone,'Call')}${waBt(c.whatsapp,'WhatsApp')}</div></div>`)}
  function stuContact(id){if(role!=='sa')return toast('Only a super admin can view student contact details');const s=DD.student(id),p=DD.profile(id);if(!s)return;if(!p)return toast('No contact details for this student yet');
    const b=DD.batch(s.batch),m=DD.mentor(s.mentor),r=DD.rank(id),g=DD.guardians(id),lp=DD.pct(p.lessonsDone,p.lessonsTotal),
      F=p.father||{},M=p.mother||{},wa=p.whatsapp&&p.whatsapp.phone,oth=g.accounts.filter(a=>a.relation!=='Father'&&a.relation!=='Mother'),
      seen=s.lastIdx<0?'No activity in 14 days':`${DD.dayLabel(s.lastIdx)} (${esc(s.lastActive)})`,
      card=(l,n,ph)=>`<div class="ws-cc"><div class="eb">${l}</div><b>${n?esc(n):NA}</b><small>${ph_(ph)}</small></div>`;
    popup(`Contact · ${s.id}`,s.name,`
      <div class="ws-cm-s"><h3 class="ws-cm-h3">Student information</h3><dl class="ws-dl" style="margin-top:10px">
        ${fct('Full name',esc(s.name))}${fct('Student ID',s.id)}${fct('School',esc(p.school))}${fct('Class',esc(p.cls))}${fct('Board',esc(p.board))}
        ${fct('Batch',`${b.id} · ${esc(b.name)}`)}${fct('Mentor',esc(m?m.name:'Not assigned'))}${fct('Account status',stBd(s.status))}</dl></div>
      <div class="ws-cm-s"><h3 class="ws-cm-h3">Parent / guardian contact</h3><div class="ws-cg" style="margin-top:10px">
        ${card('Father',F.name,F.phone)}${card('Mother',M.name,M.phone)}
        <div class="ws-cc"><div class="eb">Primary WhatsApp${p.whatsapp?' · '+esc(p.whatsapp.of):''}</div><small>${ph_(wa)}</small></div></div>
        <div class="eb" style="margin-top:14px">Other linked guardians</div>${oth.length?oth.map(a=>`<div class="dr" style="grid-template-columns:1fr auto"><span style="color:var(--tx)">${esc(a.name)}</span><small class="note" style="margin:0">${esc(a.relation)}</small></div>`).join(''):'<p class="note" style="margin:4px 0 0">None linked</p>'}</div>
      <div class="ws-cm-s"><h3 class="ws-cm-h3">Academic overview</h3>
        <div class="ws-cg" style="margin-top:10px">
          <div class="ws-cc"><div class="eb">Learning progress</div><b class="ws-n">${s.progress}%</b>${bar(s.progress)}</div>
          <div class="ws-cc"><div class="eb">Attendance</div><b class="ws-n">${ap(s)}%</b><small>last ${DD.DAYS} days</small></div>
          <div class="ws-cc"><div class="eb">Lessons</div><b class="ws-n">${p.lessonsDone}<span> of ${p.lessonsTotal}</span></b><small>${lp}% completed</small></div>
          <div class="ws-cc"><div class="eb">Quizzes</div><b class="ws-n">${qa(s)}%</b><small>${p.quizCompleted} completed</small></div>
          <div class="ws-cc"><div class="eb">Batch rank</div><b class="ws-n">${r?`#${r.rank}<span> of ${r.total}</span>`:'—'}</b><small>${r?'in '+b.id:'Not ranked'}</small></div>
        </div>
        <div class="eb" style="margin-top:14px">Subject performance</div>${p.subjects.map(x=>`<div class="dr"><span>${esc(x.name)}</span>${bar(x.pct)}<b>${x.pct}%</b></div>`).join('')}
        <p class="note" style="margin:10px 0 0">Last active: ${seen}</p></div>
      <div class="ws-cm-s"><h3 class="ws-cm-h3">Contact actions</h3><div class="ws-ca" style="margin-top:10px">${callBt(F.phone,'Call father')}${callBt(M.phone,'Call mother')}${waBt(wa,'Send WhatsApp message')}</div></div>`)}
  /* Super Admin → Parents → View contact. i = row in PAR ([parent, relation, child, consent]). */
  function parContact(i){if(role!=='sa')return toast('Only a super admin can view parent contact details');const r=PAR[+i];if(!r)return;
    const[name,rel,child]=r,s=DD.studentByName(child),c=s?DD.parentContact(s.id,rel,name):{phone:null,whatsapp:null};
    popup('Parent contact'+(s?' · '+s.id:''),name,`
      <div class="ws-cm-s"><dl class="ws-dl">${fct('Parent name',esc(name))}${fct('Relationship',esc(rel))}${fct('Child',esc(child))}${fct('Contact number',ph_(c.phone))}${fct('WhatsApp',ph_(c.whatsapp))}</dl></div>
      <div class="ws-cm-s"><div class="ws-ca">${callBt(c.phone,'Call')}${waBt(c.whatsapp,'WhatsApp')}</div></div>`,'ws-sm')}
  /* Super Admin → Staff → View contact. i = row in STAFF ([name, role, assigned, status]). Admins / mentors use DD.mentorContact;
     staff without contact data show "Not available". */
  function staffContact(i){if(role!=='sa')return toast('Only a super admin can view staff contact details');const r=STAFF[+i];if(!r)return;
    const[name,rl,,st]=r,m=DD.mentors.find(x=>x.name===name),c=m?DD.mentorContact(m.id):{phone:null,whatsapp:null};
    popup('Staff contact'+(m?' · '+m.id:''),name,`
      <div class="ws-cm-s"><dl class="ws-dl">${fct('Staff name',esc(name))}${fct('Role',esc(rl))}${fct('Contact number',ph_(c.phone))}${fct('WhatsApp',ph_(c.whatsapp))}${fct('Account status',stBd(st))}</dl></div>
      <div class="ws-cm-s"><div class="ws-ca">${callBt(c.phone,'Call')}${waBt(c.whatsapp,'WhatsApp')}</div></div>`,'ws-sm')}

  /* ---------- views ---------- */
  const greet=()=>{const h=new Date().getHours();return h<12?'Good morning':h<17?'Good afternoon':'Good evening'};
  /* ---------- daily inspiration (Admin / Mentor dashboard) ----------
     One quote per local calendar day, chosen from the date (not random), so refreshes and
     revisits show the same quote and every role sees the same one on a given date. Cycles every 30 days. */
  const QUOTES=[
    "A great mentor doesn't just teach lessons; they inspire possibilities.",
    "Every student has potential. Your guidance helps them discover it.",
    "Behind every confident learner is someone who believed in them.",
    "Leadership is not about authority; it's about making others better.",
    "Small encouragement today can create a lifetime of confidence.",
    "A mentor's greatest achievement is seeing students succeed.",
    "Your patience today can shape someone's tomorrow.",
    "Great educators don't just share knowledge; they create opportunities.",
    "Every challenge is an opportunity to guide someone forward.",
    "Inspiring one student can make a difference for generations.",
    "Lead with kindness, guide with wisdom, and inspire with action.",
    "A good mentor shows the way; a great mentor builds confidence.",
    "Your dedication creates opportunities that students may remember forever.",
    "Progress begins when someone believes that improvement is possible.",
    "The best leaders create an environment where everyone can grow.",
    "Teaching is a profession; inspiring is a lifelong impact.",
    "Listen patiently, guide thoughtfully, and celebrate every achievement.",
    "A little motivation from you can become a big achievement for them.",
    "Great mentors focus not only on results but also on growth.",
    "Consistency and encouragement build stronger learners.",
    "Your influence reaches further than the lessons you teach.",
    "Be the reason someone believes they can achieve more.",
    "Good leadership turns responsibility into positive action.",
    "Every student's journey deserves patience, attention, and encouragement.",
    "The greatest reward of mentoring is watching others grow.",
    "Inspire confidence, encourage curiosity, and celebrate progress.",
    "A strong team begins with a leader who believes in people.",
    "Your guidance today may become someone's strength tomorrow.",
    "Success is meaningful when you help others achieve it.",
    "Make every interaction an opportunity to encourage and inspire."
  ];
  /* Whole local calendar days since 1970-01-01 (Date.UTC on the local Y/M/D avoids DST drift), mod 30. */
  const quoteIndex=(d=new Date())=>{const n=Math.floor(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/864e5);return ((n%QUOTES.length)+QUOTES.length)%QUOTES.length};
  const dailyQuote=d=>QUOTES[quoteIndex(d)];
  let qTimer=0;
  /* One timeout to the next local midnight; swaps the text in place if the mentor dashboard is still open. */
  const armQuote=()=>{clearTimeout(qTimer);const now=new Date(),next=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1);
    qTimer=setTimeout(()=>{qTimer=0;const el=document.getElementById('ws-dq-t');if(el){el.textContent=dailyQuote();armQuote()}},next-now+500)};
  const quoteBlock=()=>`<figure class="ws-dq"><div class="eb">Daily inspiration</div><blockquote><span id="ws-dq-t">${esc(dailyQuote())}</span></blockquote></figure>`;
  const cnt=st=>C.filter(c=>c.st===st).length;
  const contentStrip=()=>`<div class="cd" style="margin-top:16px"><div class="ch"><h3>Content</h3><button class="bt o" data-v="reviews">Publishing &amp; Reviews</button></div><div class="ws-g">${kpi('Concepts',C.length)}${kpi('Published',cnt('pub'))}${kpi('In review',cnt('rev'))}${kpi('Draft',cnt('dr'))}</div></div>`;
  const V2={
    cmDash(){const rec=[...C].sort((a,b)=>(/h ago/.test(a.u)?0:/Yesterday/.test(a.u)?1:parseInt(a.u)||9)-(/h ago/.test(b.u)?0:/Yesterday/.test(b.u)?1:parseInt(b.u)||9)).slice(0,5);
      return ph('Content workspace',`${greet()}, Ananya.`,'Everything you are creating, reviewing and publishing.','concepts · chapter_concepts')+
      `<div class="ws-g">${kpi('Total concepts',C.length,'in the CMS')}${kpi('Published',`${cnt('pub')} / ${C.length}`,'visible to students')}${kpi('Draft',cnt('dr'),'in progress')}${kpi('Under review',cnt('rev'),'awaiting a super admin')}</div>
      <div class="g2"><div class="cd"><div class="ch"><h3>Recently updated</h3></div>${rec.map(c=>`<div class="li" data-o="${c.i}" style="cursor:pointer"><div><b>${esc(c.n)}</b><small>${esc(c.s)} · ${esc(c.u)}</small></div><span class="bd ${c.st==='pub'?'pub':c.st==='rev'?'rev':''}">${SL[c.st]}</span></div>`).join('')}</div>
      <div class="cd"><div class="ch"><h3>Recent content activity</h3></div><div class="tl">${ACT.slice(0,5).map(a=>`<div class="ti"><b>${esc(a[0])}</b> ${esc(a[1])}<br><small>${esc(a[2])}</small></div>`).join('')}</div></div></div>
      <div class="cd" style="margin-top:16px"><div class="ch"><h3>Quick actions</h3></div><div class="qa"><button data-new>${ic('bulb')}Create concept</button><button data-v="qbank">${ic('help')}Add question</button><button data-v="media">${ic('up')}Upload media</button><button data-v="reviews">${ic('check')}Review status</button></div></div>`},
    saDash(){const L=DD.students,t=DD.stats(L),ce=STAFF.filter(x=>x[1]==='Content editor').length,imp=L.filter(s=>DD.avg(s.quiz.slice(-2))>DD.avg(s.quiz.slice(0,4))+5).length;
      return ph('Platform overview',`${greet()}, Raihan.`,'Students, mentors, attendance and content across the platform.','').replace(/<div class="tn">[\s\S]*?<\/div>/,'<div style="height:14px"></div>')+
      `<div class="ws-g" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">${kpi('Students',t.total,'all batches','students')}${kpi('Admins / mentors',DD.mentors.length,DD.mentors.filter(m=>m.status==='Active').length+' active','mentors')}${kpi('Content managers',ce,'in Staff','content')}${kpi('Active batches',DD.batches.length,'','batches')}
      ${kpi('Present today',t.present,t.attPct+'% of marked','present')}${kpi('Absent today',t.absent,t.notMarked+' not marked','absent')}${kpi('Attendance',t.attPct+'%','present ÷ marked')}${kpi('Learning progress',t.progress+'%',imp+' improving')}</div>
      <div class="g2">${attSec(L,true)}${progSec(L)}</div>
      <div class="cd" style="margin-top:16px"><div class="ch"><h3>Admin performance</h3>${demo}</div>${trows(['Admin / mentor','Batch','Students','Attendance','Progress','Lessons today','Status'],DD.mentors.map(m=>{const x=DD.mStats(m);return ['adm:'+m.id,[`<b>${esc(m.name)}</b>`,x.batch.id,x.total,x.attPct+'%',x.progress+'%',x.lessonsToday,stBd(x.status)]]}))}</div>${contentStrip()}
      <p class="note">${demo} Attendance, progress and admin performance are generated sample records, not measured data.</p>`},
    admins(){rs();return ph('Management','Admin Management','Every admin and mentor with batch and attendance metrics.','',`<button class="bt" data-soon="Invite admin (prototype action)">＋ Invite admin</button>`).replace(/<div class="tn">[\s\S]*?<\/div>/,'<div style="height:14px"></div>')+ctl('Search by name or email',sel('st',[['all','All statuses'],['Active','Active'],['Invited','Invited']])+sel('s',[['name','Sort: name'],['students','Sort: students'],['att','Sort: attendance'],['progress','Sort: progress']]))+`<div id="wsb">${admTable()}</div>`},
    allstu(){rs();return ph('Management','All Students','Every learner across all batches.','').replace(/<div class="tn">[\s\S]*?<\/div>/,'<div style="height:14px"></div>')+ctl('Search by name or ID',sel('b',[['all','All batches'],...DD.batches.map(b=>[b.id,b.id+' · '+b.name])])+sel('a',[['all','Any attendance'],['p','Present today'],['a','Absent today'],['n','Not marked']])+sel('st',[['all','Any progress'],['low','Under 60%'],['ok','60% or more']])+sel('s',[['name','Sort: name'],['progress','Sort: progress'],['att','Sort: attendance'],['xp','Sort: XP'],['quiz','Sort: quiz']]))+`<div id="wsb">${stuTable()}</div>`},
    mystu(){rs();return ph('My batch','My Students','Only the students assigned to your batch.','').replace(/<div class="tn">[\s\S]*?<\/div>/,'<div style="height:26px"></div>')+ctl('Search by name or ID',sel('a',[['all','Any attendance'],['p','Present today'],['a','Absent today'],['n','Not marked']])+sel('st',[['all','Any progress'],['low','Under 60%'],['ok','60% or more']])+sel('s',[['name','Sort: name'],['progress','Sort: progress'],['att','Sort: attendance'],['xp','Sort: XP'],['quiz','Sort: quiz']]))+`<div id="wsb">${stuTable()}</div>`+attnSec(true)},
    parents(){
      /* One group per student ID: {id, name, batch, consent, parents:[{name, relation}]}. Same shape a Supabase query over
         students + parent_student_links + consents can return. */
      const G=[...mine()].sort((a,b)=>a.name.localeCompare(b.name)).map(s=>{const g=DD.guardians(s.id),seen=new Set();
        return{id:s.id,name:s.name,batch:DD.batch(s.batch).name,consent:g.consent,
          parents:g.accounts.filter(a=>{const k=a.name+'|'+a.relation;return !seen.has(k)&&seen.add(k)})}});
      const nP=DD.sum(G.map(g=>g.parents.length)),none=G.filter(g=>!g.parents.length).length;
      const cons=c=>c?`<span class="bd pub">Recorded</span><small>${esc(c)}</small>`:'<span class="bd rev">Not recorded</span>';
      const body=G.map((g,gi)=>{const R=g.parents.length?g.parents:[null],n=R.length;
        return `<tbody class="ws-pg" style="animation-delay:${Math.min(gi,12)*40}ms">${R.map((p,i)=>`<tr${i<n-1?' class="ws-pi"':''}>`+
          (p?`<td><b>${esc(p.name)}</b></td><td>${esc(p.relation)}</td>`:`<td class="ws-pm">No linked parent account</td><td class="ws-pm">—</td>`)+
          (i===0?`<td rowspan="${n}"><b>${esc(g.name)}</b><small>${g.id}</small></td><td rowspan="${n}">${esc(g.batch)}</td><td rowspan="${n}" class="ws-pc">${cons(g.consent)}</td>`:'')+
          '</tr>').join('')}</tbody>`}).join('');
      return ph('People','Parents','Guardian accounts linked to the students in your batch.','').replace(/<div class="tn">[\s\S]*?<\/div>/,'')+
        `<div class="cd ws-pd" style="margin-top:14px"><div class="ch"><h3>Parent Directory</h3>${demo}</div>
        <p class="note" style="margin:-8px 0 12px">${G.length} students · ${nP} parent accounts${none?` · ${none} without a linked parent`:''}</p>
        <div class="ws-pd-w"><table class="tb"><thead><tr><th>Parent</th><th>Relation</th><th>Child</th><th>Batch</th><th>Consent</th></tr></thead>${body}</table></div></div>`},
    batches(){return ph('Management','Batch Management','Each batch, its mentor and today’s numbers.','batches · mentor_assignments')+trows(['Batch','ID','Mentor','Students','Present','Attendance','Progress'],DD.batches.map(b=>{const x=DD.stats(DD.students.filter(s=>s.batch===b.id));return ['adm:'+b.mentor,[`<b>${esc(b.name)}</b>`,b.id,esc(DD.mentor(b.mentor).name),x.total,x.present,x.attPct+'%',x.progress+'%']]}))+`<p class="note">${demo}</p>`},
    /* Opened from a dashboard Present / Absent card: also lists the matching students (S.a), reusing the All Students table and filters. */
    attendance(){const dl=drill==='attendance';
      return ph('Management','Attendance','Platform-wide attendance, today and over 14 days.','attendance')+(dl?`<h3 style="font:400 30px 'Instrument Serif';margin:0 0 12px">Today’s attendance by student</h3>`+ctl('Search by name or ID',sel('b',[['all','All batches'],...DD.batches.map(b=>[b.id,b.id+' · '+b.name])])+sel('a',[['all','Any attendance'],['p','Present today'],['a','Absent today'],['n','Not marked']]))+`<div id="wsb">${stuTable()}</div><div style="height:16px"></div>`:'')+attSec(DD.students,true)},
    analytics(){return ph('Management','Learning Analytics','Progress, XP and quiz performance across all students.','learning_progress · quiz_attempts · xp_events')+progSec(DD.students)},
    mnDash(){const m=DD.mentor(DD.demoMentor),x=DD.mStats(m),L=x.students;armQuote();
      return ph('My batch',`${greet()}, ${m.name.split(' ')[0]}.`,'Your assigned students, today.','').replace(/<div class="tn">[\s\S]*?<\/div>/,quoteBlock())+
      `<div class="cd"><div class="ch"><h3>${esc(x.batch.name)}</h3><span class="bd">${x.batch.id}</span>${demo}</div><div class="ws-g">${kpi('Assigned students',x.total)}${kpi('Present',x.present)}${kpi('Absent',x.absent)}${kpi('Not marked',x.notMarked)}${kpi('Attendance',x.attPct+'%','present ÷ marked')}</div></div>
      <h3 style="font:400 30px 'Instrument Serif';margin:28px 0 12px">Today’s Learning Progress</h3>
      ${trows(['Student','Attendance','Lessons today','Quiz','XP today','Progress','Last activity'],L.map(s=>['stu:'+s.id,[`<b>${esc(s.name)}</b>`,att(s.att[DD.T]),`${s.lessons[DD.T]} of ${DD.goal}`,s.quiz[s.quiz.length-1]+'%',s.xp[DD.T],`<div style="min-width:90px">${bar(s.progress)}<small>${s.progress}%</small></div>`,esc(s.lastActive)]]))}
      <p class="note">${demo} Sample records, not measured data.</p>`}
  };

  /* ---------- install ---------- */
  function install(){
    // In mock/live mode the role was set by DinsiiLive.boot() from the server's GET /me; URL overrides are ignored.
    const live=!!(window.DinsiiLive&&DinsiiLive.isLive()),dev=!live&&new URLSearchParams(location.search).get('dev')==='1',raw=live?null:new URLSearchParams(location.search).get('role');let r=MAP[raw];
    if(!r){try{r=MAP[sessionStorage.getItem('dinsii-role')]}catch(_){}}
    if(!r&&dev)r='sa';
    if(!r){location.replace('auth.html');return false}                 // no valid role: back to login
    try{sessionStorage.setItem('dinsii-role',r)}catch(_){}
    role=r;
    DD.linkLegacyParents(PAR);                                          // resolve name-keyed demo parent rows to student IDs once
    // navigation per role (strict whitelist of views per role via RL)
    const O=Object.fromEntries(FLAT.map(x=>[x[0],x])),SAO=['sa'],MN=['mn'],CEO=['ce'];
    NAV.splice(0,NAV.length,
      ['Overview',[['dashboard','Dashboard','dashboard',ALL]]],
      ['Management',[['admins','Admin Management','shield',SAO],['allstu','All Students','users',SAO],['batches','Batch Management','panel',SAO],['attendance','Attendance','check',SAO],['analytics','Learning Analytics','zap',SAO]]],
      ['My batch',[['mystu','My Students','users',MN]]],
      ['Content management',[O.curriculum,O.lesson,O.qbank,O.media].map(x=>[x[0],x[1],x[2],CEO])],
      ['Activities & engagement',[[O.activities[0],O.activities[1],O.activities[2],CEO],O.rewards]],
      ['People',[[O.parents[0],O.parents[1],O.parents[2],PE],[O.staff[0],O.staff[1],O.staff[2],SAO]]],
      ['Operations',[O.reviews,O.audit]]);
    FLAT.length=0;FLAT.push(...NAV.flatMap(g=>g[1]));Object.keys(RL).forEach(k=>delete RL[k]);FLAT.forEach(x=>RL[x[0]]=x[3]);
    const baseParents=V.parents;
    Object.assign(V,V2);V.dashboard=()=>role==='sa'?V2.saDash():role==='mn'?V2.mnDash():V2.cmDash();V.parents=()=>role==='mn'?V2.parents():baseParents();
    // dashboard drill-down targets get a "Back to dashboard" button while opened from a dashboard card
    ['allstu','staff','batches','attendance'].forEach(k=>{const f=V[k];V[k]=()=>backBar()+f()});
    // Live mode (MVP): show only views backed by the API: concepts and the review workflow for
    // content staff, plus the read-only Staff and All Students lists for super admins only
    // (GET /cms/staff, GET /cms/students; the server also answers 403 to anyone else).
    // Batches, attendance, analytics, parents and media are sample data with no backend yet;
    // hiding them keeps demo figures from being read as real ones.
    if(live){const LV=['dashboard','curriculum','reviews'],LR=['ce','sa'],SAV=['staff','allstu'];
      NAV.forEach(g=>{g[1]=g[1].filter(x=>LV.includes(x[0])||SAV.includes(x[0])).map(x=>[x[0],x[1],x[2],SAV.includes(x[0])?['sa']:LR])});
      for(let k=NAV.length-1;k>=0;k--)if(!NAV[k][1].length)NAV.splice(k,1);
      FLAT.length=0;FLAT.push(...NAV.flatMap(g=>g[1]));Object.keys(RL).forEach(k=>delete RL[k]);FLAT.forEach(x=>RL[x[0]]=x[3]);
      const nm=DinsiiLive.displayName?DinsiiLive.displayName():'',baseCur=V.curriculum;
      V.dashboard=()=>V2.cmDash().replace(', Ananya.',nm?', '+nm+'.':'.').replace('awaiting a super admin','awaiting a publisher')
        .replace(/<div class="cd" style="margin-top:16px"><div class="ch"><h3>Quick actions<\/h3>[\s\S]*$/,'');
      V.curriculum=()=>baseCur().replace('<button class="bt" data-new>＋ New concept</button>','')
        .replace(/<h3 style="font:400 30px 'Instrument Serif';margin:28px 0 12px">Browse by board<\/h3><div id="cx">[\s\S]*$/,'')
        .replace('Click a concept to open it · sample data','Click a concept to preview it · live data from the server. New content enters through the import script.');
      // Read-only, no contact buttons, no invite, no demo data: only what the server returns.
      V.staff=()=>ph('People','Staff','Staff accounts and their roles · live data from the server, read only.','profiles · user_roles')+DinsiiLive.peopleView('staff');
      V.allstu=()=>ph('Management','All Students','Every student, minimal fields · live data from the server, read only.','students')+DinsiiLive.peopleView('students')}
    // top bar: role badge + sign out; dev-only switcher stays hidden unless ?dev=1
    const sl=$('#role');sl.hidden=!dev;sl.value=role;sl.title='Development only. Not authorization.';
    sl.insertAdjacentHTML('beforebegin',`<span class="pl" id="rc" style="cursor:default">${TAG[role]}</span><button class="pl" id="so">Sign out</button>`);
    $('#so').onclick=async()=>{try{sessionStorage.removeItem('dinsii-role')}catch(_){}if(live)await DinsiiLive.signOut();location.href='auth.html'};   // live: revokes the Supabase session first
    document.title='Dinsii Studio · '+TAG[role];
    const st=document.createElement('style');st.textContent=`.ws-g{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:0 0 16px}.ws-k{padding:16px 18px}.ws-k b{display:block;font:400 40px/1.05 'Instrument Serif';letter-spacing:-1.5px;margin:2px 0}.ws-k small{color:var(--mu)}.ws-sc,.ws-sc .ws-cm-b{animation:none}.ws-sc .ws-dl dd{overflow-wrap:anywhere}.ws-sc .ws-cc .pbar{margin:8px 0 0}.ws-sm .ws-cm-b{width:min(480px,100%)}.ws-kl{cursor:pointer}.ws-kl:hover{border-color:var(--ac)}.ws-c{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:16px}.ws-c input{width:min(280px,100%)}.wsr{cursor:pointer}.wsr:hover td{background:var(--bg)}.ws-sq{display:flex;gap:4px;margin-top:8px}.ws-sq i{flex:1;height:26px;border-radius:6px;background:var(--ln)}.ws-sq i.p{background:var(--ok)}.ws-sq i.a{background:#d4533f}.ws-q{display:flex;gap:8px;align-items:flex-end;height:90px;margin-top:8px}.ws-q div{flex:1;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;gap:4px;font-size:11px;color:var(--mu)}.ws-q i{width:100%;border-radius:6px 6px 2px 2px;background:linear-gradient(var(--ac),var(--ac2))}.stk i{display:block;height:100%}.ws-dq{margin:0 0 26px;max-width:560px}.ws-dq .eb{margin-bottom:6px}.ws-dq blockquote{margin:0;position:relative;padding-left:22px;font:400 17px/1.55 Inter,system-ui,sans-serif;color:var(--mu)}
.ws-cb{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}.ws-cb svg,.ws-cc .bt svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.ws-cm{position:fixed;inset:0;z-index:80;display:grid;place-items:center;padding:16px;background:#0007;backdrop-filter:blur(10px);animation:fd .25s both}
.ws-cm-b{width:min(660px,100%);max-height:min(88vh,860px);overflow-y:auto;background:var(--bg);color:var(--tx);border:1px solid var(--ln);border-radius:24px;padding:22px 26px;scrollbar-width:thin;box-shadow:0 50px 110px -20px #000;animation:pp .45s var(--e) both}
.ws-cm-h{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:6px}.ws-cm-h .eb{margin-bottom:4px}.ws-cm-h h2{font-size:34px;line-height:1.05}
.ws-cm-s{padding:14px 0;border-top:1px solid var(--ln)}.ws-cm-h+.ws-cm-s{border-top:0}
.ws-cm-h3{font:400 24px 'Instrument Serif',serif;letter-spacing:-.4px}
.ws-cg{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}
.ws-cc{background:var(--sf);border:1px solid var(--ln);border-radius:16px;padding:12px 14px;display:flex;flex-direction:column;gap:3px;min-width:0}.ws-cc .eb{margin-bottom:4px}.ws-cc b{font-weight:500;overflow-wrap:anywhere}.ws-cc small{color:var(--mu);font-size:12.5px}
.ws-cc .bt{display:inline-flex;align-items:center;justify-content:center;gap:6px;margin-top:10px;padding:6px 12px;font-size:13px;text-decoration:none}.ws-cc .pbar{margin:8px 0 0}
.ws-cc .ws-n{font:400 32px/1.05 'Instrument Serif',serif;letter-spacing:-1px}.ws-n span{font:400 13px Inter,system-ui,sans-serif;letter-spacing:0;color:var(--mu);margin-left:4px}
.ws-dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));gap:10px 16px;margin:0}.ws-dl dt{font-size:12px;color:var(--mu)}.ws-dl dd{margin:2px 0 0;font-weight:500;font-size:14px}
.ws-cm .dr{grid-template-columns:118px 1fr 44px;padding:6px 0}.ws-cm .dr .pbar{margin:0}.ws-cm .dr b{text-align:right;color:var(--tx)}
.ws-mo{font-size:14px;line-height:1.6;color:var(--tx);margin:0}
.ws-ct .ws-cc .bt{margin-top:8px}.ws-ah{display:flex;justify-content:space-between;font:500 11px Inter;letter-spacing:1.2px;text-transform:uppercase;color:var(--mu);padding:0 0 10px;border-bottom:1px solid var(--ln)}.ws-al{justify-content:space-between}.ws-al>div{min-width:0}.ws-al .bt{flex:none;white-space:nowrap}.ws-ar{border:1px solid var(--ln);border-left:3px solid var(--wa);border-radius:14px;padding:12px 14px;margin-top:10px;background:var(--sf)}.ws-ar-t{display:flex;align-items:center;gap:8px;margin-bottom:8px}.ws-ar-t b{font-weight:500}.ws-ar-t svg{width:16px;height:16px;fill:none;stroke:var(--wa);stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.ws-ar .ws-dl{grid-template-columns:repeat(auto-fit,minmax(120px,1fr))}.ws-ar dd{font-size:13.5px}.ws-ca{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.ws-ca select{flex:1;min-width:180px}.ws-ca .bt{display:inline-flex;align-items:center;gap:6px;text-decoration:none;white-space:nowrap}.ws-ca .bt svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}#ws-ta-msg{font-size:13.5px;line-height:1.55}.ws-pd-w{overflow-x:auto;margin:0 -14px;-webkit-overflow-scrolling:touch}.ws-pd .tb{min-width:680px}.ws-pd .tb td{vertical-align:middle}.ws-pd .tb td small{display:block;color:var(--mu);font-size:12px;margin-top:2px}.ws-pd .tb td b{font-weight:500}.ws-pd .ws-pc .bd{display:inline-block}.ws-pd tr.ws-pi td{border-bottom-style:dashed}.ws-pd .tb td[rowspan]{border-bottom-style:solid}.ws-pm{color:var(--mu);font-style:italic}.ws-pd tbody tr{animation:none}.ws-pd tbody.ws-pg{animation:up .5s var(--e) both}.ws-pd tbody.ws-pg:hover td{background:var(--bg)}.ws-pd .tb tbody tr:last-child td{border-bottom:1px solid var(--ln)}.ws-pd .tb tbody:last-child tr:last-child td,.ws-pd .tb tbody:last-child td[rowspan]{border-bottom:0}@media(max-width:560px){.ws-ca .bt{flex:1;justify-content:center}.ws-ct .ws-cc{display:grid;grid-template-columns:1fr auto;column-gap:10px}.ws-ct .ws-cc>*{grid-column:1}.ws-ct .ws-cc .bt{grid-column:2;grid-row:1/span 3;margin:0;align-self:center}.ws-cg{grid-template-columns:repeat(auto-fit,minmax(140px,1fr))}.ws-cg.ws-ct{grid-template-columns:1fr}.ws-cm{padding:10px;place-items:end center}.ws-cm-b{padding:20px 18px;max-height:92vh}.ws-cm-h h2{font-size:28px}.ws-cm .dr{grid-template-columns:96px 1fr 40px}}`;document.head.appendChild(st);
    // any other navigation (dock, back button, palette) leaves drill-down mode
    document.addEventListener('click',e=>{if(e.target.closest?.('[data-v],[data-go]'))drill=null},true);
    document.addEventListener('click',e=>{const k=e.target.closest('[data-dk]');if(k)return openDrill(k.dataset.dk)});
    document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches?.('[data-dk]')){e.preventDefault();openDrill(e.target.dataset.dk)}});
    document.addEventListener('click',e=>{const c=e.target.closest('[data-ct]');if(c){e.preventDefault();return contactSheet(c.dataset.ct)}const ta=e.target.closest('[data-ta]');if(ta){e.preventDefault();return attnSheet(ta.dataset.ta)}const ac=e.target.closest('[data-ac]');if(ac){e.preventDefault();return admContact(ac.dataset.ac)}const sc=e.target.closest('[data-sc]');if(sc){e.preventDefault();return stuContact(sc.dataset.sc)}const pc=e.target.closest('[data-pc]');if(pc){e.preventDefault();return parContact(pc.dataset.pc)}const stc=e.target.closest('[data-stc]');if(stc){e.preventDefault();return staffContact(stc.dataset.stc)}const a=e.target.closest('[data-ws]');if(!a)return;const[k,v]=a.dataset.ws.split(':');if(k==='stu')stuSheet(v);if(k==='adm')admSheet(v)});
    document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches?.('[data-ws]'))e.target.click()});
    const upd=e=>{const t=e.target;if(!t.dataset||!t.dataset.wf||S[t.dataset.wf]===t.value)return;S[t.dataset.wf]=t.value;const b=$('#wsb');if(b)b.innerHTML=view==='admins'?admTable():stuTable()};
    document.addEventListener('input',upd);document.addEventListener('change',upd);
    return true}
  return{install,canSee,TAG,get phoneIcon(){return CI.phone}}
})();
