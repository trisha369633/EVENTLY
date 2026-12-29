import { useState } from 'react'
import fallbackImage from '../assets/hero.png'
import { formatEventDate, formatEventDateTime, getRegistrationAvailability } from '../lib/eventUtils.js'
import Icon from './Icon.jsx'

function EventCard({ event, registrationCount }) {
  const [imageSource, setImageSource] = useState(event.cover_image_url || fallbackImage)
  const availability = getRegistrationAvailability(event, registrationCount)
  const eventUrl = `/events/${encodeURIComponent(event.slug)}`
  const department = event.department_name
  const mode = event.event_mode || 'Event'

  return (
    <article className="event-card">
      <a className="event-card-image" href={eventUrl} aria-label={`View ${event.title}`}>
        <img
          src={imageSource}
          alt={`${event.title} event`}
          loading="lazy"
          onError={() => setImageSource(fallbackImage)}
        />
        <span className="category-tag">{mode}</span>
        <span className={`status-badge event-poster-status${availability.closed ? ' status-closed' : ''}`}>
          {availability.closed ? 'Closed' : 'Open'}
        </span>
      </a>
      <div className="event-card-body">
        <h3><a href={eventUrl}>{event.title}</a></h3>
        <p className="event-card-university">{department ? `${department} · ` : ''}{event.institution_name}</p>
        <p className="event-card-description">{event.short_description}</p>
        <div className="event-card-facts">
          <span><Icon name="location" size={15} /><small>Venue</small><strong>{event.venue || 'To be announced'}</strong></span>
          <span><Icon name="clock" size={15} /><small>Registration closes</small><strong>{formatEventDateTime(event.registration_deadline)}</strong></span>
          <span><Icon name="calendar" size={15} /><small>Event date</small><strong>{formatEventDate(event.event_start, { month: 'short', day: 'numeric', year: 'numeric' })}</strong></span>
        </div>
        <a className="button event-card-view" href={eventUrl}>View details</a>
      </div>
    </article>
  )
}

export default EventCard