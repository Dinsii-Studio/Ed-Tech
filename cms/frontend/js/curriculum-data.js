/* SAMPLE CURRICULUM DATA ONLY. Chapter lists are placeholders for the demo, not an official syllabus.
   Board → class → subject → chapter, plus chapter → concept links. Each board has its own chapters (no shared chapter rows).
   A concept is stored once in the CMS (C in index.html) and may be linked to chapters in more than one board.
   Future tables: boards, classes, subjects, chapters (board_id, class, subject, no, title), chapter_concepts (chapter_id, concept_id). */
const CUR=(()=>{
  const BOARDS=[{id:'cbse',name:'CBSE'},{id:'ap',name:'Andhra Pradesh State Board'}];
  const CLASSES=[5,6,7,8,9,10];
  const SUBJECTS={en:'English',ma:'Mathematics',sc:'Science',ph:'Physics',bi:'Biology'};
  /* Classes 5–6: English, Mathematics, Science. Physics and Biology start from Class 7. */
  const subjectsFor=cls=>cls<=6?['en','ma','sc']:['en','ma','sc','ph','bi'];

  /* chapters[board][class][subject] = [[chapter no, title], …] */
  const RAW={
    cbse:{
      5:{en:[[1,'Reading: Short stories'],[2,'Grammar: Nouns and pronouns'],[3,'Poetry: Rhyme and rhythm']],
         ma:[[1,'The Fish Tale'],[2,'Shapes and Angles'],[3,'How Many Squares?'],[4,'Parts and Wholes']],
         sc:[[1,'Super Senses'],[2,'A Snake Charmer’s Story'],[3,'From Tasting to Digesting']]},
      6:{en:[[1,'Reading: Prose'],[2,'Grammar: Tenses'],[3,'Writing: Notices and messages']],
         ma:[[1,'Knowing Our Numbers'],[2,'Whole Numbers'],[3,'Playing with Numbers'],[5,'Understanding Elementary Shapes']],
         sc:[[1,'Food: Where Does It Come From?'],[2,'Components of Food'],[3,'Fibre to Fabric'],[10,'Motion and Measurement of Distances']]},
      7:{en:[[1,'Reading: Biographies'],[2,'Grammar: Active and passive voice'],[3,'Writing: Letters']],
         ma:[[1,'Integers'],[2,'Fractions and Decimals'],[4,'Simple Equations'],[6,'The Triangle and its Properties']],
         sc:[[5,'Acids, Bases and Salts'],[6,'Physical and Chemical Changes'],[9,'Soil']],
         ph:[[4,'Heat'],[13,'Motion and Time'],[15,'Light']],
         bi:[[1,'Nutrition in Plants'],[2,'Nutrition in Animals'],[10,'Respiration in Organisms']]},
      8:{en:[[1,'Reading: Prose and drama'],[2,'Grammar: Reported speech'],[3,'Writing: Diary entries']],
         ma:[[1,'Rational Numbers'],[2,'Linear Equations in One Variable'],[6,'Squares and Square Roots'],[9,'Algebraic Expressions and Identities'],[11,'Mensuration']],
         sc:[[4,'Materials: Metals and Non-metals'],[5,'Coal and Petroleum'],[6,'Combustion and Flame']],
         ph:[[11,'Force and Pressure'],[12,'Friction'],[13,'Sound'],[16,'Light']],
         bi:[[2,'Microorganisms: Friend and Foe'],[8,'Cell: Structure and Functions'],[9,'Reproduction in Animals']]},
      9:{en:[[1,'Literature: Prose'],[2,'Literature: Poetry'],[3,'Grammar: Determiners and modals'],[4,'Writing: Descriptive paragraphs']],
         ma:[[1,'Number Systems'],[2,'Polynomials'],[3,'Coordinate Geometry'],[6,'Lines and Angles']],
         sc:[[1,'Matter in Our Surroundings'],[3,'Atoms and Molecules'],[4,'Structure of the Atom']],
         ph:[[8,'Motion'],[9,'Force and Laws of Motion'],[10,'Gravitation']],
         bi:[[5,'The Fundamental Unit of Life'],[6,'Tissues']]},
      10:{en:[[1,'Literature: Prose'],[2,'Literature: Poetry'],[3,'Grammar: Clauses'],[4,'Writing: Formal letters']],
          ma:[[1,'Real Numbers'],[2,'Polynomials'],[4,'Quadratic Equations'],[6,'Triangles']],
          sc:[[1,'Chemical Reactions and Equations'],[2,'Acids, Bases and Salts'],[3,'Metals and Non-metals']],
          ph:[[10,'Light: Reflection and Refraction'],[11,'The Human Eye and the Colourful World'],[12,'Electricity']],
          bi:[[6,'Life Processes'],[7,'Control and Coordination'],[8,'How do Organisms Reproduce?']]}},
    ap:{
      5:{en:[[1,'Reading: Folk tales'],[2,'Grammar: Articles'],[3,'Writing: Picture description']],
         ma:[[1,'Numbers'],[2,'Addition and Subtraction'],[3,'Multiplication'],[4,'Division']],
         sc:[[1,'Our Body'],[2,'Plants Around Us'],[3,'Water']]},
      6:{en:[[1,'Reading: Stories'],[2,'Grammar: Adjectives'],[3,'Writing: Messages']],
         ma:[[1,'Knowing Our Numbers'],[2,'Whole Numbers'],[3,'Playing with Numbers'],[4,'Basic Geometrical Ideas']],
         sc:[[1,'Our Food'],[2,'Playing with Magnets'],[3,'Rain: Where Does It Come From?']]},
      7:{en:[[1,'Reading: Stories of courage'],[2,'Grammar: Prepositions'],[3,'Writing: Informal letters']],
         ma:[[1,'Integers'],[2,'Fractions, Decimals and Rational Numbers'],[3,'Simple Equations'],[4,'Lines and Angles']],
         sc:[[1,'Food Components'],[2,'Acids and Bases'],[3,'Physical and Chemical Changes']],
         ph:[[1,'Heat: Measurement and Effects'],[2,'Motion and Time'],[3,'Electricity: Current and its Effects']],
         bi:[[1,'Nutrition in Plants'],[2,'Respiration in Organisms'],[3,'Reproduction in Plants']]},
      8:{en:[[1,'Reading: Biographies'],[2,'Grammar: Tenses'],[3,'Writing: Conversations']],
         ma:[[1,'Rational Numbers'],[2,'Linear Equations in One Variable'],[3,'Construction of Quadrilaterals'],[6,'Square Roots and Cube Roots']],
         sc:[[1,'Synthetic Fibres and Plastics'],[2,'Metals and Non-metals'],[3,'Coal and Petroleum']],
         ph:[[1,'Force'],[2,'Friction'],[3,'Sound']],
         bi:[[1,'Cell: The Basic Unit of Life'],[2,'Microorganisms'],[3,'Reproduction in Animals']]},
      9:{en:[[1,'Reading: Essays'],[2,'Grammar: Direct and indirect speech'],[3,'Writing: Formal letters']],
         ma:[[1,'Real Numbers'],[2,'Polynomials and Factorisation'],[3,'The Elements of Geometry'],[4,'Lines and Angles']],
         sc:[[1,'Matter Around Us'],[2,'Is Matter Pure?'],[3,'Atoms and Molecules']],
         ph:[[1,'Motion'],[2,'Laws of Motion'],[3,'Gravitation']],
         bi:[[1,'Cell: Its Structure and Functions'],[2,'Plant Tissues'],[3,'Animal Tissues']]},
      10:{en:[[1,'Reading: Personality development'],[2,'Grammar: Phrasal verbs'],[3,'Writing: Reports']],
          ma:[[1,'Real Numbers'],[2,'Sets'],[3,'Polynomials'],[4,'Pair of Linear Equations in Two Variables']],
          sc:[[1,'Chemical Reactions and Equations'],[2,'Acids, Bases and Salts'],[3,'Structure of Atom']],
          ph:[[1,'Heat'],[2,'Reflection of Light by Different Surfaces'],[3,'Electric Current']],
          bi:[[1,'Nutrition'],[2,'Respiration'],[3,'Transportation']]}}};

  /* chapter_concepts: chapter id → concept ids (CMS concept codes). Chapter id = board-class-subject-no. */
  const LINKS={
    'cbse-8-ma-1':['CON-002'],'cbse-8-ma-2':['CON-003'],'cbse-8-ma-6':['CON-006','CON-001'],'cbse-8-ma-9':['CON-004'],'cbse-8-ma-11':['CON-005'],
    'cbse-8-sc-5':['CON-011'],'cbse-8-ph-11':['CON-009'],'cbse-8-ph-12':['CON-010'],'cbse-8-bi-2':['CON-012'],'cbse-8-bi-8':['CON-007'],
    'cbse-7-bi-1':['CON-008'],
    /* concepts reused by Andhra Pradesh State Board chapters (stored once, linked twice) */
    'ap-8-ma-2':['CON-003'],'ap-8-ma-6':['CON-001']};

  const chapters={};   // id → chapter
  const tree={};       // board → class → subject → [chapter]
  BOARDS.forEach(b=>{tree[b.id]={};CLASSES.forEach(c=>{tree[b.id][c]={};subjectsFor(c).forEach(s=>{
    tree[b.id][c][s]=((RAW[b.id][c]||{})[s]||[]).map(([no,t])=>{const id=`${b.id}-${c}-${s}-${no}`;
      return chapters[id]={id,board:b.id,cls:c,subject:s,no,t,concepts:[...(LINKS[id]||[])]}})})})});

  const board=id=>BOARDS.find(b=>b.id===id)||null;
  const list=(b,c,s)=>(((tree[b]||{})[c]||{})[s])||[];
  const all=f=>Object.values(chapters).filter(f);
  const label=h=>`${board(h.board).name} · Class ${h.cls} · ${SUBJECTS[h.subject]} · Ch ${h.no}`;
  return{BOARDS,CLASSES,SUBJECTS,subjectsFor,board,chapters:list,chapter:id=>chapters[id]||null,
    /* chapters matching a filter, e.g. CUR.where({board:'cbse',cls:8}) */
    where:q=>all(h=>Object.keys(q).every(k=>h[k]===q[k])),
    /* link a concept to a chapter (chapter_concepts insert) */
    link:(id,code)=>{const h=chapters[id];if(h&&!h.concepts.includes(code))h.concepts.push(code);return !!h},
    /* "Board · Class n · Subject · Ch n" for every chapter a concept is linked to */
    labels:code=>all(h=>h.concepts.includes(code)).map(label),label};
})();
