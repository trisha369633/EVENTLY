import { useEffect, useState } from 'react'
import EventCard from '../../components/EventCard.jsx'
import Icon from '../../components/Icon.jsx'
import { formatEventDate } from '../../lib/eventUtils.js'
import { getPublishedEvents, getPublicRegistrationCounts } from '../../services/eventService.js'

function Home() {
  const [events, setEvents] = useState([])
  const [counts, setCounts] = useState({})
  const [loading, setLoading] = useState(true)
  const [eventError, setEventError] = useState('')

  useEffect(() => {
    let active = true
    getPublishedEvents()
      .then(async (items) => {
        if (!active) return
        const upcoming = items.filter((event) => Date.parse(event.event_start) > Date.now())
        setEvents(upcoming)
        try {
          const nextCounts = await getPublicRegistrationCounts(upcoming.map((event) => event.id))
          if (active) setCounts(nextCounts)
        } catch {
          if (active) setCounts({})
        }
      })
      .catch((error) => {
        if (active) setEventError(error.message || 'Published events could not be loaded.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const nextEvent = events[0]

  return (
    <>
      <section className="redesign-hero">
        <div className="container redesign-hero-inner">
          <div className="redesign-hero-copy">
            <span className="redesign-kicker">CAMPUS LIFE, ALL IN ONE PLACE</span>
            <h1>Every campus event.<br />One simple pass.</h1>
            <p>Find events, register, pay and walk in with one QR ticket. No paper tokens, no scattered forms.</p>
            <div className="redesign-hero-actions">
              <a className="button" href="/events">Explore events</a>
              <a className="button" href="/register">Host an event</a>
            </div>
          </div>
          <div className="redesign-ticket-stage" aria-label="Evently digital ticket preview">
            <article className="redesign-ticket">
              <span className="redesign-ticket-label">EVENTLY</span>
              <strong>{nextEvent?.title || 'New events coming soon'}</strong>
              <span>{nextEvent ? `${formatEventDate(nextEvent.event_start, { month: 'short', day: 'numeric' })} · ${nextEvent.institution_name}` : 'Fresh campus events will appear here.'}</span>
              <div className="redesign-ticket-footer"><Icon name="ticket" size={18} /><span>{nextEvent ? 'Your next campus experience' : 'Check back soon'}</span></div>
            </article>
            <span className="redesign-ticket-pass"><Icon name="check" size={16} /> One QR, one entry</span>
          </div>
        </div>
        <div className="container redesign-browse">
          <strong>What are you looking for?</strong>
          <div>
            <a href="/events?category=competition">Competitions</a>
            <a href="/events?category=workshop">Workshops</a>
            <a href="/events?category=event">Fests</a>
            <a href="/events">All events</a>
          </div>
        </div>
      </section>

      <section className="container redesign-features" id="about">
        <h2>Everything your event needs</h2>
        <div className="redesign-feature-grid">
          <article className="redesign-feature redesign-feature-tickets">
            <h3>QR tickets that replace paper tokens</h3>
            <p>One digital pass carries every entry, perk and update.</p>
            <div className="redesign-feature-pills"><span>Gate</span><span>T-shirt</span><span>Food</span><span>Gift kit</span></div>
          </article>
          <article className="redesign-feature redesign-feature-payments">
            <h3>Verified payments</h3>
            <p>Clear, secure payment confirmation for every registration.</p>
            <span className="redesign-check"><Icon name="check" size={26} /></span>
          </article>
          <article className="redesign-feature redesign-feature-registration">
            <h3>Solo, team or guest</h3>
            <p>Register the way your event expects you to.</p>
            <div className="redesign-attendees"><span>1</span><span>2</span><span>+</span></div>
          </article>
          <article className="redesign-feature redesign-feature-reports">
            <h3>Live reports for organizers</h3>
            <p>See registrations and attendance move in real time.</p>
            <div className="redesign-bars" aria-hidden="true"><i /><i /><i /><i /><i /></div>
          </article>
        </div>
      </section>

      <section className="container redesign-upcoming" aria-label="Upcoming events">
        <div className="redesign-upcoming-heading">
          <div><span className="redesign-section-label">FIND YOUR NEXT EXPERIENCE</span><h2>Upcoming campus events</h2></div>
          <a href="/events">View all events <Icon name="arrow" size={16} /></a>
        </div>
        {eventError && <p className="inline-notice" role="status">{eventError}</p>}
        {loading && <div className="event-grid events-grid" aria-busy="true">{Array.from({ length: 3 }, (_, index) => <div className="event-skeleton" key={index} />)}</div>}
        {!loading && !eventError && events.length > 0 && (
          <div className="event-grid events-grid">
            {events.slice(0, 3).map((event) => <EventCard key={event.id} event={event} registrationCount={counts[String(event.id)]} />)}
          </div>
        )}
        {!loading && !eventError && events.length === 0 && <p className="redesign-no-events">No upcoming events yet. Check back soon.</p>}
      </section>
    </>
  )
}

export default Home
