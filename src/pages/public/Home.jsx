import { useEffect, useState } from 'react'
import EventCard from '../../components/EventCard.jsx'
import Icon from '../../components/Icon.jsx'
import { formatEventDate, getRegistrationAvailability, getSafeImageUrl } from '../../lib/eventUtils.js'
import { navigate } from '../../lib/navigation.js'
import { getPublishedEvents, getPublicRegistrationCounts } from '../../services/eventService.js'

function Home() {
  const [events, setEvents] = useState([])
  const [featuredEvent, setFeaturedEvent] = useState(null)
  const [heroImages, setHeroImages] = useState([])
  const [activeHeroImage, setActiveHeroImage] = useState(0)
  const [browseSearch, setBrowseSearch] = useState('')
  const [counts, setCounts] = useState({})
  const [loading, setLoading] = useState(true)
  const [eventError, setEventError] = useState('')

  useEffect(() => {
    let active = true
    getPublishedEvents()
      .then(async (items) => {
        if (!active) return
        setHeroImages(items.map((event) => getSafeImageUrl(event.cover_image_url)).filter(Boolean))
        const latestPublished = [...items].sort(
          (a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0),
        )[0] || null
        const nextFeaturedEvent = items.find((event) => event.is_featured) || latestPublished
        setFeaturedEvent(nextFeaturedEvent)
        const upcoming = items.filter((event) => Date.parse(event.event_start) > Date.now())
        setEvents(upcoming)
        try {
          const countEventIds = [...new Set([
            ...upcoming.map((event) => event.id),
            ...(nextFeaturedEvent ? [nextFeaturedEvent.id] : []),
          ])]
          const nextCounts = await getPublicRegistrationCounts(countEventIds)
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

  const heroImageCount = heroImages.length
  useEffect(() => {
    if (heroImageCount < 2) return undefined
    const interval = window.setInterval(() => {
      setActiveHeroImage((index) => (index + 1) % heroImageCount)
    }, 5000)
    return () => window.clearInterval(interval)
  }, [heroImageCount])

  const featuredAvailability = featuredEvent
    ? getRegistrationAvailability(featuredEvent, counts[String(featuredEvent.id)])
    : null
  const handleBrowseSearch = (event) => {
    event.preventDefault()
    const query = browseSearch.trim()
    navigate(query ? `/events?search=${encodeURIComponent(query)}` : '/events')
  }

  return (
    <>
      <section className="redesign-hero">
        {heroImages.map((image, index) => (
          <div
            key={`${image}-${index}`}
            className={`redesign-hero-background${index === activeHeroImage ? ' is-active' : ''}`}
            aria-hidden="true"
          >
            <img className="redesign-hero-background-poster" src={image} alt="" />
          </div>
        ))}
        {heroImageCount > 0 && <div className="redesign-hero-image-overlay" aria-hidden="true" />}
        <div className="container redesign-hero-inner">
          <div className="redesign-hero-copy">
            <span className="redesign-kicker">CAMPUS LIFE, ALL IN ONE PLACE</span>
            <h1>
              <span className="redesign-hero-title-primary">Every campus event.</span>
              <span className="redesign-hero-title-secondary">One simple pass.</span>
            </h1>
            <div className="redesign-hero-actions">
              <a className="button" href="/events">Explore events</a>
              <a className="button" href="/my-evently?auth=register">Host an event</a>
            </div>
          </div>
          <div className="redesign-ticket-stage" aria-label="Evently digital ticket preview">
            <article className="redesign-ticket">
              <header className="redesign-ticket-header">
                <span>{featuredEvent?.department_name || featuredEvent?.institution_name || 'EVENTLY'}</span>
                <strong>{featuredEvent?.title || 'New events coming soon'}</strong>
              </header>
              <div className="redesign-ticket-body">
                <div className="redesign-ticket-details">
                  <div><small>Date</small><span>{featuredEvent ? formatEventDate(featuredEvent.event_start, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Date to be announced'}</span></div>
                  <div><small>Venue</small><span>{featuredEvent?.venue || 'Venue to be announced'}</span></div>
                </div>
                <svg className="redesign-ticket-qr" viewBox="0 0 64 64" role="img" aria-label="Decorative QR code">
                  <rect width="64" height="64" rx="3" fill="white" />
                  <path fill="currentColor" d="M4 4h20v20H4zm4 4v12h12V8zm4 4h4v4h-4zM40 4h20v20H40zm4 4v12h12V8zm4 4h4v4h-4zM4 40h20v20H4zm4 4v12h12V44zm4 4h4v4h-4z" />
                  <path fill="currentColor" d="M30 4h5v5h-5zm0 10h5v5h-5zm-6 10h5v5h-5zm10 0h5v5h-5zm-8 8h5v5h-5zm10 0h5v5h-5zm-8 8h5v5h-5zm10 0h5v5h-5zm8-8h5v5h-5zm8 0h5v5h-5zm-8 8h5v5h-5zm8 8h5v5h-5zm-18 2h5v5h-5zm8 8h5v5h-5z" />
                </svg>
                <div className="redesign-ticket-footer">
                  <span className={`redesign-ticket-status${featuredAvailability ? (featuredAvailability.closed ? ' is-closed' : ' is-open') : ' is-placeholder'}`}>
                    {featuredAvailability ? (featuredAvailability.closed ? 'Registration closed' : 'Registration open') : 'Check back soon'}
                  </span>
                </div>
              </div>
            </article>
            <span className="redesign-ticket-pass"><Icon name="check" size={16} /> One QR, one entry</span>
          </div>
        </div>
      </section>
      <div className="container redesign-browse">
        <form className="redesign-browse-search" role="search" onSubmit={handleBrowseSearch}>
          <label className="sr-only" htmlFor="home-event-search">What are you looking for?</label>
          <input
            id="home-event-search"
            type="text"
            inputMode="search"
            placeholder="What are you looking for?"
            value={browseSearch}
            onChange={(event) => setBrowseSearch(event.target.value)}
          />
        </form>
        <div>
          <a href="/events?category=competition">Competitions</a>
          <a href="/events?category=workshop">Workshops</a>
          <a href="/events?category=event">Fests</a>
          <a href="/events">All events</a>
        </div>
      </div>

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
