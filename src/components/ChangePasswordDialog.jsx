import { useEffect, useState } from 'react'
import { useAuth } from '../context/useAuth.js'
import { getSupabaseClient } from '../lib/supabase.js'
import { getFriendlyAuthError, signInWithEmail, signInWithIdentity, signOut } from '../services/authService.js'
import { listInstitutions } from '../services/profileService.js'
import './PasswordManagement.css'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function isCredentialFailure(error) {
  const message = String(error?.message || '').toLowerCase()
  return message.includes('invalid login credentials')
    || message.includes('invalid credentials')
}

function ChangePasswordDialog({ isLoginPage = false, onClose }) {
  const { user: activeUser } = useAuth()
  const user = isLoginPage ? null : activeUser
  const [identity, setIdentity] = useState('')
  const [institutionId, setInstitutionId] = useState('')
  const [institutions, setInstitutions] = useState([])
  const [institutionsError, setInstitutionsError] = useState('')
  const [institutionsLoading, setInstitutionsLoading] = useState(isLoginPage)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [signOutError, setSignOutError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!isLoginPage) return undefined
    let active = true
    listInstitutions()
      .then((rows) => {
        if (active) setInstitutions(rows)
      })
      .catch((loadError) => {
        if (active) setInstitutionsError(getFriendlyAuthError(loadError))
      })
      .finally(() => {
        if (active) setInstitutionsLoading(false)
      })
    return () => {
      active = false
    }
  }, [isLoginPage])

  useEffect(() => {
    const closeOnEscape = (event) => {
      if (event.key === 'Escape' && !busy) onClose()
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [busy, onClose])

  const loginById = isLoginPage && identity.trim() && !emailPattern.test(identity.trim())

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')
    setSuccess('')
    setSignOutError('')

    const trimmedIdentity = identity.trim()
    if (isLoginPage && !trimmedIdentity) {
      setError('Enter your email address or Student / Employee ID.')
      return
    }
    if (isLoginPage && !loginById && !emailPattern.test(trimmedIdentity)) {
      setError('Enter a valid email address.')
      return
    }
    if (isLoginPage && loginById && !institutionId) {
      setError('Select your institution.')
      return
    }
    if (!currentPassword) {
      setError('Enter your current password.')
      return
    }
    if (newPassword.length < 8) {
      setError('Use at least 8 characters for your new password.')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('The new passwords do not match.')
      return
    }

    setBusy(true)
    try {
      try {
        if (loginById) {
          await signInWithIdentity({
            identityNumber: trimmedIdentity,
            institutionId,
            password: currentPassword,
          })
        } else {
          const email = user?.email || trimmedIdentity
          if (!email) throw new Error('Your account email could not be found.')
          await signInWithEmail({ email, password: currentPassword })
        }
      } catch (verificationError) {
        if (isCredentialFailure(verificationError)) {
          throw new Error('Current password is incorrect.')
        }
        throw verificationError
      }

      const { error: updateError } = await getSupabaseClient().auth.updateUser({
        password: newPassword,
      })
      if (updateError) {
        if (String(updateError.message || '').toLowerCase().includes('weak password')) {
          throw new Error('Use a stronger password with at least 8 characters.')
        }
        throw updateError
      }

      if (isLoginPage) {
        try {
          await signOut()
        } catch (logoutError) {
          setSignOutError(`Your password was updated, but sign out failed: ${logoutError.message}`)
        }
      }

      setIdentity('')
      setInstitutionId('')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setSuccess('Password updated successfully. You can now sign in with your new password.')
    } catch (submitError) {
      setError(submitError.message || getFriendlyAuthError(submitError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="password-management-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose()
      }}
    >
      <section
        className="password-management-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-password-title"
      >
        <header className="password-management-header">
          <div>
            <span className="password-management-eyebrow">ACCOUNT SECURITY</span>
            <h2 id="change-password-title">Change password</h2>
          </div>
          <button className="password-management-close" type="button" onClick={onClose} disabled={busy} aria-label="Close change password">
            ×
          </button>
        </header>
        <form className="password-management-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
          {error && <p className="password-management-message is-error" role="alert">{error}</p>}
          {success && <p className="password-management-message is-success" role="status">{success}</p>}
          {signOutError && <p className="password-management-message is-error" role="status">{signOutError}</p>}
          {isLoginPage ? (
            <>
              <label className="form-field">
                <span>Email address or Student / Employee ID</span>
                <input
                  type="text"
                  autoComplete="username"
                  value={identity}
                  onChange={(event) => setIdentity(event.target.value)}
                  disabled={busy || Boolean(success)}
                  placeholder="you@university.edu or your ID"
                />
              </label>
              {loginById && (
                <label className="form-field">
                  <span>Institution</span>
                  <select value={institutionId} onChange={(event) => setInstitutionId(event.target.value)} disabled={busy || institutionsLoading || Boolean(success)}>
                    <option value="">{institutionsLoading ? 'Loading institutions…' : 'Select institution'}</option>
                    {institutions.map((institution) => <option value={institution.id} key={institution.id}>{institution.name}</option>)}
                  </select>
                  {institutionsError && <small className="field-error">{institutionsError}</small>}
                </label>
              )}
            </>
          ) : (
            <p className="password-management-account">Updating password for <strong>{user?.email || 'your signed-in account'}</strong></p>
          )}
          <label className="form-field">
            <span>Current Password</span>
            <input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} disabled={busy || Boolean(success)} />
          </label>
          <label className="form-field">
            <span>New Password</span>
            <input type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} minLength={8} disabled={busy || Boolean(success)} />
            <small className="password-management-hint">Use at least 8 characters.</small>
          </label>
          <label className="form-field">
            <span>Confirm New Password</span>
            <input type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={8} disabled={busy || Boolean(success)} />
          </label>
          <div className="password-management-actions">
            <button className="button button-outline button-small" type="button" onClick={onClose} disabled={busy}>Close</button>
            <button className="button button-primary button-small" type="submit" disabled={busy || Boolean(success)}>
              {busy ? 'Updating…' : 'Update password'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

export default ChangePasswordDialog
