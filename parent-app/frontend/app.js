import config from './config.js'
import {client,selectChild} from './api.js'
import {esc,card,overview,learning,games} from './metrics.js'

const $ = s => document.querySelector(s)
const main = $('main'), nav = $('nav'), picker = $('#children'), exit = $('#exit')
const local = ['localhost','127.0.0.1'].includes(location.hostname)
const preview = local && config.mode==='disabled' && location.search==='?preview'
const pages = ['Today','Learning','Games','Settings']
const icons = ['M3 10 12 3 21 10V21H15V14H9V21H3Z','M12 6Q7 3 2 5V19Q7 17 12 20Q17 17 22 19V5Q17 3 12 6V20','M7 6H17Q20 6 21 12L22 18Q21 22 16 16H8Q3 22 2 18L3 12Q4 6 7 6M6 11H10M8 9V13M16 12H16.5M18 10H18.5','M3 7H6M10 7H21M3 17H14M18 17H21M6 5H10V9H6ZM14 15H18V19H14Z']
let checkedAt, api, family, child, timer, hide=false
function render(page=0) {
  const s = child?.summary
  nav.querySelectorAll('button').forEach(b=>b.setAttribute('aria-current',Number(b.dataset.page)===page?'page':'false'))
  const welcome = !hide && family.name ? `, <i>${esc(family.name.trim().split(/\s/)[0])}</i>`:''
  const heading = [`Welcome back${welcome}`,'Learning progress','Game results','Settings'][page]
  const name = hide ? picker.selectedOptions[0]?.text : child?.display_name
  const profile = child ? [name,child.grade!=null?`Grade ${child.grade}`:'',child.board,child.status].filter(Boolean).map(esc).join(' · '):''
  let content
  if (page===3) content = card('Parent account',`<p>${hide?'Names hidden':esc(family.name || 'Parent')}</p>
    <label><input type="checkbox" ${hide?'checked':''}> Hide family names on this screen</label>
    <p>This preference lasts until you sign out. Contact your school if a guardian link needs updating.</p>`)
  else if (!child) content = card('No linked children','<p>Contact your school to confirm your guardian link.</p>')
  else if (!s) content = card('Learning records','<p>Learning records aren’t available in this portal yet.</p>')
  else if (page===0) content = overview(s)
  else if (page===1) content = learning(s)
  else content = games(s)+'<p>Each game uses its own scoring scale.</p>'
  const freshness = preview ? 'Example data' : 'Access checked at ' + checkedAt
  main.innerHTML = `<div class="hero"><div class="label">${pages[page]} · <span id="checked">${freshness}</span></div>
    <h1>${heading}</h1><div class="profile">${page===3?'Privacy and access':profile}</div>
    ${preview?'':'<button id="refresh">Refresh access</button>'}</div>${content}`
  if (!preview) $('#refresh').onclick = ()=>refresh()
  if (page===3) $('input').onchange = event=>{
    hide = event.target.checked
    Array.from(picker.options).forEach((option,i)=>{
      option.text = hide ? `Child ${i+1}` : family.children[i].display_name
    })
    render(3)
    $('input').focus()
  }
}

