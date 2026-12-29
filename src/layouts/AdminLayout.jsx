import { useEffect, useState } from 'react'
import { useAuth } from '../context/useAuth.js'
import Icon from '../components/Icon.jsx'

function AdminLayout({ children }) {
  const path = window.location.pathname
  const { roles, user } = useAuth()
  const isSuperAdmin = roles.includes('super_admin')
  const avatarUrl = user?.user_metadata?.avatar_url || user?.user_metadata?.picture
  const groups = [
    {
      id: 'events',
      label: 'Events',
      icon: 'calendar',
      items: [
        { href: '/admin/events/create', label: 'Create Event', active: path === '/admin/events/create' },
        { href: '/admin/competitions/create', label: 'Create Competition', active: path === '/admin/competitions/create' },
        { href: '/admin/events', label: 'Manage Events', active: path === '/admin/events' || (/^\/admin\/events\/[^/]+/.test(path) && path !== '/admin/events/create'), badge: '1' },
      ],
    },
    {
      id: 'volunteers',
      label: 'Volunteers & Operations',
      icon: 'people',
      items: [
        { href: '/admin/volunteer-management', label: 'Volunteer Assign', active: path === '/admin/volunteer-management' },
        { href: '/admin/event-volunteers', label: 'Event Wise Volunteer', active: path === '/admin/event-volunteers' },
        { href: '/admin/tickets', label: 'Ticket Management', active: path === '/admin/tickets' },
        { href: '/admin/distributions', label: 'Distributions', active: path === '/admin/distributions' },
        { href: '/admin/ticket-scanner', label: 'Ticket Scanner', active: path === '/admin/ticket-scanner' },
      ],
    },
    {
      id: 'payments',
      label: 'Payments & Revenue',
      icon: 'creditCard',
      items: [
        { href: '/admin/payments', label: 'Payment Management', active: path === '/admin/payments' },
        { href: '/admin/reports/payments', label: 'Approved/Pending', active: path === '/admin/reports/payments' },
        { href: '/admin/reports/revenue', label: 'Revenue Reports', active: path === '/admin/reports/revenue' },
      ],
    },
    {
      id: 'analytics',
      label: 'Analytics & Logs',
      icon: 'chart',
      items: [
        { href: '/admin/reports/registrations', label: 'Registration Analytics', active: path === '/admin/reports/registrations' },
        ...(isSuperAdmin ? [{ href: '/admin/access', label: 'Admin Access Logs', active: path === '/admin/access' }] : []),
        { href: '/admin/registrations', label: 'All Registrations', active: path === '/admin/registrations' },
        { href: '/admin/participants', label: 'Participant Search', active: path === '/admin/participants' },
        { href: '/admin/reports/benefits', label: 'Benefit Reports', active: path === '/admin/reports/benefits' },
        { href: '/admin/reports/volunteers', label: 'Volunteer Reports', active: path === '/admin/reports/volunteers' },
        { href: '/admin/organizations', label: 'Universities & Departments', active: path === '/admin/organizations' },
        { href: '/admin/settings', label: 'Settings', active: path === '/admin/settings' },
      ],
    },
  ]
  const activeGroupId = groups.find((group) => group.items.some((item) => item.active))?.id
  const [openGroups, setOpenGroups] = useState(() => ({
    events: activeGroupId === 'events',
    volunteers: activeGroupId === 'volunteers',
    payments: activeGroupId === 'payments',
    analytics: activeGroupId === 'analytics',
  }))
  useEffect(() => {
    setOpenGroups({
      events: activeGroupId === 'events',
      volunteers: activeGroupId === 'volunteers',
      payments: activeGroupId === 'payments',
      analytics: activeGroupId === 'analytics',
    })
  }, [path, activeGroupId])
  const toggleGroup = (groupId) => {
    setOpenGroups((current) => ({ ...current, [groupId]: !current[groupId] }))
  }

  return (
    <div className="admin-layout admin-workspace-layout">
      <aside className="admin-sidebar" aria-label="Admin navigation">
        <div className="admin-sidebar-profile">
          <span className="admin-sidebar-avatar" aria-hidden="true">
            {avatarUrl ? <img src={avatarUrl} alt="" /> : <span>A</span>}
          </span>
          <span className="admin-sidebar-title">Admin Center</span>
        </div>
        <nav className="admin-sidebar-links">
          <a className={`admin-sidebar-overview${path === '/admin' ? ' active' : ''}`} href="/admin" aria-current={path === '/admin' ? 'page' : undefined}>
            <Icon name="home" size={16} />
            <span>Overview</span>
          </a>
          {groups.map((group) => {
            const expanded = openGroups[group.id]
            const hasActiveItem = group.items.some((item) => item.active)
            const submenuId = `admin-sidebar-${group.id}`
            return (
              <section className="admin-sidebar-group" key={group.id}>
                <button
                  className={`admin-sidebar-group-trigger${hasActiveItem ? ' has-active-item' : ''}`}
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={submenuId}
                  onClick={() => toggleGroup(group.id)}
                >
                  <Icon name={group.icon} size={16} />
                  <span>{group.label}</span>
                  <Icon name="chevron" size={15} className="admin-sidebar-chevron" />
                </button>
                <div
                  className={`admin-sidebar-submenu${expanded ? ' is-open' : ''}`}
                  id={submenuId}
                  aria-hidden={!expanded}
                >
                  <div className="admin-sidebar-submenu-inner">
                    {group.items.map(({ href, label, active, badge }) => (
                      <a className={active ? 'active' : ''} href={href} key={href} tabIndex={expanded ? undefined : -1} aria-current={active ? 'page' : undefined}>
                        <span>{label}</span>
                        {badge && <span className="admin-sidebar-badge">{badge}</span>}
                      </a>
                    ))}
                  </div>
                </div>
              </section>
            )
          })}
        </nav>
        <a className="admin-public-link" href="/events">
          <span aria-hidden="true">←</span> Return to Public Site
        </a>
      </aside>
      <div className="admin-layout-content">{children}</div>
    </div>
  )
}

export default AdminLayout