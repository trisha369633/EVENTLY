import { getSupabaseClient } from '../lib/supabase.js'
import { normalizeCompetitionMembers } from '../lib/eventUtils.js'
import { getAdminEventsByIds } from './eventService.js'
import { getAdminOrganizationLabels, saveParticipantProfileIdentity } from './profileService.js'
import { getPlatformRoles, requireSuperAdmin } from './roleService.js'

const REGISTRATION_COLUMNS = [
  'id',
  'event_id',
  'team_name',
  'competition_members',
  'user_id',
  'full_name',
  'email',
  'phone',
  'participant_type',
  'institution_id',
  'department_id',
  'identity_number',
  'form_answers',
  'fee_amount',
  'registration_status',
  'registered_at',
].join(', ')

const ADMIN_REGISTRATION_COLUMNS = [
  'id',
  'event_id',
  'team_name',
  'competition_members',
  'user_id',
  'full_name',
  'email',
  'phone',
  'participant_type',
  'institution_id',
  'department_id',
  'identity_number',
  'form_answers',
  'fee_amount',
  'registration_status',
  'registered_at',
].join(', ')

const REPORT_REGISTRATION_COLUMNS = [
  'id',
  'event_id',
  'user_id',
  'participant_type',
  'institution_id',
  'department_id',
  'fee_amount',
  'registration_status',
  'registered_at',
].join(', ')

const PARTICIPANT_REGISTRATION_COLUMNS = [
  'id',
  'event_id',
  'user_id',
  'full_name',
  'email',
  'phone',
  'participant_type',
  'institution_id',
  'department_id',
  'form_answers',
  'fee_amount',
  'registration_status',
  'registered_at',
].join(', ')

const reportPageSize = 1000

function firstValue(...values) {
  return values.find((value) => value !== null && value !== undefined && String(value).trim() !== '') ?? null
}

async function getCurrentUserId() {
  const { data, error } = await getSupabaseClient().auth.getUser()
  if (error) throw error
  if (!data.user) throw new Error('Sign in to continue.')
  return data.user.id
}

async function resolveAdminRegistrationOrganizations(rows) {
  if (!rows.length) return []
  const client = getSupabaseClient()
  const userIds = [...new Set(rows.map((row) => row.user_id).filter(Boolean))]
  const fallbackRows = []
  for (let offset = 0; offset < userIds.length; offset += 500) {
    const { data, error } = await client.rpc(
      'admin_get_registration_organization_fallbacks',
      { p_user_ids: userIds.slice(offset, offset + 500) },
    )
    if (error) throw error
    fallbackRows.push(...(data || []))
  }
  const fallbackByUser = new Map(fallbackRows.map((fallback) => [String(fallback.user_id), fallback]))
  const institutionIds = rows.flatMap((row) => {
    const fallback = fallbackByUser.get(String(row.user_id))
    return [row.institution_id, fallback?.institution_id].filter(Boolean)
  })
  const departmentIds = rows.flatMap((row) => {
    const fallback = fallbackByUser.get(String(row.user_id))
    return [row.department_id, fallback?.department_id].filter(Boolean)
  })
  const labels = await getAdminOrganizationLabels(institutionIds, departmentIds)

  return rows.map((row) => {
    const fallback = fallbackByUser.get(String(row.user_id)) || {}
    const institutionId = firstValue(row.institution_id, fallback.institution_id)
    const departmentId = firstValue(row.department_id, fallback.department_id)
    const institutionName = firstValue(
      labels.institutions.get(String(institutionId)),
      row.university,
      row.institution,
      fallback.institution_name,
    )
    const departmentName = firstValue(
      labels.departments.get(String(departmentId)),
      row.department,
      fallback.department_name,
    )
    return {
      ...row,
      institution_id: institutionId || (institutionName ? `name:${String(institutionName).toLowerCase()}` : null),
      department_id: departmentId || (departmentName ? `name:${String(departmentName).toLowerCase()}` : null),
      institution_name: institutionName || '—',
      department_name: departmentName || '—',
    }
  })
}

