import { useEffect, useRef, useState } from 'react'

function isCustomCheckboxChecked(value) {
  if (value === true) return true
  if (typeof value !== 'string') return false
  const normalized = value.trim().toLowerCase()
  return Boolean(normalized) && !['false', '0', 'no'].includes(normalized)
}

function CustomMultiSelect({ field, value, onChange, error }) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef(null)
  const triggerRef = useRef(null)
  const selected = Array.isArray(value)
    ? value
    : typeof value === 'string' ? value.split(',').map((item) => item.trim()).filter(Boolean) : []

  useEffect(() => {
    if (!open) return undefined

    const handlePointerDown = (event) => {
      if (!containerRef.current?.contains(event.target)) setOpen(false)
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const updateOption = (option, checked) => {
    onChange(checked
      ? [...new Set([...selected, option])]
      : selected.filter((item) => item !== option))
  }

  if (field.options.length === 1) {
    const option = field.options[0]
    return (
      <div className="form-field form-field-full custom-multiselect-single">
        <span className="custom-multiselect-single-label">{field.label}{field.required ? ' *' : ''}</span>
        <label className="custom-checkbox-statement">
          <input
            type="checkbox"
            checked={selected.includes(option)}
            onChange={(event) => updateOption(option, event.target.checked)}
            aria-invalid={Boolean(error)}
          />
          <span>{option}</span>
        </label>
        {error && <small className="field-error" role="alert">{error}</small>}
      </div>
    )
  }

  return (
    <div className="form-field custom-multiselect" ref={containerRef}>
      <span>{field.label}{field.required ? ' *' : ''}</span>
      <button
        ref={triggerRef}
        className="custom-multiselect-trigger"
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        aria-invalid={Boolean(error)}
        onClick={() => setOpen((current) => !current)}
      >
        <span>{selected.length ? `${selected.length} selected` : 'Select options...'}</span>
        <span className="custom-multiselect-chevron" aria-hidden="true" />
      </button>
      {open && (
        <div className="custom-multiselect-panel">
          <div className="custom-multiselect-options" role="group" aria-label={`${field.label} options`}>
            {field.options.map((option) => (
              <label className="custom-multiselect-option" key={option}>
                <input
                  type="checkbox"
                  checked={selected.includes(option)}
                  onChange={(event) => updateOption(option, event.target.checked)}
                />
                <span>{option}</span>
              </label>
            ))}
          </div>
          <button className="custom-multiselect-done" type="button" onClick={() => setOpen(false)}>Done</button>
        </div>
      )}
      {error && <small className="field-error" role="alert">{error}</small>}
    </div>
  )
}

export function CustomRegistrationFieldControl({ field, value, onChange, error }) {
  if (field.type === 'checkbox') {
    return (
      <label className="form-field form-field-full custom-checkbox-declaration">
        <input
          type="checkbox"
          checked={isCustomCheckboxChecked(value)}
          onChange={(event) => onChange(event.target.checked)}
          aria-invalid={Boolean(error)}
        />
        <span className="custom-checkbox-declaration-text">
          {field.statement || field.label}{field.required ? ' *' : ''}
        </span>
        {error && <small className="field-error" role="alert">{error}</small>}
      </label>
    )
  }

  if (field.type === 'multiselect') {
    return <CustomMultiSelect field={field} value={value} onChange={onChange} error={error} />
  }

  return null
}
