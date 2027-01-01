import { getSupabaseClient, setRememberSession } from '../lib/supabase.js'

const participantTypes = new Set(['student', 'teacher', 'alumni'])

export function getFriendlyAuthError(error) {
  const code = error?.code
  const message = String(error?.message || '').toLowerCase()

  if (
    code === 'SUPABASE_CONFIG'
    || message.includes('supabase is not configured')
    || message.includes('supabase_url')
    || message.includes('must use https')
  ) {
    return 'Authentication is not configured yet. Add the Supabase project URL and publishable key to .env.local.'
  }
  if (message.includes('server-only') || message.includes('publishable key')) {
    return 'Use a Supabase publishable key in the browser. Server-only keys must stay in Edge Function secrets.'
  }
  if (code === '23505' || code === 'IDENTITY_ALREADY_EXISTS') {
    return 'Those participant identity details are already registered.'
  }
  if (code === 'email_not_confirmed' || message.includes('email not confirmed')) {
    return 'Please confirm your email address before signing in. Check your inbox for the confirmation link.'
  }
  if (code === 'user_already_exists' || message.includes('user already registered') || message.includes('already been registered')) {
    return 'An account with this email already exists. Try signing in instead.'
  }
  if (code === 'weak_password' || message.includes('password should be') || message.includes('weak password')) {
    return 'Choose a stronger password with at least 8 characters.'
  }
  if (message.includes('invalid login credentials') || message.includes('invalid credentials')) {
    return 'The email or password is incorrect.'
  }
  if (message.includes('failed to fetch') || message.includes('network') || error?.name === 'TypeError') {
    return 'We could not reach Supabase. Check your connection and try again.'
  }
  if (code === '42501' || message.includes('row-level security')) {
    return 'Your account was created, but identity setup was blocked by the database permissions. Contact your platform administrator.'
  }
  return 'We could not complete that request. Please try again.'
}

export async function registerWithEmail({ email, password, metadata }) {
  const identityType = String(metadata.identity_type || '').toLowerCase()
  if (!participantTypes.has(identityType)) {
    throw new Error('Choose Student, Teacher, or Alumni.')
  }

  const client = getSupabaseClient()
  setRememberSession(true)
  const safeMetadata = {
    full_name: String(metadata.full_name || '').trim(),
    phone: String(metadata.phone || '').trim(),
    institution_id: metadata.institution_id,
    department_id: metadata.department_id || null,
    identity_type: identityType,
    identity_number: '',
  }
  const { data, error } = await client.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      data: safeMetadata,
      emailRedirectTo: `${window.location.origin}/my-evently`,
    },
  })

  if (error) throw error
  return data
}

export async function signInWithEmail({ email, password, remember }) {
  const client = getSupabaseClient()
  if (typeof remember === 'boolean') setRememberSession(remember)
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  })
  if (error) throw error
  return data
}

export async function signOut() {
  const { error } = await getSupabaseClient().auth.signOut()
  if (error) throw error
}
