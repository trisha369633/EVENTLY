import { useEffect, useMemo, useRef, useState } from 'react'
import ChangePasswordDialog from '../../components/ChangePasswordDialog.jsx'
import Icon from '../../components/Icon.jsx'
import { useAuth } from '../../context/useAuth.js'
import { navigate } from '../../lib/navigation.js'
import { getParticipantProfileData, saveParticipantProfileDetails, saveParticipantProfileIdentity } from '../../services/profileService.js'
import MyEventlyAuth from './MyEventlyAuth.jsx'
import './EditProfile.css'

const participantTypes = ['student', 'teacher', 'alumni']
const bloodGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
const semesters = Array.from({ length: 12 }, (_, index) => `${index + 1}`)
const phoneCodes = [
  { value: '+880', label: 'BD +880' },
  { value: '+1', label: 'US +1' },
  { value: '+44', label: 'UK +44' },
]

function initialsFor(name) {
  return String(name || 'Evently member')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
}

function phoneParts(value) {
  const phone = String(value || '').trim()
  const country = phoneCodes.find((item) => phone.startsWith(item.value)) || phoneCodes[0]
  return {
    countryCode: country.value,
    phone: phone.startsWith(country.value) ? phone.slice(country.value.length).trim() : phone,
  }
}

function EditProfile() {
  const { user, profile, participantType, updateParticipantProfile, loading: authLoading } = useAuth()
  const [values, setValues] = useState({
    full_name: '',
    phone: '',
    countryCode: '+880',
    identity_type: '',
    institution_id: '',
    department_id: '',
    identity_number: '',
    blood_group: '',
    semester: '',
  })
  const [institutions, setInstitutions] = useState([])
  const [departments, setDepartments] = useState([])
  const [avatarUrl, setAvatarUrl] = useState('')
  const [avatarFile, setAvatarFile] = useState(null)
  const [removeAvatar, setRemoveAvatar] = useState(false)
  const [activeTab, setActiveTab] = useState('personal')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [changePasswordOpen, setChangePasswordOpen] = useState(false)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [previewUrl, setPreviewUrl] = useState('')
  const fileInputRef = useRef(null)
  const visibleDepartments = useMemo(
    () => departments.filter((department) => String(department.institution_id) === values.institution_id),
    [departments, values.institution_id],
  )
  const fullName = values.full_name || profile?.full_name || user?.user_metadata?.full_name || 'Evently member'
  const shownAvatar = previewUrl || (!removeAvatar ? avatarUrl : '')
  const universityName = institutions.find((item) => String(item.id) === values.institution_id)?.name || ''
  const roleName = (values.identity_type || participantType || 'participant').replace(/^./, (letter) => letter.toUpperCase())

  useEffect(() => {
    if (!user) return undefined
    let active = true
    getParticipantProfileData(user.id)
      .then(({ profile: nextProfile, identity, institutions: nextInstitutions, departments: nextDepartments }) => {
        if (!active) return
        const parts = phoneParts(nextProfile?.phone)
        setInstitutions(nextInstitutions)
        setDepartments(nextDepartments)
        setAvatarUrl(nextProfile?.avatar_url || '')
        setValues({
          full_name: nextProfile?.full_name || user.user_metadata?.full_name || '',
          phone: parts.phone,
          countryCode: parts.countryCode,
          identity_type: participantTypes.includes(identity?.identity_type) ? identity.identity_type : '',
          institution_id: identity?.institution_id == null ? '' : String(identity.institution_id),
          department_id: identity?.department_id == null ? '' : String(identity.department_id),
          identity_number: identity?.identity_number || '',
          blood_group: nextProfile?.blood_group || '',
          semester: nextProfile?.semester == null ? '' : String(nextProfile.semester),
        })
      })
      .catch((loadError) => {
        if (active) setError(loadError?.message || 'Your profile details could not be loaded.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [user])

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  const updateValue = (key, value) => {
    setValues((current) => ({ ...current, [key]: value }))
    setError('')
    setFeedback('')
  }

  const choosePhoto = (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Choose an image file for your profile photo.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Choose a profile photo smaller than 5 MB.')
      return
    }
    setError('')
    setPreviewUrl(URL.createObjectURL(file))
    setAvatarFile(file)
    setRemoveAvatar(false)
  }

  const clearPhoto = () => {
    setAvatarFile(null)
    setPreviewUrl('')
    setRemoveAvatar(true)
    setError('')
  }

  const handleSave = async (event) => {
    event.preventDefault()
    const fullNameValue = values.full_name.trim()
    const phoneValue = values.phone.trim()
    if (!fullNameValue || !phoneValue || !values.institution_id) {
      setError('Enter your name and phone number, and select your university.')
      return
    }

    setSaving(true)
    setError('')
    setFeedback('')
    const savedPhone = `${values.countryCode} ${phoneValue}`.trim()
    try {
      await saveParticipantProfileIdentity({
        ...values,
        full_name: fullNameValue,
        phone: savedPhone,
      })
      const savedProfile = await saveParticipantProfileDetails({
        userId: user.id,
        bloodGroup: values.blood_group,
        semester: values.semester,
        avatarFile,
        removeAvatar,
      })
      updateParticipantProfile(
        { ...savedProfile, full_name: fullNameValue, phone: savedPhone },
        values.identity_type,
      )
      setFeedback('Your profile has been updated.')
      window.setTimeout(() => navigate('/my-evently?profileUpdated=1'), 900)
    } catch (saveError) {
      setError(saveError?.message || 'Your changes could not be saved. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  if (authLoading) {
    return <section className="edit-profile-loading" role="status">Restoring your Evently session…</section>
  }
  if (!user) return <MyEventlyAuth />

  if (loading) {
    return <section className="edit-profile-loading" role="status">Loading your profile…</section>
  }

  return (
    <section className="edit-profile-page">
      <div className="edit-profile-layout">
        <aside className="edit-profile-summary">
          <div className="edit-profile-summary-top">
            <div className="edit-profile-avatar-wrap">
              <div className="edit-profile-avatar">
                {shownAvatar
                  ? <img src={shownAvatar} alt={`${fullName} profile`} />
                  : <span>{initialsFor(fullName)}</span>}
              </div>
              <button
                className="edit-profile-avatar-edit"
                type="button"
                aria-label="Change profile picture"
                onClick={() => fileInputRef.current?.click()}
              >
                <Icon name="edit" size={16} />
              </button>
            </div>
            <h1>{fullName}</h1>
            <p className="edit-profile-role">{roleName}{universityName && ` · ${universityName}`}</p>
          </div>

          <div className="edit-profile-contact-list">
            <p><Icon name="mail" size={19} /><span>{user.email || 'Email unavailable'}</span></p>
            <p><Icon name="phone" size={19} /><span>{values.phone ? `${values.countryCode} ${values.phone}` : 'Phone not added'}</span></p>
            <p><Icon name="university" size={19} /><span>{universityName || 'University not selected'}</span></p>
            <p><Icon name="idCard" size={19} /><span>{values.identity_number || 'Student ID not added'}</span></p>
          </div>

          <div className="edit-profile-visibility">
            <Icon name="shield" size={25} />
            <span>Your profile is visible to event organizers and volunteers.</span>
          </div>
        </aside>

        <section className="edit-profile-form-card">
          <nav className="edit-profile-tabs" aria-label="Profile settings">
            <button type="button" className={activeTab === 'personal' ? 'is-active' : ''} onClick={() => setActiveTab('personal')}>
              <Icon name="user" size={19} /> Personal Info
            </button>
            <button type="button" className={activeTab === 'account' ? 'is-active' : ''} onClick={() => setActiveTab('account')}>
              <Icon name="lock" size={19} /> Account Settings
            </button>
            <button type="button" className={activeTab === 'preferences' ? 'is-active' : ''} onClick={() => setActiveTab('preferences')}>
              <Icon name="settings" size={19} /> Preferences
            </button>
          </nav>

          {error && <p className="edit-profile-message is-error" role="alert">{error}</p>}
          {feedback && <p className="edit-profile-message is-success" role="status">{feedback}</p>}

          {activeTab === 'personal' ? (
            <form className="edit-profile-form" onSubmit={(event) => void handleSave(event)}>
              <div className="edit-profile-fields">
                <label className="edit-profile-field">
                  <span>Full Name <b>*</b></span>
                  <input value={values.full_name} onChange={(event) => updateValue('full_name', event.target.value)} autoComplete="name" required />
                </label>
                <label className="edit-profile-field">
                  <span>Email Address <b>*</b></span>
                  <input type="email" value={user.email || ''} readOnly aria-readonly="true" />
                </label>
                <label className="edit-profile-field">
                  <span>Phone Number <b>*</b></span>
                  <span className="edit-profile-phone">
                    <select aria-label="Country calling code" value={values.countryCode} onChange={(event) => updateValue('countryCode', event.target.value)}>
                      {phoneCodes.map((code) => <option key={code.value} value={code.value}>{code.label}</option>)}
                    </select>
                    <input type="tel" value={values.phone} onChange={(event) => updateValue('phone', event.target.value)} autoComplete="tel-national" required />
                  </span>
                </label>
                <label className="edit-profile-field">
                  <span>University <b>*</b></span>
                  <select
                    value={values.institution_id}
                    onChange={(event) => {
                      updateValue('institution_id', event.target.value)
                      updateValue('department_id', '')
                    }}
                    required
                  >
                    <option value="">Select university</option>
                    {institutions.map((item) => <option value={String(item.id)} key={item.id}>{item.name}</option>)}
                  </select>
                </label>
                <label className="edit-profile-field">
                  <span>Blood Group</span>
                  <select value={values.blood_group} onChange={(event) => updateValue('blood_group', event.target.value)}>
                    <option value="">Select blood group</option>
                    {bloodGroups.map((group) => <option key={group} value={group}>{group}</option>)}
                  </select>
                </label>
                <label className="edit-profile-field">
                  <span>Department</span>
                  <select
                    value={values.department_id}
                    onChange={(event) => updateValue('department_id', event.target.value)}
                    disabled={!values.institution_id}
                  >
                    <option value="">Select department</option>
                    {visibleDepartments.map((department) => <option key={department.id} value={String(department.id)}>{department.name}</option>)}
                  </select>
                </label>
                <label className="edit-profile-field">
                  <span>Semester</span>
                  <select value={values.semester} onChange={(event) => updateValue('semester', event.target.value)}>
                    <option value="">Select semester</option>
                    {semesters.map((semester) => <option key={semester} value={semester}>{`${semester}${semester === '1' ? 'st' : semester === '2' ? 'nd' : semester === '3' ? 'rd' : 'th'} Semester`}</option>)}
                  </select>
                </label>
                <span aria-hidden="true" />
              </div>

              <div className="edit-profile-picture-section">
                <div className="edit-profile-picture-label">
                  <strong>Profile Picture</strong>
                  <Icon name="info" size={15} />
                </div>
                <p>Recommended size: 200x200px</p>
                <div className="edit-profile-picture-row">
                  <div className="edit-profile-avatar is-small">
                    {shownAvatar ? <img src={shownAvatar} alt="" /> : <span>{initialsFor(fullName)}</span>}
                  </div>
                  <button className="edit-profile-photo-button" type="button" onClick={() => fileInputRef.current?.click()}>
                    <Icon name="image" size={17} /> Change Photo
                  </button>
                  <button className="edit-profile-remove-button" type="button" onClick={clearPhoto} disabled={!shownAvatar}>
                    <Icon name="trash" size={17} /> Remove
                  </button>
                  <input ref={fileInputRef} className="sr-only" type="file" accept="image/*" onChange={choosePhoto} />
                </div>
              </div>

              <div className="edit-profile-actions">
                <button className="edit-profile-cancel" type="button" onClick={() => navigate('/my-evently')} disabled={saving}>Cancel</button>
                <button className="edit-profile-save" type="submit" disabled={saving}>
                  <Icon name="check" size={18} /> {saving ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </form>
          ) : activeTab === 'account' ? (
            <div className="edit-profile-tab-content">
              <div>
                <Icon name="lock" size={24} />
                <h2>Account security</h2>
                <p>Change the password you use to sign in to Evently.</p>
                <button className="edit-profile-photo-button" type="button" onClick={() => setChangePasswordOpen(true)}>Change password</button>
              </div>
            </div>
          ) : (
            <div className="edit-profile-tab-content">
              <div>
                <Icon name="settings" size={24} />
                <h2>Profile preferences</h2>
                <p>Your profile is currently visible to event organizers and volunteers. Additional preferences are not available yet.</p>
              </div>
            </div>
          )}
        </section>
      </div>
      {changePasswordOpen && <ChangePasswordDialog onClose={() => setChangePasswordOpen(false)} />}
    </section>
  )
}

export default EditProfile