async function saveRegistrationProfile(registrationData) {
  await saveParticipantProfileIdentity({
    full_name: String(registrationData.full_name || ''),
    phone: String(registrationData.phone || ''),
    identity_type: registrationData.participant_type || null,
    institution_id: registrationData.institution_id || null,
    department_id: registrationData.department_id || null,
    identity_number: String(registrationData.identity_number || ''),
  })
}

export async function registerForEvent(registrationData) {
  if (registrationData.competition && registrationData.registration_id) {
    return updateMyCompetitionRegistration(registrationData)
  }
  const userId = await getCurrentUserId()
  if (registrationData.competition
    && (!Number.isFinite(Number(registrationData.fee_amount)) || Number(registrationData.fee_amount) < 0)) {
    throw new Error('The competition fee could not be calculated.')
  }
  await saveRegistrationProfile(registrationData)
  const competitionMembers = normalizeCompetitionMembers(registrationData.competition_members)
  const guests = registrationData.competition
    ? competitionMembers.map((member) => ({
        full_name: String(member.full_name || '').trim(),
        relationship: 'team_member',
      }))
    : registrationData.guests || []
  const { data, error } = await getSupabaseClient().rpc('register_event_with_guests', {
    p_event_id: Number(registrationData.event_id),
    p_full_name: registrationData.full_name.trim(),
    p_email: registrationData.email.trim().toLowerCase(),
    p_phone: registrationData.phone.trim(),
    p_participant_type: registrationData.participant_type,
    p_institution_id: Number(registrationData.institution_id),
    p_department_id: registrationData.department_id ? Number(registrationData.department_id) : null,
    p_identity_number: registrationData.identity_number.trim(),
    p_form_answers: registrationData.form_answers || {},
    p_guests: guests,
  })
  if (error) throw error
  const registration = Array.isArray(data) ? data[0] : data
  if (!registration) throw new Error('The database did not confirm the registration.')
  if (registrationData.competition) {
    const { data: updatedRegistration, error: updateError } = await getSupabaseClient()
      .from('event_registrations')
      .update({
        team_name: registrationData.team_name || null,
        competition_members: competitionMembers,
      })
      .eq('id', registration.id)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle()
    if (updateError || !updatedRegistration) {
      const cause = updateError || new Error('No matching registration row was updated.')
      if (!updateError) {
        console.error('Competition details were not saved because the registration row was not returned.', {
          registrationId: registration.id,
          userId,
        })
      }
      const error = new Error(
        `Registration ${registration.id} was created, but competition details could not be saved: ${cause.message}`,
        { cause },
      )
      error.registrationId = registration.id
      error.registrationStage = 'competition_details'
      throw error
    }
    return updatedRegistration
  }
  return registration
}

