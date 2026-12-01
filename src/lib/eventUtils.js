export function formatEventDate(value, options = { month: 'long', day: 'numeric', year: 'numeric' }) {
  if (!value) return 'Date to be announced'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Date to be announced' : date.toLocaleDateString('en-US', options)
}

export function formatEventDateTime(value) {
  if (!value) return 'Date to be announced'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Date to be announced'
    : date.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })
}

export function getSafeImageUrl(value) {
  const url = String(value || '').trim()
  if (!url) return ''
  try {
    const parsed = new URL(url, window.location.origin)
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.href : ''
  } catch {
    return ''
  }
}

export function formatFee(value) {
  const amount = Number(value)
  if (value === null || value === undefined || !Number.isFinite(amount)) return 'Fee unavailable'
  return amount === 0 ? 'Free' : `৳${amount.toLocaleString('en-BD')}`
}

export function calculateCompetitionFee(event, teamMemberCount = 0) {
  const fee = event?.fee_mode === 'per_team'
    ? Number(event.team_registration_fee) || 0
    : (Number(event?.student_fee) || 0) * (Math.max(0, Number(teamMemberCount) || 0) + 1)
  return Math.round(fee * 100) / 100
}

export function createEmptyCompetitionMember() {
  return {
    full_name: '',
    student_id: '',
    university: '',
    department: '',
    email: '',
    phone: '',
    participant_type: 'student',
  }
}

export function normalizeCompetitionMembers(members) {
  if (!Array.isArray(members)) return []
  return members
    .filter((member) => member && typeof member === 'object' && !Array.isArray(member))
    .map((member) => ({
      ...createEmptyCompetitionMember(),
      ...member,
      full_name: String(member.full_name || ''),
      student_id: String(member.student_id || ''),
      university: String(member.university || ''),
      department: String(member.department || ''),
      email: String(member.email || ''),
      phone: String(member.phone || ''),
      participant_type: String(member.participant_type || 'student'),
    }))
}

export function normalizePaymentAccounts(accounts, { includeEmpty = false } = {}) {
  if (!Array.isArray(accounts)) return []
  const normalized = accounts.map((account) => ({
    number: String(account?.number ?? ''),
    note: String(account?.note ?? ''),
  }))
  return includeEmpty ? normalized : normalized.filter((account) => account.number.trim())
}

export function getStartingFee(event) {
  if (event.listing_type === 'competition') {
    const fee = Number(event.fee_mode === 'per_team' ? event.team_registration_fee : event.student_fee)
    return Number.isFinite(fee) ? fee : null
  }
  const fees = [
    event.student_fee,
    event.teacher_fee,
    ...(event.alumni_allowed === false ? [] : [event.alumni_fee]),
  ]
    .filter((value) => value !== null && value !== undefined && value !== '')
    .map(Number)
    .filter(Number.isFinite)
  return fees.length ? Math.min(...fees) : null
}

export function getRegistrationAvailability(event, registrationCount, now = Date.now()) {
  const status = String(event.status || '').toLowerCase()
  const startsAt = Date.parse(event.event_start)
  const deadline = Date.parse(event.registration_deadline)
  const limit = event.seat_limit === null ? null : Number(event.seat_limit)
  const count = registrationCount === null || registrationCount === undefined
    ? null
    : Number(registrationCount)

  if (status === 'cancelled') return { state: 'Event Cancelled', closed: true, remaining: null }
  if (status === 'completed' || (Number.isFinite(startsAt) && startsAt <= now)) {
    return { state: 'Event Completed', closed: true, remaining: null }
  }
  if (status !== 'published' || (Number.isFinite(deadline) && deadline < now)) {
    return { state: 'Registration Closed', closed: true, remaining: null }
  }
  if (limit !== null && count !== null && limit - count <= 0) {
    return { state: 'Event Full', closed: true, remaining: 0 }
  }
  if (Number.isFinite(deadline) && deadline - now <= 24 * 60 * 60 * 1000) {
    return { state: 'Registration Closing Soon', closed: false, remaining: limit === null || count === null ? null : limit - count }
  }

  return {
    state: 'Registration Open',
    closed: false,
    remaining: limit === null || count === null ? null : limit - count,
  }
}

