import { Fragment, useEffect, useMemo, useState } from 'react'
import { formatEventDateTime } from '../../lib/eventUtils.js'
import { getAdminEventVolunteerData } from '../../services/adminReportService.js'
import {
  assignEventTicketVolunteer,
  revokeEventTicketVolunteer,
} from '../../services/ticketService.js'

function EventWiseVolunteers() {
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState({ key: -1, data: null, error: '' })
  const [expandedEventId, setExpandedEventId] = useState('')
  const [selectedVolunteerId, setSelectedVolunteerId] = useState('')
  const [busyAction, setBusyAction] = useState('')
  const [actionError, setActionError] = useState('')
  const [success, setSuccess] = useState('')

  const loading = result.key !== retry
  const data = loading ? null : result.data
  const assignmentsByEvent = useMemo(
    () => new Map((data?.eventAssignments || []).map((entry) => [entry.eventId, entry.assignments])),
    [data],
  )

  useEffect(() => {
    let active = true
    getAdminEventVolunteerData()
      .then((nextData) => {
        if (active) setResult({ key: retry, data: nextData, error: '' })
      })
      .catch((error) => {
        if (active) {
          setResult({
            key: retry,
            data: null,
            error: error.message || 'Event volunteer data could not be loaded.',
          })
        }
      })
    return () => {
      active = false
    }
  }, [retry])

  const refresh = () => {
    setActionError('')
    setSuccess('')
    setRetry((value) => value + 1)
  }

  const handleToggleEvent = (eventId) => {
    const nextEventId = expandedEventId === String(eventId) ? '' : String(eventId)
    setExpandedEventId(nextEventId)
    setSelectedVolunteerId('')
    setActionError('')
  }

  const handleAssign = async (submitEvent, event) => {
    submitEvent.preventDefault()
    if (!selectedVolunteerId) return
    const volunteer = data?.volunteers.find(
      (candidate) => String(candidate.volunteer_user_id) === selectedVolunteerId,
    )
    if (!volunteer) return
    setBusyAction(`event:${event.id}`)
    setActionError('')
    setSuccess('')
    try {
      await assignEventTicketVolunteer({
        eventId: event.id,
        volunteerUserId: selectedVolunteerId,
      })
      setSuccess(`${volunteer.volunteer_name || volunteer.volunteer_email} was assigned to ${event.title}.`)
      setSelectedVolunteerId('')
      setRetry((value) => value + 1)
    } catch (error) {
      setActionError(error.message || 'The volunteer could not be assigned to this event.')
    } finally {
      setBusyAction('')
    }
  }

  const handleRemove = async (event, volunteer) => {
    const name = volunteer.volunteer_name || volunteer.volunteer_email
    if (!window.confirm(`Remove ${name} from ${event.title}?`)) return
    setBusyAction(`event:${event.id}`)
    setActionError('')
    setSuccess('')
    try {
      await revokeEventTicketVolunteer({
        eventId: event.id,
        volunteerUserId: volunteer.volunteer_user_id,
      })
      setSuccess(`${name} was removed from ${event.title}.`)
      setRetry((value) => value + 1)
    } catch (error) {
      setActionError(error.message || 'The volunteer could not be removed from this event.')
    } finally {
      setBusyAction('')
    }
  }

  return (
    <section className="admin-page event-wise-volunteer-page">
      <div className="admin-page-heading">
        <div><span className="eyebrow">EVENT VOLUNTEER ACCESS</span><h1>Event Wise Volunteer</h1><p>Assign volunteer-role users to specific events and competitions for ticket scanning.</p></div>
      </div>

      {success && <p className="inline-notice" role="status">{success}</p>}
      {actionError && <p className="form-feedback" role="alert">{actionError}</p>}
      {loading && <div className="event-skeleton admin-list-skeleton" role="status" aria-label="Loading event volunteers" />}
      {!loading && result.error && <p className="form-feedback" role="alert">{result.error}<button className="inline-button" type="button" onClick={refresh}>Try again</button></p>}

      {!loading && !result.error && data && (
        <section className="distribution-items-section event-wise-volunteer-section">
          <div className="distribution-section-heading">
            <div><h2>Events &amp; Competitions</h2><p>Review event-scoped ticket access and manage each event’s volunteer assignments.</p></div>
            <button className="inline-button" type="button" onClick={refresh}>Refresh</button>
          </div>
          {!data.events.length
            ? <div className="empty-state"><h2>No events or competitions found</h2><p>Create an event or competition before assigning event volunteers.</p></div>
            : <div className="admin-table-wrap">
              <table className="admin-table event-wise-volunteer-table">
                <thead><tr><th>EVENT / COMPETITION</th><th>DATE / VENUE</th><th>ASSIGNED VOLUNTEERS</th><th>ACTION</th></tr></thead>
                <tbody>{data.events.map((event) => {
                  const assignments = assignmentsByEvent.get(String(event.id)) || []
                  const activeAssignments = assignments.filter((assignment) => assignment.is_active)
                  const activeVolunteerIds = new Set(activeAssignments.map((assignment) => String(assignment.volunteer_user_id)))
                  const availableVolunteers = data.volunteers.filter(
                    (volunteer) => !activeVolunteerIds.has(String(volunteer.volunteer_user_id)),
                  )
                  const isExpanded = expandedEventId === String(event.id)
                  return (
                    <Fragment key={event.id}>
                      <tr>
                        <td><strong>{event.title}</strong><small>{event.listing_type === 'competition' ? 'Competition' : 'Event'} · {event.status}</small></td>
                        <td>{formatEventDateTime(event.event_start)}<small>{event.venue || 'Venue not set'}</small></td>
                        <td>
                          <strong>{activeAssignments.length}</strong>
                          {activeAssignments.length > 0
                            ? <div className="event-wise-volunteer-names">{activeAssignments.map((volunteer) => <span key={volunteer.volunteer_user_id}><strong>{volunteer.volunteer_name || 'Name unavailable'}</strong><small>{volunteer.volunteer_email || 'Email unavailable'}</small></span>)}</div>
                            : <small>No volunteers assigned</small>}
                        </td>
                        <td><button className="button button-outline button-small" type="button" aria-expanded={isExpanded} onClick={() => handleToggleEvent(event.id)}>{isExpanded ? 'Close' : 'Assign / Manage Volunteers'}</button></td>
                      </tr>
                      {isExpanded && (
                        <tr className="event-wise-volunteer-management-row" key={`${event.id}-management`}>
                          <td colSpan="4">
                            <div className="distribution-inline-assignment">
                              <div className="distribution-inline-assignment-heading">
                                <div><h3>Manage volunteers · {event.title}</h3><p>Only users with the volunteer role are available. Event access enables ticket scanning for this event.</p></div>
                                <button className="inline-button" type="button" onClick={() => handleToggleEvent(event.id)}>Close</button>
                              </div>
                              <form className="distribution-assignment-form" onSubmit={(submitEvent) => void handleAssign(submitEvent, event)}>
                                <label className="form-field"><span>Volunteer</span><select value={selectedVolunteerId} onChange={(selectEvent) => setSelectedVolunteerId(selectEvent.target.value)} required disabled={!availableVolunteers.length}><option value="">Select a volunteer</option>{availableVolunteers.map((volunteer) => <option value={volunteer.volunteer_user_id} key={volunteer.volunteer_user_id}>{volunteer.volunteer_name || 'Name unavailable'} · {volunteer.volunteer_email || 'Email unavailable'}</option>)}</select></label>
                                <button className="button button-primary button-small" type="submit" disabled={!selectedVolunteerId || Boolean(busyAction)}>{busyAction === `event:${event.id}` ? 'Saving…' : 'Assign volunteer'}</button>
                              </form>
                              {!data.volunteers.length && <p className="admin-muted">No users currently have the volunteer role. Assign the role in Volunteer Assign first.</p>}
                              {data.volunteers.length > 0 && !availableVolunteers.length && <p className="admin-muted">All volunteer-role users are already assigned to this event.</p>}
                              {activeAssignments.length > 0
                                ? <div className="distribution-assignee-list">{activeAssignments.map((volunteer) => (
                                  <div className="distribution-assignee-row" key={volunteer.volunteer_user_id}>
                                    <div><strong>{volunteer.volunteer_name || 'Name unavailable'}</strong><small>{volunteer.volunteer_email || 'Email unavailable'}</small></div>
                                    <span className="ticket-status-badge is-active">Assigned</span>
                                    <button className="inline-button danger-link" type="button" disabled={Boolean(busyAction)} onClick={() => void handleRemove(event, volunteer)}>{busyAction === `event:${event.id}` ? 'Saving…' : 'Remove'}</button>
                                  </div>
                                ))}</div>
                                : <p className="admin-muted">No volunteers are assigned to this event.</p>}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}</tbody>
              </table>
            </div>}
        </section>
      )}
    </section>
  )
}

export default EventWiseVolunteers