export async function updateMyCompetitionRegistration(registrationData) {
  const userId = await getCurrentUserId()
  const registrationId = Number(registrationData.registration_id)
  const eventId = Number(registrationData.event_id)
  const feeAmount = Number(registrationData.fee_amount)
  if (!Number.isSafeInteger(registrationId) || registrationId <= 0) {
    throw new Error('The competition registration could not be identified.')
  }
  if (!Number.isSafeInteger(eventId) || eventId <= 0) {
    throw new Error('The competition could not be identified.')
  }
  if (!Number.isFinite(feeAmount) || feeAmount < 0) {
    throw new Error('The competition fee could not be calculated.')
  }

  const client = getSupabaseClient()
  const competitionMembers = normalizeCompetitionMembers(registrationData.competition_members)
  const { data: paymentRows, error: paymentError } = await client
    .from('event_payment_submissions')
    .select('id')
    .eq('registration_id', registrationId)
    .limit(1)
  if (paymentError) throw paymentError
  if (paymentRows?.length) {
    throw new Error('Competition details can no longer be edited after payment proof is submitted.')
  }

  await saveRegistrationProfile(registrationData)
  const { data, error } = await client
    .from('event_registrations')
    .update({
      full_name: registrationData.full_name.trim(),
      email: registrationData.email.trim().toLowerCase(),
      phone: registrationData.phone.trim(),
      participant_type: registrationData.participant_type,
      institution_id: Number(registrationData.institution_id),
      department_id: registrationData.department_id ? Number(registrationData.department_id) : null,
      identity_number: registrationData.identity_number.trim(),
      form_answers: registrationData.form_answers || {},
      team_name: registrationData.team_name || null,
      competition_members: competitionMembers,
      fee_amount: feeAmount,
    })
    .eq('id', registrationId)
    .eq('event_id', eventId)
    .eq('user_id', userId)
    .eq('registration_status', 'registered')
    .select('*')
    .maybeSingle()

  if (error) throw error
  if (!data) {
    console.error('Competition details were not saved because the registration row was not returned.', {
      registrationId,
      userId,
    })
    throw new Error('The competition registration could not be updated. Refresh and try again.')
  }
  return data
}

export async function completeEventRegistration(registrationData) {
  const userId = await getCurrentUserId()
  await saveRegistrationProfile(registrationData)
  const file = registrationData.file
  if (!globalThis.crypto?.randomUUID) {
    throw new Error('Secure file naming is unavailable in this browser. Update your browser and try again.')
  }
  const idempotencyKey = registrationData.idempotencyKey || globalThis.crypto.randomUUID()
  const client = getSupabaseClient()
  let path = null
  let storage = null

  if (!registrationData.isFree) {
    if (!file || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      throw new Error('Choose a JPG, PNG, or WEBP payment screenshot.')
    }
    if (file.size > 5 * 1024 * 1024) {
      throw new Error('The payment screenshot must be 5 MB or smaller.')
    }
    if (!globalThis.crypto?.randomUUID) {
      throw new Error('Secure file naming is unavailable in this browser. Update your browser and try again.')
    }

    const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
    path = `${userId}/pending/${idempotencyKey}.${extensions[file.type]}`
    storage = client.storage.from('evently-payment-proofs')
    const { error: uploadError } = await storage.upload(path, file, {
      cacheControl: '3600',
      contentType: file.type,
      upsert: false,
    })
    if (uploadError) {
      const error = new Error(uploadError.message, { cause: uploadError })
      error.code = uploadError.code
      error.registrationStage = 'payment_proof_upload'
      throw error
    }
  }

  const { data, error } = await client.rpc('complete_event_registration_with_payment', {
    p_event_id: Number(registrationData.event_id),
    p_full_name: registrationData.full_name.trim(),
    p_email: registrationData.email.trim().toLowerCase(),
    p_phone: registrationData.phone.trim(),
    p_participant_type: registrationData.participant_type,
    p_institution_id: Number(registrationData.institution_id),
    p_department_id: registrationData.department_id ? Number(registrationData.department_id) : null,
    p_identity_number: registrationData.identity_number.trim(),
    p_form_answers: registrationData.form_answers || {},
    p_guests: registrationData.guests || [],
    p_payment_method: registrationData.payment_method,
    p_transaction_id: String(registrationData.transaction_id || '').trim(),
    p_sender_phone: String(registrationData.sender_phone || '').trim() || null,
    p_payment_note: String(registrationData.payment_note || '').trim() || null,
    p_screenshot_path: path,
    p_idempotency_key: idempotencyKey,
  })
  if (error) {
    if (storage && path) await storage.remove([path])
    throw error
  }
  const result = Array.isArray(data) ? data[0] : data
  if (!result?.registration_id) throw new Error('The database did not confirm the completed registration.')
  return result
}

export async function getMyRegistrations() {
  const userId = await getCurrentUserId()
  const { data, error } = await getSupabaseClient()
    .from('event_registrations')
    .select(REGISTRATION_COLUMNS)
    .eq('user_id', userId)
    .order('registered_at', { ascending: false })

  if (error) throw error
  return data || []
}

