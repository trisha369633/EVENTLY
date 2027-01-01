import { useEffect, useMemo, useState } from 'react'
import EventCard from '../../components/EventCard.jsx'
import Icon from '../../components/Icon.jsx'
import { getRegistrationAvailability, getStartingFee } from '../../lib/eventUtils.js'
import { navigate } from '../../lib/navigation.js'
import { getPublishedEvents, getPublicRegistrationCounts } from '../../services/eventService.js'

function Events() {
  const [events, setEvents] = useState([])
  const [counts, setCounts] = useState({})
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get('search') || '')
  const [institutionId, setInstitutionId] = useState('')
  const [departmentId, setDepartmentId] = useState('')
  const [mode, setMode] = useState('')
  const [category, setCategory] = useState(() => new URLSearchParams(window.location.search).get('category') || '')
  const [draftCategory, setDraftCategory] = useState(() => new URLSearchParams(window.location.search).get('category') || '')
  const [status, setStatus] = useState('')
  const [fee, setFee] = useState('')
  const [draftInstitutionId, setDraftInstitutionId] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [categoryExpanded, setCategoryExpanded] = useState(true)
  const [universityExpanded, setUniversityExpanded] = useState(true)
  const [timePeriod, setTimePeriod] = useState('upcoming')
  const [sort, setSort] = useState('soonest')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [countWarning, setCountWarning] = useState('')
  const [retry, setRetry] = useState(0)
  const [now] = useState(() => Date.now())

  useEffect(() => {
    const syncSearch = () => setSearch(new URLSearchParams(window.location.search).get('search') || '')
    window.addEventListener('popstate', syncSearch)
    return () => window.removeEventListener('popstate', syncSearch)
  }, [])

  useEffect(() => {
    let active = true
    getPublishedEvents()
      .then(async (items) => {
        if (!active) return
        setEvents(items)
        try {
          const nextCounts = await getPublicRegistrationCounts(items.map((item) => item.id))
          if (active) setCounts(nextCounts)
        } catch {
          if (active) setCountWarning('Seat counts are temporarily unavailable. Registration availability is verified when you submit.')
        }
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || 'We could not load events. Please try again.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [retry])

  const institutions = useMemo(() => {
    const map = new Map()
    events.forEach((event) => map.set(event.institution_id, event.institution_name))
    return [...map.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
  }, [events])
  const filteredEvents = useMemo(() => {
    const query = search.trim().toLowerCase()
    return events
      .filter((event) => {
        const startsAt = Date.parse(event.event_start)
        const isUpcoming = Number.isFinite(startsAt) && startsAt > now
        const searchable = `${event.title} ${event.short_description || ''} ${event.description || ''}`.toLowerCase()
        const categoryText = `${event.listing_type || ''} ${event.category || ''} ${event.event_type || ''} ${event.title || ''}`.toLowerCase()
        const eventCategory = String(event.listing_type || '').toLowerCase() === 'competition' ? 'competition' : categoryText
        const availability = getRegistrationAvailability(event, counts[String(event.id)], now)
        const startingFee = getStartingFee(event)
        return (!query || searchable.includes(query))
          && (!institutionId || event.institution_id === institutionId)
          && (!departmentId || event.department_id === departmentId)
          && (!mode || String(event.event_mode || '').toLowerCase() === mode)
          && (!category || (category === 'event'
            ? !eventCategory.includes('competition')
            : eventCategory.includes(category)))
          && (!status || (status === 'open' ? !availability.closed : availability.closed))
          && (!fee || (fee === 'free' ? startingFee === 0 : startingFee !== null && startingFee > 0))
          && (timePeriod === 'all' || (timePeriod === 'upcoming' ? isUpcoming : !isUpcoming))
      })
      .sort((a, b) => {
        const difference = Date.parse(a.event_start) - Date.parse(b.event_start)
        return sort === 'latest' ? -difference : difference
      })
  }, [events, counts, search, institutionId, departmentId, mode, category, status, fee, timePeriod, sort, now])

  const clearFilters = () => {
    setSearch('')
    setInstitutionId('')
    setDepartmentId('')
    setMode('')
    setCategory('')
    setDraftCategory('')
    setDraftInstitutionId('')
    setStatus('')
    setFee('')
    setTimePeriod('upcoming')
    setSort('soonest')
    setFiltersOpen(false)
    const params = new URLSearchParams(window.location.search)
    params.delete('search')
    params.delete('category')
    const query = params.toString()
    navigate(`/events${query ? `?${query}` : ''}`, { replace: true })
  }

  const toggleFilters = () => {
    if (filtersOpen) {
      setFiltersOpen(false)
      return
    }
    setDraftCategory(category)
    setDraftInstitutionId(institutionId)
    setFiltersOpen(true)
  }

  const applyFilters = () => {
    setCategory(draftCategory)
    setInstitutionId(draftInstitutionId)
    setDepartmentId('')
    setFiltersOpen(false)
  }

  return (
    <div className="events-page">
      <section className="container events-content">
        <div className="redesign-events-filter-wrap">
          <div className="redesign-events-toolbar">
            <p><strong>{loading ? '—' : filteredEvents.length}</strong> {filteredEvents.length === 1 ? 'event' : 'events'}</p>
            <button
              className={`redesign-filter-toggle${filtersOpen ? ' is-open' : ''}`}
              type="button"
              aria-expanded={filtersOpen}
              aria-controls="event-filter-panel"
              onClick={toggleFilters}
            >
              <Icon name="filter" size={17} /> Filters
            </button>
          </div>
          {filtersOpen && (
            <div className="redesign-filter-popover" id="event-filter-panel">
              <section className="redesign-filter-section">
                <button
                  className="redesign-filter-section-trigger"
                  type="button"
                  aria-expanded={categoryExpanded}
                  aria-controls="event-category-options"
                  onClick={() => setCategoryExpanded((expanded) => !expanded)}
                >
                  Category <Icon name="chevron" size={17} />
                </button>
                {categoryExpanded && (
                  <div className="redesign-filter-options" id="event-category-options">
                    {[
                      ['All categories', ''],
                      ['Competition', 'competition'],
                      ['Seminar', 'seminar'],
                      ['Event', 'event'],
                      ['Hackathon', 'hackathon'],
                      ['Workshop', 'workshop'],
                    ].map(([label, value]) => (
                      <label className="redesign-filter-option" key={value || 'all-categories'}>
                        <input
                          type="radio"
                          name="event-category-filter"
                          value={value}
                          checked={draftCategory === value}
                          onChange={() => setDraftCategory(value)}
                        />
                        <span className="redesign-radio" aria-hidden="true" />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                )}
              </section>
              <section className="redesign-filter-section">
                <button
                  className="redesign-filter-section-trigger"
                  type="button"
                  aria-expanded={universityExpanded}
                  aria-controls="event-university-options"
                  onClick={() => setUniversityExpanded((expanded) => !expanded)}
                >
                  University <Icon name="chevron" size={17} />
                </button>
                {universityExpanded && (
                  <div className="redesign-filter-options redesign-university-options" id="event-university-options">
                    <label className="redesign-filter-option" key="all-universities">
                      <input
                        type="radio"
                        name="event-university-filter"
                        value=""
                        checked={draftInstitutionId === ''}
                        onChange={() => setDraftInstitutionId('')}
                      />
                      <span className="redesign-radio" aria-hidden="true" />
                      <span>All universities</span>
                    </label>
                    {institutions.map((item) => (
                      <label className="redesign-filter-option" key={item.id}>
                        <input
                          type="radio"
                          name="event-university-filter"
                          value={item.id}
                          checked={draftInstitutionId === item.id}
                          onChange={() => setDraftInstitutionId(item.id)}
                        />
                        <span className="redesign-radio" aria-hidden="true" />
                        <span>{item.name}</span>
                      </label>
                    ))}
                  </div>
                )}
              </section>
              <div className="redesign-filter-actions">
                <button type="button" onClick={clearFilters}>Clear all</button>
                <button type="button" onClick={applyFilters}>Apply</button>
              </div>
            </div>
          )}
        </div>

        {countWarning && <p className="inline-notice" role="status">{countWarning}</p>}
        {error && (
          <div className="empty-state" role="alert">
            <h2>Events couldn’t load</h2>
            <p>{error}</p>
            <button className="button button-outline" type="button" onClick={() => { setLoading(true); setError(''); setCountWarning(''); setRetry((value) => value + 1) }}>Try again</button>
          </div>
        )}
        {loading && (
          <div className="event-grid events-grid" aria-label="Loading events" aria-busy="true">
            {Array.from({ length: 3 }, (_, index) => <div className="event-skeleton" key={index} />)}
          </div>
        )}
        {!loading && !error && filteredEvents.length > 0 && (
          <div className="event-grid events-grid">
            {filteredEvents.map((event) => (
              <EventCard key={event.id} event={event} registrationCount={counts[String(event.id)]} />
            ))}
          </div>
        )}
        {!loading && !error && filteredEvents.length === 0 && (
          <div className="empty-state empty-state-no-results">
            <span className="empty-state-icon"><Icon name="search" size={25} /></span>
            <h2>No events found</h2>
            <p>Try a different search or clear your filters to see published events.</p>
          </div>
        )}
      </section>
    </div>
  )
}

export default Events
