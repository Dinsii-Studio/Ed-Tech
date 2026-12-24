// Presentation only. No C.1 wire format is assumed here.
import {completion} from './api.js'
const esc = v => String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const card = (title, body) => `<section><h2>${title}</h2>${body}</section>`
const row = (a,b) => `<div class="row"><span>${a}</span><span>${b}</span></div>`

const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null
function collection(title,items,empty,render) {
  if (!Array.isArray(items)) return card(title,'<p>Data unavailable.</p>')
  if (!items.length) return card(title,`<p>${empty}</p>`)
  return card(title,items.slice(0,10).map(render).join(''))
}
function historyCard(title, items, empty) {
  return collection(title,items,empty,([date,name,result]) =>
    row(`${esc(name)}<small>${esc(date)}</small>`,esc(result)))
}
function courses(s) {
  return collection('Subject progress',s.courses,'No subjects recorded yet.',c=>{
    const percent = completion(c.done,c.total)
    return `<div class="course">${row(esc(c.title),percent===null?'Progress unavailable':`${percent}%`)}
      ${percent===null?'':`<div class="track"><div style="width:${percent}%"></div></div>
      <small>${c.done} of ${c.total} concepts completed</small>`}</div>`
  })
}
function games(s) {
  return collection('Game results',s.games,'No games recorded yet.',g=>{
    const accuracy = completion(g.correct,g.total)
    const duration = count(g.seconds)
    return `<article><h3>${esc(g.name)}</h3><small>${count(g.attempts)===null?'Attempts unavailable':`${g.attempts} attempts`} · Latest on ${esc(g.date)}</small>
    ${row('Latest score',Number.isFinite(g.score)?g.score:'Unavailable')}
    ${row('Accuracy',accuracy===null?'Unavailable':`${accuracy}%`)}
    ${row('Duration',duration===null?'Unavailable':`${duration} seconds`)}</article>`
  })
}
function weekly(w) {
  if (!w) return card('Weekly summary','<p>Data unavailable.</p>')
  const stats = [[count(w.firstPasses),'Concepts completed'],[count(w.days),'Days with quizzes'],[count(w.minutes),'Minutes learning']]
  return `<section><div class="label">${esc(w.start)} – ${esc(w.end)} · ${esc(w.zone)}</div><div class="stats">${
    stats.map(([n,label])=>`<div>${n===null?'<b class="missing">Unavailable</b>':`<b>${n}</b>`}${label}</div>`).join('')}</div></section>`
}
function overview(s) {
  return weekly(s.week)+`<div class="grid"><div>${courses(s)}${historyCard('Recent assessments',s.assessments,'No assessments recorded yet.')}</div>${games(s)}</div>`
}
function learning(s) {
  return weekly(s.week)+`<div class="grid">${courses(s)}${historyCard('Assessment results',s.assessments,'No assessments recorded yet.')}</div>`
}
export {esc,card,overview,learning,games}
