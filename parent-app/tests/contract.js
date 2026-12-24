import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {client,selectChild} from '../frontend/api.js'

const [responses,allowed,denied] = JSON.parse(readFileSync(0,'utf8'))
const api = client({
  apiBaseUrl:'https://api.test', supabaseUrl:'https://auth.test',
  supabaseAnonKey:'sb_publishable_synthetic'
}, async url => {
  const {pathname} = new URL(url)
  if (pathname==='/auth/v1/token') return Response.json({access_token:'synthetic'})
  return Response.json(responses[pathname])
})
const family = await api.login('test@example.test','synthetic')
assert.equal(selectChild(family,allowed).grade,8)
assert.throws(()=>selectChild(family,denied),/403/)
