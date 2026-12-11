import { useEffect, useMemo, useState } from 'react'
import Icon from '../../components/Icon.jsx'
import { CustomRegistrationFieldControl } from '../../components/CustomRegistrationFieldControls.jsx'
import CompetitionRegistration from './CompetitionRegistration.jsx'
import { useAuth } from '../../context/useAuth.js'
import {
  formatEventDateTime,
  formatFee,
  getCustomFieldAnswerError,
  getRegistrationAvailability,
  normalizeCustomFieldAnswers,
  normalizeCustomFields,
  normalizePaymentAccounts,
} from '../../lib/eventUtils.js'
import { navigate } from '../../lib/navigation.js'
import {
  getPublishedEventBySlug,
  getPublicRegistrationCounts,
  getEventGuestSettings,
} from '../../services/eventService.js'
import { getUserIdentity } from '../../services/identityService.js'
import { getProfile, listDepartments, listInstitutions, resolveOrganizationId } from '../../services/profileService.js'
import { completeEventRegistration, getRegistrationByEvent, registerForEvent } from '../../services/registrationService.js'

const participantTypes = ['student', 'teacher', 'alumni']

function normalizeChildAgeCategory(value) {
  const category = String(value || '').trim().toLowerCase()
  if (['under_6', 'under_6_years'].includes(category)) return 'under_6'
  if (['above_6', 'above_6_years', '6_plus'].includes(category)) return 'above_6'
  return ''
}

function getChildGuestFee(event, category) {
  const normalizedCategory = normalizeChildAgeCategory(category)
  if (normalizedCategory === 'under_6') return Number(event?.child_under_6_fee || 0)
  if (normalizedCategory === 'above_6') return Number(event?.child_above_6_fee || 0)
  return 0
}

function childAgeCategoryLabel(category) {
  const normalizedCategory = normalizeChildAgeCategory(category)
  if (normalizedCategory === 'under_6') return 'Under 6 Years'
  if (normalizedCategory === 'above_6') return 'Above 6 Years'
  return ''
}

function registrationErrorMessage(error) {
  const message = String(error?.message || '').toLowerCase()
  if (error?.registrationStage === 'payment_proof_upload') {
    return `Payment screenshot upload failed: ${error.message || 'storage permissions rejected the upload.'}`
  }
  if (message.includes('participant role is required')) {
    return 'A participant role is required to register for this event.'
  }
  if (error?.code === '23505' || message.includes('unique_event_user') || message.includes('duplicate key')) {
    return 'You already have a registration for this event.'
  }
  if (message.includes('deadline') || message.includes('registration is closed')) {
    return 'The registration deadline has passed. The database did not accept this registration.'
  }
  if (message.includes('seat') || message.includes('full')) {
    return 'This event has reached its seat limit.'
  }
  if (message.includes('status') || message.includes('published')) {
    return 'This event is no longer accepting registrations.'
  }
  if (error?.code === '42501' || message.includes('row-level security') || message.includes('permission denied')) {
    return 'Supabase denied a database permission during registration. This does not by itself mean your account lacks the participant role; please contact the platform administrator with this error.'
  }
  if (error?.code === '23503' || error?.code === '23514') {
    return 'Some registration details are no longer valid. Review your institution, department, and participant type.'
  }
  return error?.message || 'We could not submit your registration. Your information is still here; please try again.'
}