export async function getMyCompetitionRegistrationDetails(registrationId) {
  const userId = await getCurrentUserId()
  const { data, error } = await getSupabaseClient()
    .from('event_registrations')
    .select('team_name, competition_members, fee_amount')
    .eq('id', registrationId)
    .eq('user_id', userId)
    .maybeSingle()

  if (error) throw error
  if (!data) throw new Error('The competition team details could not be found for this registration.')
  return data
}

export async function getMyCompetitionRegistration({ registrationId, eventId }) {
  const userId = await getCurrentUserId()
  let query = getSupabaseClient()
    .from('event_registrations')
    .select(REGISTRATION_COLUMNS)
    .eq('user_id', userId)

  if (registrationId) query = query.eq('id', Number(registrationId))
  if (eventId) query = query.eq('event_id', Number(eventId))

  const { data, error } = await query.maybeSingle()
  if (error) throw error
  return data || null
}

export async function syncMyCompetitionRegistrationFee(registrationId, feeAmount) {
  const userId = await getCurrentUserId()
  const amount = Number(feeAmount)
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error('The competition fee could not be calculated.')
  }
  const { data, error } = await getSupabaseClient()
    .from('event_registrations')
    .update({ fee_amount: amount })
    .eq('id', Number(registrationId))
    .eq('user_id', userId)
    .select('id, fee_amount')
    .maybeSingle()
  if (error) throw error
  if (!data) throw new Error('The competition fee could not be updated.')
  return Number(data.fee_amount)
}

export async function getMyRegisteredEventDetails() {
  const { data, error } = await getSupabaseClient().rpc('get_my_registered_event_details')
  if (error) throw error
  return data || []
}

export async function getRegistrationByEvent(eventId) {
  const userId = await getCurrentUserId()
  const client = getSupabaseClient()
  const { data, error } = await client
    .from('event_registrations')
    .select(REGISTRATION_COLUMNS)
    .eq('event_id', eventId)
    .eq('user_id', userId)
    .maybeSingle()

  if (error) throw error
  if (!data) return null
  if (Number(data.fee_amount) <= 0) return data

  // Paid rows with no payment submission are abandoned pre-payment registrations
  // from the old registration-first flow, not submitted registrations.
  const { data: payments, error: paymentError } = await client
    .from('event_payment_submissions')
    .select('id')
    .eq('registration_id', data.id)
    .limit(1)
  if (paymentError) throw paymentError
  return payments?.length ? data : null
}

export async function getEventRegistrations(eventId) {
  const userId = await getCurrentUserId()
  const roles = await getPlatformRoles(userId)
  if (!roles.includes('super_admin')) {
    throw new Error('Only super admins can view event registrations.')
  }

  const { data, error } = await getSupabaseClient()
    .from('event_registrations')
    .select(REGISTRATION_COLUMNS)
    .eq('event_id', eventId)
    .order('registered_at', { ascending: false })

  if (error) throw error
  return data || []
}

export async function getAdminRegistrations({
  page = 0,
  pageSize = 20,
  search = '',
  eventId = '',
  participantType = '',
  status = '',
} = {}) {
  await requireSuperAdmin()

  let query = getSupabaseClient()
    .from('event_registrations')
    .select(ADMIN_REGISTRATION_COLUMNS, { count: 'exact' })
    .order('registered_at', { ascending: false })
    .order('id', { ascending: false })
    .range(page * pageSize, page * pageSize + pageSize - 1)

  if (eventId) query = query.eq('event_id', eventId)
  if (participantType) query = query.eq('participant_type', participantType)
  if (status) query = query.eq('registration_status', status)
  const safeSearch = String(search).replace(/[,%()_*\\\r\n]/g, ' ').trim().slice(0, 100)
  if (safeSearch) {
    const pattern = `*${safeSearch}*`
    query = query.or([
      `full_name.ilike.${pattern}`,
      `email.ilike.${pattern}`,
      `phone.ilike.${pattern}`,
      `identity_number.ilike.${pattern}`,
    ].join(','))
  }

  const { data, error, count } = await query
  if (error) throw error
  const rows = data || []
  const [events, resolvedRows] = await Promise.all([
    getAdminEventsByIds(rows.map((row) => row.event_id)),
    resolveAdminRegistrationOrganizations(rows),
  ])
  const eventById = new Map(events.map((event) => [String(event.id), event]))
  return {
    registrations: resolvedRows.map((row) => ({
      ...row,
      event: eventById.get(String(row.event_id)) || null,
    })),
    count: count || 0,
  }
}

