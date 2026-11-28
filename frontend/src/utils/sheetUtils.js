import {
  isCellFormula,
  evaluateCellFormulaDetailed,
  formatFieldRefToken,
  parsePlainNumeric,
  hasCurrencyMarker,
} from './formulaEngine.js'

export {
  isCellFormula,
  evaluateCellFormulaDetailed,
  formatFieldRefToken,
  hasCurrencyMarker,
}

/**
 * Sheet Utilities — Pure functions for Excel-like formulas, date grouping,
 * multi-kind sorting, per-column filtering, human formatting, and AutoCalculate stats.
 */

export const CURRENCY_NAME_RE = /\b(rate|amount|price|cost|bill|wage|salary|fee|total|budget|spend|expense|payable)\b/i
export const NON_NUMERIC_NAME_RE = /\b(phone|ph\b|mobile|contact|tel|fax|pin|pincode|zip|license|licence|gst|pan|aadhaar|serial|sl)\b/i

export const FORMULA_OPERATORS = [
  { value: 'mul', symbol: '×', label: 'Multiply (×)' },
  { value: 'add', symbol: '+', label: 'Add (+)' },
  { value: 'sub', symbol: '−', label: 'Subtract (−)' },
  { value: 'div', symbol: '÷', label: 'Divide (÷)' },
]

export const SORT_KINDS = [
  { value: 'auto',     label: 'Smart Auto (Default)' },
  { value: 'alpha',    label: 'Alphabetical (A–Z)' },
  { value: 'numeric',  label: 'Numeric Value (0–9)' },
  { value: 'date',     label: 'Date / Chronological' },
  { value: 'option',   label: 'Dropdown Option Order' },
  { value: 'checkbox', label: 'Checked / Unchecked' },
  { value: 'length',   label: 'Text Length' },
]

/**
 * Returns local YYYY-MM-DD string for a Date object without UTC shift.
 */