function EventRegistration({ slug }) {
  const { user, loading: authLoading, roles } = useAuth()
  const [event, setEvent] = useState(null)
  const [counts, setCounts] = useState(null)
  const [registration, setRegistration] = useState(null)
  const [institutions, setInstitutions] = useState([])
  const [departments, setDepartments] = useState([])
  const [values, setValues] = useState({
    full_name: '',
    email: '',
    phone: '',
    participant_type: '',
    institution_id: '',
    department_id: '',
    identity_number: '',
  })
  const [answers, setAnswers] = useState({})
  const [errors, setErrors] = useState({})
  const [loading, setLoading] = useState(true)
  const [lookupsLoading, setLookupsLoading] = useState(false)
  const [hydratedUserKey, setHydratedUserKey] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [success, setSuccess] = useState(null)
  const [error, setError] = useState('')
  const [lookupError, setLookupError] = useState('')
  const [formConfigurationError, setFormConfigurationError] = useState('')
  const [customFields, setCustomFields] = useState([])
  const [guestSettings, setGuestSettings] = useState({
    isEnabled: false,
    maxGuests: 0,
    remainingCapacity: 0,
    relationships: [],
    commonFee: 0,
  })
  const [bringingGuests, setBringingGuests] = useState(false)
  const [guests, setGuests] = useState([])
  const [step, setStep] = useState(1)
  const [paymentMethod, setPaymentMethod] = useState('bkash')
  const [transactionId, setTransactionId] = useState('')
  const [senderPhone, setSenderPhone] = useState('')
  const [paymentNote, setPaymentNote] = useState('')
  const [paymentFile, setPaymentFile] = useState(null)
  const [idempotencyKey, setIdempotencyKey] = useState('')
  const [copiedPaymentAccount, setCopiedPaymentAccount] = useState(null)
  const [paymentCopyError, setPaymentCopyError] = useState('')
  const [profileType, setProfileType] = useState('')
  const allowedParticipantTypes = useMemo(() => (
    event?.alumni_allowed === false
      ? participantTypes.filter((type) => type !== 'alumni')
      : participantTypes
  ), [event?.alumni_allowed])

  useEffect(() => {
    if (copiedPaymentAccount === null) return undefined
    const timeout = window.setTimeout(() => setCopiedPaymentAccount(null), 1500)
    return () => window.clearTimeout(timeout)
  }, [copiedPaymentAccount])

  useEffect(() => {
    let active = true
    getPublishedEventBySlug(slug)
      .then(async (item) => {
        if (!active) return
        setEvent(item)
        if (!item) return
        try {
          setCustomFields(normalizeCustomFields(item.custom_form_fields))
          setFormConfigurationError('')
        } catch (fieldError) {
          setCustomFields([])
          setFormConfigurationError(fieldError.message)
        }
        try {
          const nextCounts = await getPublicRegistrationCounts([item.id])
          if (active) setCounts(nextCounts[String(item.id)] ?? 0)
        } catch {
          if (active) setCounts(null)
        }
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || 'This event could not be loaded.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [slug])

  useEffect(() => {
    if (!event || event.listing_type === 'competition') return undefined
    let active = true
    getEventGuestSettings(event.id)
      .then((rows) => {
        if (!active) return
        const first = rows[0]
        const commonFee = Number(first?.common_guest_fee ?? rows.find((row) => row.relationship && row.relationship !== 'child')?.guest_fee ?? 0)
        setGuestSettings({
          isEnabled: Boolean(first?.is_enabled),
          maxGuests: Number(first?.max_guests_per_participant || 0),
          remainingCapacity: Number(first?.remaining_guest_capacity || 0),
          commonFee,
          relationships: [
            ...['father', 'mother', 'sister', 'brother', 'husband', 'wife'].map((relationship) => ({
              value: relationship,
              label: relationship[0].toUpperCase() + relationship.slice(1),
              fee: commonFee,
            })),
            { value: 'child', label: 'Child', fee: 0 },
          ],
        })
      })
      .catch(() => {
        if (active) setGuestSettings({ isEnabled: false, maxGuests: 0, remainingCapacity: 0, relationships: [], commonFee: 0 })
      })
    return () => {
      active = false
    }
  }, [event])

  useEffect(() => {
    if (authLoading || !user || !event) return undefined
    let active = true
    Promise.all([
      getProfile(user.id),
      getUserIdentity(user.id),
      listInstitutions(),
      getRegistrationByEvent(event.id),
    ])
      .then(async ([nextProfile, identity, nextInstitutions, existingRegistration]) => {
        if (!active) return
        setLookupError('')
        if (!nextInstitutions.length) setLookupError('No active universities are available for registration. Contact the platform administrator.')
        setRegistration(existingRegistration)
        const nextProfileType = String(identity?.identity_type || '').toLowerCase()
        setProfileType(nextProfileType)
        const institutionId = resolveOrganizationId(
          nextInstitutions,
          existingRegistration?.institution_id || identity?.institution_id || nextProfile?.institution_id,
          nextProfile?.university || nextProfile?.institution || nextProfile?.institution_name,
        )
        const nextDepartments = institutionId ? await listDepartments(institutionId) : []
        const departmentId = resolveOrganizationId(
          nextDepartments,
          existingRegistration?.department_id || identity?.department_id || nextProfile?.department_id,
          nextProfile?.department || nextProfile?.department_name,
        )
        if (!active) return
        setInstitutions(nextInstitutions)
        setDepartments(nextDepartments)
        const nextValues = {
          full_name: nextProfile?.full_name || '',
          email: nextProfile?.email || user.email || '',
          phone: nextProfile?.phone || '',
          participant_type: allowedParticipantTypes.includes(nextProfileType) ? nextProfileType : '',
          institution_id: institutionId,
          department_id: departmentId,
          identity_number: identity?.identity_number || '',
        }
        setValues(nextValues)
        if (institutionId && !nextDepartments.length) setLookupError('No active departments are available for this university.')
      })
      .catch((loadError) => {
        if (active) {
          setRegistration(null)
          setDepartments([])
          setProfileType('')
          setValues({
            full_name: '',
            email: user.email || '',
            phone: '',
            participant_type: '',
            institution_id: '',
            department_id: '',
            identity_number: '',
          })
          setLookupError(loadError.message || 'Your registration details could not be loaded.')
        }
      })
      .finally(() => {
        if (active) {
          setHydratedUserKey(`${user.id}:${event.id}`)
          setLookupsLoading(false)
        }
      })
    return () => {
      active = false
    }
  }, [authLoading, user, event, allowedParticipantTypes])

  useEffect(() => {
    if (!user || !event || !hydratedUserKey) return
    const key = `evently-registration-draft:${user.id}:${event.id}`
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) || 'null')
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
        const savedValues = saved.values && typeof saved.values === 'object' && !Array.isArray(saved.values)
          ? { ...saved.values }
          : {}
        if (event.alumni_allowed === false && savedValues.participant_type === 'alumni') {
          savedValues.participant_type = ''
        }
        setValues((current) => ({ ...current, ...savedValues }))
        setAnswers(saved.answers && typeof saved.answers === 'object' && !Array.isArray(saved.answers)
          ? saved.answers
          : {})
        setBringingGuests(Boolean(saved.bringingGuests))
        setGuests(Array.isArray(saved.guests)
          ? saved.guests
            .filter((guest) => guest && typeof guest === 'object' && !Array.isArray(guest))
            .map((guest) => ({
              full_name: String(guest.full_name ?? ''),
              relationship: String(guest.relationship ?? ''),
              child_age_category: String(guest.child_age_category ?? ''),
            }))
          : [])
      }
    } catch {
      sessionStorage.removeItem(key)
    }
  }, [hydratedUserKey, event, user])

  useEffect(() => {
    if (!user || !event || !hydratedUserKey) return
    const key = `evently-registration-draft:${user.id}:${event.id}`
    sessionStorage.setItem(key, JSON.stringify({
      values,
      answers,
      bringingGuests,
      guests,
    }))
  }, [values, answers, bringingGuests, guests, hydratedUserKey, event, user])

  const availability = useMemo(
    () => event ? getRegistrationAvailability(event, counts) : null,
    [event, counts],
  )
  const alumniRegistrationBlocked = event?.alumni_allowed === false && profileType === 'alumni'
  const initialLookupsLoading = Boolean(user && event && hydratedUserKey !== `${user.id}:${event.id}`)
  const allLookupsLoading = lookupsLoading || initialLookupsLoading

  const updateValue = (key, value) => {
    setValues((current) => ({ ...current, [key]: value }))
    setErrors((current) => ({ ...current, [key]: '' }))
  }

  const onInstitutionChange = async (institutionId) => {
    updateValue('institution_id', institutionId)
    updateValue('department_id', '')
    setDepartments([])
    if (!institutionId) return
    setLookupsLoading(true)
    setLookupError('')
    try {
      const nextDepartments = await listDepartments(institutionId)
      setDepartments(nextDepartments)
      if (!nextDepartments.length) setLookupError('No active departments are available for this university.')
    } catch (loadError) {
      setLookupError(loadError.message || 'Departments could not be loaded.')
    } finally {
      setLookupsLoading(false)
    }
  }

  const copyPaymentAccount = async (number, index) => {
    setPaymentCopyError('')
    setCopiedPaymentAccount(null)
    try {
      await navigator.clipboard.writeText(number)
      setCopiedPaymentAccount({ index })
    } catch {
      setPaymentCopyError('Copy was unavailable. Select and copy the payment number manually.')
    }
  }

  const validate = () => {
    const nextErrors = {}
    for (const [key, label] of [
      ['full_name', 'Full name'],
      ['email', 'Email address'],
      ['phone', 'Phone number'],
      ['participant_type', 'Participant type'],
      ['institution_id', 'University'],
      ['department_id', 'Department'],
      ['identity_number', 'Student / Employee ID'],
    ]) {
      if (!String(values[key] || '').trim()) nextErrors[key] = `${label} is required.`
    }
    if (alumniRegistrationBlocked) {
      nextErrors.participant_type = 'Your profile is set to Alumni, and alumni registration is not enabled for this event.'
    } else if (values.participant_type && !allowedParticipantTypes.includes(values.participant_type)) {
      nextErrors.participant_type = event.alumni_allowed === false && values.participant_type === 'alumni'
        ? 'Alumni registration is not enabled for this event.'
        : 'Select an available participant type.'
    }
    if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) nextErrors.email = 'Enter a valid email address.'
    if (values.phone && !/^[+\d\s().-]{8,20}$/.test(values.phone)) nextErrors.phone = 'Enter a valid phone number.'
    if (values.institution_id && !institutions.some((institution) => String(institution.id) === String(values.institution_id))) {
      nextErrors.institution_id = 'Select an active university.'
    }
    if (values.department_id && !departments.some((department) => String(department.id) === String(values.department_id))) {
      nextErrors.department_id = 'Select an active department.'
    }
    customFields.forEach((field) => {
      const fieldError = getCustomFieldAnswerError(field, answers[field.id])
      if (fieldError) nextErrors[`custom:${field.id}`] = fieldError
    })
    if (bringingGuests) {
      if (!guests.length) nextErrors.guests = 'Add at least one guest or turn off guest registration.'
      if (guests.length > guestSettings.maxGuests) nextErrors.guests = `A maximum of ${guestSettings.maxGuests} guest${guestSettings.maxGuests === 1 ? '' : 's'} is allowed.`
      if (guests.length > guestSettings.remainingCapacity) nextErrors.guests = 'The event guest admission limit has been reached.'
      guests.forEach((guest, index) => {
        if (!guest.full_name.trim()) nextErrors[`guest_name_${index}`] = 'Guest full name is required.'
        if (!guestSettings.relationships.some((relationship) => relationship.value === guest.relationship)) {
          nextErrors[`guest_relationship_${index}`] = 'Select an enabled guest relationship.'
        }
        if (guest.relationship === 'child' && !normalizeChildAgeCategory(guest.child_age_category)) {
          nextErrors[`guest_age_${index}`] = 'Select a child age category.'
        }
        if (guest.relationship !== 'child' && guest.child_age_category) {
          nextErrors[`guest_age_${index}`] = 'Child age category is only valid for a child guest.'
        }
      })
    }
    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  const handleContinue = (submitEvent) => {
    submitEvent.preventDefault()
    if (!user || !roles.includes('participant')) {
      setError('A participant account is required to register.')
      return
    }
    if (formConfigurationError) return
    if (!validate()) return
    setError('')
    setStep(2)
  }

  const handleComplete = async (submitEvent) => {
    submitEvent.preventDefault()
    if (!user || !roles.includes('participant')) {
      setError('A participant account is required to register.')
      return
    }
    if (formConfigurationError || !validate()) return

    const grandTotal = (Number(values.participant_type ? event[`${values.participant_type}_fee`] : 0) || 0)
      + (bringingGuests ? guests.reduce((total, guest) => {
        if (guest.relationship === 'child') {
          return total + getChildGuestFee(event, guest.child_age_category)
        }
        return total + Number(guestSettings.commonFee)
      }, 0) : 0)

    if (grandTotal > 0) {
      if (!transactionId.trim()) {
        setError('Transaction ID is required.')
        return
      }
      if (senderPhone && !/^[+\d\s().-]{8,20}$/.test(senderPhone)) {
        setError('Enter a valid payment phone number.')
        return
      }
      if (!paymentFile) {
        setError('Upload a payment screenshot before completing registration.')
        return
      }
    }

    setSubmitting(true)
    setError('')
    try {
      const registrationData = {
        event_id: event.id,
        ...values,
        form_answers: normalizeCustomFieldAnswers(customFields, answers),
        guests: bringingGuests ? guests.map((guest) => ({
          full_name: guest.full_name.trim(),
          relationship: guest.relationship,
          child_age_category: guest.relationship === 'child'
            ? normalizeChildAgeCategory(guest.child_age_category)
            : null,
        })) : [],
      }
      let result
      if (grandTotal <= 0) {
        result = await registerForEvent(registrationData)
      } else {
        const key = idempotencyKey || globalThis.crypto.randomUUID()
        if (!idempotencyKey) setIdempotencyKey(key)
        result = await completeEventRegistration({
          ...registrationData,
          payment_method: paymentMethod,
          transaction_id: transactionId,
          sender_phone: senderPhone,
          payment_note: paymentNote,
          file: paymentFile,
          idempotencyKey: key,
          isFree: false,
        })
      }
      if (!result || typeof result !== 'object') {
        throw new Error('The database did not return the completed registration details.')
      }
      if (Number(result.registration_fee_amount) > 0 || Number(result.fee_amount) > 0) {
        const completedRegistrationId = result.registration_id || result.id
        if (!Number.isSafeInteger(Number(completedRegistrationId)) || Number(completedRegistrationId) <= 0) {
          throw new Error('Registration was completed, but its payment page could not be identified. Open My registrations to continue.')
        }
        sessionStorage.removeItem(`evently-registration-draft:${user.id}:${event.id}`)
        try {
          navigate(`/payments/${completedRegistrationId}`, { replace: true })
        } catch {
          setError('Registration was completed, but the payment page could not be opened. Open My registrations to continue.')
        }
        return
      }
      sessionStorage.removeItem(`evently-registration-draft:${user.id}:${event.id}`)
      setRegistration(result)
      setSuccess(result)
    } catch (submitError) {
      setError(registrationErrorMessage(submitError))
    } finally {
      setSubmitting(false)
    }
  }

  if (loading || authLoading || initialLookupsLoading) return <section className="container event-page-state" aria-live="polite"><p>Preparing your registration…</p></section>
  if (!event) return <section className="not-found container"><span className="eyebrow">EVENT NOT FOUND</span><h1>This event is unavailable.</h1><p>{error || 'Only published events can accept registrations.'}</p><a className="button button-outline" href="/events">Explore events</a></section>
  if (!roles.includes('participant')) return <section className="not-found container"><span className="eyebrow">PARTICIPANT ACCESS</span><h1>Registration is for participants.</h1><p>Sign in with a participant account to register for this event.</p><a className="button button-outline" href="/events">Back to events</a></section>
  if (event.listing_type === 'competition') return <CompetitionRegistration event={event} registrationCount={counts?.[String(event.id)] ?? null} />

  if (success) {
    return (
      <section className="container registration-success">
        <span className="success-icon"><Icon name="check" size={28} /></span>
        <span className="eyebrow">REGISTRATION CONFIRMED</span>
        <h1>You’re registered for {event.title}.</h1>
        <p>Your free-event registration was accepted. No payment is required.</p>
        <div className="registration-summary">
          <div><span>Participant</span><strong>{success.full_name}</strong></div>
          <div><span>Participant type</span><strong>{success.participant_type}</strong></div>
          <div><span>Event starts</span><strong>{formatEventDateTime(event.event_start)}</strong></div>
          <div><span>Registration fee</span><strong>{formatFee(success.fee_amount)}</strong></div>
        </div>
        <div className="registration-success-actions">
          <a className="button button-outline" href="/dashboard/my-events">View my registrations</a>
          <a className="button button-outline" href={`/events/${encodeURIComponent(event.slug)}`}>View event details</a>
        </div>
      </section>
    )
  }

  if (registration) {
    const cancelled = registration.registration_status === 'cancelled'
    return (
      <section className="container event-page-state">
        <span className="eyebrow">{cancelled ? 'REGISTRATION CANCELLED' : 'ALREADY REGISTERED'}</span>
        <h1>{cancelled ? 'This registration was cancelled.' : 'You’re already registered.'}</h1>
        <p>{event.title} · {formatEventDateTime(event.event_start)}</p>
        {Number(registration.fee_amount) > 0 && registration.registration_status === 'registered' && !['cancelled', 'completed'].includes(event.status) && <a className="button button-primary" href={`/payments/${registration.id}`}>Continue to payment</a>}
        {Number(registration.fee_amount) > 0 && ['cancelled', 'completed'].includes(event.status) && <p className="inline-notice">Payment is unavailable because this event is {event.status}.</p>}
        <a className="button button-primary" href="/dashboard/my-events">View my registrations</a>
      </section>
    )
  }

  if (availability.closed) {
    return <section className="container event-page-state"><span className="eyebrow">{availability.state.toUpperCase()}</span><h1>Registration is closed.</h1><p>{event.title} is no longer accepting registrations. The database is the final authority on availability.</p><a className="button button-outline" href={`/events/${encodeURIComponent(event.slug)}`}>View event details</a></section>
  }

  const participantFee = values.participant_type ? event[`${values.participant_type}_fee`] : null
  const paymentAccounts = normalizePaymentAccounts(event.payment_accounts)
  const selectedGuestFees = guests.map((guest) => (
    guest.relationship === 'child'
      ? getChildGuestFee(event, guest.child_age_category)
      : guestSettings.relationships.find((relationship) => relationship.value === guest.relationship)?.fee || guestSettings.commonFee
  ))
  const guestFeeTotal = selectedGuestFees.reduce((total, fee) => total + Number(fee), 0)
  const grandTotal = (Number(participantFee) || 0) + guestFeeTotal

  if (step === 2) {
    return (
      <section className="container registration-page">
        <a className="back-link registration-back-link" href={`/events/${encodeURIComponent(event.slug)}`}><span aria-hidden="true">←</span> Event details</a>
        <div className="registration-page-header">
          <span className="eyebrow">EVENT REGISTRATION</span>
          <h1>Review and {grandTotal > 0 ? 'pay' : 'complete'}</h1>
          <p>{formatEventDateTime(event.event_start)} · {event.venue}</p>
        </div>
        <div className="registration-progress" aria-label="Registration progress">
          <span className="complete">Step 1: Participant &amp; Guests</span>
          <span className="active">Step 2: Payment</span>
        </div>
        {(error || lookupError) && <div className="form-feedback" role="alert">{error || lookupError}</div>}
        <div className="registration-form-layout">
          <form className="registration-form" onSubmit={(submitEvent) => void handleComplete(submitEvent)} noValidate>
            <div className="registration-form-section">
              <h2>Complete registration</h2>
              <dl className="registration-review-list">
                <div><dt>Main participant</dt><dd>{values.full_name}</dd></div>
                <div><dt>Participant type</dt><dd className="capitalize">{values.participant_type}</dd></div>
                <div><dt>Participant fee</dt><dd>{formatFee(participantFee)}</dd></div>
                {bringingGuests && guests.map((guest, index) => (
                  <div key={index}>
                    <dt>{guest.full_name} — {guest.relationship === 'child'
                      ? `Child — ${childAgeCategoryLabel(guest.child_age_category)}`
                      : guest.relationship}</dt>
                    <dd>{formatFee(selectedGuestFees[index])}</dd>
                  </div>
                ))}
                <div className="summary-fee"><dt>Total payable</dt><dd>{formatFee(grandTotal)}</dd></div>
              </dl>
            </div>
            {grandTotal > 0 ? (
              <div className="registration-form-section">
                <h2>Payment details</h2>
                <p>Send the exact total of <strong>{formatFee(grandTotal)}</strong> to an Evently payment number.</p>
                {paymentAccounts.length > 0 && (
                  <ul className="registration-payment-account-list" aria-label="Event payment receiving numbers">
                    {paymentAccounts.map((account, index) => {
                      const number = String(account.number).trim()
                      const note = typeof account.note === 'string' ? account.note.trim() : ''
                      return (
                        <li className="registration-payment-account" key={`${number}-${index}`}>
                          <span className="registration-payment-account-details">
                            <strong>{number}</strong>
                            {note && <span>— {note}</span>}
                          </span>
                          <button
                            className="registration-payment-copy"
                            type="button"
                            aria-label={`Copy payment number ${number}`}
                            onClick={() => void copyPaymentAccount(number, index)}
                          >
                            {copiedPaymentAccount?.index === index ? 'Copied' : 'Copy'}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
                {paymentCopyError && <p className="registration-payment-copy-error" role="alert">{paymentCopyError}</p>}
                <div className="form-grid">
                  <label className="form-field"><span>Payment method</span><select value={paymentMethod} onChange={(changeEvent) => setPaymentMethod(changeEvent.target.value)}><option value="bkash">bKash</option><option value="nagad">Nagad</option><option value="rocket">Rocket</option><option value="other">Other</option></select></label>
                  <label className="form-field"><span>Transaction ID</span><input value={transactionId} onChange={(changeEvent) => setTransactionId(changeEvent.target.value)} required maxLength="128" /></label>
                  <label className="form-field"><span>Payment phone number</span><input type="tel" value={senderPhone} onChange={(changeEvent) => setSenderPhone(changeEvent.target.value)} autoComplete="tel" maxLength="40" /></label>
                  <label className="form-field"><span>Payment screenshot</span><input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" required onChange={(changeEvent) => setPaymentFile(changeEvent.target.files?.[0] || null)} /><small className="admin-muted">JPG, PNG, or WEBP; maximum 5 MB.</small></label>
                  <label className="form-field form-field-full"><span>Additional note <small className="optional-hint">(optional)</small></span><textarea rows="3" maxLength="1000" value={paymentNote} onChange={(changeEvent) => setPaymentNote(changeEvent.target.value)} /></label>
                </div>
              </div>
            ) : (
              <div className="inline-notice" role="status">This is a free event. No payment screenshot or transaction ID is required.</div>
            )}
            <div className="registration-form-actions">
              <button className="button button-outline" type="button" disabled={submitting} onClick={() => setStep(1)}>Back to Details</button>
              <button className="button button-primary" type="submit" disabled={submitting || alumniRegistrationBlocked}>{submitting ? 'Completing registration…' : 'Complete Registration'}</button>
            </div>
          </form>
          <aside className="registration-summary-card">
            <span className="registration-label">REGISTRATION SUMMARY</span>
            <h2>{event.title}</h2>
            <div><span>Participant fee</span><strong>{formatFee(participantFee)}</strong></div>
            {bringingGuests && <div><span>Total guest fee</span><strong>{formatFee(guestFeeTotal)}</strong></div>}
            <div className="summary-fee"><span>Total payable</span><strong>{formatFee(grandTotal)}</strong></div>
          </aside>
        </div>
      </section>
    )
  }

  return (
    <section className="container registration-page">
      <a className="back-link registration-back-link" href={`/events/${encodeURIComponent(event.slug)}`}><span aria-hidden="true">←</span> Event details</a>
      <div className="registration-page-header">
        <span className="eyebrow">EVENT REGISTRATION</span>
        <h1>Register for {event.title}</h1>
        <p>{formatEventDateTime(event.event_start)} · {event.venue}</p>
      </div>
      <div className="registration-progress" aria-label="Registration progress">
        <span className="active">Step 1: Participant &amp; Guests</span>
        <span>Step 2: Payment</span>
      </div>
      {(error || lookupError) && <div className="form-feedback" role="alert">{error || lookupError}</div>}
      {formConfigurationError && <div className="form-feedback" role="alert">{formConfigurationError}</div>}
      <div className="registration-form-layout">
        <form className="registration-form" onSubmit={handleContinue} noValidate>
          <div className="registration-form-section">
            <h2>Your details</h2>
            {alumniRegistrationBlocked && <p className="inline-notice registration-alumni-notice" role="status">Your profile is set to Alumni, and alumni registration is not enabled for this event. You cannot submit a registration.</p>}
            <div className="form-grid">
              <label className="form-field"><span>Full name</span><input value={values.full_name} onChange={(event) => updateValue('full_name', event.target.value)} autoComplete="name" aria-invalid={Boolean(errors.full_name)} />{errors.full_name && <small className="field-error">{errors.full_name}</small>}</label>
              <label className="form-field"><span>Email address</span><input type="email" value={values.email} onChange={(event) => updateValue('email', event.target.value)} autoComplete="email" aria-invalid={Boolean(errors.email)} />{errors.email && <small className="field-error">{errors.email}</small>}</label>
              <label className="form-field"><span>Phone number</span><input type="tel" value={values.phone} onChange={(event) => updateValue('phone', event.target.value)} autoComplete="tel" aria-invalid={Boolean(errors.phone)} />{errors.phone && <small className="field-error">{errors.phone}</small>}</label>
              <label className="form-field"><span>Participant type</span><select value={values.participant_type} onChange={(event) => updateValue('participant_type', event.target.value)} aria-invalid={Boolean(errors.participant_type)}><option value="">Select type</option>{allowedParticipantTypes.map((type) => <option value={type} key={type}>{type[0].toUpperCase() + type.slice(1)}</option>)}</select>{errors.participant_type && <small className="field-error">{errors.participant_type}</small>}</label>
              <label className="form-field"><span>University</span><select value={values.institution_id} onChange={(event) => void onInstitutionChange(event.target.value)} disabled={allLookupsLoading || !institutions.length} aria-invalid={Boolean(errors.institution_id)}><option value="">Select university</option>{institutions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>{errors.institution_id && <small className="field-error">{errors.institution_id}</small>}</label>
                  <label className="form-field"><span>Department</span><select value={values.department_id} onChange={(event) => updateValue('department_id', event.target.value)} disabled={!values.institution_id || allLookupsLoading} aria-invalid={Boolean(errors.department_id)}><option value="">Select department</option>{departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>{errors.department_id && <small className="field-error">{errors.department_id}</small>}</label>
              <label className="form-field form-field-last"><span>Student / Employee ID</span><input value={values.identity_number} onChange={(event) => updateValue('identity_number', event.target.value)} aria-invalid={Boolean(errors.identity_number)} />{errors.identity_number && <small className="field-error">{errors.identity_number}</small>}</label>
            </div>
          </div>

          {customFields.length > 0 && (
            <div className="registration-form-section">
              <h2>Additional information</h2>
              <div className="form-grid">
                {customFields.map((field) => {
                  const errorKey = `custom:${field.id}`
                  const update = (value) => {
                    setAnswers((current) => ({ ...current, [field.id]: value }))
                    setErrors((current) => ({ ...current, [errorKey]: '' }))
                  }
                  if (field.type === 'checkbox' || field.type === 'multiselect') {
                    return <CustomRegistrationFieldControl
                      key={field.id}
                      field={field}
                      value={answers[field.id]}
                      onChange={update}
                      error={errors[errorKey]}
                    />
                  }
                  if (field.type === 'textarea') {
                    return <label className="form-field form-field-full" key={field.id}><span>{field.label}{field.required ? ' *' : ''}</span><textarea rows="4" value={answers[field.id] ?? ''} onChange={(event) => update(event.target.value)} aria-invalid={Boolean(errors[errorKey])} />{errors[errorKey] && <small className="field-error">{errors[errorKey]}</small>}</label>
                  }
                  if (field.type === 'select') {
                    return <label className="form-field" key={field.id}><span>{field.label}{field.required ? ' *' : ''}</span><select value={answers[field.id] ?? ''} onChange={(event) => update(event.target.value)} aria-invalid={Boolean(errors[errorKey])}><option value="">Select an option</option>{field.options.map((option) => <option key={`${field.id}-${option}`} value={option}>{option}</option>)}</select>{errors[errorKey] && <small className="field-error">{errors[errorKey]}</small>}</label>
                  }
                  return <label className="form-field" key={field.id}><span>{field.label}{field.required ? ' *' : ''}</span><input type={field.type} value={answers[field.id] ?? ''} onChange={(event) => update(event.target.value)} aria-invalid={Boolean(errors[errorKey])} />{errors[errorKey] && <small className="field-error">{errors[errorKey]}</small>}</label>
                })}
              </div>
            </div>
          )}

          {guestSettings.isEnabled && (
            <div className="registration-form-section">
              <h2>Guests &amp; Family</h2>
              <label className="check-option">
                <input type="checkbox" checked={bringingGuests} onChange={(changeEvent) => {
                  setBringingGuests(changeEvent.target.checked)
                  if (changeEvent.target.checked && !guests.length) setGuests([{ full_name: '', relationship: '', child_age_category: '' }])
                  if (!changeEvent.target.checked) setGuests([])
                }} />
                <span>Are you bringing guest(s)?</span>
              </label>
              {bringingGuests && (
                <div className="guest-registration-list">
                  {guests.map((guest, index) => {
                    const selectedRelationship = guestSettings.relationships.find((relationship) => relationship.value === guest.relationship)
                    return (
                      <div className="guest-registration-row" key={index}>
                        <label className="form-field">
                          <span>Guest {index + 1} full name</span>
                          <input value={guest.full_name} onChange={(changeEvent) => setGuests((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, full_name: changeEvent.target.value } : item))} />
                          {errors[`guest_name_${index}`] && <small className="field-error">{errors[`guest_name_${index}`]}</small>}
                        </label>
                        <label className="form-field">
                          <span>Relationship</span>
                          <select value={guest.relationship} onChange={(changeEvent) => setGuests((current) => current.map((item, itemIndex) => itemIndex === index ? {
                            ...item,
                            relationship: changeEvent.target.value,
                            child_age_category: changeEvent.target.value === 'child' ? item.child_age_category : '',
                          } : item))}>
                            <option value="">Select relationship</option>
                            {guestSettings.relationships.map((relationship) => <option value={relationship.value} key={relationship.value}>{relationship.label}</option>)}
                          </select>
                          {errors[`guest_relationship_${index}`] && <small className="field-error">{errors[`guest_relationship_${index}`]}</small>}
                        </label>
                        {guest.relationship === 'child' && (
                          <label className="form-field">
                            <span>Child Age Category</span>
                            <select
                              value={normalizeChildAgeCategory(guest.child_age_category)}
                              onChange={(changeEvent) => setGuests((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, child_age_category: changeEvent.target.value } : item))}
                              aria-invalid={Boolean(errors[`guest_age_${index}`])}
                            >
                              <option value="">Select age category</option>
                              <option value="under_6">Under 6 Years — {formatFee(getChildGuestFee(event, 'under_6'))}</option>
                              <option value="above_6">Above 6 Years — {formatFee(getChildGuestFee(event, 'above_6'))}</option>
                            </select>
                            {errors[`guest_age_${index}`] && <small className="field-error">{errors[`guest_age_${index}`]}</small>}
                          </label>
                        )}
                        <div className="guest-row-actions">
                          {selectedRelationship && (
                            <small className="guest-row-fee">
                              Guest fee: {guest.relationship === 'child' && !guest.child_age_category
                                ? 'Select age category'
                                : formatFee(selectedGuestFees[index])}
                            </small>
                          )}
                          <button className="inline-button danger-link" type="button" onClick={() => setGuests((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Remove guest</button>
                        </div>
                      </div>
                    )
                  })}
                  {errors.guests && <p className="field-error" role="alert">{errors.guests}</p>}
                  <button
                    className="button button-outline button-small"
                    type="button"
                    disabled={guests.length >= guestSettings.maxGuests || guests.length >= guestSettings.remainingCapacity}
                    onClick={() => setGuests((current) => [...current, { full_name: '', relationship: '', child_age_category: '' }])}
                  >
                    Add guest
                  </button>
                  {guests.length >= guestSettings.remainingCapacity && guestSettings.remainingCapacity === 0 && <small className="field-error">The event guest admission limit has been reached.</small>}
                </div>
              )}
            </div>
          )}

          <button className="button button-primary button-wide auth-submit" type="submit" disabled={submitting || allLookupsLoading || Boolean(formConfigurationError) || alumniRegistrationBlocked || !institutions.length || !departments.length}>
            Continue to Payment {!submitting && <Icon name="arrow" size={18} />}
          </button>
        </form>

        <aside className="registration-summary-card">
          <span className="registration-label">REGISTRATION SUMMARY</span>
          <h2>{event.title}</h2>
          <div><span>Participant</span><strong>{values.full_name || 'Your name'}</strong></div>
          <div><span>Participant type</span><strong>{values.participant_type || 'Select a type'}</strong></div>
          <div className="summary-fee"><span>Registration fee</span><strong>{participantFee === null ? 'Select participant type' : formatFee(participantFee)}</strong></div>
          {bringingGuests && guests.map((guest, index) => {
            const relationship = guestSettings.relationships.find((item) => item.value === guest.relationship)
            return relationship ? (
              <div key={index}>
                <span>
                  Guest {index + 1} — {relationship.label}
                  {guest.relationship === 'child' && guest.child_age_category
                    ? ` — ${childAgeCategoryLabel(guest.child_age_category)}`
                    : ''}
                </span>
                <strong>
                  {guest.relationship === 'child' && !guest.child_age_category
                    ? 'Select age category'
                    : formatFee(selectedGuestFees[index])}
                </strong>
              </div>
            ) : null
          })}
          {bringingGuests && <div><span>Total guest fee</span><strong>{formatFee(guestFeeTotal)}</strong></div>}
          <div className="summary-fee"><span>Total payable</span><strong>{participantFee === null ? 'Select participant type' : formatFee(grandTotal)}</strong></div>
          <p>The database calculates and validates the final fee. Paid event registrations reserve a seat while payment is awaiting review.</p>
          {event.seat_limit !== null && counts === null && <small>Availability is verified by the database when you submit.</small>}
        </aside>
      </div>
    </section>
  )
}

export default EventRegistration
