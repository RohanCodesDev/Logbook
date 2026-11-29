import { useState, useEffect, useRef } from 'react'
import {
  Plus, Trash2, Pencil, Check, X, Loader2, AlertTriangle,
  ArrowUp, ArrowDown, Calculator, Sparkles,
  Type, Hash, IndianRupee, Calendar, List, AlignLeft, CheckSquare
} from 'lucide-react'
import Modal from '../ui/Modal'
import Button from '../ui/Button'
import InputField, { inputClass } from '../ui/InputField'
import AnimatedDropdown from '../ui/animated-dropdown'
import { insertAtInputCursor } from './FormulaAssistPopover'
import {
  evaluateCellFormulaDetailed,
  formatColumnFormulaLabel,
  formatFieldRefToken,
  FORMULA_OPERATORS,
  getCellFormulaInfo,
  isCellFormula,
  isCurrencyField,
  isNumericColumn,
} from '../../utils/sheetUtils'

export const FIELD_TYPES = [
  { value: 'text',     label: 'Short Text',     icon: Type },
  { value: 'number',   label: 'Number',         icon: Hash },
  { value: 'currency', label: 'Amount (INR)',   icon: IndianRupee },
  { value: 'date',     label: 'Date',           icon: Calendar },
  { value: 'select',   label: 'Dropdown List',  icon: List },
  { value: 'textarea', label: 'Long Notes',     icon: AlignLeft },
  { value: 'checkbox', label: 'Yes / No Check', icon: CheckSquare },
  { value: 'formula',  label: 'Auto Formula',   icon: Calculator },
]

const EMPTY_FIELD = {
  name: '',
  fieldType: 'text',
  optionsText: '',
  isRequired: false,
  formulaMode: 'simple', // 'simple' (2 cols) | 'expression' (custom =...)
  formulaExpression: '=',
  leftFieldId: '',
  operator: 'mul',
  rightFieldId: '',
  formulaFormat: 'currency',
}

/**
 * CustomFieldBuilderModal — Create, edit, reorder, and delete custom columns per sheet.
 * Supports both simple A × B formulas and arbitrary custom expressions (=Hours * Rate + 500) on any field.
 */
