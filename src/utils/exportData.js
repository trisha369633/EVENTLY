import * as XLSX from 'xlsx'

function safeExportValue(value) {
  if (value === null || value === undefined) return ''
  const text = value instanceof Date
    ? value.toISOString()
    : Array.isArray(value)
      ? value.join('; ')
      : typeof value === 'object'
        ? JSON.stringify(value)
        : String(value)
  const sanitized = [...text]
    .filter((character) => {
      const code = character.codePointAt(0)
      return code >= 32 || code === 9 || code === 10 || code === 13
    })
    .join('')
  const formulaCandidate = sanitized.trimStart()
  return sanitized !== formulaCandidate
    || (formulaCandidate && '=+-@'.includes(formulaCandidate[0]))
    ? `'${sanitized}`
    : sanitized
}

function buildMatrix(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('There are no filtered report rows to export.')
  }
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row || {})))]
  if (!headers.length) throw new Error('There are no columns to export.')
  return [
    headers,
    ...rows.map((row) => headers.map((header) => safeExportValue(row?.[header]))),
  ]
}

function normalizeFilename(filename, extension) {
  const baseName = String(filename || 'evently-export')
    .replace(/\.(csv|xlsx)$/i, '')
    .replace(/[^a-z0-9-_]+/gi, '-')
  return `${baseName || 'evently-export'}.${extension}`
}

function download(blob, fileName) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

export function exportToCSV(filename, rows) {
  const matrix = buildMatrix(rows)
  const csv = matrix
    .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
    .join('\r\n')
  download(
    new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }),
    normalizeFilename(filename, 'csv'),
  )
}

export function exportToExcel(filename, rows, sheetName = 'Report') {
  const worksheet = XLSX.utils.aoa_to_sheet(buildMatrix(rows))
  const workbook = XLSX.utils.book_new()
  const safeSheetName = String(sheetName || 'Report')
    .replace(/[\\/?*:[\]]/g, '')
    .slice(0, 31) || 'Report'
  XLSX.utils.book_append_sheet(workbook, worksheet, safeSheetName)
  XLSX.writeFile(workbook, normalizeFilename(filename, 'xlsx'))
}
