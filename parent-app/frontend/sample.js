// Loopback preview only. All names and learning records are fictional.
export const sample = {
  name:'Anika Rao',
  children:[
    {student_id:'sample-one', display_name:'Mira', grade:5, board:'CBSE', status:'Active',
      summary:{
        week:{start:'14 Dec',end:'20 Dec 2026',zone:'Asia/Kolkata',firstPasses:1,days:2,minutes:null},
        courses:[
          {title:'English',done:9,total:12},
          {title:'Mathematics',done:4,total:10}
        ],
        assessments:[['17 Dec','Finding the main idea','8 / 10'],['14 Dec','Equivalent fractions','4 / 5']],
        games:[
          {name:'Pattern pairs',attempts:3,date:'19 Dec',score:240,correct:9,total:10,seconds:84},
          {name:'Sequence recall',attempts:2,date:'17 Dec',score:16,correct:8,total:12,seconds:60}
        ]
      }},
    {student_id:'sample-two', display_name:'Dev',grade:3,board:'CBSE',status:'Active',
      summary:{week:{start:'14 Dec',end:'20 Dec 2026',zone:'Asia/Kolkata',firstPasses:0,days:0,minutes:null},
        courses:[],assessments:[],games:[]}},
    {student_id:'sample-three',display_name:'Asha',grade:4,board:'CBSE',status:'Active',
      summary:{week:{start:'14 Dec',end:'20 Dec 2026',zone:'Asia/Kolkata',firstPasses:null,days:null,minutes:null},
        courses:null,assessments:null,games:null}}
  ]
}