// UX safeguard only. Each protected backend read must authorize independently.
const checkInterval = 60000
let version = 0, checkTimer, active = false, selected, parentName
function clearFamily() {
  clearTimeout(checkTimer)
  family = child = undefined
  picker.replaceChildren()
  nav.hidden = picker.hidden = true
  main.replaceChildren()
}
function showFamily(data, id) {
  checkedAt = new Date().toLocaleTimeString()
  family = data
  child = id ? selectChild(data,id) : data.children[0]
  selected = child?.student_id
  picker.replaceChildren(...data.children.map((c,i)=>new Option(hide ? `Child ${i+1}` : c.display_name,c.student_id)))
  if (child) picker.value = selected
  picker.hidden = data.children.length<2
  exit.hidden = nav.hidden = false
  nav.innerHTML = pages.map((label,i)=> (i===1||i===2)&&!child?.summary ? '' :
    `<button data-page="${i}"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="${icons[i]}"/></svg>${label}</button>`).join('')
  nav.querySelectorAll('button').forEach(button=>button.onclick=()=>go(Number(button.dataset.page)))
  render(0)
  main.scrollTo(0,0)
  if (!preview) main.focus({preventScroll:true})
}
function go(page) {
  render(page)
  main.focus({preventScroll:true})
  main.scrollTo(0,0)
}
function scheduleCheck() {
  clearTimeout(checkTimer)
  checkTimer = setTimeout(()=>refresh(true),checkInterval)
}
function openFamily(data) {
  if (preview) return showFamily(data)
  active = true
  parentName = data.name
  selected = data.children[0]?.student_id
  if (!api.remaining()) return signOut('Session expired. Please sign in again.')
  timer = setTimeout(()=>signOut('Session expired. Please sign in again.'),api.remaining())
  exit.hidden = false
  if (document.hidden) return suspend()
  showFamily(data)
  scheduleCheck()
}
function suspend() {
  version++
  clearFamily()
  main.innerHTML = '<p role="status">Family details hidden.</p>'
}
async function refresh(background=false) {
  if (!active || document.hidden) return
  const request = ++version
  clearTimeout(checkTimer)
  if (!background) {
    clearFamily()
    main.innerHTML = '<p role="status">Checking family access…</p>'
  }
  try {
    const children = await api.children()
    if (request !== version) return
    if (!api.remaining()) return signOut('Session expired. Please sign in again.')
    if (selected && !children.some(c=>c.student_id===selected)) {
      return signOut('Family access changed. These records are no longer available. Please sign in again.')
    }
    if (!background || JSON.stringify(children)!==JSON.stringify(family?.children)) {
      showFamily({name:parentName,children},selected)
    } else {
      checkedAt = new Date().toLocaleTimeString()
      $('#checked').textContent = 'Access checked at ' + checkedAt
    }
    scheduleCheck()
  } catch (error) {
    if (request !== version) return
    if (error.message==='401') return signOut('Session expired. Please sign in again.')
    if (['403','404'].includes(error.message)) return signOut('Family access changed. These records are no longer available. Please sign in again.')
    clearFamily()
    main.innerHTML = '<section><h2>Connection interrupted</h2><p role="alert">Unable to verify family access. Check your connection and try again.</p><button id="retry">Retry</button></section>'
    $('#retry').onclick = ()=>refresh()
    $('#retry').focus()
  }
}
picker.onchange = ()=>{
  try { selected = selectChild(family,picker.value).student_id }
  catch { return signOut('Please sign in again.') }
  if (preview) showFamily(family,selected)
  else refresh()
}
document.addEventListener('visibilitychange',()=>{
  if (!active) return
  if (document.hidden) suspend()
  else refresh()
})
window.addEventListener('pagehide',()=>{if (active) suspend()})
async function signOut(message='') {
  clearTimeout(timer)
  active = false
  version++
  selected = parentName = undefined
  clearFamily()
  hide = false
  exit.hidden = true
  main.innerHTML = '<p role="status">Signing out…</p>'
  try { await api?.logout() }
  catch { message = 'Signed out here. Server sign-out could not be confirmed.' }
  if (preview) main.innerHTML = '<h1>Preview closed</h1>'
  else { login(message); $('input').focus() }
}
exit.onclick = ()=>signOut()
function login(message='') {
  main.innerHTML = `<form><h1>Family sign-in</h1><p>Sign in with your Dinsii account.</p>
    <label>Email<input name="email" type="email" autocomplete="username" required></label>
    <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
    <button>Sign in</button><p role="status">${message}</p></form>`
  $('form').onsubmit = async event=>{
    event.preventDefault()
    const form = event.target
    if (form.querySelector('button').disabled) return
    form.querySelector('button').disabled = true
    $('[role=status]').textContent = 'Checking family access…'
    const pending = api.login(form.email.value.trim(),form.password.value)
    form.reset()
    for (const field of form.querySelectorAll('input')) field.disabled = true
    try { openFamily(await pending) }
    catch (error) {
      $('[role=status]').textContent = error.message==='403'?'A parent account is required.':
        ['400','401'].includes(error.message)?'Check your sign-in details.':'Unable to load your account. Try again.'
      for (const field of form.elements) field.disabled = false
      form.email.focus()
    }
  }
}
window.addEventListener('pageshow',event=>{if(event.persisted && active && !document.hidden) refresh()})
if (preview) {
  $('#demo').hidden = false
  openFamily((await import('./sample.js')).sample)
} else if (config.mode==='live') {
  try { api = client(config); login() }
  catch { main.textContent = 'Parent sign-in configuration is invalid.' }
} else {
  main.innerHTML = '<h1>Parent portal</h1><p>Sign-in has not been configured.</p>'
  if (local) main.innerHTML += '<a href="?preview">Open synthetic preview</a>'
}
