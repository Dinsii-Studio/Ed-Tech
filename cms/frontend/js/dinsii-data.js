/* DEMO DATA ONLY. Generated deterministically in the browser; not measured or production data.
   Every dashboard reads through DD.* so a Supabase repository can replace this file.
   Future tables: profiles, students, batches, mentor_assignments, attendance, learning_progress,
   lesson_completions, quiz_attempts, xp_events (ledger), concepts (CMS), cms_audit_log. */
const DD=(()=>{
  let seed=7;const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647,ri=(a,b)=>a+Math.floor(rnd()*(b-a+1));
  const DAYS=14,dayLabel=n=>{const d=new Date();d.setDate(d.getDate()-(DAYS-1-n));return d.toLocaleDateString('en-IN',{day:'numeric',month:'short'})};
  // batches -> mentors (names/counts match the CMS Staff list: Meera 18, Ravi 22, Sneha 14)
  const mentors=[
    {id:'M-01',name:'Meera S.',email:'meera@dinsii.demo',status:'Active',batch:'B-01'},
    {id:'M-02',name:'Ravi K.',email:'ravi@dinsii.demo',status:'Active',batch:'B-02'},
    {id:'M-03',name:'Sneha P.',email:'sneha@dinsii.demo',status:'Invited',batch:'B-03'}];
  /* Admin / mentor contact details (DEMO), keyed by mentor ID. Future: profiles.phone / profiles.whatsapp.
     Same unreachable +91 00000 placeholder pattern as the parent numbers below. null = not provided yet
     (an invited admin has not registered a mobile number), which the UI shows as "Not available". */
  const mentorContacts={
    'M-01':{phone:'+91 00000 30001',whatsapp:'+91 00000 30001',role:'Admin / Mentor'},
    'M-02':{phone:'+91 00000 30002',whatsapp:'+91 00000 40002',role:'Admin / Mentor'},
    'M-03':{phone:null,whatsapp:null,role:'Admin / Mentor'}};
  const batches=[
    {id:'B-01',name:'Class 8 · CBSE · Evening',mentor:'M-01',size:18},
    {id:'B-02',name:'Class 9 · Karnataka State',mentor:'M-02',size:22},
    {id:'B-03',name:'Class 7 · CBSE · Morning',mentor:'M-03',size:14}];
  const first=['Aarav','Diya','Kabir','Ishita','Rohan','Sana','Vihaan','Anaya','Arjun','Meher','Ayaan','Tara','Neel','Riya','Dev','Kiara','Yash','Zoya','Om','Nisha','Ishaan','Pari','Aditya','Myra','Reyansh','Navya','Sai','Aisha','Krish','Lavanya','Tejas','Mira','Veer','Ira','Manav','Siya','Rudra','Anvi','Kunal','Esha','Dhruv','Jiya','Harsh','Naina','Parth','Rhea','Samar','Trisha','Uday','Vani','Wasim','Yamini','Zane','Amrita','Bhavya','Chirag','Disha','Eshan','Farhan','Gauri','Hemant','Inaya','Jatin'];
  const last=['Menon','Reddy','Shah','Rao','Nair','Khan','Iyer','Gupta','Patel','Das','Naidu','Bhat','Kulkarni','Joshi','Sharma'];
  const students=[];let n=0;
  batches.forEach((b,bi)=>{for(let k=0;k<b.size;k++,n++){
    const base=[.9,.78,.6][bi%3]-(k%5===0?.28:0)+(rnd()-.5)*.2;       // attendance/engagement propensity
    const att=Array.from({length:DAYS},(_,d)=>d===DAYS-1&&rnd()<.08?'n':(rnd()<base?'p':'a'));
    const les=att.map(a=>a==='p'?ri(0,4):0),xp=les.map(l=>l?l*5+ri(0,12):0);
    const quiz=Array.from({length:6},()=>Math.max(25,Math.min(100,Math.round(base*100-8+ri(-18,18)))));
    const lastIdx=att.lastIndexOf('p');
    students.push({id:'S-'+String(1001+n),name:first[n%first.length]+' '+last[(n*7+bi)%last.length],batch:b.id,mentor:b.mentor,
      att,lessons:les,xp,quiz,progress:Math.min(100,Math.round(25+base*60+ri(-12,12))),status:n%23===0?'Paused':'Active',
      lastActive:lastIdx<0?'No activity in 14 days':(DAYS-1-lastIdx===0?'Today':(DAYS-1-lastIdx)+'d ago'),lastIdx});
  }});
  /* Student profiles for the mentor Contact popup (DEMO).
     Future tables: guardians (student_id, relation, name, phone, is_whatsapp), student_profiles (school, class, board),
     subject_progress (student_id, subject, pct), curriculum (lesson totals per class), quiz_attempts (status).
     Uses its own seed so the student data above is unchanged. Phone numbers are deliberately unreachable placeholders:
     +91 00000 xxxxx can't be a real Indian mobile (those start with 6-9), but tel: and wa.me links built from them
     have the right format, so real numbers will work once the backend provides them. */
  const CLS={'B-01':{cls:'Class 8',board:'CBSE',lessons:96},'B-02':{cls:'Class 9',board:'Karnataka State Board',lessons:110},'B-03':{cls:'Class 7',board:'CBSE',lessons:84}};
  const SUBJ={CBSE:['Mathematics','Science','English','Social Science','Hindi'],'Karnataka State Board':['Mathematics','Science','English','Social Science','Kannada']};
  const SCHOOLS=['Lakeview Public School','Sunrise Vidya Mandir','Greenwood High School','Riverside Academy','Hillcrest Public School','Bluebell English School'];
  const DADS=['Rajesh','Suresh','Anil','Vikram','Prakash','Manoj','Sanjay','Arvind','Deepak','Naveen','Kiran','Ramesh','Ashok','Harish','Mohan','Imran','Venkat'];
  const MOMS=['Priya','Lakshmi','Anita','Kavya','Sunita','Deepa','Meena','Rekha','Shalini','Pooja','Asha','Divya','Farah','Geetha','Nandini','Swati','Radha'];
  const profiles={};
  students.forEach((s,i)=>{let z=(i+1)*7919;const r=()=>(z=(z*48271)%2147483647)/2147483647;r();r();
    const c=CLS[s.batch],sur=s.name.split(' ').pop(),num=s.id.slice(2),
      father={name:DADS[Math.floor(r()*DADS.length)]+' '+sur,phone:'+91 00000 1'+num},
      mother={name:MOMS[Math.floor(r()*MOMS.length)]+' '+sur,phone:'+91 00000 2'+num};
    profiles[s.id]={school:SCHOOLS[Math.floor(r()*SCHOOLS.length)],cls:c.cls,board:c.board,father,mother,
      whatsapp:i%3===1?{of:'Mother',phone:mother.phone}:{of:'Father',phone:father.phone},
      subjects:SUBJ[c.board].map(n=>({name:n,pct:Math.max(30,Math.min(99,Math.round(s.progress+(r()-.55)*34)))})),
      lessonsTotal:c.lessons,lessonsDone:Math.round(c.lessons*s.progress/100),
      quizAttempted:s.quiz.length+(r()<.5?0:1+Math.floor(r()*2)),quizCompleted:s.quiz.length,demo:true}});
  /* Parent accounts linked to each student (parent_student_links) and the student's consent record (consents).
     Not every parent has an account: some students have none, one, or both, and guardians can be added.
     Consent is per student; null means not recorded. Pattern only, chosen so every case appears in a batch. */
  students.forEach((s,i)=>{const p=profiles[s.id],k=i%7,acc=k===0?[]:k===1?['mother']:k===3?['father']:['father','mother'];
    p.accounts=acc.map(r=>({name:p[r].name,relation:r==='father'?'Father':'Mother'}));
    p.consent=!acc.length||i%5===3?null:(i%2?'Terms · Privacy · WhatsApp':'Terms · Privacy')});
  /* Merge the CMS's existing name-keyed parent records ([parent, relation, child name, consent]) into the ID-keyed links.
     A child name that matches more than one student is ambiguous and skipped. Runs once. */
  let legacyDone=false;
  const linkLegacyParents=rows=>{if(legacyDone||!Array.isArray(rows))return;legacyDone=true;
    rows.forEach(([name,rel,child,consent])=>{const m=students.filter(x=>x.name===child);if(m.length!==1)return;const p=profiles[m[0].id];
      if(rel==='Mother'||rel==='Father'){p[rel.toLowerCase()].name=name;p.accounts=p.accounts.filter(a=>a.relation!==rel)}
      if(!p.accounts.some(a=>a.name===name&&a.relation===rel))p.accounts.push({name,relation:rel});
      if(consent)p.consent=consent})};
  /* Contact numbers for one linked parent account (Super Admin → Parents → View contact).
     Only a Father / Mother whose name matches the student's guardian record has a number; WhatsApp only when the
     student's primary WhatsApp belongs to that parent. Anything else returns null (shown as "Not available").
     Future: guardians (student_id, relation, name, phone, is_whatsapp). */
  const studentByName=name=>{const m=students.filter(x=>x.name===name);return m.length===1?m[0]:null};
  const parentContact=(id,relation,name)=>{const p=profiles[id],k=relation==='Father'?'father':relation==='Mother'?'mother':null,g=p&&k?p[k]:null;
    if(!g||g.name!==name)return{phone:null,whatsapp:null};
    return{phone:g.phone||null,whatsapp:p.whatsapp&&p.whatsapp.of===relation?p.whatsapp.phone:null}};
  const guardians=id=>{const p=profiles[id];return p?{accounts:p.accounts.map(a=>({...a})),consent:p.consent}:{accounts:[],consent:null}};
  const sum=a=>a.reduce((x,y)=>x+y,0),avg=a=>a.length?sum(a)/a.length:0,pct=(a,b)=>b?Math.round(a/b*100):0;
  /* Rank within the student's batch: progress, then average quiz score, then ID (stable). */
  const rank=id=>{const s=students.find(x=>x.id===id);if(!s)return null;
    const L=students.filter(x=>x.batch===s.batch).sort((a,b)=>b.progress-a.progress||avg(b.quiz)-avg(a.quiz)||a.id.localeCompare(b.id));
    return{rank:L.indexOf(s)+1,total:L.length}};
  const T=DAYS-1,goal=3;                                  // daily goal = 3 lessons (demo rule)
  const by=(f)=>students.filter(f);
  const stats=list=>{const p=list.filter(s=>s.att[T]==='p').length,a=list.filter(s=>s.att[T]==='a').length,u=list.length-p-a;
    return{total:list.length,present:p,absent:a,notMarked:u,attPct:pct(p,p+a),                       // present / marked × 100
      progress:Math.round(avg(list.map(s=>s.progress))),avgXp:Math.round(avg(list.map(s=>sum(s.xp)))),
      avgQuiz:Math.round(avg(list.map(s=>avg(s.quiz)))),lessonsToday:sum(list.map(s=>s.lessons[T])),xpToday:sum(list.map(s=>s.xp[T]))}};
  const trend=list=>Array.from({length:DAYS},(_,d)=>{const m=list.filter(s=>s.att[d]!=='n'),p=m.filter(s=>s.att[d]==='p').length;return pct(p,m.length)});
  const attn=s=>{const r=[];if(pct(s.att.filter(x=>x==='p').length,s.att.filter(x=>x!=='n').length)<60)r.push('Low attendance (under 60% in 14 days)');
    if(s.att[T]==='p'&&s.lessons[T]<goal)r.push('Daily goal not met ('+s.lessons[T]+' of '+goal+' lessons)');
    if(avg(s.quiz.slice(-2))<avg(s.quiz.slice(0,4))-8)r.push('Quiz scores declining');
    if(s.lastIdx<T-2)r.push('Inactive for '+(s.lastIdx<0?'14+':T-s.lastIdx)+' days');return r};
  /* Structured attention reasons for the mentor's Take Attention popup. Same thresholds as attn() above, grouped as
     attendance / goals / academic. Future: a student_attention view (or RPC) returning these fields per student. */
  const attnDetail=id=>{const s=students.find(x=>x.id===id),p=profiles[id];if(!s||!p)return[];const out=[],ab=s.att.filter(x=>x==='a').length,mk=s.att.filter(x=>x!=='n').length,ap=pct(s.att.filter(x=>x==='p').length,mk);
    const inactive=s.lastIdx<T-2?(s.lastIdx<0?DAYS:T-s.lastIdx):0;
    if(ap<60||inactive)out.push({type:'attendance',title:'Low attendance',attPct:ap,absentDays:ab,days:DAYS,inactiveDays:inactive,
      concern:inactive?`No attendance in the last ${s.lastIdx<0?DAYS+'+':inactive} days`+(ap<60?` and ${ap}% overall, below the 60% minimum`:''):`${ap}% overall, below the 60% minimum`});
    if(s.att[T]==='p'&&s.lessons[T]<goal)out.push({type:'goals',title:'Daily goals not met',goal,doneToday:s.lessons[T],remaining:goal-s.lessons[T],
      missedDays:s.lessons.filter(l=>l<goal).length,days:DAYS});
    const early=avg(s.quiz.slice(0,4)),recent=avg(s.quiz.slice(-2));
    if(recent<early-8){const low=[...p.subjects].sort((a,b)=>a.pct-b.pct)[0];
      out.push({type:'academic',title:'Low academic performance',subject:low.name,subjectPct:low.pct,quizAvg:Math.round(avg(s.quiz)),quizEarly:Math.round(early),quizRecent:Math.round(recent),
        lessonsLeft:p.lessonsTotal-p.lessonsDone,lessonsTotal:p.lessonsTotal})}
    return out};
  const mStats=m=>{const b=batches.find(x=>x.mentor===m.id),l=by(s=>s.mentor===m.id),st=stats(l);
    return{...st,batch:b,students:l,status:st.attPct>=80&&st.progress>=65?'On track':st.attPct>=65?'Needs support':'At risk',trend:trend(l)}};
  return{DAYS,T,goal,dayLabel,mentors,batches,students,stats,trend,attn,mStats,avg,sum,pct,
    student:id=>students.find(s=>s.id===id),profile:id=>profiles[id]||null,
    studentByName,parentContact,
    mentorContact:id=>mentorContacts[id]?{...mentorContacts[id]}:{phone:null,whatsapp:null,role:'Admin / Mentor'},rank,attnDetail,guardians,linkLegacyParents,mentor:id=>mentors.find(m=>m.id===id),batch:id=>batches.find(b=>b.id===id),
    // identity of the demo admin shown for the Admin / Mentor workspace
    demoMentor:'M-01',
    roles:{ce:'content-manager',sa:'super-admin',mn:'admin-mentor'}};
})();
