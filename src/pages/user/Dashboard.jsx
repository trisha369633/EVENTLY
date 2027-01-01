import { useState } from 'react'
import ChangePasswordDialog from '../../components/ChangePasswordDialog.jsx'
import Icon from '../../components/Icon.jsx'
import { useAuth } from '../../context/useAuth.js'
import { navigate } from '../../lib/navigation.js'
import MyEventlyAuth from './MyEventlyAuth.jsx'
import MyEvents from './MyEvents.jsx'

function Dashboard() {
  const { user, profile, signOut, loading: authLoading } = useAuth()
  const [changePasswordOpen, setChangePasswordOpen] = useState(false)
  const profileUpdated = new URLSearchParams(window.location.search).get('profileUpdated') === '1'
  const [logoutConfirm, setLogoutConfirm] = useState(false)
  const [actionError, setActionError] = useState('')
  const fullName = profile?.full_name || user?.user_metadata?.full_name || 'Evently member'
  const initials = fullName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()

  const handleSignOut = async () => {
    setActionError('')
    try {
      await signOut()
      navigate('/my-evently')
    } catch (error) {
      setActionError(error.message || 'You could not be signed out. Please try again.')
      setLogoutConfirm(false)
    }
  }

  if (authLoading) {
    return <section className="my-evently-loading" aria-live="polite">Restoring your Evently session…</section>
  }

  if (!user) {
    return <MyEventlyAuth />
  }

  return (
    <div className="container user-dashboard">
      <section className="user-profile-card">
        <div className="user-profile-avatar" aria-hidden="true">{initials || 'E'}</div>
        <div className="user-profile-details">
          <h1>{fullName}</h1>
          <p><Icon name="mail" size={17} />{user?.email || 'Email unavailable'}</p>
          {profileUpdated && <span className="profile-update-confirmation" role="status">Profile updated.</span>}
        </div>
        <button
          className="user-profile-edit"
          type="button"
          onClick={() => navigate('/my-evently/edit')}
        >
          <Icon name="edit" size={17} /> Edit profile
        </button>
      </section>
      <MyEvents compact />
      <div className="user-account-footer">
        {actionError && <p className="form-feedback" role="alert">{actionError}</p>}
        <div className="user-account-actions">
          <button type="button" onClick={() => setChangePasswordOpen(true)}>Change password</button>
          <span aria-hidden="true" />
          {logoutConfirm ? (
            <>
              <button type="button" onClick={() => setLogoutConfirm(false)}>Cancel sign out</button>
              <button type="button" onClick={() => void handleSignOut()}>Confirm sign out</button>
            </>
          ) : (
            <button type="button" onClick={() => setLogoutConfirm(true)}>Sign out</button>
          )}
        </div>
      </div>
      {changePasswordOpen && <ChangePasswordDialog onClose={() => setChangePasswordOpen(false)} />}
    </div>
  )
}

export default Dashboard
