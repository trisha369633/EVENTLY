import EventForm from '../../components/admin/EventForm.jsx'
import { navigate } from '../../lib/navigation.js'

function CreateCompetition() {
  return (
    <section className="admin-page">
      <a className="back-link admin-back-link" href="/admin/events"><span aria-hidden="true">←</span> Event management</a>
      <div className="admin-page-heading"><div><span className="eyebrow">NEW COMPETITION</span><h1>Create a competition</h1><p>Configure participation, team size, and registration fees. Drafts remain hidden from public listings.</p></div></div>
      <EventForm listingType="competition" onSaved={(event) => navigate(`/admin/events/${event.id}/edit?created=1`, { replace: true })} />
    </section>
  )
}

export default CreateCompetition
