import { useEffect, useMemo, useState } from 'react'
import Icon from '../../components/Icon.jsx'
import { useAuth } from '../../context/useAuth.js'
import { formatEventDateTime, formatFee, getRegistrationAvailability, normalizeCustomFields } from '../../lib/eventUtils.js'
import { navigate } from '../../lib/navigation.js'
import { getUserIdentity } from '../../services/identityService.js'
import { getProfile, listDepartments, listInstitutions } from '../../services/profileService.js'
import { getRegistrationByEvent, registerForEvent } from '../../services/registrationService.js'
import { submitEventPayment } from '../../services/paymentService.js'

const emptyMember = () => ({
  full_name: '',
  student_id: '',
  university: '',
  department: '',
  email: '',
  phone: '',
  participant_type: 'student',
})

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

function isValidPhone(value) {
  return /^[+\d\s().-]{8,20}$/.test(value)
}

function Field({ label, value, onChange, error, type = 'text', ...props }) {
  return (
    <label className="form-field">
      <span>{label}</span>
      <input type={type} value={value} onChange={(event) => onChange(event.target.value)} aria-invalid={Boolean(error)} {...props} />
      {error && <small className="field-error">{error}</small>}
    </label>
  )
}

function CompetitionRegistration({ event, registrationCount }) {
  const { user, roles } = useAuth()
  const participationOptions = event.participation_mode === 'both'
    ? ['individual', 'team']
    : [event.participation_mode || 'individual']
  const { customFields, configurationError } = useMemo(() => {
    try {
      return { customFields: normalizeCustomFields(event.custom_form_fields), configurationError: '' }
    } catch (configurationFailure) {
      return { customFields: [], configurationError: configurationFailure.message }
    }
  }, [event.custom_form_fields])
  const [participation, setParticipation] = useState(participationOptions.includes('individual') ? 'individual' : 'team')
  const [teamName, setTeamName] = useState('')
  const [leader, setLeader] = useState({
    full_name: '',
    email: '',
    phone: '',
    participant_type: 'student',
    institution_id: '',
    department_id: '',
    identity_number: '',
  })
  const [members, setMembers] = useState([])
  const [institutions, setInstitutions] = useState([])
  const [departments, setDepartments] = useState([])
  const [answers, setAnswers] = useState({})
  const [registration, setRegistration] = useState(null)
  const [loading, setLoading] = useState(true)
  const [lookupError, setLookupError] = useState('')
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [step, setStep] = useState(1)
  const [success, setSuccess] = useState(null)
  const [paymentMethod, setPaymentMethod] = useState('bkash')
  const [feeMismatch, setFeeMismatch] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([
      getProfile(user.id),
      getUserIdentity(user.id),
      listInstitutions(),
      getRegistrationByEvent(event.id),
    ])
      .then(async ([profile, identity, institutionRows, existingRegistration]) => {
        if (!active) return
        setInstitutions(institutionRows)
        setRegistration(existingRegistration)
        const institutionId = identity?.institution_id || ''
        setLeader({
          full_name: profile?.full_name || '',
          email: profile?.email || user.email || '',
          phone: profile?.phone || '',
          participant_type: 'student',
          institution_id: institutionId,
          department_id: identity?.department_id || '',
          identity_number: identity?.identity_number || '',
        })
        if (institutionId) setDepartments(await listDepartments(institutionId))
        if (!institutionRows.length) setLookupError('No active universities are available for registration.')
      })
      .catch((loadError) => {
        if (active) setLookupError(loadError.message || 'Your registration details could not be loaded.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [event.id, user])

  const availability = useMemo(() => getRegistrationAvailability(event, registrationCount), [event, registrationCount])
  const totalFee = useMemo(() => {
    if (event.fee_mode === 'per_team') {
      return Math.round((Number(event.team_registration_fee) || 0) * 100) / 100
    }
    const types = [leader.participant_type, ...(participation === 'team' ? members.map((member) => member.participant_type) : [])]
    const totalCents = types.reduce((total, type) => (
      total + Math.round((Number(event[`${type}_fee`]) || 0) * 100)
    ), 0)
    return totalCents / 100
  }, [event, leader.participant_type, members, participation])
  const minTeamSize = Math.max(1, Number(event.min_team_size) || 1)
  const maxTeamSize = Math.max(minTeamSize, Number(event.max_team_size) || 5)
  const maxTeammates = Math.max(0, maxTeamSize - 1)
  const minTeammates = participation === 'team' ? Math.max(0, minTeamSize - 1) : 0
  const paymentAccounts = Array.isArray(event.payment_accounts)
    ? event.payment_accounts.filter((account) => account && String(account.number || '').trim())
    : []

  const updateLeader = (key, value) => {
    setLeader((current) => ({ ...current, [key]: value }))
    setErrors((current) => ({ ...current, [key]: '' }))
  }

  const updateMember = (index, key, value) => {
    setMembers((current) => current.map((member, memberIndex) => (
      memberIndex === index ? { ...member, [key]: value } : member
    )))
    setErrors((current) => ({ ...current, [`member_${index}_${key}`]: '' }))
  }

  const changeUniversity = async (institutionId) => {
    updateLeader('institution_id', institutionId)
    updateLeader('department_id', '')
    setDepartments([])
    if (!institutionId) return
    try {
      setDepartments(await listDepartments(institutionId))
    } catch (loadError) {
      setLookupError(loadError.message || 'Departments could not be loaded.')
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
      if (!String(leader[key] || '').trim()) nextErrors[key] = `${label} is required.`
    }
    if (leader.email && !isValidEmail(leader.email)) nextErrors.email = 'Enter a valid email address.'
    if (leader.phone && !isValidPhone(leader.phone)) nextErrors.phone = 'Enter a valid phone number.'
    if (leader.institution_id && !institutions.some((item) => String(item.id) === String(leader.institution_id))) {
      nextErrors.institution_id = 'Select an active university.'
    }
    if (leader.department_id && !departments.some((item) => String(item.id) === String(leader.department_id))) {
      nextErrors.department_id = 'Select an active department.'
    }
    if (participation === 'team') {
      if (!teamName.trim()) nextErrors.team_name = 'Team name is required.'
      if (members.length < minTeammates) nextErrors.members = `Add at least ${minTeammates} teammate${minTeammates === 1 ? '' : 's'}.`
      if (members.length > maxTeammates) nextErrors.members = `A team can have at most ${maxTeamSize} members, including the leader.`
      members.forEach((member, index) => {
        for (const [key, label] of [
          ['full_name', 'Full name'],
          ['student_id', 'Student / Employee ID'],
          ['university', 'University'],
          ['department', 'Department'],
          ['email', 'Email address'],
          ['phone', 'Phone number'],
          ['participant_type', 'Participant type'],
        ]) {
          if (!String(member[key] || '').trim()) nextErrors[`member_${index}_${key}`] = `${label} is required.`
        }
        if (member.email && !isValidEmail(member.email)) nextErrors[`member_${index}_email`] = 'Enter a valid email address.'
        if (member.phone && !isValidPhone(member.phone)) nextErrors[`member_${index}_phone`] = 'Enter a valid phone number.'
      })
    }
    customFields.forEach((field) => {
      const answer = answers[field.id]
      if (field.required && (field.type === 'checkbox' ? answer !== true : !String(answer ?? '').trim())) {
        nextErrors[`custom:${field.id}`] = `${field.label} is required.`
      }
      if (field.type === 'select' && answer && !field.options.includes(answer)) {
        nextErrors[`custom:${field.id}`] = `Choose a valid option for ${field.label}.`
      }
    })
    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  const createRegistration = async () => {
    if (!validate()) return
    setBusy(true)
    setError('')
    try {
      const competitionMembers = participation === 'team'
        ? members.map((member) => ({
            full_name: member.full_name.trim(),
            student_id: member.student_id.trim(),
            university: member.university.trim(),
            department: member.department.trim(),
            email: member.email.trim().toLowerCase(),
            phone: member.phone.trim(),
            participant_type: member.participant_type,
            member_role: 'Team Member',
          }))
        : []
      const guests = competitionMembers.map((member) => ({
        full_name: member.full_name,
        guest_name: member.full_name,
        relationship: 'Team Member',
        age_category: 'adult',
        child_age_category: null,
        member_role: 'Team Member',
        student_id: member.student_id,
        university: member.university,
        department: member.department,
        email: member.email,
        phone: member.phone,
        participant_type: member.participant_type,
      }))
      const saved = await registerForEvent({
        event_id: event.id,
        ...leader,
        form_answers: answers,
        guests,
        competition: true,
        team_name: participation === 'team' ? teamName.trim() : null,
        competition_members: competitionMembers,
        fee_amount: totalFee,
      })
      setRegistration(saved)
      const savedFee = Number(saved.fee_amount)
      if (!Number.isFinite(savedFee) || Math.round(savedFee * 100) !== Math.round(totalFee * 100)) {
        setFeeMismatch(`The database-calculated fee (${formatFee(saved.fee_amount)}) does not match the competition total (${formatFee(totalFee)}). Your registration details were saved, but payment is blocked until an administrator corrects the competition fee configuration.`)
        return
      }
      if (totalFee > 0) {
        setStep(2)
      } else {
        setSuccess(saved)
      }
    } catch (submitError) {
      const message = submitError.message || 'Competition registration could not be completed.'
      setError(message.toLowerCase().includes('guest registration is disabled for this event')
        ? 'Team registration could not be completed because the competition registration settings are incomplete. Please contact the organizer.'
        : message)
    } finally {
      setBusy(false)
    }
  }

  const handlePayment = async (submitEvent) => {
    submitEvent.preventDefault()
    const formData = new FormData(submitEvent.currentTarget)
    const file = formData.get('screenshot')
    if (!(file instanceof File) || !file.size) {
      setError('Upload a payment screenshot before submitting.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await submitEventPayment({
        userId: user.id,
        registrationId: registration.id,
        paymentMethod,
        transactionId: String(formData.get('transactionId') || ''),
        senderPhone: String(formData.get('senderPhone') || ''),
        paymentNote: String(formData.get('paymentNote') || ''),
        file,
      })
      navigate(`/payments/${registration.id}`, { replace: true })
    } catch (paymentError) {
      setError(paymentError.message || 'Payment proof could not be submitted. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <section className="container event-page-state" aria-live="polite"><p>Preparing your competition registration…</p></section>
  if (!roles.includes('participant')) return <section className="not-found container"><span className="eyebrow">PARTICIPANT ACCESS</span><h1>Registration is for participants.</h1><p>Sign in with a participant account to register for this competition.</p><a className="button button-outline" href="/events">Back to events</a></section>
  if (availability.closed) return <section className="container event-page-state"><span className="eyebrow">{availability.state.toUpperCase()}</span><h1>Registration is closed.</h1><p>{event.title} is no longer accepting registrations.</p><a className="button button-outline" href={`/events/${encodeURIComponent(event.slug)}`}>View competition</a></section>
  if (feeMismatch) return <section className="container event-page-state"><span className="eyebrow">PAYMENT NEEDS REVIEW</span><h1>We couldn’t confirm the competition fee.</h1><p role="alert">{feeMismatch}</p><a className="button button-outline" href="/dashboard/my-events">View my registrations</a></section>
  if (registration && !success && step === 1) return (
    <section className="container event-page-state">
      <span className="eyebrow">ALREADY REGISTERED</span><h1>You’re already registered.</h1><p>{event.title} · {formatEventDateTime(event.event_start)}</p>
      {Number(registration.fee_amount) > 0 && <a className="button button-primary" href={`/payments/${registration.id}`}>Continue to payment</a>}
      <a className="button button-outline" href="/dashboard/my-events">View my registrations</a>
    </section>
  )
  if (success) return (
    <section className="container registration-success">
      <span className="success-icon"><Icon name="check" size={28} /></span><span className="eyebrow">REGISTRATION CONFIRMED</span>
      <h1>You’re registered for {event.title}.</h1><p>No payment is required.</p>
      {teamName && <p>Team: <strong>{teamName}</strong></p>}
      <div className="registration-summary"><div><span>Participant</span><strong>{success.full_name}</strong></div><div><span>Registration fee</span><strong>{formatFee(totalFee)}</strong></div></div>
      <a className="button button-outline" href="/dashboard/my-events">View my registrations</a>
    </section>
  )

  const leaderFields = (
    <div className="form-grid">
      <Field label={participation === 'team' ? 'Team Leader name' : 'Full name'} value={leader.full_name} onChange={(value) => updateLeader('full_name', value)} error={errors.full_name} autoComplete="name" />
      <Field label="Email address" type="email" value={leader.email} onChange={(value) => updateLeader('email', value)} error={errors.email} autoComplete="email" />
      <Field label="Phone number" type="tel" value={leader.phone} onChange={(value) => updateLeader('phone', value)} error={errors.phone} autoComplete="tel" />
      <label className="form-field"><span>Participant type</span><select value="student" disabled><option value="student">Student</option></select></label>
      <label className="form-field"><span>University</span><select value={leader.institution_id} onChange={(changeEvent) => void changeUniversity(changeEvent.target.value)} aria-invalid={Boolean(errors.institution_id)}><option value="">Select university</option>{institutions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>{errors.institution_id && <small className="field-error">{errors.institution_id}</small>}</label>
      <label className="form-field"><span>Department</span><select value={leader.department_id} onChange={(changeEvent) => updateLeader('department_id', changeEvent.target.value)} disabled={!leader.institution_id || !departments.length} aria-invalid={Boolean(errors.department_id)}><option value="">Select department</option>{departments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>{errors.department_id && <small className="field-error">{errors.department_id}</small>}</label>
      <Field label="Student / Employee ID" value={leader.identity_number} onChange={(value) => updateLeader('identity_number', value)} error={errors.identity_number} />
    </div>
  )

  return (
    <section className="container registration-page">
      <a className="back-link registration-back-link" href={`/events/${encodeURIComponent(event.slug)}`}><span aria-hidden="true">←</span> Competition details</a>
      <div className="registration-page-header"><span className="eyebrow">COMPETITION REGISTRATION</span><h1>{step === 1 ? `Register for ${event.title}` : 'Review and pay'}</h1><p>{formatEventDateTime(event.event_start)} · {event.venue}</p></div>
      <div className="registration-progress" aria-label="Registration progress"><span className={step === 1 ? 'active' : 'complete'}>Step 1: Team details</span><span className={step === 2 ? 'active' : ''}>Step 2: Payment</span></div>
      {(error || lookupError || configurationError) && <div className="form-feedback" role="alert">{error || lookupError || configurationError}</div>}
      {step === 1 ? (
        <div className="registration-form-layout">
          <form className="registration-form" onSubmit={(submitEvent) => { submitEvent.preventDefault(); void createRegistration() }} noValidate>
            {participationOptions.length > 1 && <div className="registration-form-section"><h2>Participation</h2><label className="form-field"><span>Choose how to participate</span><select value={participation} onChange={(changeEvent) => setParticipation(changeEvent.target.value)}><option value="individual">Individual</option><option value="team">Team</option></select></label></div>}
            {participation === 'team' && <div className="registration-form-section"><h2>Team information</h2><Field label="Team Name" value={teamName} onChange={setTeamName} error={errors.team_name} maxLength="120" /><p className="admin-muted">Teams must have {minTeamSize}–{maxTeamSize} members, including the leader.</p></div>}
            <div className="registration-form-section"><h2>{participation === 'team' ? 'Team Leader details' : 'Participant details'}</h2>{leaderFields}</div>
            {participation === 'team' && <div className="registration-form-section">
              <div className="admin-section-heading"><div><h2>Team Members</h2><p>{members.length + 1} of {maxTeamSize} team members, including the leader</p></div><button className="button button-outline button-small" type="button" disabled={members.length >= maxTeammates} onClick={() => setMembers((current) => [...current, emptyMember()])}>+ Add Teammate</button></div>
              {members.map((member, index) => <div className="guest-registration-row" key={index}>
                <h3>Teammate {index + 1}</h3>
                <div className="form-grid">
                  {[
                    ['full_name', 'Full Name'],
                    ['student_id', 'Student / Employee ID'],
                    ['university', 'University'],
                    ['department', 'Department'],
                    ['email', 'Email'],
                    ['phone', 'Phone'],
                  ].map(([key, label]) => <Field key={key} label={label} type={key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'} value={member[key]} onChange={(value) => updateMember(index, key, value)} error={errors[`member_${index}_${key}`]} />)}
                  <label className="form-field"><span>Participant type</span><select value="student" disabled><option value="student">Student</option></select></label>
                </div>
                <button className="inline-button danger-link" type="button" disabled={members.length <= minTeammates} onClick={() => setMembers((current) => current.filter((_, memberIndex) => memberIndex !== index))}>Remove teammate</button>
              </div>)}
              {errors.members && <p className="field-error" role="alert">{errors.members}</p>}
            </div>}
            {customFields.length > 0 && <div className="registration-form-section"><h2>Additional information</h2><div className="form-grid">{customFields.map((field) => {
              const errorKey = `custom:${field.id}`
              if (field.type === 'checkbox') return <label className="form-field custom-checkbox-field" key={field.id}><span>{field.label}{field.required ? ' *' : ''}</span><input type="checkbox" checked={Boolean(answers[field.id])} onChange={(changeEvent) => setAnswers((current) => ({ ...current, [field.id]: changeEvent.target.checked }))} />{errors[errorKey] && <small className="field-error">{errors[errorKey]}</small>}</label>
              if (field.type === 'textarea') return <label className="form-field form-field-full" key={field.id}><span>{field.label}{field.required ? ' *' : ''}</span><textarea rows="4" value={answers[field.id] ?? ''} onChange={(changeEvent) => setAnswers((current) => ({ ...current, [field.id]: changeEvent.target.value }))} />{errors[errorKey] && <small className="field-error">{errors[errorKey]}</small>}</label>
              if (field.type === 'select') return <label className="form-field" key={field.id}><span>{field.label}{field.required ? ' *' : ''}</span><select value={answers[field.id] ?? ''} onChange={(changeEvent) => setAnswers((current) => ({ ...current, [field.id]: changeEvent.target.value }))}><option value="">Select an option</option>{field.options.map((option) => <option key={option} value={option}>{option}</option>)}</select>{errors[errorKey] && <small className="field-error">{errors[errorKey]}</small>}</label>
              return <Field key={field.id} label={`${field.label}${field.required ? ' *' : ''}`} type={field.type} value={answers[field.id] ?? ''} onChange={(value) => setAnswers((current) => ({ ...current, [field.id]: value }))} error={errors[errorKey]} />
            })}</div></div>}
            <div className="registration-form-actions"><button className="button button-primary" type="submit" disabled={busy || Boolean(configurationError)}>{busy ? 'Registering…' : 'Continue'}</button></div>
          </form>
          <aside className="registration-summary-card"><span className="registration-label">REGISTRATION SUMMARY</span><h2>{event.title}</h2>{participation === 'team' && <div><span>Team</span><strong>{teamName || 'Team name required'}</strong></div>}<div><span>{event.fee_mode === 'per_team' ? 'Team registration fee' : participation === 'individual' ? 'Individual fee' : 'Total member fees'}</span><strong>{formatFee(totalFee)}</strong></div><div className="summary-fee"><span>Total payable</span><strong>{formatFee(totalFee)}</strong></div></aside>
        </div>
      ) : (
        <div className="registration-form-layout">
          <form className="registration-form" onSubmit={(submitEvent) => void handlePayment(submitEvent)} noValidate>
            <div className="registration-form-section"><h2>Payment details</h2><p>Send the exact total of <strong>{formatFee(totalFee)}</strong> to one of the competition’s payment numbers.</p>
              {paymentAccounts.length > 0
                ? <ul className="registration-payment-account-list" aria-label="Competition payment receiving numbers">{paymentAccounts.map((account, index) => <li className="registration-payment-account" key={`${account.number}-${index}`}><span className="registration-payment-account-details"><strong>{account.number}</strong>{account.note && <span>— {account.note}</span>}</span></li>)}</ul>
                : <p className="inline-notice">No competition payment numbers are listed. Contact the organizer before transferring.</p>}
              <div className="form-grid">
                <label className="form-field"><span>Payment method</span><select value={paymentMethod} onChange={(changeEvent) => setPaymentMethod(changeEvent.target.value)}><option value="bkash">bKash</option><option value="nagad">Nagad</option><option value="rocket">Rocket</option><option value="other">Other</option></select></label>
                <label className="form-field"><span>Transaction ID</span><input name="transactionId" required maxLength="128" /></label>
                <label className="form-field"><span>Payment phone number</span><input name="senderPhone" type="tel" maxLength="40" /></label>
                <label className="form-field"><span>Payment screenshot</span><input name="screenshot" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" required /><small className="admin-muted">JPG, PNG, or WEBP; maximum 5 MB.</small></label>
                <label className="form-field form-field-full"><span>Additional note <small className="optional-hint">(optional)</small></span><textarea name="paymentNote" rows="3" maxLength="1000" /></label>
              </div>
            </div>
            <div className="registration-form-actions"><button className="button button-primary" type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Submit payment for approval'}</button></div>
          </form>
          <aside className="registration-summary-card"><span className="registration-label">REGISTRATION SUMMARY</span><h2>{event.title}</h2><div><span>Participant</span><strong>{leader.full_name}</strong></div>{teamName && <div><span>Team</span><strong>{teamName}</strong></div>}<div className="summary-fee"><span>Total payable</span><strong>{formatFee(totalFee)}</strong></div></aside>
        </div>
      )}
    </section>
  )
}

export default CompetitionRegistration
