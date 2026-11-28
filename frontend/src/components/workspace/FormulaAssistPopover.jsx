import { useState, useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import { Calculator, RotateCcw, Sparkles } from 'lucide-react'
import {
  evaluateCellFormulaDetailed,
  formatFieldRefToken,
  isCellFormula,
} from '../../utils/formulaEngine'
import {
  getCellFormulaInfo,
  isCurrencyField,
  isNumericColumn,
  parseNumericValue,
} from '../../utils/sheetUtils'

const QUICK_OPS = ['+', '-', '*', '/', '(', ')', '%']

/**
 * Inserts a token string at the active selection/cursor of an HTMLInputElement,
 * returning the updated string and next caret offset.
 */
export function insertAtInputCursor(inputEl, currentVal, token) {
  const str = String(currentVal ?? '')
  if (!inputEl || typeof inputEl.selectionStart !== 'number') {
    const next = str + token
    return { nextValue: next, caret: next.length }
  }
  const start = inputEl.selectionStart
  const end = inputEl.selectionEnd ?? start
  const before = str.slice(0, start)
  const after = str.slice(end)
  const next = before + token + after
  return { nextValue: next, caret: start + token.length }
}

/**
 * Shared inner UI for live formula preview, operator buttons, and column reference chips.
 */
export function FormulaAssistContent({
  expr = '',
  field,
  allFields = [],
  records = [],
  rowData = {},
  onInsertToken,
  onResetOverride = null,
  onPrefillColumnFormula = null,
  compact = false,
}) {
  const trimmed = String(expr || '').trim()
  const isFormulaCol = field?.fieldType === 'formula'
  const showPreview = isCellFormula(trimmed)

  const evalResult = showPreview
    ? evaluateCellFormulaDetailed(
        trimmed,
        rowData,
        allFields,
        (refField, rData, nextVisited) => {
          const info = getCellFormulaInfo(refField, rData, allFields, nextVisited)
          if (info.error) throw new Error(info.error)
          return info.value
        },
        field?.id
      )
    : null

  const refFields = allFields.filter(
    (f) =>
      f.id !== field?.id &&
      (isNumericColumn(f, records) || parseNumericValue(rowData?.[String(f.id)]) !== null)
  )
  const isCurr = isCurrencyField(field, records)

  const columnFormulaHint = (() => {
    if (!isFormulaCol || !field?.formula) return null
    if (typeof field.formula.expression === 'string' && field.formula.expression.trim()) {
      return field.formula.expression.trim()
    }
    const lName = allFields.find((x) => x.id === Number(field.formula.leftFieldId))?.name
    const rName = allFields.find((x) => x.id === Number(field.formula.rightFieldId))?.name
    if (!lName || !rName) return null
    const opMap = { mul: '*', add: '+', sub: '-', div: '/' }
    const op = opMap[field.formula.operator] || '*'
    return `=${formatFieldRefToken(lName)} ${op} ${formatFieldRefToken(rName)}`
  })()

  return (
    <div
      onMouseDown={(e) => e.preventDefault()}
      className="space-y-2 text-left select-none"
    >
      {/* Live Preview Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-[#FEF6E9] text-[#C97814] flex-shrink-0">
            <Calculator className="w-3 h-3" />
          </span>
          {showPreview ? (
            evalResult?.ok ? (
              <span className="text-xs font-bold text-emerald-700 tabular-nums truncate">
                ={' '}
                {isCurr
                  ? `₹${evalResult.value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
                  : evalResult.value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
              </span>
            ) : (
              <span className="text-[11px] font-medium text-amber-700 truncate">
                {evalResult?.error || 'Keep typing formula...'}
              </span>
            )
          ) : (
            <span className="text-[11px] font-medium text-slate-500 truncate">
              {isFormulaCol
                ? 'Type =formula or number to override cell'
                : 'Start with = for math or column formulas'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 flex-shrink-0">
          {isFormulaCol && columnFormulaHint && !showPreview && onPrefillColumnFormula && (
            <button
              type="button"
              onClick={() => onPrefillColumnFormula(columnFormulaHint)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FEF6E9] hover:bg-[#FDE68A]/70 text-[#92400E] text-[10px] font-semibold transition-colors"
              title="Copy column formula to customize this cell"
            >
              <Sparkles className="w-2.5 h-2.5" />
              <span>Customize Auto</span>
            </button>
          )}
          {isFormulaCol && onResetOverride && (
            <button
              type="button"
              onClick={onResetOverride}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--bg-input)] hover:bg-slate-200 text-slate-600 text-[10px] font-semibold transition-colors"
              title="Revert this cell back to column auto-formula"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              <span>Auto</span>
            </button>
          )}
        </div>
      </div>

      {/* Quick Operators */}
      <div className="flex flex-wrap items-center gap-1">
        {!showPreview && (
          <button
            type="button"
            onClick={() => onInsertToken?.('=')}
            className="px-2 py-0.5 rounded-md bg-[#1E242B] text-[#F5BD6E] text-[11px] font-bold hover:opacity-90 transition-opacity"
            title="Start formula"
          >
            =
          </button>
        )}
        {QUICK_OPS.map((op) => (
          <button
            key={op}
            type="button"
            onClick={() => onInsertToken?.(showPreview ? op : `=${op}`)}
            className="min-w-[24px] h-6 px-1.5 rounded-md bg-[var(--bg-input)] hover:bg-[#FEF6E9] hover:text-[#C97814] text-slate-700 text-xs font-bold transition-colors"
          >
            {op === '*' ? '×' : op === '/' ? '÷' : op}
          </button>
        ))}
        {!compact && (
          <button
            type="button"
            onClick={() => onInsertToken?.(showPreview ? 'SUM(' : '=SUM(')}
            className="h-6 px-2 rounded-md bg-[var(--bg-input)] hover:bg-[#FEF6E9] hover:text-[#C97814] text-slate-600 text-[10px] font-bold uppercase tracking-wide transition-colors"
          >
            SUM()
          </button>
        )}
      </div>

      {/* Column Reference Pills */}
      {refFields.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 pt-0.5">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mr-0.5">
            Cols:
          </span>
          {refFields.map((rf) => (
            <button
              key={rf.id}
              type="button"
              onClick={() => {
                const refTok = formatFieldRefToken(rf.name)
                onInsertToken?.(showPreview ? refTok : `=${refTok}`)
              }}
              className="px-2 py-0.5 rounded-full bg-[#FEF6E9]/80 hover:bg-[#FDE68A] border border-[#F5BD6E]/60 text-[#92400E] text-[11px] font-semibold transition-colors"
              title={`Insert ${rf.name}`}
            >
              {rf.name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * Portal floating popover anchored beneath (or above) an inline grid cell input.
 */
export default function FormulaAssistPopover({
  open,
  anchorRef,
  expr,
  field,
  allFields,
  records = [],
  rowData,
  onInsertToken,
  onResetOverride,
  onPrefillColumnFormula,
}) {
  const [pos, setPos] = useState(null)

  useLayoutEffect(() => {
    if (!open || !anchorRef?.current) {
      setPos(null)
      return
    }
    const update = () => {
      const el = anchorRef.current
      if (!el) return
      const r = el.getBoundingClientRect()
      const width = Math.min(Math.max(280, r.width + 60), window.innerWidth - 24)
      let left = r.left
      if (left + width > window.innerWidth - 12) {
        left = Math.max(12, window.innerWidth - width - 12)
      }
      const spaceBelow = window.innerHeight - r.bottom
      const placeAbove = spaceBelow < 165 && r.top > 170
      setPos({
        left,
        width,
        top: placeAbove ? undefined : r.bottom + 6,
        bottom: placeAbove ? window.innerHeight - r.top + 6 : undefined,
      })
    }
    update()
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
  }, [open, anchorRef])

  if (!open || !pos || typeof document === 'undefined') return null

  return createPortal(
    <div
      style={{
        position: 'fixed',
        left: pos.left,
        top: pos.top,
        bottom: pos.bottom,
        width: pos.width,
        zIndex: 90,
      }}
      onMouseDown={(e) => e.preventDefault()}
      className="rounded-xl bg-[var(--bg-card)] border border-[#E08A1E]/45 shadow-xl p-2.5 animate-in fade-in duration-100"
    >
      <FormulaAssistContent
        expr={expr}
        field={field}
        allFields={allFields}
        records={records}
        rowData={rowData}
        onInsertToken={onInsertToken}
        onResetOverride={onResetOverride}
        onPrefillColumnFormula={onPrefillColumnFormula}
      />
    </div>,
    document.body
  )
}
