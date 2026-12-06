import { exportToCSV, exportToExcel } from '../utils/exportData.js'

export function exportReport({ rows, columns, fileName, format }) {
  if (!rows?.length || !columns?.length) {
    throw new Error('There are no filtered report rows to export.')
  }
  const exportRows = rows.map((row) => Object.fromEntries(columns.map((column) => [
    column.label,
    typeof column.value === 'function' ? column.value(row) : row[column.key],
  ])))

  if (format === 'csv') {
    exportToCSV(fileName, exportRows)
    return
  }
  if (format === 'xlsx') {
    exportToExcel(fileName, exportRows, 'Report')
    return
  }
  throw new Error('Choose CSV or Excel export.')
}
