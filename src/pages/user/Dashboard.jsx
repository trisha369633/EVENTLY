import { useRef, useState } from 'react'
import ChangePasswordDialog from '../../components/ChangePasswordDialog.jsx'
import Icon from '../../components/Icon.jsx'
import { useAuth } from '../../context/useAuth.js'
import { navigate } from '../../lib/navigation.js'
import MyEvents from './MyEvents.jsx'
import ParticipantProfileEditor from './ParticipantProfileEditor.jsx'

function Dashboard() {
  const { user, profile, updateParticipantProfile, signOut, loading: authLoading } = useAuth()
  const [editingProfile, setEditingProfile] = useState(false)
  const [changePasswordOpen, setChangePasswordOpen] = useState(false)
  const [profileUpdated, setProfileUpdated] = useState(false)
  const [logoutConfirm, setLogoutConfirm] = useState(false)
  const [actionError, setActionError] = useState('')
  const editButtonRef = useRef(null)
  const fullName = profile?.full_name || user?.user_metadata?.full_name || 'Evently member'
  const initials = fullName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()

  const closeProfileEditor = () => {
    setEditingProfile(false)
    window.requestAnimationFrame(() => editButtonRef.current?.focus())
  }

  const handleProfileSaved = (nextProfile, identityType) => {
    updateParticipantProfile(nextProfile, identityType)
    setProfileUpdated(true)
    closeProfileEditor()
  }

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
    return (
      <section className="my-evently-gate">
        <h1>Sign in to continue.....</h1>
        <p>Log in or create an account to view your profile and registrations.</p>
        <div className="my-evently-gate-actions">
          <a className="button" href="/login?next=%2Fmy-evently">Log in</a>
          <a className="button" href="/register">Create account</a>
        </div>
      </section>
    )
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
          ref={editButtonRef}
          className="user-profile-edit"
          type="button"
          onClick={() => {
            setProfileUpdated(false)
            setEditingProfile(true)
          }}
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
      {editingProfile && user && (
        <ParticipantProfileEditor
          user={user}
          profile={profile}
          onClose={closeProfileEditor}
          onSaved={handleProfileSaved}
        />
      )}
    </div>
  )
}

export default Dashboard