export function toLocalYmd(dt = new Date()) {
  const y = dt.getFullYear()
  const m = String(dt.getMonth() + 1).padStart(2, '0')
  const d = String(dt.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function getTodayYmd() {
  return toLocalYmd(new Date())
}

/**
 * Resolves the canonical YYYY-MM-DD entry date for a record.
 * Prefers stored record.entryDate, then falls back on legacy rows to any date column or createdAt.
 */
export function getRecordDateKey(record, fields = []) {
  if (record?.entryDate && /^\d{4}-\d{2}-\d{2}/.test(record.entryDate)) {
    return record.entryDate.slice(0, 10)
  }

  for (const f of fields) {
    if (f.fieldType === 'date') {
      const val = record?.data?.[String(f.id)]
      if (val && /^\d{4}-\d{2}-\d{2}/.test(String(val).trim())) {
        return String(val).trim().slice(0, 10)
      }
    }
  }

  if (record?.createdAt) {
    const dt = new Date(record.createdAt)
    if (!Number.isNaN(dt.getTime())) {
      return toLocalYmd(dt)
    }
  }

  return getTodayYmd()
}

/**
 * Formats YYYY-MM-DD or ISO date string cleanly as "24 Nov 2026" without timezone drift.
 */
export function formatHumanDate(raw) {
  const str = String(raw).trim()
  const ymdMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (ymdMatch) {
    const [, y, m, d] = ymdMatch.map(Number)
    const dt = new Date(y, m - 1, d)
    if (!Number.isNaN(dt.getTime())) {
      return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    }
  }
  const dt = new Date(str)
  if (!Number.isNaN(dt.getTime())) {
    return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  }
  return str
}

/**
 * Builds centered date header metadata (title, Today/Yesterday badge, weekday).
 */
export function formatDateGroupMeta(ymd) {
  const today = getTodayYmd()
  const yesterdayDt = new Date()
  yesterdayDt.setDate(yesterdayDt.getDate() - 1)
  const yesterday = toLocalYmd(yesterdayDt)

  const match = String(ymd).match(/^(\d{4})-(\d{2})-(\d{2})/)
  let weekday = ''
  if (match) {
    const [, y, m, d] = match.map(Number)
    const dt = new Date(y, m - 1, d)
    if (!Number.isNaN(dt.getTime())) {
      weekday = dt.toLocaleDateString('en-GB', { weekday: 'long' })
    }
  }

  return {
    dateKey: ymd,
    title: formatHumanDate(ymd),
    relativeTag: ymd === today ? 'Today' : ymd === yesterday ? 'Yesterday' : null,
    weekday,
  }
}

/**
 * Parses a numeric value from numbers, currency strings ("₹1,500", "Rs. 500", "1500/-"),
 * scale shorthands ("15k", "2.5L"), or English number words ("five hundred", "two thousand").
 */
export function parseNumericValue(raw) {
  return parsePlainNumeric(raw)
}

/**
 * Parses YYYY-MM-DD or ISO timestamp into epoch ms for reliable sorting & comparisons.
 */
export function parseDateMs(raw) {
  if (raw === undefined || raw === null || raw === '') return null
  const str = String(raw).trim()
  const ymd = str.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (ymd) {
    const [, y, m, d] = ymd.map(Number)
    return new Date(y, m - 1, d).getTime()
  }
  const ts = Date.parse(str)
  return Number.isFinite(ts) ? ts : null
}

/**
 * Evaluates a Formula field against a row's data, guarding against circular references.
 * Also supports per-cell `=...` formulas on any referenced cell or on the formula cell itself.
 */
export function evaluateFormulaValue(field, rowData, allFields, visited = new Set()) {
  if (!field || !rowData) return null
  if (visited.has(field.id)) return null

  const rawOverride = rowData[String(field.id)]
  if (isCellFormula(rawOverride)) {
    const res = evaluateCellFormulaDetailed(
      rawOverride,
      rowData,
      allFields,
      (refField, rData, nextVis) => getEffectiveCellValue(refField, rData, allFields, nextVis),
      field.id,
      visited
    )
    return res.ok ? res.value : null
  }

  if (!field.formula) return null

  if (typeof field.formula.expression === 'string' && isCellFormula(field.formula.expression)) {
    const res = evaluateCellFormulaDetailed(
      field.formula.expression,
      rowData,
      allFields,
      (refField, rData, nextVis) => {
        const refInfo = getCellFormulaInfo(refField, rData, allFields, nextVis)
        if (refInfo.error) throw new Error(refInfo.error)
        return refInfo.value
      },
      field.id,
      visited,
      { blankRefsAsNull: true }
    )
    return res.ok ? res.value : null
  }

  const { leftFieldId, operator = 'mul', rightFieldId } = field.formula
  const leftField = allFields.find((f) => f.id === Number(leftFieldId))
  const rightField = allFields.find((f) => f.id === Number(rightFieldId))
  if (!leftField || !rightField) return null

  const nextVisited = new Set(visited)
  nextVisited.add(field.id)

  const leftRaw = getEffectiveCellValue(leftField, rowData, allFields, nextVisited)
  const rightRaw = getEffectiveCellValue(rightField, rowData, allFields, nextVisited)

  const a = parseNumericValue(leftRaw)
  const b = parseNumericValue(rightRaw)
  if (a === null || b === null) return null

  switch (operator) {
    case 'add': return a + b
    case 'sub': return a - b
    case 'div': return b === 0 ? null : a / b
    case 'mul':
    default:    return a * b
  }
}

/**
 * Returns full evaluation metadata for a cell (distinguishing raw formula string, evaluated value, and error).
 */
export function getCellFormulaInfo(field, rowData, allFields, visited = new Set()) {
  if (!field) {
    return { isFormula: false, isCellOverride: false, rawValue: '', value: '', error: null }
  }

  const rawValue = rowData?.[String(field.id)]
  if (isCellFormula(rawValue)) {
    const res = evaluateCellFormulaDetailed(
      rawValue,
      rowData,
      allFields,
      (refField, rData, nextVis) => {
        const refInfo = getCellFormulaInfo(refField, rData, allFields, nextVis)
        if (refInfo.error) {
          throw new Error(refInfo.error)
        }
        return refInfo.value
      },
      field.id,
      visited
    )
    return {
      isFormula: true,
      isCellOverride: true,
      rawValue,
      value: res.ok ? res.value : null,
      error: res.error,
    }
  }

  if (field.fieldType === 'formula') {
    if (typeof field.formula?.expression === 'string' && isCellFormula(field.formula.expression)) {
      const res = evaluateCellFormulaDetailed(
        field.formula.expression,
        rowData,
        allFields,
        (refField, rData, nextVis) => {
          const refInfo = getCellFormulaInfo(refField, rData, allFields, nextVis)
          if (refInfo.error) throw new Error(refInfo.error)
          return refInfo.value
        },
        field.id,
        visited,
        { blankRefsAsNull: true }
      )
      return {
        isFormula: true,
        isCellOverride: false,
        rawValue: rawValue ?? '',
        value: res.ok ? res.value : null,
        error: res.ok ? null : res.error,
      }
    }

    const val = evaluateFormulaValue(field, rowData, allFields, visited)
    return {
      isFormula: true,
      isCellOverride: false,
      rawValue: rawValue ?? '',
      value: val,
      error: null,
    }
  }

  return {
    isFormula: false,
    isCellOverride: false,
    rawValue: rawValue ?? '',
    value: rawValue,
    error: null,
  }
}

/**
 * Formats a formula column's definition for display in column lists, modals, and tooltips.
 */
export function formatColumnFormulaLabel(field, allFields = []) {
  if (!field?.formula) return ''
  if (typeof field.formula.expression === 'string' && field.formula.expression.trim()) {
    return field.formula.expression.trim()
  }
  const l = allFields.find((x) => x.id === Number(field.formula.leftFieldId))?.name || '?'
  const r = allFields.find((x) => x.id === Number(field.formula.rightFieldId))?.name || '?'
  const sym = FORMULA_OPERATORS.find((o) => o.value === field.formula.operator)?.symbol || '×'
  return `${l} ${sym} ${r}`
}

/**
 * Resolves the effective cell value (computing column formulas and per-cell `=...` formulas on the fly).
 */
export function getEffectiveCellValue(field, rowData, allFields, visited = new Set()) {
  if (!field) return ''
  return getCellFormulaInfo(field, rowData, allFields, visited).value
}

/**
 * Plain string representation for CSV export & sorting/filtering checks.
 */
export function formatPlainValue(field, value) {
  if (field.fieldType === 'checkbox') {
    return value ? 'Yes' : 'No'
  }
  if (value === undefined || value === null || String(value).trim() === '') {
    return ''
  }
  if (field.fieldType === 'date') {
    return formatHumanDate(value)
  }
  if (field.fieldType === 'formula') {
    const n = parseNumericValue(value)
    if (n === null) return ''
    return Number(n.toFixed(2))
  }
  return String(value)
}

export function isNumericColumn(field, records = null) {
  if (!field) return false
  if (
    field.fieldType === 'currency' ||
    field.fieldType === 'number' ||
    field.fieldType === 'formula'
  ) {
    return true
  }
  if (field.fieldType === 'text') {
    if (CURRENCY_NAME_RE.test(field.name)) return true
    if (NON_NUMERIC_NAME_RE.test(field.name || '')) return false
    if (Array.isArray(records) && records.length > 0) {
      let nonEmpty = 0
      let numericLike = 0
      const key = String(field.id)
      for (const rec of records) {
        const raw = rec?.data?.[key]
        if (raw === undefined || raw === null || String(raw).trim() === '') continue
        nonEmpty++
        if (isCellFormula(raw) || parsePlainNumeric(raw) !== null) {
          numericLike++
        }
      }
      if (nonEmpty > 0 && numericLike / nonEmpty >= 0.8) {
        return true
      }
    }
  }
  return false
}

export function isCurrencyField(field, records = null) {
  if (!field) return false
  if (field.fieldType === 'currency') return true
  if (field.fieldType === 'formula' && field.formula?.format === 'currency') return true
  if (field.fieldType === 'text' && CURRENCY_NAME_RE.test(field.name)) return true
  if (field.fieldType === 'text' && Array.isArray(records) && isNumericColumn(field, records)) {
    const key = String(field.id)
    return records.some((rec) => hasCurrencyMarker(rec?.data?.[key]))
  }
  return false
}

export function buildDisplayLabels(fields) {
  const counts = {}
  for (const f of fields) {
    const key = f.name.trim().toLowerCase()
    counts[key] = (counts[key] || 0) + 1
  }

  const seen = {}
  const labels = {}
  for (const f of fields) {
    const key = f.name.trim().toLowerCase()
    if (counts[key] > 1) {
      seen[key] = (seen[key] || 0) + 1
      labels[f.id] = `${f.name} (${seen[key]})`
    } else {
      labels[f.id] = f.name
    }
  }
  return labels
}

export function resolveSortKind(field, requestedKind = 'auto', records = null) {
  if (requestedKind && requestedKind !== 'auto') return requestedKind
  if (!field) return 'date'
  if (field.fieldType === 'currency' || field.fieldType === 'number' || field.fieldType === 'formula') {
    return 'numeric'
  }
  if (field.fieldType === 'date') return 'date'
  if (field.fieldType === 'checkbox') return 'checkbox'
  if (field.fieldType === 'text' && isNumericColumn(field, records)) return 'numeric'
  return 'alpha'
}

function compareByLevel(recA, recB, level, fields, allRecords = null) {
  const { key, kind = 'auto', direction = 'asc', blanks = 'last' } = level
  const dir = direction === 'desc' ? -1 : 1

  if (key === '__entryDate') {
    const dA = parseDateMs(getRecordDateKey(recA, fields)) ?? 0
    const dB = parseDateMs(getRecordDateKey(recB, fields)) ?? 0
    return (dA - dB) * dir
  }

  if (key === '__createdAt' || key === '__updatedAt') {
    const rawA = key === '__updatedAt' ? recA.updatedAt : recA.createdAt
    const rawB = key === '__updatedAt' ? recB.updatedAt : recB.createdAt
    const tsA = parseDateMs(rawA) ?? 0
    const tsB = parseDateMs(rawB) ?? 0
    return (tsA - tsB) * dir
  }

  const field = fields.find((f) => String(f.id) === String(key))
  if (!field) return 0

  const valA = getEffectiveCellValue(field, recA.data, fields)
  const valB = getEffectiveCellValue(field, recB.data, fields)

  const emptyA = field.fieldType !== 'checkbox' && (valA === undefined || valA === null || String(valA).trim() === '')
  const emptyB = field.fieldType !== 'checkbox' && (valB === undefined || valB === null || String(valB).trim() === '')

  if (emptyA && emptyB) return 0
  if (emptyA) return blanks === 'first' ? -1 : 1
  if (emptyB) return blanks === 'first' ? 1 : -1

  const effectiveKind = resolveSortKind(field, kind, allRecords)

  switch (effectiveKind) {
    case 'numeric': {
      const nA = parseNumericValue(valA)
      const nB = parseNumericValue(valB)
      if (nA === null && nB === null) {
        return String(valA).localeCompare(String(valB), undefined, { numeric: true, sensitivity: 'base' }) * dir
      }
      if (nA === null) return 1
      if (nB === null) return -1
      return (nA - nB) * dir
    }

    case 'date': {
      const dA = parseDateMs(valA)
      const dB = parseDateMs(valB)
      if (dA === null && dB === null) return String(valA).localeCompare(String(valB)) * dir
      if (dA === null) return 1
      if (dB === null) return -1
      return (dA - dB) * dir
    }

    case 'checkbox': {
      const bA = Boolean(valA) ? 1 : 0
      const bB = Boolean(valB) ? 1 : 0
      return (bB - bA) * dir
    }

    case 'option': {
      const opts = (field.options || []).map((o) => o.toLowerCase())
      const idxA = opts.indexOf(String(valA).trim().toLowerCase())
      const idxB = opts.indexOf(String(valB).trim().toLowerCase())
      const rankA = idxA === -1 ? Number.MAX_SAFE_INTEGER : idxA
      const rankB = idxB === -1 ? Number.MAX_SAFE_INTEGER : idxB
      if (rankA !== rankB) return (rankA - rankB) * dir
      return String(valA).localeCompare(String(valB), undefined, { numeric: true, sensitivity: 'base' }) * dir
    }

    case 'length': {
      const diff = String(valA).trim().length - String(valB).trim().length
      if (diff !== 0) return diff * dir
      return String(valA).localeCompare(String(valB), undefined, { numeric: true, sensitivity: 'base' }) * dir
    }

    case 'alpha':
    default: {
      return String(valA).localeCompare(String(valB), undefined, { numeric: true, sensitivity: 'base' }) * dir
    }
  }
}

export function sortRecords(records, sortLevels = [], fields = []) {
  if (!sortLevels || sortLevels.length === 0) return records
  return [...records].sort((a, b) => {
    for (const level of sortLevels) {
      if (!level?.key) continue
      const diff = compareByLevel(a, b, level, fields, records)
      if (diff !== 0) return diff
    }
    return 0
  })
}

function matchesDateOp(ts, rule) {
  if (ts === null) return false
  const now = new Date()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  switch (rule.op) {
    case 'today':
      return ts === todayStart
    case 'last7': {
      const weekAgo = todayStart - 6 * 86400000
      return ts >= weekAgo && ts <= todayStart
    }
    case 'this_month': {
      const d = new Date(ts)
      return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
    }
    case 'after': {
      const afterMs = parseDateMs(rule.value)
      return afterMs === null ? true : ts >= afterMs
    }
    case 'before': {
      const beforeMs = parseDateMs(rule.value)
      return beforeMs === null ? true : ts <= beforeMs
    }
    case 'between': {
      const startMs = parseDateMs(rule.value)
      const endMs = parseDateMs(rule.value2)
      return (startMs === null || ts >= startMs) && (endMs === null || ts <= endMs)
    }
    default:
      return true
  }
}

function matchesFilterRule(record, rule, fields, allRecords = null) {
  // Built-in Entry Date filter
  if (rule.fieldId === '__entryDate') {
    const dateKey = getRecordDateKey(record, fields)
    return matchesDateOp(parseDateMs(dateKey), rule)
  }

  const field = fields.find((f) => String(f.id) === String(rule.fieldId))
  if (!field) return true

  const raw = getEffectiveCellValue(field, record.data, fields)
  const isEmpty = field.fieldType !== 'checkbox' && (raw === undefined || raw === null || String(raw).trim() === '')

  if (rule.op === 'empty') return isEmpty
  if (rule.op === 'not_empty') return !isEmpty

  if (field.fieldType === 'checkbox') {
    if (rule.op === 'is_true') return Boolean(raw) === true
    if (rule.op === 'is_false') return Boolean(raw) === false
    return true
  }

  if (isEmpty) return false

  if (rule.op === 'in') {
    const selected = Array.isArray(rule.values) ? rule.values : []
    if (selected.length === 0) return true
    return selected.includes(String(raw))
  }

  if (isNumericColumn(field, allRecords)) {
    const num = parseNumericValue(raw)
    if (num === null) return false
    const v1 = parseNumericValue(rule.value)
    const v2 = parseNumericValue(rule.value2)
    switch (rule.op) {
      case 'gt':      return v1 === null ? true : num > v1
      case 'gte':     return v1 === null ? true : num >= v1
      case 'lt':      return v1 === null ? true : num < v1
      case 'lte':     return v1 === null ? true : num <= v1
      case 'eq':      return v1 === null ? true : num === v1
      case 'between': return (v1 === null || num >= v1) && (v2 === null || num <= v2)
      default:        return true
    }
  }

  if (field.fieldType === 'date') {
    return matchesDateOp(parseDateMs(raw), rule)
  }

  const text = String(raw).toLowerCase()
  const target = String(rule.value || '').trim().toLowerCase()
  if (!target) return true
  switch (rule.op) {
    case 'equals':      return text === target
    case 'starts_with': return text.startsWith(target)
    case 'contains':
    default:            return text.includes(target)
  }
}

export function filterRecords(records, search = '', columnFilters = [], fields = []) {
  const q = search.trim().toLowerCase()
  return records.filter((rec) => {
    if (q) {
      const dateKey = getRecordDateKey(rec, fields)
      const dateHit = `${dateKey} ${formatHumanDate(dateKey)}`.toLowerCase().includes(q)
      const fieldHit = fields.some((f) => {
        const val = getEffectiveCellValue(f, rec.data, fields)
        if (val === undefined || val === null || val === '') return false
        const str = f.fieldType === 'date' ? `${val} ${formatHumanDate(val)}` : String(val)
        return str.toLowerCase().includes(q)
      })
      if (!dateHit && !fieldHit) return false
    }

    for (const rule of columnFilters) {
      if (!matchesFilterRule(rec, rule, fields, records)) return false
    }
    return true
  })
}

export function computeSheetStats(records, fields) {
  const byField = {}
  const summaryFields = fields.filter((f) => isNumericColumn(f, records))

  for (const f of summaryFields) {
    const nums = []
    for (const rec of records) {
      const raw = getEffectiveCellValue(f, rec.data, fields)
      const n = parseNumericValue(raw)
      if (n !== null) nums.push(n)
    }
    const sum = nums.reduce((acc, n) => acc + n, 0)
    const count = nums.length
    const avg = count > 0 ? sum / count : 0
    const min = count > 0 ? Math.min(...nums) : 0
    const max = count > 0 ? Math.max(...nums) : 0
    byField[f.id] = {
      field: f,
      sum,
      avg,
      min,
      max,
      count,
      emptyCount: records.length - count,
      isCurrency: isCurrencyField(f, records),
    }
  }

  return { summaryFields, byField }
}

/**
 * Groups records by Entry Date with per-day metadata & subtotals.
 */
export function groupRecordsByDate(records, fields = [], dateDirection = 'desc') {
  const buckets = new Map()
  for (const rec of records) {
    const key = getRecordDateKey(rec, fields)
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(rec)
  }

  const keys = Array.from(buckets.keys()).sort((a, b) =>
    dateDirection === 'asc' ? a.localeCompare(b) : b.localeCompare(a)
  )

  return keys.map((key) => {
    const dayRecords = buckets.get(key)
    const meta = formatDateGroupMeta(key)
    const stats = computeSheetStats(dayRecords, fields)
    return {
      ...meta,
      records: dayRecords,
      stats,
    }
  })
}
