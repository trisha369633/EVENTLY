import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import ChangePasswordDialog from './ChangePasswordDialog.jsx'
import { useAuth } from '../context/useAuth.js'
import { navigate } from '../lib/navigation.js'

function Brand({ inverse = false }) {
  return (
    <a className={`brand${inverse ? ' brand-inverse' : ''}`} href="/" aria-label="Evently home">
      <img className="brand-logo" src="/evently-logo.png" alt="" />
      <span>evently</span>
    </a>
  )
}

function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false)
  const [logoutConfirm, setLogoutConfirm] = useState(false)
  const [changePasswordOpen, setChangePasswordOpen] = useState(false)
  const [actionError, setActionError] = useState('')
  const [installPrompt, setInstallPrompt] = useState(null)
  const { user, roles, signOut } = useAuth()
  const canAccessParticipantWorkspace = roles.includes('participant')
  const canAccessVolunteerWorkspace = roles.includes('volunteer')
  const isSuperAdmin = roles.includes('super_admin')
  const canChangePassword = Boolean(user)
  const showVolunteerWorkspace = canAccessVolunteerWorkspace && !isSuperAdmin
  const path = window.location.pathname
  const onHome = path === '/'
  const onEvents = path === '/events' || path.startsWith('/events/')
  const onEventDetails = /^\/events\/[^/]+\/?$/.test(path)
  const accountPath = roles.includes('super_admin')
    ? '/admin'
    : roles.includes('volunteer')
      ? '/volunteer'
      : '/dashboard'
  const closeMenu = () => setMenuOpen(false)

  useEffect(() => {
    const handleInstallPrompt = (event) => {
      event.preventDefault()
      setInstallPrompt(event)
    }
    const handleAppInstalled = () => setInstallPrompt(null)
    window.addEventListener('beforeinstallprompt', handleInstallPrompt)
    window.addEventListener('appinstalled', handleAppInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
    }
  }, [])

  const handleInstall = async () => {
    if (!installPrompt) return
    try {
      await installPrompt.prompt()
      await installPrompt.userChoice
    } catch (error) {
      console.warn('Evently installation prompt could not be opened.', error)
    } finally {
      setInstallPrompt(null)
    }
  }

  const handleSignOut = async () => {
    setActionError('')
    try {
      await signOut()
      setLogoutConfirm(false)
      closeMenu()
      navigate('/my-evently')
    } catch (error) {
      setActionError(error.message)
    }
  }

  const accountActions = user ? (
    <>
      {installPrompt && <button className="nav-text-action" type="button" onClick={() => void handleInstall()}>Install App</button>}
      {canAccessParticipantWorkspace
        ? <>
          {showVolunteerWorkspace && <a className="nav-text-action" href="/volunteer" onClick={closeMenu}>Volunteer Workspace</a>}
          <a className="nav-text-action nav-primary-action" href="/my-evently" onClick={closeMenu}>My Evently</a>
        </>
        : <a className="nav-text-action nav-primary-action" href={showVolunteerWorkspace ? '/volunteer' : accountPath} onClick={closeMenu}>{showVolunteerWorkspace ? 'Volunteer Workspace' : 'My Evently'}</a>}
      {canChangePassword && <button className="nav-text-action" type="button" onClick={() => { closeMenu(); setChangePasswordOpen(true) }}>Change password</button>}
      {logoutConfirm ? (
        <>
          <button className="nav-text-action" type="button" onClick={() => setLogoutConfirm(false)}>Cancel</button>
          <button className="nav-text-action" type="button" onClick={() => void handleSignOut()}>Confirm sign out</button>
        </>
      ) : (
        <button className="nav-text-action" type="button" onClick={() => setLogoutConfirm(true)}>Sign out</button>
      )}
    </>
  ) : (
    <>
      {installPrompt && <button className="nav-text-action" type="button" onClick={() => void handleInstall()}>Install App</button>}
      <a className="nav-text-action nav-primary-action" href="/my-evently" onClick={closeMenu}>My Evently</a>
      <a className="nav-text-action" href="/login" onClick={closeMenu}>Login</a>
      <a className="nav-text-action" href="/register" onClick={closeMenu}>Get Started</a>
    </>
  )

  return (
    <>
      <header className={`site-header${onEventDetails ? ' site-header-event-detail' : ''}`}>
        <div className="nav-wrap container">
        <Brand />
        <a className="nav-search" href="/events"><Icon name="search" size={18} />Search</a>
        <button
          className="menu-toggle"
          type="button"
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={menuOpen}
          aria-controls="primary-navigation"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <Icon name={menuOpen ? 'close' : 'menu'} size={23} />
        </button>
        <nav id="primary-navigation" className={`primary-nav${menuOpen ? ' is-open' : ''}`} aria-label="Main navigation">
          <a className={onHome ? 'active' : ''} href="/" onClick={closeMenu}>Home</a>
          <a className={onEvents ? 'active' : ''} href="/events" onClick={closeMenu}>Explore events</a>
          {user && roles.includes('super_admin') && <a className={path.startsWith('/admin') ? 'active' : ''} href="/admin" onClick={closeMenu}>Admin Panel</a>}
          <a href="/#about" onClick={closeMenu}>About</a>
          <div className="mobile-nav-actions">
            {accountActions}
          </div>
        </nav>
        <div className="nav-actions">{accountActions}</div>
        {actionError && <span className="nav-action-error" role="alert">{actionError}</span>}
        </div>
      </header>
      {changePasswordOpen && <ChangePasswordDialog onClose={() => setChangePasswordOpen(false)} />}
    </>
  )
}

export { Brand }
export default Navbar