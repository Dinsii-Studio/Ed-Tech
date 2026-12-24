import {readFileSync} from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {overview} from '../frontend/metrics.js'

// Synthetic C.1A candidate only. This projection is deliberately outside the app.
const examples = JSON.parse(readFileSync(new URL('./synthetic-c1a.json',import.meta.url),'utf8'))

function project(data, selected) {
  assert.equal(data.student_id,selected)
  assert.equal(data.timezone,'Asia/Kolkata')
  const {week,assessments,recent,courses,games}=data
  for (const value of [week.learning_seconds,courses,games]) assert.equal(value,null)
  for (const n of [week.completed_concepts,week.quiz_attempts,week.active_days]) {
    assert(Number.isInteger(n) && n>=0)
  }
  assert(week.active_days<=7)
  assert(assessments.length<=10 && recent.length<=10)
  const lastDay = new Date(Date.parse(week.end_exclusive)-86400000).toISOString().slice(0,10)
  const date = new Intl.DateTimeFormat('en-GB',{timeZone:data.timezone,day:'numeric',month:'short'})
  return overview({
    week:{start:week.start,end:lastDay,zone:data.timezone,firstPasses:week.completed_concepts,
      days:week.active_days,minutes:null},
    courses,games,
    assessments:assessments.map(a=>[date.format(new Date(a.submitted_at)),a.title??'Assessment',
      `${a.correct_count} / ${a.question_count}`])
  })
}
test('C.1A synthetic empty quiz history leaves unrelated sources unavailable',()=>{
  const data=examples.empty
  const html=project(data,data.student_id)
  assert.match(html,/0<\/b>Concepts completed/)
  assert.match(html,/No assessments recorded yet/)
  assert.equal(html.match(/Data unavailable/g).length,2)
  assert.doesNotMatch(html,/No games|0<\/b>Minutes/)
})
test('C.1A synthetic retries keep one first pass and the local Monday date',()=>{
  const data=examples.firstPassAndRetry
  const html=project(data,data.student_id)
  assert.equal(data.week.quiz_attempts,2)
  assert.match(html,/1<\/b>Concepts completed/)
  assert.match(html,/2026-12-14 – 2026-12-20/)
  assert.equal(html.match(/14 Dec/g).length,2)
  assert.match(html,/5 \/ 5/)
  assert.match(html,/4 \/ 5/)
  assert.doesNotMatch(html,/null|undefined/)
})
test('synthetic projection rejects a late sibling response or absent count',()=>{
  const data=examples.empty
  assert.throws(()=>project(data,examples.firstPassAndRetry.student_id))
  assert.throws(()=>project({...data,week:{...data.week,active_days:null}},data.student_id))
})
