import test from 'node:test'
import assert from 'node:assert/strict'
import {client,completion,selectChild} from '../frontend/api.js'
import {sample} from '../frontend/sample.js'

const config = {apiBaseUrl:'https://api.test',supabaseUrl:'https://auth.test',supabaseAnonKey:'sb_publishable_test'}
function mock(role='parent', status=200) {
  const calls=[]
  const responses=[
    Response.json({access_token:'synthetic'}),
    Response.json({roles:[{role}], full_name:'Example'}),
    Response.json({children:sample.children},{status}),
    new Response()
  ]
  const api=client(config,async (url,options)=>{
    calls.push({url,options})
    return responses.shift()
  })
  return {api,calls}
}

test('family reads use bearer session and strip uncontracted fields',async()=>{
  const {api,calls}=mock()
  const family=await api.login('example@example.test','test')
  assert.equal(calls[2].url,'https://api.test/api/v1/parents/children')
  assert.equal(calls[2].options.headers.Authorization,'Bearer synthetic')
  assert.equal(selectChild(family,'sample-two').display_name,'Dev')
  assert.equal(family.children[0].summary,undefined)
  assert.throws(()=>selectChild(family,'other'),/403/)
  await api.logout()
  await api.logout()
  assert.equal(calls.length,4)
  assert.match(calls[3].url,/logout\?scope=local/)
})
test('non-parent cannot load list',async()=>{
  const {api,calls}=mock('student')
  await assert.rejects(api.login(),/403/)
  assert.equal(calls.some(c=>c.url.includes('children')),false)
})
for(const status of [401,403,503]) test('list fails closed '+status,async()=>{
  const {api,calls}=mock('parent',status)
  await assert.rejects(api.login(),new RegExp(status))
  assert.match(calls.at(-1).url,/logout/)
})
test('invalid origins and secret keys rejected',()=>{
  assert.throws(()=>client({...config,apiBaseUrl:'http://api.test'}))
  assert.throws(()=>client({...config,supabaseAnonKey:'sb_secret_test'}))
})
test('lesson completion rounds known ratios only',()=>{
  assert.equal(completion(9,12),75)
  assert.equal(completion(8,12),67)
  assert.equal(completion(0,12),0)
  for(const pair of [[0,0],[3,2],[null,2],[-1,1]])assert.equal(completion(...pair),null)
})
test('expired session stops before profile reads', async()=>{
  const calls=[]
  const api=client(config,async url=>{
    calls.push(url)
    return Response.json({access_token:'synthetic',expires_at:1})
  })
  await assert.rejects(api.login(),/401/)
  assert.equal(calls.length,2)
  assert.match(calls[1],/logout/)
  await assert.rejects(api.children(),/401/)
})
test('duplicate or incomplete child records fail closed', async()=>{
  const child=sample.children[0]
  for (const children of [[child,child],[{}],[{...child,display_name:null}]]) {
    const api=client(config,async url=>{
      if (url.endsWith('/me')) return Response.json({roles:[{role:'parent'}]})
      if (url.endsWith('/children')) return Response.json({children})
      return Response.json({access_token:'synthetic'})
    })
    await assert.rejects(api.login(),/Invalid child/)
    assert.equal(api.remaining(),0)
  }
})
test('network failure during sign-out still drops local access',async()=>{
  const api=client(config,async url=>{
    if (url.includes('/logout')) throw Error('offline')
    if (url.endsWith('/me')) return Response.json({roles:[{role:'parent'}]})
    if (url.endsWith('/children')) return Response.json({children:[]})
    return Response.json({access_token:'synthetic'})
  })
  await api.login()
  await assert.rejects(api.logout(),/offline/)
  await assert.rejects(api.children(),/401/)
})
