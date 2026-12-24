import test from 'node:test'
import assert from 'node:assert/strict'
import {overview,learning,games} from '../frontend/metrics.js'
import {sample} from '../frontend/sample.js'

// Synthetic display fixtures only. Wire validation waits for the C.1 schema.
const [recorded,empty,missing]=sample.children.map(c=>c.summary)

test('assessment evidence is scoped to quizzes',()=>{
  const html=overview(recorded)
  assert.match(html,/1<\/b>Concepts completed/)
  assert.match(html,/Days with quizzes/)
  assert.equal(recorded.assessments.length,2) // Two attempts, only one first completion.
  assert.match(html,/Asia\/Kolkata/)
  assert.match(html,/Recent assessments/)
  assert.doesNotMatch(html,/Active days|Activities completed|0<\/b>Minutes learning/)
})
test('confirmed zero and empty collections are distinct',()=>{
  const html=overview(empty)
  assert.match(html,/0<\/b>Concepts completed/)
  assert.match(html,/No assessments recorded yet/)
  assert.match(html,/No games recorded yet/)
  assert.match(html,/Unavailable<\/b>Minutes learning/)
  assert.match(learning({...empty,week:{...empty.week,minutes:0}}),/0<\/b>Minutes learning/)
})
test('unavailable fields and missing collections do not imply zero or empty history',()=>{
  for(const data of [missing,{}, {...missing,week:{firstPasses:-1,minutes:'0'}}]){
    const html=overview(data)
    assert.match(html,/Data unavailable/)
    assert.doesNotMatch(html,/No games|No assessments|No subjects|>0<|null|undefined/)
  }
})
test('partial game records preserve measured zero but never fabricate duration or accuracy',()=>{
  const html=games({games:[{name:'Synthetic',date:'20 Dec',score:0,correct:null,total:null,seconds:null}]})
  assert.match(html,/Latest score<\/span><span>0/)
  assert.doesNotMatch(html,/0 seconds|null|undefined|0%/)
})
test('display lists are bounded and synthetic labels are escaped',()=>{
  const html=learning({...empty,assessments:Array(12).fill(['Today','<test>','1 / 2'])})
  assert.equal(html.match(/&lt;test&gt;/g).length,10)
  assert.doesNotMatch(html,/<test>/)
})
