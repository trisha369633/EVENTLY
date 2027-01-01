import { getSupabaseClient } from '../lib/supabase.js'
import { requireSuperAdmin } from './roleService.js'

export async function getProfile(userId) {
  const { data, error } = await getSupabaseClient()
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle()

  if (error) throw error
  return data
}

export async function listInstitutions() {
  const { data, error } = await getSupabaseClient()
    .from('institutions')
    .select('id, name')
    .eq('is_active', true)
    .order('name')

  if (error) throw error
  return data
}

export async function listDepartments(institutionId) {
  const { data, error } = await getSupabaseClient()
    .from('departments')
    .select('id, name, institution_id')
    .eq('institution_id', institutionId)
    .eq('is_active', true)
    .order('name')

  if (error) throw error
  return data
}

export async function getParticipantProfileData(userId) {
  const client = getSupabaseClient()
  const [profileResult, identityResult, institutionsResult, departmentsResult] = await Promise.all([
    client.from('profiles').select('*').eq('id', userId).maybeSingle(),
    client.from('user_identities')
      .select('id, identity_type, institution_id, department_id, identity_number, is_verified')
      .eq('user_id', userId)
      .maybeSingle(),
    client.from('institutions').select('id, name').eq('is_active', true).order('name'),
    client.from('departments')
      .select('id, institution_id, name, code')
      .eq('is_active', true)
      .order('name'),
  ])

  if (profileResult.error) throw profileResult.error
  if (identityResult.error) throw identityResult.error
  if (institutionsResult.error) throw institutionsResult.error
  if (departmentsResult.error) throw departmentsResult.error

  return {
    profile: profileResult.data,
    identity: identityResult.data,
    institutions: institutionsResult.data || [],
    departments: departmentsResult.data || [],
  }
}

export function resolveOrganizationId(options, preferredId, fallbackName = '') {
  const preferred = String(preferredId ?? '').trim()
  const byId = options.find((option) => String(option.id) === preferred)
  if (byId) return String(byId.id)

  const targetName = String(fallbackName || preferred).trim().toLowerCase()
  if (!targetName) return ''
  const byName = options.find((option) => String(option.name || '').trim().toLowerCase() === targetName)
  return byName ? String(byName.id) : ''
}

export async function saveParticipantProfileIdentity(input) {
  const { error } = await getSupabaseClient().rpc('upsert_my_participant_profile_identity', {
    p_full_name: input.full_name.trim(),
    p_phone: input.phone.trim() || null,
    p_identity_type: input.identity_type || null,
    p_institution_id: input.institution_id || null,
    p_department_id: input.department_id || null,
    p_identity_number: input.identity_number.trim() || null,
  })

  if (error) throw error
}

export async function saveParticipantProfileDetails({ userId, bloodGroup, semester, avatarFile, removeAvatar }) {
  const client = getSupabaseClient()
  let avatarUrl = null
  let uploadedPath = ''

  if (avatarFile) {
    const extension = avatarFile.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
    uploadedPath = `${userId}/${Date.now()}.${extension}`
    const { error: uploadError } = await client.storage.from('avatars').upload(uploadedPath, avatarFile, {
      contentType: avatarFile.type,
      upsert: false,
    })
    if (uploadError) throw uploadError
    avatarUrl = client.storage.from('avatars').getPublicUrl(uploadedPath).data.publicUrl
  } else if (!removeAvatar) {
    const { data: currentProfile, error: profileError } = await client
      .from('profiles')
      .select('avatar_url')
      .eq('id', userId)
      .maybeSingle()
    if (profileError) throw profileError
    avatarUrl = currentProfile?.avatar_url || null
  }

  const { data, error } = await client
    .from('profiles')
    .update({
      blood_group: bloodGroup || null,
      semester: semester || null,
      avatar_url: avatarUrl,
    })
    .eq('id', userId)
    .select('*')
    .maybeSingle()

  if (error || !data) {
    if (uploadedPath) {
      const { error: cleanupError } = await client.storage.from('avatars').remove([uploadedPath])
      if (cleanupError) {
        throw new Error(`${error?.message || 'Your profile could not be updated.'} The uploaded photo could not be cleaned up.`)
      }
    }
    if (error) throw error
    throw new Error('Your profile could not be updated.')
  }

  return data
}

export async function getAdminOrganizationLabels(institutionIds, departmentIds) {
  await requireSuperAdmin()
  const client = getSupabaseClient()
  const uniqueInstitutions = [...new Set(institutionIds.filter(Boolean))]
  const uniqueDepartments = [...new Set(departmentIds.filter(Boolean))]
  const [institutionsResult, departmentsResult] = await Promise.all([
    uniqueInstitutions.length
      ? client.from('institutions').select('id, name').in('id', uniqueInstitutions)
      : Promise.resolve({ data: [], error: null }),
    uniqueDepartments.length
      ? client.from('departments').select('id, name').in('id', uniqueDepartments)
      : Promise.resolve({ data: [], error: null }),
  ])
  if (institutionsResult.error) throw institutionsResult.error
  if (departmentsResult.error) throw departmentsResult.error
  return {
    institutions: new Map((institutionsResult.data || []).map((item) => [String(item.id), item.name])),
    departments: new Map((departmentsResult.data || []).map((item) => [String(item.id), item.name])),
  }
}
