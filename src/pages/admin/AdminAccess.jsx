import { useEffect, useState } from 'react'
import { useAuth } from '../../context/useAuth.js'
import { formatAdminRpcError } from '../../lib/adminRpcError.js'
import { resetAdminUserPassword, searchAdminUsers, setSuperAdminRole } from '../../services/roleService.js'
import './AdminAccess.css'
import '../../components/PasswordManagement.css'

const pageSize = 50

function AdminAccess() {
  const { user, roles } = useAuth()
  const isSuperAdmin = roles.includes('super_admin')
  const [searchText, setSearchText] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [directoryVersion, setDirectoryVersion] = useState(0)
  const [directory, setDirectory] = useState({ key: '', users: [], count: 0, error: null })
  const [busyUserId, setBusyUserId] = useState('')
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [resetTarget, setResetTarget] = useState(null)
  const [temporaryPassword, setTemporaryPassword] = useState('')
  const [resetBusy, setResetBusy] = useState(false)
  const [resetError, setResetError] = useState('')
  const [resetSuccess, setResetSuccess] = useState('')
  const [copyNotice, setCopyNotice] = useState('')

  const directoryKey = JSON.stringify([search, page, directoryVersion])
  const loading = directory.key !== directoryKey
  const pageCount = Math.ceil(directory.count / pageSize)

  useEffect(() => {
    if (!isSuperAdmin) return undefined
    let active = true
    searchAdminUsers({ search, limit: pageSize, offset: page * pageSize })
      .then(({ users, count }) => {
        if (active) setDirectory({ key: directoryKey, users, count, error: null })
      })
      .catch((error) => {
        if (active) {
          setDirectory({
            key: directoryKey,
            users: [],
            count: 0,
            error: formatAdminRpcError(error, 'admin_search_users'),
          })
        }
      })
    return () => {
      active = false
    }
  }, [directoryKey, isSuperAdmin, page, search])

  const handleSearch = (event) => {
    event.preventDefault()
    setSearch(searchText.trim())
    setPage(0)
  }

  const openPasswordReset = (target) => {
    setResetTarget(target)
    setTemporaryPassword(globalThis.crypto?.randomUUID?.().replaceAll('-', '') || '')
    setResetError('')
    setResetSuccess('')
    setCopyNotice('')
  }

  const handlePasswordReset = async (event) => {
    event.preventDefault()
    if (!resetTarget || resetBusy) return
    if (temporaryPassword.length < 8) {
      setResetError('Use at least 8 characters for the temporary password.')
      return
    }

    setResetBusy(true)
    setResetError('')
    setCopyNotice('')
    try {
      await resetAdminUserPassword({
        userId: resetTarget.user_id,
        newPassword: temporaryPassword,
      })
      setResetSuccess(`Temporary password reset for ${resetTarget.full_name || resetTarget.email || 'this user'}.`)
    } catch (error) {
      setResetError(error.message || 'The password could not be reset.')
    } finally {
      setResetBusy(false)
    }
  }

  const copyTemporaryPassword = async () => {
    setCopyNotice('')
    try {
      await navigator.clipboard.writeText(temporaryPassword)
      setCopyNotice('Temporary password copied.')
    } catch {
      setCopyNotice('Copy was unavailable. Select and copy the password manually.')
    }
  }

  const handleRoleChange = async (target, makeAdmin) => {
    const targetUserId = String(target.user_id)
    if (!isSuperAdmin || busyUserId) return
    if (!makeAdmin && targetUserId === user?.id) return
    if (!makeAdmin && !window.confirm(`Remove Super Admin access from ${target.full_name || target.email}?`)) return

    setBusyUserId(targetUserId)
    setActionError('')
    setNotice('')
    try {
      await setSuperAdminRole({ userId: target.user_id, makeAdmin })
      setNotice(makeAdmin
        ? `${target.full_name || target.email} was granted Super Admin access.`
        : `Super Admin access was removed from ${target.full_name || target.email}.`)
      setDirectoryVersion((version) => version + 1)
    } catch (error) {
      const { userMessage } = formatAdminRpcError(error, 'set_user_super_admin_role')
      const databaseMessage = String(error?.message || '').trim()
      setActionError(error?.code && String(error.code).startsWith('22')
        ? userMessage
        : databaseMessage
          ? `Admin access could not be updated: ${databaseMessage}`
          : userMessage)
    } finally {
      setBusyUserId('')
    }
  }

  if (!isSuperAdmin) {
    return <section className="admin-page"><div className="form-feedback" role="alert">Only Super Admins can manage administrator access.</div></section>
  }

  return (
    <section className="admin-page admin-access-page">
      <header className="admin-page-heading">
        <div><span className="eyebrow">ADMINISTRATION</span><h1>Admin Access</h1><p>Search registered users and manage Super Admin access.</p></div>
      </header>

      {actionError && <p className="form-feedback" role="alert">{actionError}</p>}
      {notice && <p className="inline-notice" role="status">{notice}</p>}

      <form className="admin-access-search" onSubmit={handleSearch}>
        <label className="form-field">
          <span>Search registered users</span>
          <input
            type="search"
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            maxLength={100}
            placeholder="Search by name or email"
          />
        </label>
        <button className="button button-primary button-small" type="submit" disabled={loading || Boolean(busyUserId)}>Search</button>
      </form>

      {loading && <p className="admin-muted" role="status">Loading users…</p>}
      {!loading && directory.error && (
        <p className="form-feedback" role="alert">
          {directory.error.userMessage}
          <button className="inline-button" type="button" onClick={() => setDirectoryVersion((version) => version + 1)}>Retry</button>
        </p>
      )}
      {!loading && !directory.error && directory.users.length === 0 && <p className="admin-muted">No users match this search.</p>}

      {!loading && !directory.error && directory.users.length > 0 && (
        <>
          <div className="admin-table-wrap">
            <table className="admin-table admin-access-table">
              <thead><tr><th>User</th><th>Current roles</th><th>Admin access</th></tr></thead>
              <tbody>
                {directory.users.map((target) => {
                  const targetUserId = String(target.user_id)
                  const targetRoles = Array.isArray(target.roles) ? target.roles : []
                  const hasAdminAccess = targetRoles.includes('super_admin')
                  const isCurrentUser = targetUserId === user?.id
                  const rowBusy = busyUserId === targetUserId
                  return (
                    <tr key={targetUserId} aria-busy={rowBusy}>
                      <td><strong>{target.full_name || 'Name unavailable'}</strong><small>{target.email || 'Email unavailable'}</small></td>
                      <td>
                        <div className="admin-access-roles">
                          {targetRoles.length
                            ? targetRoles.map((role) => (
                              <span className={`admin-access-role${role === 'super_admin' ? ' is-super-admin' : ''}`} key={role}>
                                {role === 'super_admin' ? 'Super Admin' : role.replace(/_/g, ' ')}
                              </span>
                            ))
                            : <span className="admin-muted">No platform roles</span>}
                        </div>
                      </td>
                      <td>
                        <div className="admin-access-action">
                          <button
                            className={`inline-button${hasAdminAccess ? ' danger-link' : ''}`}
                            type="button"
                            disabled={Boolean(busyUserId) || (hasAdminAccess && isCurrentUser)}
                            title={hasAdminAccess && isCurrentUser ? 'You cannot remove your own Super Admin access.' : undefined}
                            onClick={() => void handleRoleChange(target, !hasAdminAccess)}
                          >
                            {rowBusy ? 'Saving…' : hasAdminAccess ? 'Remove Admin' : 'Add Super Admin'}
                          </button>
                          <button
                            className="inline-button"
                            type="button"
                            disabled={Boolean(busyUserId) || resetBusy}
                            onClick={() => openPasswordReset(target)}
                          >
                            Reset password
                          </button>
                          {hasAdminAccess && isCurrentUser && <small>Your own access cannot be removed here.</small>}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {pageCount > 1 && (
            <div className="admin-pagination">
              <span>Page {page + 1} of {pageCount} · {directory.count} users</span>
              <div>
                <button className="button button-outline button-small" type="button" disabled={page === 0 || Boolean(busyUserId)} onClick={() => setPage((value) => value - 1)}>Previous</button>
                <button className="button button-outline button-small" type="button" disabled={page + 1 >= pageCount || Boolean(busyUserId)} onClick={() => setPage((value) => value + 1)}>Next</button>
              </div>
            </div>
          )}
        </>
      )}
      {resetTarget && (
        <div
          className="password-management-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !resetBusy) setResetTarget(null)
          }}
        >
          <section className="password-management-dialog" role="dialog" aria-modal="true" aria-labelledby="admin-reset-password-title">
            <header className="password-management-header">
              <div>
                <span className="password-management-eyebrow">SUPER ADMIN</span>
                <h2 id="admin-reset-password-title">Reset password</h2>
              </div>
              <button className="password-management-close" type="button" disabled={resetBusy} onClick={() => setResetTarget(null)} aria-label="Close reset password">×</button>
            </header>
            <p className="password-management-account">User: <strong>{resetTarget.full_name || resetTarget.email}</strong></p>
            {resetSuccess ? (
              <div>
                <p className="password-management-message is-success" role="status">{resetSuccess}</p>
                <p className="password-management-hint">Share this temporary password securely with the user.</p>
                <div className="admin-reset-password-copy">
                  <input aria-label="Temporary password" type="text" readOnly value={temporaryPassword} />
                  <button className="button button-outline button-small" type="button" onClick={() => void copyTemporaryPassword()}>Copy</button>
                </div>
                {copyNotice && <p className="admin-reset-password-copy-notice" role="status">{copyNotice}</p>}
                <div className="password-management-actions">
                  <button className="button button-primary button-small" type="button" onClick={() => setResetTarget(null)}>Done</button>
                </div>
              </div>
            ) : (
              <form className="password-management-form" onSubmit={(event) => void handlePasswordReset(event)} noValidate>
                <p className="password-management-hint">Use a generated password or enter a temporary password of at least 8 characters.</p>
                <label className="form-field">
                  <span>Temporary password</span>
                  <input type="text" autoComplete="new-password" minLength={8} value={temporaryPassword} onChange={(event) => setTemporaryPassword(event.target.value)} disabled={resetBusy} />
                </label>
                {resetError && <p className="password-management-message" role="alert">{resetError}</p>}
                <div className="admin-reset-password-generate">
                  <button className="inline-button" type="button" disabled={resetBusy} onClick={() => setTemporaryPassword(globalThis.crypto?.randomUUID?.().replaceAll('-', '') || '')}>Generate another</button>
                </div>
                <div className="password-management-actions">
                  <button className="button button-outline button-small" type="button" disabled={resetBusy} onClick={() => setResetTarget(null)}>Cancel</button>
                  <button className="button button-primary button-small" type="submit" disabled={resetBusy}>{resetBusy ? 'Resetting…' : 'Reset password'}</button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </section>
  )
}

export default AdminAccess
