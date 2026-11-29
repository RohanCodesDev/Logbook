import { useState, useEffect, useRef } from 'react'
import { Plus, Save, AlertTriangle, Loader2, CheckCircle2, Trash2, Copy, Calculator, Calendar, Pencil } from 'lucide-react'
import Modal from '../ui/Modal'
import Button from '../ui/Button'
import InputField, { inputClass } from '../ui/InputField'
import AnimatedDropdown from '../ui/animated-dropdown'
import { FormulaAssistContent, insertAtInputCursor } from './FormulaAssistPopover'
import {
  evaluateFormulaValue,
  formatColumnFormulaLabel,
  getCellFormulaInfo,
  getRecordDateKey,
  getTodayYmd,
  isCellFormula,
  parseNumericValue,
  toLocalYmd,
} from '../../utils/sheetUtils'

/**
 * RecordFormModal — Responsive mobile Bottom Sheet / desktop modal for adding & editing entries.
 * Includes built-in Entry Date picker (so date headers group cleanly without needing a Date column).
 */
export default function RecordFormModal({
  open,
  onClose,
  section,
  records = [],
  hideEntryDate = false,
  initialRecord = null,
  defaultEntryDate = null,
  modelFieldId = null,
  modelOptions = [],
  defaultModelValue = '',
  onSubmit,
  onDuplicate,
  onDelete,
}) {
  const isEditing = Boolean(initialRecord)
  const fields = section?.fields || []
  const firstInputRef = useRef(null)

  const [entryDate, setEntryDate]         = useState(getTodayYmd())
  const [values, setValues]               = useState({})
  const [rowModel, setRowModel]           = useState('')
  const [editingFormulaIds, setEditingFormulaIds] = useState({})
  const [submitting, setSubmitting]       = useState(false)
  const [addNextSuccess, setAddNextSuccess] = useState(false)
  const [error, setError]                 = useState(null)
  const fieldInputRefs                    = useRef({})

  const getInitialValues = () => {
    const init = {}
    for (const f of fields) {
      const key = String(f.id)
      const existing = initialRecord?.data?.[key]
      if (f.fieldType === 'formula') {
        if (isCellFormula(existing)) {
          init[key] = existing
        }
        continue
      }
      if (existing !== undefined) {
        init[key] = existing
      } else if (modelFieldId && String(f.id) === String(modelFieldId) && defaultModelValue) {
        init[key] = defaultModelValue
      } else if (f.fieldType === 'checkbox') {
        init[key] = false
      } else if (f.fieldType === 'date') {
        init[key] = defaultEntryDate || getTodayYmd()
      } else {
        init[key] = ''
      }
    }
    return init
  }

  useEffect(() => {
    if (!open) return
    setError(null)
    setAddNextSuccess(false)
    const init = getInitialValues()
    setValues(init)
    const activeOverrides = {}
    for (const f of fields) {
      if (f.fieldType === 'formula' && isCellFormula(init[String(f.id)])) {
        activeOverrides[f.id] = true
      }
    }
    setEditingFormulaIds(activeOverrides)
    setRowModel(
      initialRecord
        ? (initialRecord.data?.__model || '')
        : (defaultModelValue || '')
    )
    setEntryDate(
      initialRecord
        ? getRecordDateKey(initialRecord, fields)
        : (defaultEntryDate || getTodayYmd())
    )
  }, [open, initialRecord, defaultEntryDate, defaultModelValue, section?.id])

  const handleChange = (fieldId, val) => {
    setValues((prev) => ({ ...prev, [String(fieldId)]: val }))
  }

  const setRelativeDate = (fieldId, offsetDays = 0) => {
    const d = new Date()
    d.setDate(d.getDate() + offsetDays)
    const ymd = toLocalYmd(d)
    if (fieldId === '__entryDate') {
      setEntryDate(ymd)
    } else {
      handleChange(fieldId, ymd)
    }
  }

  const validateAndPrepare = () => {
    for (const f of fields) {
      if (f.fieldType === 'formula' || !f.isRequired) continue
      const val = values[String(f.id)]
      if (f.fieldType !== 'checkbox' && (val === undefined || val === null || String(val).trim() === '')) {
        setError(`"${f.name}" is required.`)
        return null
      }
    }

    const cleanData = {}
    for (const f of fields) {
      const key = String(f.id)
      const raw = values[key]
      if (f.fieldType === 'formula') {
        const trimmed = String(raw ?? '').trim()
        if (!trimmed) continue
        if (isCellFormula(trimmed)) {
          cleanData[key] = trimmed
        } else {
          const n = parseNumericValue(trimmed)
          cleanData[key] = n !== null ? `=${n}` : `=${trimmed}`
        }
        continue
      }
      if (isCellFormula(raw)) {
        cleanData[key] = String(raw).trim()
      } else if (f.fieldType === 'number' || f.fieldType === 'currency') {
        const str = raw === null || raw === undefined ? '' : String(raw).trim()
        if (!str) {
          cleanData[key] = ''
        } else {
          const n = parseNumericValue(str)
          cleanData[key] = n !== null ? n : str
        }
      } else {
        cleanData[key] = raw
      }
    }
    if (!modelFieldId && rowModel.trim()) {
      cleanData.__model = rowModel.trim()
    }
    return cleanData
  }

  const handleSubmit = async (e, addNext = false) => {
    if (e?.preventDefault) e.preventDefault()
    const cleanData = validateAndPrepare()
    if (!cleanData) return

    setSubmitting(true)
    setError(null)
    try {
      await onSubmit(cleanData, entryDate)
      if (addNext) {
        setValues((prev) => {
          const reset = {}
          for (const f of fields) {
            if (f.fieldType === 'formula') continue
            const key = String(f.id)
            if (f.fieldType === 'date') {
              reset[key] = prev[key] || entryDate || getTodayYmd()
            } else if (modelFieldId && String(f.id) === String(modelFieldId) && defaultModelValue) {
              reset[key] = defaultModelValue
            } else if (f.fieldType === 'checkbox') {
              reset[key] = false
            } else {
              reset[key] = ''
            }
          }
          return reset
        })
        setAddNextSuccess(true)
        setTimeout(() => setAddNextSuccess(false), 2500)
        setTimeout(() => firstInputRef.current?.focus(), 50)
      } else {
        onClose()
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  const handleDuplicate = async () => {
    if (!onDuplicate) return
    const cleanData = validateAndPrepare()
    if (!cleanData) return
    setSubmitting(true)
    setError(null)
    try {
      await onDuplicate(cleanData, entryDate)
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEditing ? `Edit Entry — ${section?.name}` : `Add Entry — ${section?.name}`}
    >
      <form onSubmit={(e) => handleSubmit(e, false)} className="space-y-4">
        {addNextSuccess && (
          <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#DCFCE7] border border-[#BBF7D0] text-[#166534] text-xs font-semibold animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 text-[#16A34A] flex-shrink-0" />
            <span>Entry saved! Ready for next entry.</span>
          </div>
        )}

        {/* Built-in Entry Date (controls centered Date Header grouping) */}
        {!hideEntryDate && (
          <div className="p-3 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-[#E08A1E]" />
                <span>Entry Date</span>
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setRelativeDate('__entryDate', 0)}
                  className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--bg-input)] hover:bg-[#E6E1D6] text-slate-700 transition-colors"
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setRelativeDate('__entryDate', -1)}
                  className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--bg-input)] hover:bg-[#E6E1D6] text-slate-700 transition-colors"
                >
                  Yesterday
                </button>
              </div>
            </div>
            <input
              type="date"
              required
              className={inputClass}
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
            />
          </div>
        )}

        {!modelFieldId && modelOptions.length > 0 && (
          <InputField label="Model (Optional)">
            <AnimatedDropdown
              placeholder="All / Unassigned"
              value={rowModel}
              onChange={setRowModel}
              options={[
                { value: '', label: '— No Model —' },
                ...modelOptions.map((m) => ({ value: m, label: m })),
              ]}
            />
          </InputField>
        )}

        <div className="space-y-3.5">
          {fields.map((f, idx) => {
            const key = String(f.id)
            const val = values[key] ?? ''
            const isFirst = idx === 0

            if (f.fieldType === 'formula') {
              const info = getCellFormulaInfo(f, values, fields)
              const computed = info.value
              const formulaSummary = formatColumnFormulaLabel(f, fields) || 'Formula'
              const isCurr = f.formula?.format === 'currency'
              const isOverriding = Boolean(editingFormulaIds[f.id]) || isCellFormula(val)

              if (isOverriding) {
                return (
                  <div
                    key={f.id}
                    className="p-3.5 rounded-xl bg-[#FEF6E9]/45 border border-[#E08A1E]/50 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                        <Calculator className="w-3.5 h-3.5 text-[#E08A1E]" />
                        <span>{f.name} (Cell Override)</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          handleChange(f.id, '')
                          setEditingFormulaIds((prev) => ({ ...prev, [f.id]: false }))
                        }}
                        className="text-[11px] font-semibold text-slate-500 hover:text-[#C97814]"
                      >
                        Reset to Auto
                      </button>
                    </div>
                    <input
                      ref={(el) => { fieldInputRefs.current[f.id] = el }}
                      type="text"
                      className={`${inputClass} font-medium`}
                      placeholder={`Auto: ${formulaSummary} (or type =...)`}
                      value={val}
                      onChange={(e) => handleChange(f.id, e.target.value)}
                    />
                    <div className="p-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]">
                      <FormulaAssistContent
                        expr={val}
                        field={f}
                        allFields={fields}
                        records={records}
                        rowData={values}
                        onInsertToken={(tok) => {
                          const inputEl = fieldInputRefs.current[f.id]
                          const { nextValue, caret } = insertAtInputCursor(inputEl, val, tok)
                          handleChange(f.id, nextValue)
                          requestAnimationFrame(() => {
                            if (inputEl) {
                              inputEl.focus()
                              if (typeof inputEl.setSelectionRange === 'function') {
                                inputEl.setSelectionRange(caret, caret)
                              }
                            }
                          })
                        }}
                        onPrefillColumnFormula={(hint) => {
                          handleChange(f.id, hint)
                          requestAnimationFrame(() => fieldInputRefs.current[f.id]?.focus())
                        }}
                      />
                    </div>
                  </div>
                )
              }

              return (
                <div
                  key={f.id}
                  className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <Calculator className="w-3.5 h-3.5 text-[#E08A1E]" />
                      <span className="truncate">{f.name}</span>
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                      Auto: {formulaSummary}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <p className="text-base font-bold text-[var(--text-primary)] tabular-nums">
                      {computed === null
                        ? '—'
                        : isCurr
                          ? `₹${computed.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
                          : computed.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingFormulaIds((prev) => ({ ...prev, [f.id]: true }))
                        requestAnimationFrame(() => fieldInputRefs.current[f.id]?.focus())
                      }}
                      title="Customize formula for this cell"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-[#C97814] hover:bg-[#FEF6E9] transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )
            }

            if (f.fieldType === 'checkbox') {
              return (
                <label
                  key={f.id}
                  className="flex items-center gap-3 p-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-input)] cursor-pointer select-none transition-colors"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(val)}
                    onChange={(e) => handleChange(f.id, e.target.checked)}
                    className="w-5 h-5 rounded border-slate-300 text-[#E08A1E] focus:ring-[#E08A1E]"
                  />
                  <span className="text-sm font-semibold text-[var(--text-primary)]">{f.name}</span>
                </label>
              )
            }

            return (
              <InputField key={f.id} label={f.name} required={f.isRequired}>
                {f.fieldType === 'textarea' ? (
                  <textarea
                    ref={isFirst ? firstInputRef : null}
                    rows={2}
                    className={`${inputClass} resize-none`}
                    placeholder={`Enter ${f.name.toLowerCase()}...`}
                    value={val}
                    onChange={(e) => handleChange(f.id, e.target.value)}
                  />
                ) : f.fieldType === 'select' ? (
                  <div className="space-y-2">
                    {f.options?.length > 0 && f.options.length <= 6 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {f.options.map((opt) => {
                          const isSel = val === opt
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => handleChange(f.id, opt)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                                isSel
                                  ? 'bg-[#1E242B] text-white shadow-xs'
                                  : 'bg-[var(--bg-input)] text-slate-700 hover:bg-[#E6E1D6]'
                              }`}
                            >
                              {opt}
                            </button>
                          )
                        })}
                      </div>
                    ) : (
                      <AnimatedDropdown
                        placeholder={`Select ${f.name}...`}
                        value={val}
                        onChange={(nextVal) => handleChange(f.id, nextVal)}
                        options={f.options || []}
                      />
                    )}
                  </div>
                ) : f.fieldType === 'currency' ? (
                  <div className="space-y-1.5">
                    <div className="relative flex items-center">
                      {isCellFormula(val) ? (
                        <span className="absolute left-3.5 text-[#C97814] font-bold italic text-xs pointer-events-none">
                          fx
                        </span>
                      ) : (
                        <span className="absolute left-3.5 text-slate-400 font-bold text-sm pointer-events-none">
                          ₹
                        </span>
                      )}
                      <input
                        ref={(el) => {
                          fieldInputRefs.current[f.id] = el
                          if (isFirst) firstInputRef.current = el
                        }}
                        type="text"
                        inputMode={isCellFormula(val) ? 'text' : 'decimal'}
                        className={`${inputClass} pl-8 pr-10 text-base font-semibold`}
                        placeholder="0.00 or =formula"
                        value={val}
                        onChange={(e) => handleChange(f.id, e.target.value)}
                      />
                      {!isCellFormula(val) && (
                        <button
                          type="button"
                          onClick={() => {
                            const next = val ? `=${val}` : '='
                            handleChange(f.id, next)
                            requestAnimationFrame(() => fieldInputRefs.current[f.id]?.focus())
                          }}
                          title="Enter formula (=)"
                          className="absolute right-2.5 px-1.5 py-0.5 rounded bg-[var(--bg-input)] hover:bg-[#1E242B] text-[#C97814] hover:text-[#F5BD6E] text-[10px] font-bold italic transition-colors"
                        >
                          fx
                        </button>
                      )}
                    </div>
                    {isCellFormula(val) ? (
                      <div className="p-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[#E08A1E]/40">
                        <FormulaAssistContent
                          expr={val}
                          field={f}
                          allFields={fields}
                          records={records}
                          rowData={values}
                          compact
                          onInsertToken={(tok) => {
                            const inputEl = fieldInputRefs.current[f.id]
                            const { nextValue, caret } = insertAtInputCursor(inputEl, val, tok)
                            handleChange(f.id, nextValue)
                            requestAnimationFrame(() => {
                              if (inputEl) {
                                inputEl.focus()
                                if (typeof inputEl.setSelectionRange === 'function') {
                                  inputEl.setSelectionRange(caret, caret)
                                }
                              }
                            })
                          }}
                        />
                      </div>
                    ) : (() => {
                      const rawStr = String(val ?? '').trim()
                      if (!rawStr || !/[a-zA-Z₹/-]/.test(rawStr)) return null
                      const detected = parseNumericValue(rawStr)
                      if (detected === null) return null
                      return (
                        <p className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                          Auto-detected: ₹{detected.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                        </p>
                      )
                    })()}
                  </div>
                ) : f.fieldType === 'number' ? (
                  <div className="space-y-1.5">
                    <div className="relative flex items-center">
                      {isCellFormula(val) && (
                        <span className="absolute left-3.5 text-[#C97814] font-bold italic text-xs pointer-events-none">
                          fx
                        </span>
                      )}
                      <input
                        ref={(el) => {
                          fieldInputRefs.current[f.id] = el
                          if (isFirst) firstInputRef.current = el
                        }}
                        type="text"
                        inputMode={isCellFormula(val) ? 'text' : 'decimal'}
                        className={`${inputClass} ${isCellFormula(val) ? 'pl-9' : ''} pr-10 text-base`}
                        placeholder="0 or =formula"
                        value={val}
                        onChange={(e) => handleChange(f.id, e.target.value)}
                      />
                      {!isCellFormula(val) && (
                        <button
                          type="button"
                          onClick={() => {
                            const next = val ? `=${val}` : '='
                            handleChange(f.id, next)
                            requestAnimationFrame(() => fieldInputRefs.current[f.id]?.focus())
                          }}
                          title="Enter formula (=)"
                          className="absolute right-2.5 px-1.5 py-0.5 rounded bg-[var(--bg-input)] hover:bg-[#1E242B] text-[#C97814] hover:text-[#F5BD6E] text-[10px] font-bold italic transition-colors"
                        >
                          fx
                        </button>
                      )}
                    </div>
                    {isCellFormula(val) ? (
                      <div className="p-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[#E08A1E]/40">
                        <FormulaAssistContent
                          expr={val}
                          field={f}
                          allFields={fields}
                          records={records}
                          rowData={values}
                          compact
                          onInsertToken={(tok) => {
                            const inputEl = fieldInputRefs.current[f.id]
                            const { nextValue, caret } = insertAtInputCursor(inputEl, val, tok)
                            handleChange(f.id, nextValue)
                            requestAnimationFrame(() => {
                              if (inputEl) {
                                inputEl.focus()
                                if (typeof inputEl.setSelectionRange === 'function') {
                                  inputEl.setSelectionRange(caret, caret)
                                }
                              }
                            })
                          }}
                        />
                      </div>
                    ) : (() => {
                      const rawStr = String(val ?? '').trim()
                      if (!rawStr || !/[a-zA-Z₹/-]/.test(rawStr)) return null
                      const detected = parseNumericValue(rawStr)
                      if (detected === null) return null
                      return (
                        <p className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                          Auto-detected: {detected.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                        </p>
                      )
                    })()}
                  </div>
                ) : f.fieldType === 'date' ? (
                  <div className="space-y-1.5">
                    <input
                      ref={isFirst ? firstInputRef : null}
                      type="date"
                      className={inputClass}
                      value={val}
                      onChange={(e) => handleChange(f.id, e.target.value)}
                    />
                    <div className="flex items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => setRelativeDate(f.id, 0)}
                        className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[var(--bg-input)] hover:bg-[#E6E1D6] text-slate-700 transition-colors"
                      >
                        Today
                      </button>
                      <button
                        type="button"
                        onClick={() => setRelativeDate(f.id, -1)}
                        className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[var(--bg-input)] hover:bg-[#E6E1D6] text-slate-700 transition-colors"
                      >
                        Yesterday
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <input
                      ref={(el) => {
                        fieldInputRefs.current[f.id] = el
                        if (isFirst) firstInputRef.current = el
                      }}
                      type="text"
                      className={inputClass}
                      placeholder={`Enter ${f.name.toLowerCase()}...`}
                      value={val}
                      onChange={(e) => handleChange(f.id, e.target.value)}
                    />
                    {isCellFormula(val) && (
                      <div className="p-2.5 rounded-lg bg-[var(--bg-canvas)] border border-[#E08A1E]/40">
                        <FormulaAssistContent
                          expr={val}
                          field={f}
                          allFields={fields}
                          records={records}
                          rowData={values}
                          compact
                          onInsertToken={(tok) => {
                            const inputEl = fieldInputRefs.current[f.id]
                            const { nextValue, caret } = insertAtInputCursor(inputEl, val, tok)
                            handleChange(f.id, nextValue)
                            requestAnimationFrame(() => {
                              if (inputEl) {
                                inputEl.focus()
                                if (typeof inputEl.setSelectionRange === 'function') {
                                  inputEl.setSelectionRange(caret, caret)
                                }
                              }
                            })
                          }}
                        />
                      </div>
                    )}
                  </div>
                )}
              </InputField>
            )
          })}
        </div>

        {error && (
          <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
            <span>{error}</span>
          </p>
        )}

        {/* Footer Actions */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 pt-3 border-t border-[var(--border-subtle)]">
          <div className="flex flex-col sm:flex-row gap-1.5">
            {isEditing && onDelete && (
              <Button
                type="button"
                variant="ghost"
                disabled={submitting}
                onClick={() => onDelete(initialRecord)}
                className="w-full sm:w-auto text-red-600 hover:text-red-700 hover:bg-red-50"
              >
                <Trash2 className="w-4 h-4" />
                Delete
              </Button>
            )}
            {isEditing && onDuplicate && (
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={handleDuplicate}
                className="w-full sm:w-auto"
              >
                <Copy className="w-4 h-4" />
                Duplicate
              </Button>
            )}
          </div>

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>

            {!isEditing && (
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => handleSubmit(null, true)}
                className="text-[#C97814] border-[#E08A1E]/40 hover:bg-[#FEF6E9]"
              >
                <Plus className="w-4 h-4" />
                Save & Add Next
              </Button>
            )}

            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Saving...
                </>
              ) : isEditing ? (
                <>
                  <Save className="w-4 h-4" />
                  Update Entry
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  Save Entry
                </>
              )}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