export async function getAllAdminRegistrations(filters = {}, pageSize = 500) {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) {
    throw new Error('Registration export page size must be a positive integer.')
  }
  const registrations = []
  let page = 0
  let count = Infinity
  while (registrations.length < count) {
    const result = await getAdminRegistrations({ ...filters, page, pageSize })
    registrations.push(...result.registrations)
    count = result.count
    if (result.registrations.length < pageSize) break
    page += 1
  }
  return registrations
}

export async function getAdminReportRegistrations(filters = {}, { includeParticipantData = false } = {}) {
  await requireSuperAdmin()
  const columns = includeParticipantData ? PARTICIPANT_REGISTRATION_COLUMNS : REPORT_REGISTRATION_COLUMNS
  const rows = []
  let offset = 0

  while (true) {
    let query = getSupabaseClient()
      .from('event_registrations')
      .select(columns)
      .order('registered_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + reportPageSize - 1)

    if (filters.eventId) query = query.eq('event_id', filters.eventId)
    if (filters.registrationIds?.length) query = query.in('id', filters.registrationIds)
    if (filters.participantType) query = query.eq('participant_type', filters.participantType)
    if (filters.status) query = query.eq('registration_status', filters.status)
    if (filters.userId) query = query.eq('user_id', filters.userId)
    if (filters.start) query = query.gte('registered_at', filters.start)
    if (filters.endExclusive) query = query.lt('registered_at', filters.endExclusive)
    if (includeParticipantData && filters.search) {
      const safeSearch = String(filters.search).replace(/[,%()_*\\\r\n]/g, ' ').trim().slice(0, 100)
      if (safeSearch) {
        const pattern = `*${safeSearch}*`
        query = query.or([
          `full_name.ilike.${pattern}`,
          `email.ilike.${pattern}`,
          `phone.ilike.${pattern}`,
          `identity_number.ilike.${pattern}`,
        ].join(','))
      }
    }

    const { data, error } = await query
    if (error) throw error
    const pageRows = data || []
    rows.push(...pageRows)
    if (pageRows.length < reportPageSize) break
    offset += reportPageSize
  }

  if (!rows.length) return []
  const [events, resolvedRows] = await Promise.all([
    getAdminEventsByIds(rows.map((row) => row.event_id)),
    resolveAdminRegistrationOrganizations(rows),
  ])
  const eventById = new Map(events.map((event) => [String(event.id), event]))
  return resolvedRows
    .map((row) => ({
      ...row,
      event: eventById.get(String(row.event_id)) || null,
    }))
    .filter((row) => !filters.institutionId || String(row.institution_id) === String(filters.institutionId))
    .filter((row) => !filters.departmentId || String(row.department_id) === String(filters.departmentId))
}

export async function getRecentAdminRegistrations(limit = 5) {
  const result = await getAdminRegistrations({ page: 0, pageSize: limit })
  return result.registrations
}

export async function getAdminRegistrationTotal() {
  await requireSuperAdmin()
  const { count, error } = await getSupabaseClient()
    .from('event_registrations')
    .select('id', { count: 'exact', head: true })
  if (error) throw error
  return count || 0
}

export { REGISTRATION_COLUMNS }