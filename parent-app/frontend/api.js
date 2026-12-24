function origin(value) {
  const url = new URL(value)
  if (url.origin !== value || !(url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname)))) {
    throw Error('Invalid origin')
  }
  return url.origin
}

export function client(config, request = fetch) {
  const api = origin(config.apiBaseUrl) + '/api/v1'
  const auth = origin(config.supabaseUrl) + '/auth/v1'
  const apikey = config.supabaseAnonKey
  if (!/^sb_publishable_[\w-]+$/.test(apikey)) throw Error('Publishable key required')
  let token, expiresAt = 0
  const sessionLimit = 15 * 60 * 1000
  async function send(url, headers, body) {
    const response = await request(url, {
      method: body ? 'POST' : 'GET', headers, body, redirect:'error',
      cache:'no-store', credentials:'omit', signal:AbortSignal.timeout(12000)
    })
    if (!response.ok) throw Error(String(response.status))
    return response
  }
  async function read(path) {
    return (await send(api + path, {Authorization:'Bearer ' + token,
      'X-Request-ID': crypto.randomUUID()})).json()
  }
  async function logout() {
    const current = token
    token = undefined
    expiresAt = 0
    if (current) await send(auth + '/logout?scope=local',
      {apikey, Authorization:'Bearer ' + current}, '{}')
  }

  async function children() {
    if (!token || Date.now() >= expiresAt) throw Error('401')
    const result = await read('/parents/children')
    if (!Array.isArray(result.children)) throw Error('Invalid response')
    const seen = new Set()
    return result.children.map(({student_id,display_name,grade,board,status})=>{
      if (typeof student_id !== 'string' || !student_id.trim() || seen.has(student_id) ||
          typeof display_name !== 'string' || !display_name.trim() ||
          (grade != null && !Number.isInteger(grade)) ||
          (board != null && typeof board !== 'string') || typeof status !== 'string') {
        throw Error('Invalid child')
      }
      seen.add(student_id)
      return {student_id,display_name,grade,board,status}
    })
  }
  return {
    logout, children,
    remaining: () => Math.max(0, expiresAt - Date.now()),
    async login(email, password) {
      const result = await send(auth + '/token?grant_type=password',
        {apikey, 'Content-Type':'application/json'}, JSON.stringify({email,password}))
      const session = await result.json()
      if (typeof session.access_token !== 'string' || !session.access_token.trim()) throw Error('401')
      token = session.access_token
      try {
        expiresAt = Math.min(Date.now() + sessionLimit,
          session.expires_in == null ? Infinity : Date.now() + session.expires_in * 1000,
          session.expires_at == null ? Infinity : session.expires_at * 1000)
        if (!(expiresAt > Date.now())) throw Error('401')
        const me = await read('/me')
        if (!Array.isArray(me.roles) || !me.roles.some(item => item.role === 'parent')) throw Error('403')
        if (me.full_name != null && typeof me.full_name !== 'string') throw Error('Invalid profile')
        return {name:me.full_name, children:await children()}
      } catch (error) {
        await logout().catch(()=>{})
        throw error
      }
    }
  }
}

export function selectChild(family, id) {
  const child = family.children.find(item => item.student_id === id)
  if (!id || !child) throw Error('403')
  return child
}

export function completion(done, total) {
  return Number.isInteger(done) && Number.isInteger(total) && done >= 0 &&
    total > 0 && done <= total ? Math.round(100 * done / total) : null
}
