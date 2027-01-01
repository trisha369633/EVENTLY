import { useEffect, useState } from 'react'
import { useAuth } from '../../context/useAuth.js'
import { getSafeRelativeRedirect, navigate } from '../../lib/navigation.js'
import { getFriendlyAuthError } from '../../services/authService.js'
import { listDepartments, listInstitutions } from '../../services/profileService.js'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function MyEventlyAuth() {
  const [view, setView] = useState(() => {
    const requestedView = new URLSearchParams(window.location.search).get('auth')
    return requestedView === 'login' || requestedView === 'register' ? requestedView : 'gate'
  })
  const [keepSignedIn, setKeepSignedIn] = useState(true)
  const [busy, setBusy] = useState(false)
  const [email, setEmail] = useState('')
  const [institutions, setInstitutions] = useState([])
  const [departments, setDepartments] = useState([])
  const [institutionId, setInstitutionId] = useState('')
  const [departmentId, setDepartmentId] = useState('')
  const [institutionsLoaded, setInstitutionsLoaded] = useState(false)
  const [departmentsLoading, setDepartmentsLoading] = useState(false)
  const [lookupError, setLookupError] = useState('')
  const [errors, setErrors] = useState({})
  const [feedback, setFeedback] = useState(null)
  const [supportOpen, setSupportOpen] = useState(false)
  const { signIn, signUp, authError } = useAuth()

  useEffect(() => {
    const handleViewChange = (event) => {
      if (event.detail !== 'login' && event.detail !== 'register') return
      setView(event.detail)
      setErrors({})
      setFeedback(null)
      setSupportOpen(false)
    }
    window.addEventListener('evently:auth-view', handleViewChange)
    return () => window.removeEventListener('evently:auth-view', handleViewChange)
  }, [])

  useEffect(() => {
    if (view !== 'register' || institutionsLoaded) return undefined
    let active = true
    listInstitutions()
      .then((rows) => {
        if (active) setInstitutions(rows)
      })
      .catch((error) => {
        if (active) setLookupError(getFriendlyAuthError(error))
      })
      .finally(() => {
        if (active) {
          setInstitutionsLoaded(true)
        }
      })
    return () => {
      active = false
    }
  }, [institutionsLoaded, view])

  useEffect(() => {
    if (!institutionId) return undefined
    let active = true
    listDepartments(institutionId)
      .then((rows) => {
        if (active) setDepartments(rows)
      })
      .catch((error) => {
        if (active) setLookupError(getFriendlyAuthError(error))
      })
      .finally(() => {
        if (active) setDepartmentsLoading(false)
      })
    return () => {
      active = false
    }
  }, [institutionId])

  const changeView = (nextView) => {
    setView(nextView)
    setErrors({})
    setFeedback(null)
    setSupportOpen(false)
  }

  const handleLogin = async (event) => {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const nextEmail = String(values.get('email') || '').trim()
    const password = String(values.get('password') || '')
    const nextErrors = {}
    if (!nextEmail) nextErrors.email = 'Enter your email address.'
    else if (!emailPattern.test(nextEmail)) nextErrors.email = 'Enter a valid email address.'
    if (!password) nextErrors.password = 'Enter your password.'
    setErrors(nextErrors)
    setFeedback(null)
    if (Object.keys(nextErrors).length) return

    setBusy(true)
    try {
      await signIn({ email: nextEmail, password, remember: keepSignedIn })
      const next = getSafeRelativeRedirect(new URLSearchParams(window.location.search).get('next'))
      const nextPath = next ? new URL(next, window.location.origin).pathname : ''
      if (next && nextPath !== '/my-evently' && nextPath !== '/login' && nextPath !== '/register') {
        navigate(next, { replace: true })
      }
    } catch (error) {
      setFeedback({ type: 'error', message: error.message || getFriendlyAuthError(error) })
    } finally {
      setBusy(false)
    }
  }

  const handleRegistration = async (event) => {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget).entries())
    const nextErrors = {}
    const requiredFields = ['fullName', 'email', 'phone', 'institution', 'department', 'participantType', 'password', 'confirmPassword']
    requiredFields.forEach((field) => {
      if (!String(values[field] || '').trim()) nextErrors[field] = 'This field is required.'
    })
    if (values.email && !emailPattern.test(String(values.email).trim())) nextErrors.email = 'Enter a valid email address.'
    const phoneDigits = String(values.phone || '').replace(/\D/g, '')
    if (values.phone && (phoneDigits.length < 8 || phoneDigits.length > 15 || !/^[+\d\s().-]+$/.test(String(values.phone)))) {
      nextErrors.phone = 'Enter a valid phone number.'
    }
    if (values.password && String(values.password).length < 8) nextErrors.password = 'Use at least 8 characters.'
    if (values.password && values.confirmPassword && values.password !== values.confirmPassword) {
      nextErrors.confirmPassword = 'Passwords do not match.'
    }
    setErrors(nextErrors)
    setFeedback(null)
    if (Object.keys(nextErrors).length) return

    setBusy(true)
    try {
      const result = await signUp({
        email: String(values.email).trim(),
        password: String(values.password),
        metadata: {
          full_name: String(values.fullName).trim(),
          phone: String(values.phone).trim(),
          institution_id: values.institution,
          department_id: values.department,
          identity_type: values.participantType,
        },
      })
      if (result.session) {
        setFeedback({ type: 'success', message: 'Your account is ready. You are now signed in.' })
      } else {
        setFeedback({
          type: 'success',
          message: 'Check your inbox for a confirmation link to finish creating your account.',
        })
      }
    } catch (error) {
      setFeedback({ type: 'error', message: error.message || getFriendlyAuthError(error) })
    } finally {
      setBusy(false)
    }
  }

  const isGate = view === 'gate'
  const isRegister = view === 'register'

  if (isGate) {
    return (
      <section className="my-evently-auth-gate">
        <div className="my-evently-auth-gate-content">
          <div className="my-evently-auth-gate-illustration" aria-hidden="true">
            <span className="my-evently-auth-gate-backdrop" />
            <svg className="my-evently-auth-gate-sparks" viewBox="0 0 56 54">
              <path d="M13 22 4 18M19 13 17 4M27 17l7-7" />
            </svg>
            <img src="/evently-logo.png" alt="" />
            <span className="my-evently-auth-gate-lock">
              <svg viewBox="0 0 32 32">
                <path d="M10 14V10a6 6 0 0 1 12 0v4" />
                <rect x="7" y="13" width="18" height="14" rx="4" />
                <circle cx="16" cy="19" r="1.5" />
                <path d="M16 20.5v2.5" />
              </svg>
            </span>
          </div>
          <h1>Sign in to continue</h1>
          <p>Log in or create an account to view your profile and registrations on Evently.</p>
          <div className="my-evently-auth-gate-actions">
            <button className="my-evently-auth-gate-login" type="button" onClick={() => changeView('login')}>
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M11 4h5v12h-5M3 10h10m-4-4 4 4-4 4" />
              </svg>
              Log in
            </button>
            <button className="my-evently-auth-gate-register" type="button" onClick={() => changeView('register')}>
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M12.5 15.5v-1.2a3.3 3.3 0 0 0-3.3-3.3H5.8a3.3 3.3 0 0 0-3.3 3.3v1.2M7.5 7.5a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6ZM16 5v6m-3-3h6" />
              </svg>
              Create account
            </button>
          </div>
          <div className="my-evently-auth-gate-divider"><span>or</span></div>
        </div>
      </section>
    )
  }

  return (
    <section className="my-evently-auth-page">
      <div className={`my-evently-auth-card${isRegister ? ' is-register' : ''}`}>
        <header className="my-evently-auth-header">
          <img className="my-evently-auth-logo" src="/evently-logo.png" alt="Evently" />
          <h1>{isRegister ? 'Create account' : 'Log in to Evently'}</h1>
          {isRegister && <p>It’s quick and easy to join your campus community.</p>}
        </header>

        {(authError || lookupError) && (
          <p className="my-evently-auth-message is-error" role="alert">{authError || lookupError}</p>
        )}
        {feedback && (
          <p className={`my-evently-auth-message ${feedback.type === 'success' ? 'is-success' : 'is-error'}`} role="status">
            {feedback.message}
          </p>
        )}

        {isRegister ? (
          <form className="my-evently-register-form" onSubmit={(event) => void handleRegistration(event)} noValidate>
            <div className="my-evently-register-grid">
              <label className="my-evently-auth-field">
                <span>Full name</span>
                <input name="fullName" autoComplete="name" placeholder="Your full name" aria-invalid={Boolean(errors.fullName)} disabled={busy} />
                {errors.fullName && <small className="field-error">{errors.fullName}</small>}
              </label>
              <label className="my-evently-auth-field">
                <span>Email address</span>
                <input name="email" type="email" autoComplete="email" placeholder="you@university.edu" aria-invalid={Boolean(errors.email)} disabled={busy} />
                {errors.email && <small className="field-error">{errors.email}</small>}
              </label>
              <label className="my-evently-auth-field">
                <span>Phone number</span>
                <input name="phone" type="tel" autoComplete="tel" placeholder="+880 1XXX-XXXXXX" aria-invalid={Boolean(errors.phone)} disabled={busy} />
                {errors.phone && <small className="field-error">{errors.phone}</small>}
              </label>
              <label className="my-evently-auth-field">
                <span>Institution / University</span>
                <select
                  name="institution"
                  value={institutionId}
                  onChange={(event) => {
                    const value = event.target.value
                    setInstitutionId(value)
                    setDepartmentId('')
                    setDepartments([])
                    setDepartmentsLoading(Boolean(value))
                    setLookupError('')
                    setErrors((current) => ({ ...current, institution: '', department: '' }))
                  }}
                  aria-invalid={Boolean(errors.institution)}
                  disabled={busy || (isRegister && !institutionsLoaded) || institutions.length === 0}
                >
                  <option value="">{isRegister && !institutionsLoaded ? 'Loading institutions…' : 'Select institution'}</option>
                  {institutions.map((institution) => <option key={institution.id} value={institution.id}>{institution.name}</option>)}
                </select>
                {errors.institution && <small className="field-error">{errors.institution}</small>}
                {institutionsLoaded && !institutions.length && !lookupError && <small className="field-error">No active institutions are available.</small>}
              </label>
              <label className="my-evently-auth-field">
                <span>Department</span>
                <select
                  name="department"
                  value={departmentId}
                  onChange={(event) => {
                    setDepartmentId(event.target.value)
                    setErrors((current) => ({ ...current, department: '' }))
                  }}
                  aria-invalid={Boolean(errors.department)}
                  disabled={busy || !institutionId || departmentsLoading}
                >
                  <option value="">{departmentsLoading ? 'Loading departments…' : 'Select department'}</option>
                  {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
                </select>
                {errors.department && <small className="field-error">{errors.department}</small>}
              </label>
              <fieldset className="my-evently-auth-field my-evently-participant-field">
                <legend>Participant type</legend>
                <div className="my-evently-participant-options">
                  {['Student', 'Teacher', 'Alumni'].map((type) => (
                    <label key={type}>
                      <input type="radio" name="participantType" value={type.toLowerCase()} defaultChecked={type === 'Student'} disabled={busy} />
                      <span>{type}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="my-evently-auth-field">
                <span>Password</span>
                <input name="password" type="password" autoComplete="new-password" placeholder="At least 8 characters" aria-invalid={Boolean(errors.password)} disabled={busy} />
                {errors.password && <small className="field-error">{errors.password}</small>}
              </label>
              <label className="my-evently-auth-field">
                <span>Confirm password</span>
                <input name="confirmPassword" type="password" autoComplete="new-password" placeholder="Enter password again" aria-invalid={Boolean(errors.confirmPassword)} disabled={busy} />
                {errors.confirmPassword && <small className="field-error">{errors.confirmPassword}</small>}
              </label>
            </div>
            <button className="my-evently-auth-submit" type="submit" disabled={busy || !institutionsLoaded || !institutions.length}>
              {busy ? 'Creating account…' : 'Create account'}
            </button>
            <button className="my-evently-auth-existing-account" type="button" onClick={() => changeView('login')}>
              I already have an account
            </button>
          </form>
        ) : (
          <form className="my-evently-login-form" onSubmit={(event) => void handleLogin(event)} noValidate>
            <label className="my-evently-auth-field">
              <span>Email address</span>
              <input
                name="email"
                type="email"
                autoComplete="email"
                placeholder="Email address"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value)
                  setErrors((current) => ({ ...current, email: '' }))
                }}
                aria-invalid={Boolean(errors.email)}
                disabled={busy}
              />
              {errors.email && <small className="field-error">{errors.email}</small>}
            </label>
            <label className="my-evently-auth-field">
              <span>Password</span>
              <input name="password" type="password" autoComplete="current-password" placeholder="Password" aria-invalid={Boolean(errors.password)} disabled={busy} />
              {errors.password && <small className="field-error">{errors.password}</small>}
            </label>
            <label className="my-evently-remember-option">
              <input type="checkbox" checked={keepSignedIn} onChange={(event) => setKeepSignedIn(event.target.checked)} disabled={busy} />
              <span>Keep me sign in</span>
            </label>
            <button className="my-evently-auth-submit" type="submit" disabled={busy}>
              {busy ? 'Logging in…' : 'Log in'}
            </button>
            <button className="my-evently-auth-support-link" type="button" onClick={() => setSupportOpen((open) => !open)}>
              Change password?
            </button>
            {supportOpen && (
              <aside className="my-evently-auth-support" aria-label="Password support">
                <button type="button" aria-label="Close password support" onClick={() => setSupportOpen(false)}>×</button>
                <strong>Contact with Evently admin</strong>
                <p>Please contact your Evently administrator for help changing your password.</p>
              </aside>
            )}
            <div className="my-evently-auth-divider"><span>or</span></div>
            <button className="my-evently-auth-secondary" type="button" onClick={() => changeView('register')}>
              Create new account
            </button>
          </form>
        )}

        <div className="my-evently-auth-footer">
          <img src="/evently-logo.png" alt="" />
          <span>Evently</span>
        </div>
      </div>
    </section>
  )
}

export default MyEventlyAuth
