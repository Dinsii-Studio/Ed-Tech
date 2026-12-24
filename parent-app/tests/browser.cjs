const {chromium}=require('playwright-core'),http=require('http'),fs=require('fs'),assert=require('assert/strict')
const server=http.createServer((req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname
 const file=path.startsWith('/cms/')?'cms/frontend/'+path.slice(5):'parent-app/frontend'+path
 if(!/^[\w./-]+$/.test(file)||file.includes('..')||!fs.existsSync(file)||!fs.statSync(file).isFile())return res.writeHead(404).end()
 res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html; charset=utf-8')
 res.end(fs.readFileSync(file))
})
server.listen(0,'127.0.0.1',async()=>{
 const base='http://127.0.0.1:'+server.address().port
 const b=await chromium.launch({channel:'chrome'})
 try{
 const p=await b.newPage()
 const errors=[]
 p.on('console',m=>{if(m.type()==='error') console.log('console',m.text())})
 p.on('requestfailed',r=>console.log('failed',new URL(r.url()).pathname))
 p.on('pageerror',e=>errors.push(e.message))
 const shot=async(name)=>{await p.evaluate(()=>document.fonts.ready); console.log(name,await p.evaluate(()=>[document.documentElement.scrollWidth,[...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family)])); await p.screenshot({path:(process.env.FAMILY_EVIDENCE||'parent-app/evidence')+'/'+name+'.png'})}
 await p.route('**/cms/js/config.js',r=>r.fulfill({contentType:'text/javascript',body:"window.DINSII_CONFIG={mode:'demo'}"}))
 await p.addInitScript(()=>sessionStorage.setItem('dinsii-role','ce'))
 p.setDefaultTimeout(4500)
 for(const width of [1440,1024,768,375,360]){
 await p.setViewportSize({width,height:900})
 await p.goto(base+'/cms/index.html')
 await p.waitForTimeout(1600)
 if (process.env.CAPTURE_CMS==='1') await shot('dashboard-'+width)
 await p.goto(base+'/index.html?preview')
 await p.getByText('Subject progress').waitFor()
 assert(await p.evaluate(()=>scrollY===0 && document.querySelector('#demo').getBoundingClientRect().top>=0 && [...document.querySelectorAll('nav button')].every(b=>b.offsetHeight<70)))
 assert.equal(await p.locator('nav [aria-current=page]').innerText(),'Today')
 await p.locator('nav button').first().focus()
 assert(await p.locator('nav button').first().evaluate(el=>getComputedStyle(el).outlineStyle!=='none'))
 await shot('portal-'+width)
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await p.locator('select').selectOption('sample-two')
 await p.getByText('No games recorded yet.').waitFor()
 await p.getByText('No assessments recorded yet.').waitFor()
 assert.equal(await p.locator('.stats b').allTextContents().then(v=>v.join(',')),'0,0,Unavailable')
 if(width===768) await shot('empty-768')
 await p.locator('select').selectOption('sample-three')
 assert.equal(await p.getByText('Data unavailable.').count(),3)
 assert(!/Mira|Dev|No games|No assessments/.test(await p.locator('main').innerText()))
 assert(await p.evaluate(()=>document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth))
 if(width===360) await shot('unavailable-360')
 await p.locator('select').selectOption('sample-one')
 await p.getByText('Learning',{exact:true}).click()
 await p.getByText('8 / 10').waitFor()
 await p.getByText('Games',{exact:true}).click()
 await p.getByText('90%').waitFor()
 await p.getByText('Settings').click()
 await p.locator('input').focus()
 await p.keyboard.press('Space')
 assert(!/Mira|Anika/.test(await p.locator('body').innerText()))
 await p.locator('#exit').click()
 await p.getByText('Preview closed').waitFor()
 }
 const forbiddenRequests=[]
 p.on('request',r=>{if (/sample\.js|\/summary/.test(r.url())) forbiddenRequests.push(r.url())})
 await p.route('**/config.js',r=>r.fulfill({contentType:'text/javascript',body:"export default {mode:'live',apiBaseUrl:location.origin,supabaseUrl:location.origin,supabaseAnonKey:'sb_publishable_test'}"}))
 let state=503, revoked=0, children=[], lifetime=900
 await p.route('**/auth/v1/**',r=>{
   if(r.request().url().includes('logout'))revoked++
   return r.fulfill({json:{access_token:'synthetic',expires_in:lifetime}})
 })
 await p.route('**/api/v1/me',r=>r.fulfill({json:{full_name:'Example',roles:[{role:'parent'}]}}))
 await p.route('**/api/v1/parents/children',async r=>{
   await new Promise(resolve=>setTimeout(resolve,500))
   if (state===0) return r.abort('failed')
   await r.fulfill({status:state,json:{children}})
 })
 await p.goto(base+'/index.html?preview')
 for(const status of [503,403,200]){
   state=status
   await p.locator('[name=email]').fill('parent@example.test')
   await p.locator('[name=password]').fill('synthetic')
   await p.keyboard.press('Enter')
   await p.getByText('Checking family access…').waitFor()
   await p.getByText(status===503?/Unable to load/:status===403?/parent account/:/No linked children/).waitFor()
   await shot('response-'+status)
 }
 await p.locator('#exit').click()
 await p.locator('form').waitFor()
 assert.equal(revoked,3)

 const first={student_id:'one',display_name:'First child',grade:4,status:'active',summary:{week:{completed:999}}}
 const second={student_id:'two',display_name:'Second child',grade:7,status:'active'}
 async function signIn(){
   children=[first,second]
   state=200
   await p.locator('[name=email]').fill('parent@example.test')
   await p.locator('[name=password]').fill('synthetic')
   await p.keyboard.press('Enter')
   await p.locator('main').getByText(/First child/).waitFor()
   assert(!/999|Subject progress|Synthetic preview/.test(await p.locator('body').innerText()))
 }
 async function switchTo(id){
   await p.locator('select').selectOption(id)
   await p.getByText('Checking family access…').waitFor()
   assert(!/First child|Second child/.test(await p.locator('body').textContent()))
 }
 await signIn()
 await p.getByText(/Access checked at/).waitFor()
 await p.getByRole('button',{name:'Refresh access'}).click()
 await p.getByText('Checking family access…').waitFor()
 await p.getByText(/Access checked at/).waitFor()
 await shot('linked')
 await switchTo('two')
 await p.locator('main').getByText(/Second child/).waitFor()
 assert(!/First child/.test(await p.locator('main').innerText()))
 state=0
 await switchTo('one')
 await p.getByRole('button',{name:'Retry'}).waitFor()
 await shot('retry-360')
 state=200
 await p.keyboard.press('Enter')
 await p.locator('main').getByText(/First child/).waitFor()
 children=[first]
 await switchTo('two')
 await p.getByText(/Family access changed/).waitFor()
 await shot('access-360')
 assert.equal(await p.locator('option').count(),0)
 await signIn()
 state=401
 await switchTo('two')
 await p.getByText(/Session expired/).waitFor()
 await signIn()
 await switchTo('two')
 await p.locator('#exit').click()
 await p.waitForTimeout(700)
 assert.equal(await p.locator('option').count(),0)
 assert(await p.locator('form').isVisible())
 await signIn()
 await p.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide')))
 assert.equal(await p.locator('option').count(),0)
 assert(!/First child/.test(await p.locator('body').textContent()))
 children=[second]
 await p.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})))
 await p.getByText(/Family access changed/).waitFor()
 lifetime=1.5
 await signIn()
 await p.getByText(/Session expired/).waitFor()
 assert.deepEqual(errors,[])
 assert.deepEqual(forbiddenRequests,[])
 console.log('Browser passed')

 }finally{await b.close();server.close()}
})