export function slugify(value) {
  return String(value || '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function normalizeOptions(options) {
  const values = typeof options === 'string'
    ? options.split(',')
    : Array.isArray(options) ? options : []
  return values.map((option) => {
    if (typeof option === 'string') return option.trim()
    if (option && typeof option === 'object') {
      return String(option.label ?? option.value ?? '').trim()
    }
    throw new Error('An event form select has an invalid option.')
  }).filter(Boolean)
}

function getCustomFieldArray(value) {
  let fields = value
  if (typeof fields === 'string') {
    try {
      fields = JSON.parse(fields)
    } catch (error) {
      throw new Error('This event has an invalid additional-form configuration.', { cause: error })
    }
  }
  if (!Array.isArray(fields) && fields && typeof fields === 'object') {
    fields = fields.fields ?? fields.custom_form_fields ?? fields.additional_fields ?? fields.additionalFields
  }
  if (typeof fields === 'string') {
    try {
      fields = JSON.parse(fields)
    } catch (error) {
      throw new Error('This event has an invalid additional-form configuration.', { cause: error })
    }
  }
  return fields
}

export function normalizeCustomFields(value) {
  if (value === null || value === undefined) return []
  const fields = getCustomFieldArray(value)
  if (!Array.isArray(fields)) throw new Error('This event has an invalid additional-form configuration.')

  const allowedTypes = new Set(['text', 'textarea', 'number', 'select', 'multiselect', 'checkbox', 'url'])
  const legacyTypes = {
    dropdown: 'select',
    radio: 'select',
    email: 'text',
    phone: 'text',
    'multi-select': 'multiselect',
    'multi select': 'multiselect',
    multi_select: 'multiselect',
  }
  const usedIds = new Set()
  return fields.map((field, index) => {
    if (!field || typeof field !== 'object' || Array.isArray(field)) {
      throw new Error('This event has an invalid additional-form field.')
    }
    const label = String(field.label || field.title || '').trim()
    const storedType = String(field.type || field.field_type || 'text').toLowerCase()
    const type = legacyTypes[storedType] || storedType
    const baseId = String(field.id || field.name || slugify(label) || `field-${index + 1}`).trim()
    if (!label || !baseId || !allowedTypes.has(type)) {
      throw new Error('This event has an unsupported additional-form field.')
    }
    let id = baseId
    let suffix = 2
    while (usedIds.has(id)) {
      id = `${baseId}-${suffix}`
      suffix += 1
    }
    usedIds.add(id)
    const options = ['select', 'multiselect'].includes(type) ? normalizeOptions(field.options) : []
    if (['select', 'multiselect'].includes(type) && !options.length) {
      throw new Error(`“${label}” has no options configured.`)
    }
    return {
      id,
      label,
      type,
      required: field.required === true,
      statement: String(field.statement ?? field.checkbox_statement ?? field.checkboxText ?? '').trim(),
      options,
    }
  })
}

export function getCustomFieldAnswerError(field, answer) {
  const hasValue = field.type === 'checkbox'
    ? answer === true || (typeof answer === 'string'
      && Boolean(answer.trim())
      && !['false', '0', 'no'].includes(answer.trim().toLowerCase()))
    : Array.isArray(answer)
      ? answer.length > 0
      : typeof answer === 'boolean' ? answer : String(answer ?? '').trim() !== ''
  if (field.required && !hasValue) return `${field.label} is required.`
  if (field.type === 'select' && answer && !field.options.includes(answer)) {
    return `Choose a valid option for ${field.label}.`
  }
  const multiValues = Array.isArray(answer)
    ? answer
    : typeof answer === 'string' ? answer.split(',').map((value) => value.trim()).filter(Boolean) : []
  if (field.type === 'multiselect' && multiValues.some((value) => !field.options.includes(value))) {
    return `Choose valid options for ${field.label}.`
  }
  if (field.type === 'number' && answer !== '' && answer !== undefined && !Number.isFinite(Number(answer))) {
    return `Enter a valid number for ${field.label}.`
  }
  if (field.type === 'url' && String(answer || '').trim()) {
    try {
      const url = new URL(String(answer).trim())
      if (!['http:', 'https:'].includes(url.protocol)) return `Enter a valid URL for ${field.label}.`
    } catch {
      return `Enter a valid URL for ${field.label}.`
    }
  }
  return ''
}

export function normalizeCustomFieldAnswers(fields, answers) {
  const normalized = answers && typeof answers === 'object' && !Array.isArray(answers)
    ? { ...answers }
    : {}
  fields.forEach((field) => {
    if (field.type === 'checkbox') {
      const answer = normalized[field.id]
      if (typeof answer === 'boolean') return
      if (typeof answer === 'string') {
        const normalizedAnswer = answer.trim().toLowerCase()
        if (['true', 'false'].includes(normalizedAnswer)) {
          normalized[field.id] = normalizedAnswer === 'true'
        } else if (!answer.trim()) {
          normalized[field.id] = false
        }
      } else {
        normalized[field.id] = false
      }
    } else if (field.type === 'multiselect') {
      const values = Array.isArray(normalized[field.id])
        ? normalized[field.id]
        : typeof normalized[field.id] === 'string'
          ? normalized[field.id].split(',')
          : normalized[field.id] === true && field.options.length === 1
            ? [field.options[0]]
            : []
      normalized[field.id] = [...new Set(values.map((value) => String(value).trim()).filter(Boolean))]
    }
  })
  return normalized
}

export function getCustomFieldAnswerEntries(fields, answers) {
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return []
  const fieldList = getCustomFieldArray(fields)
  const labels = new Map((Array.isArray(fieldList) ? fieldList : []).map((field) => {
    const id = String(field?.id || field?.name || '')
    const label = field?.type === 'checkbox'
      ? field.statement || field.checkbox_statement || field.checkboxText
      : ''
    return [id, String(label || field?.label || field?.title || field?.name || id)]
  }))
  return Object.entries(answers)
    .filter(([, answer]) => answer !== null && answer !== undefined
      && (typeof answer === 'boolean'
        || (Array.isArray(answer) ? answer.length > 0 : String(answer).trim() !== '')))
    .map(([id, answer]) => ({
      id,
      label: labels.get(id) || id,
      answer: typeof answer === 'boolean'
        ? answer ? 'Yes' : 'No'
        : Array.isArray(answer)
          ? answer.map(String).join(', ')
          : typeof answer === 'object'
            ? JSON.stringify(answer)
            : String(answer),
    }))
}