export default function CustomFieldBuilderModal({
  open,
  onClose,
  section,
  records = [],
  initialEditFieldId = null,
  initialFormulaMode = false,
  onAddField,
  onUpdateField,
  onDeleteField,
  onReorderFields,
}) {
  const [form, setForm]             = useState(EMPTY_FIELD)
  const [editingId, setEditingId]   = useState(null)
  const [saving, setSaving]         = useState(false)
  const [reordering, setReordering] = useState(false)
  const [deletingId, setDeletingId] = useState(null)
  const [error, setError]           = useState(null)
  const exprInputRef                = useRef(null)

  const fields = section?.fields || []
  const editingField = editingId ? fields.find((f) => f.id === editingId) || null : null
  const isEditingProtected = Boolean(editingField?.protectedDelete)
  const isEditingBuiltinSelect = editingField?.builtinKey === 'project_id'
  const formulaSourceFields = fields.filter((f) => f.id !== editingId && isNumericColumn(f, records))

  const normalizedName = form.name.trim().toLowerCase()
  const isDuplicateName = Boolean(
    normalizedName &&
    fields.some((f) => f.id !== editingId && f.name.trim().toLowerCase() === normalizedName)
  )

  useEffect(() => {
    if (!open) return
    setError(null)
    if (initialEditFieldId) {
      const target = fields.find((f) => f.id === initialEditFieldId)
      if (target) {
        startEdit(target, initialFormulaMode)
        return
      }
    }
    setForm(
      initialFormulaMode
        ? { ...EMPTY_FIELD, fieldType: 'formula', formulaMode: 'expression', formulaExpression: '=' }
        : EMPTY_FIELD
    )
    setEditingId(null)
  }, [open, section?.id, initialEditFieldId, initialFormulaMode])

  const startEdit = (field, forceFormula = false) => {
    setEditingId(field.id)
    const hasExpr = Boolean(field.formula?.expression)
    const shouldForceFormula = forceFormula && field.fieldType !== 'formula'
    const inferredCurrency = isCurrencyField(field, records)
    const defaultMode = hasExpr || shouldForceFormula || formulaSourceFields.length < 2 ? 'expression' : 'simple'

    setForm({
      name:              field.name,
      fieldType:         shouldForceFormula ? 'formula' : field.fieldType,
      optionsText:       (field.options || []).join(', '),
      isRequired:        field.isRequired,
      formulaMode:       defaultMode,
      formulaExpression: field.formula?.expression || '=',
      leftFieldId:       field.formula?.leftFieldId ? String(field.formula.leftFieldId) : '',
      operator:          field.formula?.operator || 'mul',
      rightFieldId:      field.formula?.rightFieldId ? String(field.formula.rightFieldId) : '',
      formulaFormat:     field.formula?.format || (inferredCurrency ? 'currency' : 'number'),
    })
    setError(null)
    if (forceFormula) {
      setTimeout(() => exprInputRef.current?.focus(), 60)
    }
  }

  const cancelEdit = () => {
    setEditingId(null)
    setForm(EMPTY_FIELD)
    setError(null)
  }

  const handleSave = async (e) => {
    e.preventDefault()
    if (!form.name.trim()) {
      setError('Column name is required.')
      return
    }
    const options = form.fieldType === 'select' && !isEditingBuiltinSelect
      ? form.optionsText.split(',').map((s) => s.trim()).filter(Boolean)
      : []

    if (form.fieldType === 'select' && !isEditingBuiltinSelect && options.length === 0) {
      setError('Provide at least one comma-separated option for Dropdown List.')
      return
    }

    let formula = null
    if (form.fieldType === 'formula') {
      if (form.formulaMode === 'expression') {
        const rawExpr = String(form.formulaExpression || '').trim()
        const normalizedExpr = rawExpr.startsWith('=') ? rawExpr : `=${rawExpr}`
        if (!normalizedExpr.slice(1).trim()) {
          setError('Enter a formula expression after = (e.g. =Hours * Rate + 500).')
          return
        }
        const synthRow = {}
        for (const sf of fields) {
          if (sf.id !== editingId && sf.fieldType !== 'formula') {
            synthRow[String(sf.id)] = 1
          }
        }
        const syntaxCheck = evaluateCellFormulaDetailed(
          normalizedExpr,
          synthRow,
          fields,
          (refField, rData, nextVis) => {
            const info = getCellFormulaInfo(refField, rData, fields, nextVis)
            if (info.error) throw new Error(info.error)
            return info.value ?? 1
          },
          editingId
        )
        if (!syntaxCheck.ok) {
          setError(syntaxCheck.error || 'Fix the formula syntax before saving.')
          return
        }
        formula = {
          expression: normalizedExpr,
          format:     form.formulaFormat,
        }
      } else {
        if (!form.leftFieldId || !form.rightFieldId) {
          setError('Pick two numeric/currency columns for the formula.')
          return
        }
        formula = {
          leftFieldId:  Number(form.leftFieldId),
          operator:     form.operator,
          rightFieldId: Number(form.rightFieldId),
          format:       form.formulaFormat,
        }
      }
    }

    setSaving(true)
    setError(null)
    try {
      const payload = {
        name:       form.name.trim(),
        fieldType:  form.fieldType,
        options,
        formula,
        isRequired: form.fieldType === 'formula' ? false : form.isRequired,
      }
      if (editingId) {
        await onUpdateField(editingId, payload)
        setEditingId(null)
      } else {
        await onAddField(payload)
      }
      setForm(EMPTY_FIELD)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (fieldId) => {
    setDeletingId(fieldId)
    try {
      await onDeleteField(fieldId)
      if (editingId === fieldId) cancelEdit()
    } catch (err) {
      setError(err.message)
    } finally {
      setDeletingId(null)
    }
  }

  const moveField = async (index, delta) => {
    if (!onReorderFields || reordering) return
    const targetIdx = index + delta
    if (targetIdx < 0 || targetIdx >= fields.length) return
    const ordered = [...fields]
    const [moved] = ordered.splice(index, 1)
    ordered.splice(targetIdx, 0, moved)

    setReordering(true)
    setError(null)
    try {
      await onReorderFields(ordered.map((f) => f.id))
    } catch (err) {
      setError(err.message)
    } finally {
      setReordering(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Manage Columns — ${section?.name || ''}`}
    >
      <div className="space-y-6">
        {/* Existing fields list with instant Up/Down reorder + Edit + Delete */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Columns Order ({fields.length})
            </p>
            {fields.length > 1 && (
              <span className="text-[11px] text-slate-400">Use ↑ ↓ to reorder</span>
            )}
          </div>

          {fields.length === 0 ? (
            <div className="p-4 rounded-xl border border-dashed border-[var(--border-subtle)] text-center text-xs text-slate-400">
              No custom columns yet. Add your first column below.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl overflow-hidden bg-[var(--bg-canvas)]">
              {fields.map((f, idx) => {
                const typeMeta = FIELD_TYPES.find((t) => t.value === f.fieldType) || FIELD_TYPES[0]
                const Icon = typeMeta.icon
                return (
                  <div
                    key={f.id}
                    className={`flex items-center justify-between gap-2 px-3 py-2.5 bg-[var(--bg-card)] ${
                      editingId === f.id ? 'ring-1 ring-inset ring-[#E08A1E] bg-[#FEF6E9]/60' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="p-1.5 rounded-lg bg-[var(--bg-input)] text-slate-500 flex-shrink-0">
                        <Icon className="w-3.5 h-3.5" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                          {f.name}
                          {f.isRequired && <span className="text-red-500 ml-1">*</span>}
                        </p>
                        <p className="text-[11px] text-slate-400 truncate">
                          {typeMeta.label}
                          {f.fieldType === 'select' && f.options?.length > 0
                            ? ` (${f.options.join(', ')})`
                            : ''}
                          {f.fieldType === 'formula' && f.formula
                            ? ` (${formatColumnFormulaLabel(f, fields)})`
                            : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-0.5 flex-shrink-0">
                      {onReorderFields && (
                        <>
                          <button
                            type="button"
                            onClick={() => moveField(idx, -1)}
                            disabled={idx === 0 || reordering}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-[var(--text-primary)] hover:bg-[var(--bg-input)] disabled:opacity-25 transition-colors"
                            title="Move Up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveField(idx, 1)}
                            disabled={idx === fields.length - 1 || reordering}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-[var(--text-primary)] hover:bg-[var(--bg-input)] disabled:opacity-25 transition-colors"
                            title="Move Down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => startEdit(f)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-[#C97814] hover:bg-[#FEF6E9] transition-colors"
                        title="Edit Column"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>

                      {!f.protectedDelete && (
                        <button
                          type="button"
                          onClick={() => handleDelete(f.id)}
                          disabled={deletingId === f.id}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                          title="Remove Column"
                        >
                          {deletingId === f.id
                            ? <Loader2 className="w-3.5 h-3.5 animate-spin text-red-500" />
                            : <Trash2 className="w-3.5 h-3.5" />
                          }
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Add / Edit field form */}
        <form onSubmit={handleSave} className="space-y-3.5 pt-4 border-t border-[var(--border-subtle)]">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
              {editingId ? 'Edit Column' : 'Add New Column'}
            </p>
            {editingId && (
              <button
                type="button"
                onClick={cancelEdit}
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-700"
              >
                <X className="w-3 h-3" /> Cancel Edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <InputField label="Column Label" required>
              <input
                type="text"
                className={inputClass}
                placeholder="e.g. Vendor Name, Qty, Total"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </InputField>

            <InputField label="Column Type">
              {isEditingProtected || isEditingBuiltinSelect ? (
                <div className={`${inputClass} flex items-center justify-between text-slate-500 bg-[var(--bg-input)]/60 cursor-not-allowed`}>
                  <span>{FIELD_TYPES.find((t) => t.value === form.fieldType)?.label || form.fieldType}</span>
                  <span className="text-[10px] uppercase tracking-wider font-semibold text-slate-400">Locked</span>
                </div>
              ) : (
                <AnimatedDropdown
                  value={form.fieldType}
                  onChange={(val) => {
                    const isSwitchingToFormula = val === 'formula'
                    setForm((prev) => ({
                      ...prev,
                      fieldType: val,
                      formulaMode:
                        isSwitchingToFormula && formulaSourceFields.length < 2
                          ? 'expression'
                          : prev.formulaMode,
                      formulaFormat:
                        val === 'currency'
                          ? 'currency'
                          : val === 'number'
                            ? 'number'
                            : prev.formulaFormat,
                    }))
                  }}
                  options={FIELD_TYPES.map((t) => ({ value: t.value, label: t.label }))}
                />
              )}
            </InputField>
          </div>

          {!isEditingProtected && (form.fieldType === 'number' || form.fieldType === 'currency' || form.fieldType === 'text') && (
            <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#FEF6E9]/55 border border-[#F5BD6E]/55 cursor-pointer select-none hover:bg-[#FEF6E9]/85 transition-colors">
              <div className="flex items-center gap-2 min-w-0">
                <Calculator className="w-4 h-4 text-[#C97814] flex-shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-zinc-900">Auto-calculate this field with a formula</p>
                  <p className="text-[11px] text-zinc-500 truncate">
                    Compute values automatically on every row using column names or math
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={false}
                onChange={() => {
                  setForm((prev) => ({
                    ...prev,
                    fieldType: 'formula',
                    formulaMode: 'expression',
                    formulaExpression: prev.formulaExpression || '=',
                    formulaFormat: prev.fieldType === 'currency' ? 'currency' : prev.fieldType === 'number' ? 'number' : prev.formulaFormat,
                  }))
                  setTimeout(() => exprInputRef.current?.focus(), 40)
                }}
                className="w-4 h-4 rounded border-slate-300 text-[#E08A1E] focus:ring-[#E08A1E]"
              />
            </label>
          )}

          {form.fieldType === 'select' && !isEditingBuiltinSelect && (
            <InputField
              label="Dropdown Options"
              required
              hint="Separate options with commas (e.g. Paid, Pending, Partial)"
            >
              <input
                type="text"
                className={inputClass}
                placeholder="Paid, Pending, Partial"
                value={form.optionsText}
                onChange={(e) => setForm({ ...form, optionsText: e.target.value })}
              />
            </InputField>
          )}

          {form.fieldType === 'formula' && (
            <div className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                  <Calculator className="w-3.5 h-3.5 text-[#E08A1E]" />
                  <span>Field Formula Setup</span>
                </p>
                <div className="inline-flex rounded-lg bg-[var(--bg-input)] p-0.5 border border-[var(--border-subtle)]">
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, formulaMode: 'simple' }))}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                      form.formulaMode === 'simple'
                        ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    Simple (A × B)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setForm((prev) => ({
                        ...prev,
                        formulaMode: 'expression',
                        formulaExpression:
                          prev.formulaExpression && prev.formulaExpression !== '='
                            ? prev.formulaExpression
                            : prev.leftFieldId && prev.rightFieldId
                              ? (() => {
                                  const l = fields.find((x) => x.id === Number(prev.leftFieldId))?.name
                                  const r = fields.find((x) => x.id === Number(prev.rightFieldId))?.name
                                  const opMap = { mul: '*', add: '+', sub: '-', div: '/' }
                                  return l && r
                                    ? `=${formatFieldRefToken(l)} ${opMap[prev.operator] || '*'} ${formatFieldRefToken(r)}`
                                    : '='
                                })()
                              : '=',
                      }))
                      setTimeout(() => exprInputRef.current?.focus(), 40)
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                      form.formulaMode === 'expression'
                        ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs'
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    <Sparkles className="w-3 h-3 text-[#E08A1E]" />
                    <span>Custom Formula</span>
                  </button>
                </div>
              </div>

              {form.formulaMode === 'expression' ? (
                <div className="space-y-2.5">
                  <div className="relative flex items-center">
                    <span className="absolute left-3 text-xs font-bold italic text-[#C97814] pointer-events-none">
                      fx
                    </span>
                    <input
                      ref={exprInputRef}
                      type="text"
                      value={form.formulaExpression}
                      onChange={(e) => setForm({ ...form, formulaExpression: e.target.value })}
                      placeholder="e.g. =(Hours * Rate) + 500 or =Amount * 18%"
                      className={`${inputClass} pl-8 font-medium`}
                    />
                  </div>

                  {/* Quick Operators + Column Chips */}
                  <div className="flex flex-wrap items-center gap-1">
                    {['+', '-', '*', '/', '(', ')', '%'].map((op) => (
                      <button
                        key={op}
                        type="button"
                        onClick={() => {
                          const cur = String(form.formulaExpression || '')
                          const base = cur.startsWith('=') ? cur : `=${cur}`
                          const { nextValue, caret } = insertAtInputCursor(exprInputRef.current, base, op)
                          setForm((prev) => ({ ...prev, formulaExpression: nextValue }))
                          requestAnimationFrame(() => {
                            if (exprInputRef.current) {
                              exprInputRef.current.focus()
                              exprInputRef.current.setSelectionRange?.(caret, caret)
                            }
                          })
                        }}
                        className="min-w-[26px] h-6 px-1.5 rounded-md bg-[var(--bg-input)] hover:bg-[#FEF6E9] hover:text-[#C97814] text-slate-700 text-xs font-bold transition-colors"
                      >
                        {op === '*' ? '×' : op === '/' ? '÷' : op}
                      </button>
                    ))}
                    {['SUM(', 'ROUND('].map((fn) => (
                      <button
                        key={fn}
                        type="button"
                        onClick={() => {
                          const cur = String(form.formulaExpression || '')
                          const base = cur.startsWith('=') ? cur : `=${cur}`
                          const { nextValue, caret } = insertAtInputCursor(exprInputRef.current, base, fn)
                          setForm((prev) => ({ ...prev, formulaExpression: nextValue }))
                          requestAnimationFrame(() => {
                            if (exprInputRef.current) {
                              exprInputRef.current.focus()
                              exprInputRef.current.setSelectionRange?.(caret, caret)
                            }
                          })
                        }}
                        className="h-6 px-2 rounded-md bg-[var(--bg-input)] hover:bg-[#FEF6E9] hover:text-[#C97814] text-slate-600 text-[10px] font-bold uppercase tracking-wide transition-colors"
                      >
                        {fn})
                      </button>
                    ))}
                  </div>

                  {formulaSourceFields.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mr-0.5">
                        Columns:
                      </span>
                      {formulaSourceFields.map((sf) => (
                        <button
                          key={sf.id}
                          type="button"
                          onClick={() => {
                            const cur = String(form.formulaExpression || '')
                            const base = cur.startsWith('=') ? cur : `=${cur}`
                            const tok = formatFieldRefToken(sf.name)
                            const { nextValue, caret } = insertAtInputCursor(exprInputRef.current, base, tok)
                            setForm((prev) => ({ ...prev, formulaExpression: nextValue }))
                            requestAnimationFrame(() => {
                              if (exprInputRef.current) {
                                exprInputRef.current.focus()
                                exprInputRef.current.setSelectionRange?.(caret, caret)
                              }
                            })
                          }}
                          className="px-2 py-0.5 rounded-full bg-[#FEF6E9]/85 hover:bg-[#FDE68A] border border-[#F5BD6E]/60 text-[#92400E] text-[11px] font-semibold transition-colors"
                        >
                          {sf.name}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Live Syntax + Sample Row Preview */}
                  {(() => {
                    const exprStr = String(form.formulaExpression || '').trim()
                    const normalized = exprStr.startsWith('=') ? exprStr : `=${exprStr}`
                    if (!normalized.slice(1).trim()) return null
                    const sampleRow = records[0]?.data || {}
                    const check = evaluateCellFormulaDetailed(
                      normalized,
                      sampleRow,
                      fields,
                      (refField, rData, nextVis) => {
                        const info = getCellFormulaInfo(refField, rData, fields, nextVis)
                        if (info.error) throw new Error(info.error)
                        return info.value
                      },
                      editingId,
                      new Set(),
                      { blankRefsAsNull: records.length > 0 }
                    )
                    return (
                      <div className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center justify-between gap-2 ${
                        check.ok
                          ? 'bg-emerald-50/80 border border-emerald-200 text-emerald-800'
                          : 'bg-amber-50 border border-amber-200 text-amber-800'
                      }`}>
                        <span>
                          {check.ok
                            ? (records.length > 0 ? 'Valid formula · Row 1 preview:' : 'Formula syntax looks good')
                            : check.error}
                        </span>
                        {check.ok && check.value !== null && (
                          <strong className="tabular-nums font-bold">
                            {form.formulaFormat === 'currency'
                              ? `₹${check.value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
                              : check.value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                          </strong>
                        )}
                      </div>
                    )
                  })()}
                </div>
              ) : formulaSourceFields.length < 2 ? (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  Need at least 2 numeric columns for Simple mode, or switch to <strong>Custom Formula</strong> above to write any math/percentage formula.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <AnimatedDropdown
                    placeholder="First column..."
                    value={form.leftFieldId}
                    onChange={(val) => setForm({ ...form, leftFieldId: val })}
                    options={formulaSourceFields.map((sf) => ({ value: String(sf.id), label: sf.name }))}
                  />

                  <AnimatedDropdown
                    value={form.operator}
                    onChange={(val) => setForm({ ...form, operator: val })}
                    options={FORMULA_OPERATORS.map((op) => ({ value: op.value, label: op.label }))}
                  />

                  <AnimatedDropdown
                    placeholder="Second column..."
                    value={form.rightFieldId}
                    onChange={(val) => setForm({ ...form, rightFieldId: val })}
                    options={formulaSourceFields.map((sf) => ({ value: String(sf.id), label: sf.name }))}
                  />
                </div>
              )}

              <div className="flex items-center justify-between text-xs pt-1 border-t border-[var(--border-subtle)]/70">
                <span className="text-slate-500 font-medium">Result Format:</span>
                <div className="inline-flex rounded-lg bg-[var(--bg-input)] p-0.5 border border-[var(--border-subtle)]">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, formulaFormat: 'currency' })}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold ${
                      form.formulaFormat === 'currency'
                        ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs'
                        : 'text-slate-500'
                    }`}
                  >
                    Amount (₹)
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, formulaFormat: 'number' })}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold ${
                      form.formulaFormat === 'number'
                        ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs'
                        : 'text-slate-500'
                    }`}
                  >
                    Number
                  </button>
                </div>
              </div>
            </div>
          )}

          {form.fieldType !== 'formula' && (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.isRequired}
                onChange={(e) => setForm({ ...form, isRequired: e.target.checked })}
                className="w-4 h-4 rounded border-slate-300 text-[#E08A1E] focus:ring-[#E08A1E]"
              />
              Required column when logging an entry
            </label>
          )}

          {isDuplicateName && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5 text-amber-600" />
              <span>
                A column named <strong>"{form.name.trim()}"</strong> already exists. Consider a distinct label (e.g. <em>Start Date</em> / <em>End Date</em>) to avoid confusion.
              </span>
            </p>
          )}

          {error && (
            <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
              <span>{error}</span>
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Done
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Saving...
                </>
              ) : editingId ? (
                <>
                  <Check className="w-4 h-4" />
                  Update Column
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" />
                  Add Column
                </>
              )}
            </Button>
          </div>
        </form>
      </div>
    </Modal>
  )
}
