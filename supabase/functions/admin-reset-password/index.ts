import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const attempts = new Map<string, { count: number; resetAt: number }>()
const rateLimitWindowMs = 60_000
const maxAttemptsPerWindow = 8
const maxBodyBytes = 2048
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function response(
  body: Record<string, unknown>,
  status: number,
  headers: HeadersInit,
) {
  const responseHeaders = new Headers(headers)
  responseHeaders.set('Content-Type', 'application/json')
  return new Response(JSON.stringify(body), { status, headers: responseHeaders })
}

function corsHeaders(origin: string | null) {
  const allowedOrigin = Deno.env.get('APP_ALLOWED_ORIGIN')
  return {
    'Access-Control-Allow-Origin': allowedOrigin || origin || '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}

function isRateLimited(request: Request) {
  const now = Date.now()
  const ip = request.headers.get('cf-connecting-ip')
    || request.headers.get('x-forwarded-for')?.split(',')[0].trim()
    || 'unknown'
  const current = attempts.get(ip)

  if (!current || current.resetAt <= now) {
    attempts.set(ip, { count: 1, resetAt: now + rateLimitWindowMs })
  } else if (current.count >= maxAttemptsPerWindow) {
    return true
  } else {
    current.count += 1
  }

  if (attempts.size > 5000) {
    for (const [key, entry] of attempts) {
      if (entry.resetAt <= now) attempts.delete(key)
    }
  }
  return false
}

async function readSmallJsonBody(request: Request): Promise<unknown> {
  const reader = request.body?.getReader()
  if (!reader) throw new Error('Missing request body.')

  const chunks: Uint8Array[] = []
  let totalBytes = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    totalBytes += value.byteLength
    if (totalBytes > maxBodyBytes) {
      await reader.cancel()
      throw new Error('Request body is too large.')
    }
    chunks.push(value)
  }

  const bodyBytes = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    bodyBytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return JSON.parse(new TextDecoder().decode(bodyBytes))
}

Deno.serve(async (request) => {
  const origin = request.headers.get('origin')
  const headers = corsHeaders(origin)
  const configuredOrigin = Deno.env.get('APP_ALLOWED_ORIGIN')

  if (configuredOrigin && origin && origin !== configuredOrigin) {
    return response({ error: 'Origin not allowed.' }, 403, headers)
  }
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers })
  }
  if (request.method !== 'POST') {
    return response({ error: 'Method not allowed.' }, 405, headers)
  }
  if (Number(request.headers.get('content-length') || 0) > maxBodyBytes) {
    return response({ error: 'Invalid request.' }, 400, headers)
  }
  if (isRateLimited(request)) {
    return response({ error: 'Too many attempts. Try again shortly.' }, 429, headers)
  }

  const authorization = request.headers.get('authorization') || ''
  const bearer = authorization.match(/^Bearer\s+(\S+)$/i)?.[1]
  if (!bearer || bearer.length > 8192) {
    return response({ error: 'A valid sign-in session is required.' }, 401, headers)
  }

  let body: Record<string, unknown>
  try {
    const parsedBody = await readSmallJsonBody(request)
    if (typeof parsedBody !== 'object' || parsedBody === null || Array.isArray(parsedBody)) {
      return response({ error: 'Invalid request.' }, 400, headers)
    }
    body = parsedBody as Record<string, unknown>
  } catch {
    return response({ error: 'Invalid request.' }, 400, headers)
  }

  const targetUserId = typeof body.targetUserId === 'string' ? body.targetUserId.trim() : ''
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : ''
  if (!uuidPattern.test(targetUserId) || newPassword.length < 8 || newPassword.length > 256) {
    return response({ error: 'Provide a valid target user and a password of at least 8 characters.' }, 400, headers)
  }

  const projectUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!projectUrl || !serviceRoleKey) {
    return response({ error: 'Password reset is temporarily unavailable.' }, 503, headers)
  }

  const supabase = createClient(projectUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data: authData, error: authError } = await supabase.auth.getUser(bearer)
  if (authError || !authData.user) {
    const status = authError?.status === 401 || authError?.status === 403 ? 401 : 503
    return response({
      error: status === 401 ? 'The sign-in session is invalid or expired.' : 'Authentication is temporarily unavailable.',
    }, status, headers)
  }

  const { data: adminRole, error: roleError } = await supabase
    .from('user_roles')
    .select('user_id')
    .eq('user_id', authData.user.id)
    .eq('role', 'super_admin')
    .maybeSingle()
  if (roleError) {
    return response({ error: 'Administrator access could not be verified.' }, 503, headers)
  }
  if (!adminRole) {
    return response({ error: 'Only Super Admins can reset passwords.' }, 403, headers)
  }

  const { error: updateError } = await supabase.auth.admin.updateUserById(targetUserId, {
    password: newPassword,
  })
  if (updateError) {
    return response({ error: updateError.message || 'The password reset could not be completed.' }, 400, headers)
  }

  return response({ success: true, targetUserId }, 200, headers)
})
