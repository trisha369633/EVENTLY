import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../context/useAuth.js'
import {
  calculateCompetitionFee,
  createEmptyCompetitionMember,
  formatEventDateTime,
  formatFee,
  getCustomFieldAnswerError,
  getRegistrationAvailability,
  normalizeCustomFieldAnswers,
  normalizeCompetitionMembers,
  normalizeCustomFields,
  normalizePaymentAccounts,
} from '../../lib/eventUtils.js'
import { ensureCompetitionGuestRegistrationEnabled } from '../../services/eventService.js'
import { getUserIdentity } from '../../services/identityService.js'
import { getProfile, listDepartments, listInstitutions, resolveOrganizationId } from '../../services/profileService.js'
import {
  getMyCompetitionRegistration,
  registerForEvent,
  syncMyCompetitionRegistrationFee,
} from '../../services/registrationService.js'
import { getMyPaymentSubmissions, submitEventPayment } from '../../services/paymentService.js'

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
  const requestedRegistrationId = new URLSearchParams(window.location.search).get('registrationId')
  const requestedStep = new URLSearchParams(window.location.search).get('step')
  const participationOptions = event.participation_mode === 'both'
    ? ['individual', 'team']
    : [event.participation_mode || 'individual']
  const requireTeamName = event.require_team_name ?? true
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
  const [paymentMethod, setPaymentMethod] = useState('bkash')
  const [transactionId, setTransactionId] = useState('')
  const [senderPhone, setSenderPhone] = useState('')
  const [paymentNote, setPaymentNote] = useState('')
  const [paymentFile, setPaymentFile] = useState(null)
  const [paymentSubmitted, setPaymentSubmitted] = useState(false)
  const [existingPaymentStatus, setExistingPaymentStatus] = useState('')
  const [copiedPaymentAccount, setCopiedPaymentAccount] = useState(null)
  const [paymentCopyError, setPaymentCopyError] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([
      getProfile(user.id),
      getUserIdentity(user.id),
      listInstitutions(),
      getMyCompetitionRegistration({
        eventId: event.id,
        registrationId: requestedRegistrationId,
      }),
    ])
      .then(async ([profile, identity, institutionRows, existingRegistration]) => {
        if (!active) return
        if (requestedRegistrationId && !existingRegistration) {
          throw new Error('That competition registration could not be found for your account.')
        }
        const existingPayments = existingRegistration
          ? await getMyPaymentSubmissions([existingRegistration.id])
          : []
        if (!active) return
        const existingPayment = existingPayments[0] || null
        const savedMembers = normalizeCompetitionMembers(existingRegistration?.competition_members)
        let savedRegistration = existingRegistration
        if (savedRegistration) {
          const expectedFee = calculateCompetitionFee(event, savedMembers.length)
          let feeAmount = expectedFee
          if (Number(savedRegistration.fee_amount) !== expectedFee
            && !['pending', 'approved'].includes(existingPayment?.payment_status)) {
            feeAmount = await syncMyCompetitionRegistrationFee(savedRegistration.id, expectedFee)
          }
          savedRegistration = { ...savedRegistration, fee_amount: feeAmount }
        }
        if (!active) return
        setRegistration(savedRegistration)
        setTeamName(savedRegistration?.team_name || '')
        setMembers(savedMembers)
        setAnswers(savedRegistration?.form_answers || {})
        setParticipation(savedRegistration?.team_name || savedMembers.length
          ? 'team'
          : ['both', 'individual'].includes(event.participation_mode) ? 'individual' : 'team')
        setExistingPaymentStatus(existingPayment?.payment_status || '')
        setPaymentSubmitted(['pending', 'approved'].includes(existingPayment?.payment_status))
        if (requestedRegistrationId && requestedStep === 'payment') setStep(2)
        const institutionId = resolveOrganizationId(
          institutionRows,
          savedRegistration?.institution_id || identity?.institution_id || profile?.institution_id,
          profile?.university || profile?.institution || profile?.institution_name,
        )
        const nextDepartments = institutionId ? await listDepartments(institutionId) : []
        const departmentId = resolveOrganizationId(
          nextDepartments,
          savedRegistration?.department_id || identity?.department_id || profile?.department_id,
          profile?.department || profile?.department_name,
        )
        if (!active) return
        setInstitutions(institutionRows)
        setDepartments(nextDepartments)
        setLeader({
          full_name: savedRegistration?.full_name || profile?.full_name || '',
          email: savedRegistration?.email || profile?.email || user.email || '',
          phone: savedRegistration?.phone || profile?.phone || '',
          participant_type: savedRegistration?.participant_type || 'student',
          institution_id: institutionId,
          department_id: departmentId,
          identity_number: savedRegistration?.identity_number || identity?.identity_number || '',
        })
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
  }, [
    event,
    requestedRegistrationId,
    requestedStep,
    user,
  ])

  const availability = useMemo(() => getRegistrationAvailability(event, registrationCount), [event, registrationCount])
  const totalFee = useMemo(() => {
    return calculateCompetitionFee(event, participation === 'team' ? members.length : 0)
  }, [event, members.length, participation])
  const minTeamSize = Math.max(1, Number(event.min_team_size) || 1)
  const maxTeamSize = Math.max(minTeamSize, Number(event.max_team_size) || 5)
  const maxTeammates = Math.max(0, maxTeamSize - 1)
  const minTeammates = participation === 'team' ? Math.max(0, minTeamSize - 1) : 0
  const paymentAccounts = normalizePaymentAccounts(event.payment_accounts)
  const registrationFee = Number(registration?.fee_amount ?? totalFee)
  const registrationMembers = normalizeCompetitionMembers(registration?.competition_members)
  const updateLeader = (key, value) => {
    setLeader((current) => ({ ...current, [key]: value }))
    setErrors((current) => ({ ...current, [key]: '' }))
  }

  const updateCustomAnswer = (fieldId, value) => {
    setAnswers((current) => ({ ...current, [fieldId]: value }))
    setErrors((current) => ({ ...current, [`custom:${fieldId}`]: '' }))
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
      if (requireTeamName && !teamName.trim()) nextErrors.team_name = 'Team name is required.'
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
      const fieldError = getCustomFieldAnswerError(field, answers[field.id])
      if (fieldError) nextErrors[`custom:${field.id}`] = fieldError
    })
    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  const createRegistration = async () => {
    if (!validate()) return
    setBusy(true)
    setError('')
    try {
      if (participation === 'team' && !registration?.id) {
        await ensureCompetitionGuestRegistrationEnabled(event.id)
      }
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
      const saved = await registerForEvent({
        event_id: event.id,
        ...leader,
        form_answers: normalizeCustomFieldAnswers(customFields, answers),
        competition: true,
        team_name: participation === 'team' ? teamName.trim() : null,
        competition_members: competitionMembers,
        fee_amount: totalFee,
        registration_id: registration?.id,
      })
      setRegistration(saved)
      setStep(2)
    } catch (submitError) {
      setError(submitError.message || 'Competition registration could not be completed.')
    } finally {
      setBusy(false)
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

  const handlePayment = async (submitEvent) => {
    submitEvent.preventDefault()
    setError('')
    if (!registration) {
      setError('Registration details could not be confirmed. Please try again.')
      return
    }
    if (Number(registration.fee_amount) <= 0) {
      setPaymentSubmitted(true)
      setExistingPaymentStatus('pending')
      return
    }
    if (!transactionId.trim()) {
      setError('Transaction ID is required.')
      return
    }
    if (senderPhone && !isValidPhone(senderPhone)) {
      setError('Enter a valid payment phone number.')
      return
    }
    if (!paymentFile) {
      setError('Upload a payment screenshot before submitting.')
      return
    }
    setBusy(true)
    try {
      const result = await submitEventPayment({
        userId: user.id,
        registrationId: registration.id,
        paymentMethod,
        transactionId,
        senderPhone,
        paymentNote,
        file: paymentFile,
      })
      const payment = Array.isArray(result) ? result[0] : result
      if (!payment?.id || payment.payment_status !== 'pending') {
        throw new Error('The database did not confirm a pending payment submission.')
      }
      setPaymentSubmitted(true)
    } catch (paymentError) {
      setError(paymentError.message || 'Payment proof could not be submitted. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <section className="container event-page-state" aria-live="polite"><p>Preparing your competition registration…</p></section>
  if (!roles.includes('participant')) return <section className="not-found container"><span className="eyebrow">PARTICIPANT ACCESS</span><h1>Registration is for participants.</h1><p>Sign in with a participant account to register for this competition.</p><a className="button button-outline" href="/events">Back to events</a></section>
  if (availability.closed && !registration) return <section className="container event-page-state"><span className="eyebrow">{availability.state.toUpperCase()}</span><h1>Registration is closed.</h1><p>{event.title} is no longer accepting registrations.</p><a className="button button-outline" href={`/events/${encodeURIComponent(event.slug)}`}>View competition</a></section>
  if (registration && existingPaymentStatus && step === 1) return (
    <section className="container event-page-state">
      <span className="eyebrow">REGISTRATION DETAILS</span><h1>Payment has already been submitted.</h1><p>{event.title} · {formatEventDateTime(event.event_start)}</p>
      <p>Competition details can no longer be edited after payment proof has been submitted.</p>
      <div className="registration-summary">
        <div><span>Team</span><strong>{registration.team_name || 'Individual'}</strong></div>
        <div><span>Team members</span><strong>{registrationMembers.map((member) => member.full_name).join(', ') || '—'}</strong></div>
        <div><span>Registration fee</span><strong>{formatFee(registration.fee_amount)}</strong></div>
      </div>
      <a className="button button-outline" href={`/payments/${registration.id}`}>Return to payment status</a>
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
      <div className="registration-progress" aria-label="Registration progress"><span className={step === 1 ? 'active' : 'complete'}>Step 1: Details</span><span className={step === 2 ? 'active' : ''}>Step 2: Payment</span></div>
      {(error || lookupError || configurationError) && <div className="form-feedback" role="alert">{error || lookupError || configurationError}</div>}
      {step === 1 ? (
        <div className="registration-form-layout">
        <form className="registration-form" onSubmit={(submitEvent) => { submitEvent.preventDefault(); void createRegistration() }} noValidate>
            {participationOptions.length > 1 && <div className="registration-form-section"><h2>Participation</h2><label className="form-field"><span>Choose how to participate</span><select value={participation} onChange={(changeEvent) => setParticipation(changeEvent.target.value)}><option value="individual">Individual</option><option value="team">Team</option></select></label></div>}
            {participation === 'team' && <div className="registration-form-section"><h2>Team information</h2><Field label={requireTeamName ? 'Team Name *' : 'Team Name (optional)'} value={teamName} onChange={(value) => { setTeamName(value); setErrors((current) => ({ ...current, team_name: '' })) }} error={errors.team_name} maxLength="120" /><p className="admin-muted">Teams must have {minTeamSize}–{maxTeamSize} members, including the leader.</p></div>}
            <div className="registration-form-section"><h2>{participation === 'team' ? 'Team Leader details' : 'Participant details'}</h2>{leaderFields}</div>
            {participation === 'team' && <div className="registration-form-section">
              <div className="admin-section-heading">
                <div><h2>Team Members</h2><p>{members.length + 1} of {maxTeamSize} team members, including the leader</p></div>
                <button className="button button-outline button-small" type="button" disabled={members.length >= maxTeammates} onClick={() => setMembers((current) => [...current, createEmptyCompetitionMember()])}>+ Add Teammate</button>
              </div>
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
              if (field.type === 'checkbox') return <label className="form-field custom-checkbox-field" key={field.id}><span>{field.label}{field.required ? ' *' : ''}</span><input type="checkbox" checked={Boolean(answers[field.id])} onChange={(changeEvent) => updateCustomAnswer(field.id, changeEvent.target.checked)} aria-invalid={Boolean(errors[errorKey])} />{errors[errorKey] && <small className="field-error">{errors[errorKey]}</small>}</label>
              if (field.type === 'textarea') return <label className="form-field form-field-full" key={field.id}><span>{field.label}{field.required ? ' *' : ''}</span><textarea rows="4" value={answers[field.id] ?? ''} onChange={(changeEvent) => updateCustomAnswer(field.id, changeEvent.target.value)} aria-invalid={Boolean(errors[errorKey])} />{errors[errorKey] && <small className="field-error">{errors[errorKey]}</small>}</label>
              if (field.type === 'select') return <label className="form-field" key={field.id}><span>{field.label}{field.required ? ' *' : ''}</span><select value={answers[field.id] ?? ''} onChange={(changeEvent) => updateCustomAnswer(field.id, changeEvent.target.value)} aria-invalid={Boolean(errors[errorKey])}><option value="">Select an option</option>{field.options.map((option) => <option key={option} value={option}>{option}</option>)}</select>{errors[errorKey] && <small className="field-error">{errors[errorKey]}</small>}</label>
              if (field.type === 'multiselect') return <label className="form-field" key={field.id}><span>{field.label}{field.required ? ' *' : ''}</span><select multiple size={Math.min(Math.max(field.options.length, 2), 5)} value={Array.isArray(answers[field.id]) ? answers[field.id] : []} onChange={(changeEvent) => updateCustomAnswer(field.id, [...changeEvent.target.selectedOptions].map((option) => option.value))} aria-invalid={Boolean(errors[errorKey])}>{field.options.map((option) => <option key={option} value={option}>{option}</option>)}</select><small>Select one or more options.</small>{errors[errorKey] && <small className="field-error">{errors[errorKey]}</small>}</label>
              return <Field key={field.id} label={`${field.label}${field.required ? ' *' : ''}`} type={field.type} value={answers[field.id] ?? ''} onChange={(value) => updateCustomAnswer(field.id, value)} error={errors[errorKey]} />
            })}</div></div>}
            <div className="registration-form-actions"><button className="button button-primary" type="submit" disabled={busy || Boolean(configurationError)}>{busy ? 'Registering…' : 'Continue'}</button></div>
        </form>
        <aside className="registration-summary-card"><span className="registration-label">REGISTRATION SUMMARY</span><h2>{event.title}</h2>{participation === 'team' && <div><span>Team</span><strong>{teamName.trim() || (requireTeamName ? 'Not entered yet' : 'Optional')}</strong></div>}<div><span>{event.fee_mode === 'per_team' ? 'Team registration fee' : participation === 'individual' ? 'Individual fee' : 'Total member fees'}</span><strong>{formatFee(totalFee)}</strong></div><div className="summary-fee"><span>Total payable</span><strong>{formatFee(totalFee)}</strong></div></aside>
        </div>
      ) : (
        <div className="registration-form-layout">
          <form className="registration-form" onSubmit={(submitEvent) => void handlePayment(submitEvent)} noValidate>
            <div className="registration-form-section">
              <h2>Payment details</h2>
              {registrationFee > 0 ? (
                <>
                  <p>Send the exact total of <strong>{formatFee(registrationFee)}</strong> to one of the competition’s payment numbers.</p>
                  {paymentAccounts.length > 0
                    ? <ul className="registration-payment-account-list" aria-label="Competition payment receiving numbers">{paymentAccounts.map((account, index) => {
                        const number = String(account.number).trim()
                        const note = typeof account.note === 'string' ? account.note.trim() : ''
                        return <li className="registration-payment-account" key={`${number}-${index}`}><span className="registration-payment-account-details"><strong>{number}</strong>{note && <span>— {note}</span>}</span><button className="registration-payment-copy" type="button" aria-label={`Copy payment number ${number}`} onClick={() => void copyPaymentAccount(number, index)}>{copiedPaymentAccount?.index === index ? 'Copied' : 'Copy'}</button></li>
                      })}</ul>
                    : <p className="inline-notice">No competition payment numbers are listed. Contact the organizer before transferring.</p>}
                  {paymentCopyError && <p className="registration-payment-copy-error" role="alert">{paymentCopyError}</p>}
                  {paymentSubmitted ? (
                    <p className="inline-notice" role="status">{existingPaymentStatus === 'approved' ? 'Payment has been approved.' : 'Payment proof was submitted and is awaiting admin verification.'}</p>
                  ) : (
                    <div className="form-grid">
                      <label className="form-field"><span>Payment method</span><select value={paymentMethod} onChange={(changeEvent) => setPaymentMethod(changeEvent.target.value)}><option value="bkash">bKash</option><option value="nagad">Nagad</option><option value="rocket">Rocket</option><option value="other">Other</option></select></label>
                      <label className="form-field"><span>Transaction ID</span><input value={transactionId} onChange={(changeEvent) => setTransactionId(changeEvent.target.value)} required maxLength="128" /></label>
                      <label className="form-field"><span>Payment phone number <small className="optional-hint">(optional)</small></span><input type="tel" value={senderPhone} onChange={(changeEvent) => setSenderPhone(changeEvent.target.value)} autoComplete="tel" maxLength="40" /></label>
                      <label className="form-field"><span>Payment screenshot</span><input type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" required onChange={(changeEvent) => setPaymentFile(changeEvent.target.files?.[0] || null)} /><small className="admin-muted">JPG, PNG, or WEBP; maximum 5 MB.</small></label>
                      <label className="form-field form-field-full"><span>Additional note <small className="optional-hint">(optional)</small></span><textarea rows="3" maxLength="1000" value={paymentNote} onChange={(changeEvent) => setPaymentNote(changeEvent.target.value)} /></label>
                    </div>
                  )}
                </>
              ) : (
                <p className="inline-notice" role="status">{paymentSubmitted ? 'Registration completed. No payment is required.' : 'This is a free competition. No payment is required.'}</p>
              )}
            </div>
            <div className="registration-form-actions">
              {!paymentSubmitted && !existingPaymentStatus && <button className="button button-outline" type="button" onClick={() => { setError(''); setStep(1) }}>Back to details</button>}
              {!paymentSubmitted && <button className="button button-primary" type="submit" disabled={busy}>{registrationFee > 0 ? (busy ? 'Submitting…' : existingPaymentStatus === 'rejected' ? 'Resubmit payment proof' : 'Complete payment') : 'Complete registration'}</button>}
            </div>
          </form>
          <aside className="registration-summary-card">
            <span className="registration-label">REGISTRATION SUMMARY</span>
            <h2>{event.title}</h2>
            <div><span>Participant</span><strong>{registration?.full_name || leader.full_name}</strong></div>
            {registration?.team_name && <div><span>Team</span><strong>{registration.team_name}</strong></div>}
            {registrationMembers.length > 0 && <div><span>Team Members</span><ul>{registrationMembers.map((member, index) => <li key={`${member.student_id || member.email || member.full_name}-${index}`}>{member.full_name}</li>)}</ul></div>}
            <div className="summary-fee"><span>Total payable</span><strong>{formatFee(registrationFee)}</strong></div>
          </aside>
        </div>
      )}
    </section>
  )
}

export default CompetitionRegistration
