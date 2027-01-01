import { useEffect, useState } from 'react'
import fallbackImage from '../../assets/hero.png'
import Icon from '../../components/Icon.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import { useAuth } from '../../context/useAuth.js'
import { formatEventDateTime, formatFee, getRegistrationAvailability, getSafeImageUrl, getStartingFee } from '../../lib/eventUtils.js'
import { getEventGuestSettings, getOwnRegisteredEventBySlug, getPublishedEventBySlug, getPublicRegistrationCounts } from '../../services/eventService.js'
import { getRegistrationByEvent } from '../../services/registrationService.js'

function EventDetails({ slug }) {
  const [event, setEvent] = useState(null)
  const [registrationCount, setRegistrationCount] = useState(null)
  const [registration, setRegistration] = useState(null)
  const [guestRegistrationEnabled, setGuestRegistrationEnabled] = useState(false)
  const [guestSettingsError, setGuestSettingsError] = useState('')
  const [registrationUserId, setRegistrationUserId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [registrationError, setRegistrationError] = useState('')
  const [imageSource, setImageSource] = useState('')
  const { user, roles, loading: authLoading } = useAuth()

  useEffect(() => {
    if (authLoading) return undefined
    let active = true
    getPublishedEventBySlug(slug)
      .then(async (item) => {
        if (!active) return
        let visibleEvent = item
        if (!visibleEvent && user) {
          try {
            visibleEvent = await getOwnRegisteredEventBySlug(slug)
          } catch {
            visibleEvent = null
          }
        }
        if (!active) return
        setEvent(visibleEvent)
        setImageSource(visibleEvent?.cover_image_url || fallbackImage)
        if (!visibleEvent) return
        if (visibleEvent.status !== 'published') {
          setRegistrationCount(null)
          return
        }
        try {
          const counts = await getPublicRegistrationCounts([visibleEvent.id])
          if (active) setRegistrationCount(counts[String(visibleEvent.id)] ?? 0)
        } catch {
          if (active) setRegistrationCount(null)
        }
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || 'This event could not be loaded.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [slug, user, authLoading])

  useEffect(() => {
    if (!event?.id) return undefined
    let active = true
    getEventGuestSettings(event.id)
      .then((rows) => {
        if (active) {
          setGuestRegistrationEnabled(Boolean(rows[0]?.is_enabled))
          setGuestSettingsError('')
        }
      })
      .catch((loadError) => {
        if (active) {
          setGuestRegistrationEnabled(false)
          setGuestSettingsError(loadError.message || 'Guest fee information could not be loaded.')
        }
      })
    return () => {
      active = false
    }
  }, [event?.id])

  useEffect(() => {
    if (authLoading || !user || !event) return undefined
    let active = true
    getRegistrationByEvent(event.id)
      .then((item) => {
        if (active) {
          setRegistration(item)
          setRegistrationError('')
        }
      })
      .catch((loadError) => {
        if (active) setRegistrationError(loadError.message || 'Your registration status could not be checked.')
      })
      .finally(() => {
        if (active) setRegistrationUserId(user.id)
      })
    return () => {
      active = false
    }
  }, [user, authLoading, event])

  const currentRegistration = user?.id === registrationUserId ? registration : null
  const currentRegistrationError = user?.id === registrationUserId ? registrationError : ''
  const registrationLoading = Boolean(user && !authLoading && event && user.id !== registrationUserId)

  if (loading) {
    return <section className="container event-page-state" aria-live="polite"><div className="event-skeleton event-detail-skeleton" /><p>Loading event details…</p></section>
  }
  if (error) {
    return <section className="not-found container" role="alert"><span className="eyebrow">EVENT UNAVAILABLE</span><h1>We couldn’t load this event.</h1><p>{error}</p><a className="button button-outline" href="/events">Explore events</a></section>
  }
  if (!event) {
    return <section className="not-found container"><span className="eyebrow">EVENT NOT FOUND</span><h1>We couldn’t find that event.</h1><p>It may have moved or is no longer available.</p><a className="button button-primary" href="/events">Explore events</a></section>
  }

  const availability = getRegistrationAvailability(event, registrationCount)
  const canRegister = roles.includes('participant')
  const registrationHref = `/events/${encodeURIComponent(event.slug)}/register`
  const seatProgress = event.seat_limit !== null && Number(event.seat_limit) > 0 && registrationCount !== null
    ? Math.min(100, Math.round((registrationCount / Number(event.seat_limit)) * 100))
    : null

  return (
    <div className="detail-page redesign-detail-page">
      <section className="detail-hero">
        <div className="detail-hero-poster">
          <img src={imageSource} alt={`${event.title} event`} onError={() => setImageSource(fallbackImage)} />
          <div className="detail-hero-scrim" />
          <div className="detail-hero-topline">
            <a className="detail-banner-back" href="/events"><span aria-hidden="true">←</span> All events</a>
            <div className="detail-hero-badges">
              <span className="detail-mode-badge">{event.event_mode}</span>
              {event.listing_type === 'competition' && <span className="detail-mode-badge">Competition</span>}
            </div>
          </div>
          <div className="detail-hero-content">
            <h1>{event.title}</h1>
            <p className="detail-hero-subtitle">{[event.department_name, event.institution_name].filter(Boolean).join(' · ')}</p>
          </div>
          <span className={`detail-open-badge detail-hero-status${availability.closed ? ' is-closed' : ''}`}>
            {availability.closed ? 'Registration Closed' : 'Registration Open'}
          </span>
        </div>
      </section>

      <div className="container detail-layout redesign-detail-layout">
        <article className="detail-main redesign-detail-main">
          <div className="detail-meta-line">
            <span><Icon name="calendar" size={16} />{formatEventDateTime(event.event_start)}</span>
            <i aria-hidden="true" />
            <span><Icon name="location" size={16} />{event.venue || 'Venue to be announced'}</span>
          </div>
          <div className="detail-intro">
            <p>{event.short_description}</p>
          </div>
          <section className="detail-section">
            <h2>{event.listing_type === 'competition' ? 'About the competition' : 'About the event'}</h2>
            <p>{event.description}</p>
          </section>
          <section className="detail-section">
            <h2>Event information</h2>
            <dl className="event-info-list">
              <div><dt>University</dt><dd>{event.institution_name}</dd></div>
              {event.department_name && <div><dt>Department</dt><dd>{event.department_name}</dd></div>}
              <div><dt>Mode</dt><dd>{event.event_mode}</dd></div>
              <div><dt>Venue</dt><dd>{event.venue || 'Venue to be announced'}</dd></div>
              <div><dt>Starts</dt><dd>{formatEventDateTime(event.event_start)}</dd></div>
              <div><dt>Ends</dt><dd>{formatEventDateTime(event.event_end)}</dd></div>
              {event.listing_type === 'competition' && <>
                <div><dt>Participation</dt><dd>{event.participation_mode === 'both' ? 'Individual or team' : event.participation_mode}</dd></div>
                {event.participation_mode !== 'individual' && <div><dt>Team size</dt><dd>{event.min_team_size}–{event.max_team_size} members</dd></div>}
                <div><dt>Fee calculation</dt><dd>{event.fee_mode === 'per_team' ? 'Per team' : 'Per member'}</dd></div>
                {getSafeImageUrl(event.rulebook_url) && <div><dt>Competition rules</dt><dd><a href={getSafeImageUrl(event.rulebook_url)} target="_blank" rel="noreferrer">Rulebook / problem statement</a></dd></div>}
              </>}
            </dl>
          </section>
          <section className="detail-section">
            <h2>Registration fees</h2>
            {!user ? (
              <div className="detail-fee-login-notice">
                <Icon name="shield" size={18} />
                <div>
                  <strong>Sign in or create an account to view registration fees</strong>
                  <p>Sign in with your university account to see the fee for your role.</p>
                  <a href={`/my-evently?auth=login&next=${encodeURIComponent(registrationHref)}`}>Sign in / Sign up</a>
                </div>
              </div>
            ) : (
              <>
                <dl className="event-info-list">
                  {event.listing_type === 'competition'
                    ? event.fee_mode === 'per_team'
                      ? <div><dt>Team registration</dt><dd>{formatFee(event.team_registration_fee)}</dd></div>
                      : <div><dt>Student</dt><dd>{formatFee(event.student_fee)}</dd></div>
                    : <>
                      <div><dt>Student</dt><dd>{formatFee(event.student_fee)}</dd></div>
                      <div><dt>Teacher</dt><dd>{formatFee(event.teacher_fee)}</dd></div>
                      {event.alumni_allowed !== false && <div><dt>Alumni</dt><dd>{formatFee(event.alumni_fee)}</dd></div>}
                    </>}
                  {event.listing_type !== 'competition' && guestRegistrationEnabled && (
                    <>
                      <div><dt>Child guest — under 6 years</dt><dd>{formatFee(Number(event.child_under_6_fee || 0))}</dd></div>
                      <div><dt>Child guest — above 6 years</dt><dd>{formatFee(Number(event.child_above_6_fee || 0))}</dd></div>
                    </>
                  )}
                </dl>
                {guestSettingsError && <p className="detail-muted" role="status">Guest fee information is temporarily unavailable.</p>}
                {event.listing_type !== 'competition' && event.alumni_allowed === false && <p className="detail-muted">Registration is open to Students and Teachers only.</p>}
                <p className="detail-muted">{event.listing_type === 'competition'
                  ? `Competition fees are charged ${event.fee_mode === 'per_team' ? 'per team' : 'per student'}. Manual payment follows registration when the total is greater than zero.`
                  : 'The registration fee depends on participant type. If the selected fee is greater than zero, manual payment follows sign-up.'}</p>
              </>
            )}
          </section>
        </article>

        <aside className="registration-card redesign-registration-card">
          <span className="registration-label">YOUR CAMPUS EXPERIENCE</span>
          <div className="registration-status"><span>Registration</span><StatusBadge status={availability.state} /></div>
          {!user ? (
            <div className="detail-login-prompt">
              <Icon name="lock" size={16} />
              <div><strong>Login required to view fee</strong><span>Create an account or sign in to view your role-based fee.</span></div>
            </div>
          ) : (
            <div className="registration-fee redesign-registration-fee"><small>Starting from</small><strong>{formatFee(getStartingFee(event))}</strong><span>Paid registration fees are submitted after signup.</span></div>
          )}
          <h3 className="detail-card-subheading">Date &amp; Details</h3>
          <div className="registration-facts">
            <div><Icon name="calendar" size={15} /><span><small>Event starts:</small><strong>{formatEventDateTime(event.event_start)}</strong></span></div>
            <div><Icon name="clock" size={15} /><span><small>Registration deadline:</small><strong className="deadline">{formatEventDateTime(event.registration_deadline)}</strong></span></div>
            <div><Icon name="people" size={15} /><span><small>Seat availability:</small><strong>{event.seat_limit === null || event.seat_limit === undefined ? 'No seat limit' : availability.remaining === null ? `${event.seat_limit} seat limit` : `${availability.remaining} of ${event.seat_limit} remaining`}</strong></span></div>
          </div>
          {seatProgress !== null && <div className="detail-seat-progress" role="progressbar" aria-label="Seats registered" aria-valuemin="0" aria-valuemax="100" aria-valuenow={seatProgress}><span style={{ width: `${seatProgress}%` }} /></div>}
          {event.status === 'published' && event.seat_limit !== null && registrationCount === null && <p className="registration-note">Exact seat counts require the manual count RPC setup. Supabase verifies availability when you register.</p>}
          {registrationLoading ? <p className="inline-notice" role="status">Checking your registration…</p>
            : currentRegistrationError ? <p className="field-error" role="alert">{currentRegistrationError}</p>
              : currentRegistration?.registration_status === 'registered' ? <a className="button button-primary button-wide redesign-register-action" href="/dashboard/my-events">Registered (View Ticket) <Icon name="arrow" size={18} /></a>
                : currentRegistration?.registration_status === 'cancelled' ? <p className="inline-notice">Your registration was cancelled. Contact the event organizer for help.</p>
                  : availability.closed ? <button className="button button-primary button-wide" type="button" disabled>{availability.state}</button>
                  : !user ? <a className="button button-primary button-wide" href={`/my-evently?auth=login&next=${encodeURIComponent(registrationHref)}`}>Sign in to Register <Icon name="arrow" size={18} /></a>
                      : canRegister ? <a className="button button-primary button-wide" href={registrationHref}>Register now <Icon name="arrow" size={18} /></a>
                        : <p className="inline-notice">Registration is available to participant accounts.</p>}
        </aside>
      </div>
    </div>
  )
}

export default EventDetails
