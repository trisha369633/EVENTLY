import { useEffect, useRef, useState } from 'react'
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

function currentEventSearch() {
  if (window.location.pathname.replace(/\/+$/, '') !== '/events') return ''
  return new URLSearchParams(window.location.search).get('search') || ''
}

function eventsSearchUrl(value) {
  const params = new URLSearchParams(
    window.location.pathname.replace(/\/+$/, '') === '/events' ? window.location.search : '',
  )
  const query = value
  if (query) params.set('search', query)
  else params.delete('search')
  const search = params.toString()
  return `/events${search ? `?${search}` : ''}`
}

function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false)
  const [logoutConfirm, setLogoutConfirm] = useState(false)
  const [changePasswordOpen, setChangePasswordOpen] = useState(false)
  const [actionError, setActionError] = useState('')
  const [installPrompt, setInstallPrompt] = useState(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchText, setSearchText] = useState(currentEventSearch)
  const searchRef = useRef(null)
  const searchInputRef = useRef(null)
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
  const onMyEvently = path.replace(/\/+$/, '') === '/my-evently'
  const accountPath = roles.includes('super_admin')
    ? '/admin'
    : roles.includes('volunteer')
      ? '/volunteer'
      : '/dashboard'
  const closeMenu = () => setMenuOpen(false)
  const openAuthView = (view) => (event) => {
    closeMenu()
    if (!onMyEvently) return
    event.preventDefault()
    window.dispatchEvent(new CustomEvent('evently:auth-view', { detail: view }))
  }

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

  useEffect(() => {
    const syncSearch = () => setSearchText(currentEventSearch())
    window.addEventListener('popstate', syncSearch)
    return () => window.removeEventListener('popstate', syncSearch)
  }, [])

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus()
  }, [searchOpen])

  useEffect(() => {
    if (!searchOpen) return undefined
    const closeOnOutsideClick = (event) => {
      if (!searchText.trim() && !searchRef.current?.contains(event.target)) setSearchOpen(false)
    }
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setSearchOpen(false)
      }
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [searchOpen, searchText])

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

  const updateEventSearch = (value) => {
    setSearchText(value)
    if (window.location.pathname.replace(/\/+$/, '') === '/events') {
      navigate(eventsSearchUrl(value), { replace: true })
    }
  }

  const submitEventSearch = (event) => {
    event.preventDefault()
    navigate(eventsSearchUrl(searchText.trim()), {
      replace: window.location.pathname.replace(/\/+$/, '') === '/events',
    })
    setSearchOpen(true)
  }

  const clearEventSearch = () => {
    setSearchText('')
    if (window.location.pathname.replace(/\/+$/, '') === '/events') {
      navigate(eventsSearchUrl(''), { replace: true })
    }
    setSearchOpen(false)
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
      <a className="nav-text-action" href="/my-evently?auth=login" onClick={openAuthView('login')}>Login</a>
      <a className="nav-text-action" href="/my-evently?auth=register" onClick={openAuthView('register')}>Get Started</a>
    </>
  )

  return (
    <>
      <header className={`site-header${onEventDetails ? ' site-header-event-detail' : ''}`}>
        <div className="nav-wrap container">
        <Brand />
        <form
          ref={searchRef}
          className={`nav-search${searchOpen ? ' is-expanded' : ''}`}
          role="search"
          onSubmit={submitEventSearch}
          onBlur={(event) => {
            if (!searchText.trim() && !event.currentTarget.contains(event.relatedTarget)) setSearchOpen(false)
          }}
        >
          <div className="nav-search-control">
            <button
              className="nav-search-trigger"
              type="button"
              aria-label="Open event search"
              aria-expanded={searchOpen}
              onFocus={() => setSearchOpen(true)}
              onClick={() => setSearchOpen(true)}
            >
              <Icon name="search" size={19} />
            </button>
            <input
              ref={searchInputRef}
              type="text"
              inputMode="search"
              aria-label="Search events"
              placeholder="Search events..."
              value={searchText}
              onFocus={() => setSearchOpen(true)}
              onKeyDown={(event) => {
                event.stopPropagation()
                if (event.key === 'Escape') {
                  event.preventDefault()
                  setSearchOpen(false)
                }
              }}
              onChange={(event) => updateEventSearch(event.target.value)}
              tabIndex={searchOpen ? 0 : -1}
            />
            {searchText && (
              <button
                className="nav-search-clear"
                type="button"
                aria-label="Clear search and close"
                onClick={clearEventSearch}
              >
                ×
              </button>
            )}
          </div>
        </form>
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