import { useState, useEffect, useCallback, useMemo } from 'react'
import {
  Plus, RefreshCw, AlertTriangle, Loader2, FolderOpen, IndianRupee,
} from 'lucide-react'
import Button from '../components/ui/Button'
import { Magnetic } from '../components/ui/Magnetic'
import ConfirmModal from '../components/ui/ConfirmModal'
import AnimatedDropdown from '../components/ui/animated-dropdown'
import RecordRegisterTable from '../components/workspace/RecordRegisterTable'
import CustomFieldBuilderModal from '../components/workspace/CustomFieldBuilderModal'
import RecordFormModal from '../components/workspace/RecordFormModal'
import { useToast } from '../components/ui/Toast'
import { useTopBar } from '../components/layout/AppLayout'
import {
  getCrewMembers,
  createCrewMember,
  updateCrewMember,
  deleteCrewMember,
  logCrewWages,
  createCrewField,
  updateCrewField,
  deleteCrewField,
  reorderCrewFields,
  getProjects,
} from '../services/api'
import { useCachedQuery, invalidateQueryCache } from '../utils/queryCache'
import { evaluateCellFormulaDetailed, isCellFormula, parseNumericValue } from '../utils/sheetUtils'

export default function CrewDirectory() {
  const { showToast } = useToast()
  const { setTopBar, clearTopBar } = useTopBar()

  const {
    data: bundle,
    setData: setBundle,
    loading,
    refreshing,
    error,
    reload,
  } = useCachedQuery('crew', async () => {
    const [crewRes, projRes] = await Promise.all([getCrewMembers(), getProjects()])
    return {
      crew: crewRes.data || [],
      fields: crewRes.fields || [],
      projects: projRes.data || [],
    }
  })

  const crew = bundle?.crew || []
  const rawCrewFields = bundle?.fields || []
  const projects = bundle?.projects || []

  const setCrewBundle = useCallback((updater) => {
    setBundle((prev) => {
      const cur = prev || { crew: [], fields: [], projects: [] }
      return typeof updater === 'function' ? updater(cur) : updater
    })
  }, [setBundle])

  const load = useCallback(() => reload(), [reload])

  // Toolbar quick dropdown filters (Project & Vehicle)
  const [projectFilter, setProjectFilter] = useState('all')
  const [vehicleFilter, setVehicleFilter] = useState('all')

  // Modals & signals
  const [fieldBuilderOpen, setFieldBuilderOpen] = useState(false)
  const [editingFieldId, setEditingFieldId]     = useState(null)
  const [fieldBuilderFormulaMode, setFieldBuilderFormulaMode] = useState(false)
  const [recordModalOpen, setRecordModalOpen]   = useState(false)
  const [editingRecord, setEditingRecord]       = useState(null)
  const [deletingRecordId, setDeletingRecordId] = useState(null)
  const [focusNewRowSignal, setFocusNewRowSignal] = useState(0)

  // Bulk & wage-posting states
  const [postingWages, setPostingWages]           = useState(false)
  const [bulkBusy, setBulkBusy]                   = useState(false)
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(null)

  // Enrich `Project` column dynamically with live project names
  const effectiveFields = useMemo(
    () =>
      rawCrewFields.map((f) =>
        f.builtinKey === 'project_id'
          ? { ...f, options: projects.map((p) => p.name) }
          : f
      ),
    [rawCrewFields, projects]
  )

  const workforceSection = useMemo(
    () => ({
      id: 'workforce',
      name: 'Workforce',
      fields: effectiveFields,
      recordCount: crew.length,
    }),
    [effectiveFields, crew.length]
  )

  const fieldById = useMemo(
    () => new Map(effectiveFields.map((f) => [String(f.id), f])),
    [effectiveFields]
  )

  // Map each crew_member row into RecordRegisterTable-compatible { id, data, member }
  const allCrewRecords = useMemo(
    () =>
      crew.map((member) => {
        const data = { ...(member.customData || {}) }
        for (const f of effectiveFields) {
          const k = String(f.id)
          if (f.builtinKey === 'name') data[k] = member.name || ''
          else if (f.builtinKey === 'phone') data[k] = member.phone || ''
          else if (f.builtinKey === 'vehicle_machine') data[k] = member.vehicleMachine || ''
          else if (f.builtinKey === 'project_id') data[k] = member.projectName || ''
          else if (f.builtinKey === 'wage_rate') {
            data[k] = member.wageRate !== null && member.wageRate !== undefined ? member.wageRate : ''
          }
        }
        return {
          id: member.id,
          entryDate: null,
          createdAt: member.createdAt,
          updatedAt: member.updatedAt,
          data,
          member,
        }
      }),
    [crew, effectiveFields]
  )

  const filteredCrewRecords = useMemo(
    () =>
      allCrewRecords.filter(({ member }) => {
        if (projectFilter === '__none' && member.projectId) return false
        if (
          projectFilter !== 'all' &&
          projectFilter !== '__none' &&
          String(member.projectId) !== projectFilter
        ) {
          return false
        }
        if (vehicleFilter === '__none' && (member.vehicleMachine || '').trim()) return false
        if (
          vehicleFilter !== 'all' &&
          vehicleFilter !== '__none' &&
          (member.vehicleMachine || '').trim() !== vehicleFilter
        ) {
          return false
        }
        return true
      }),
    [allCrewRecords, projectFilter, vehicleFilter]
  )

  const eligibleForWagePost = useMemo(
    () => crew.filter((m) => m.projectId && Number(m.wageRate) > 0),
    [crew]
  )

  const handleLogWages = useCallback(async (targetIds = []) => {
    setPostingWages(true)
    try {
      const res = await logCrewWages({ memberIds: targetIds })
      const { count, totalAmount } = res.data
      invalidateQueryCache()
      showToast(
        `Posted ₹${Number(totalAmount || 0).toLocaleString('en-IN')} (${count} ${count === 1 ? 'person' : 'people'}) to project spend`
      )
    } catch (err) {
      showToast(err.message, 'error')
    } finally {
      setPostingWages(false)
    }
  }, [showToast])

  useEffect(() => {
    setTopBar({
      title: 'Workforce',
      actions: (
        <>
          <Magnetic strength={0.18}>
            <Button variant="outline" size="sm" onClick={load} disabled={loading || refreshing}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading || refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
          </Magnetic>
          {eligibleForWagePost.length > 0 && (
            <Magnetic strength={0.18}>
              <Button
                variant="outline"
                size="sm"
                disabled={postingWages}
                onClick={() => handleLogWages([])}
                title="Post today's daily rates for deployed crew straight into project spend"
              >
                {postingWages ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <IndianRupee className="w-3.5 h-3.5 text-[#D97706]" />
                )}
                <span className="hidden sm:inline">Post Today&apos;s Wages</span>
              </Button>
            </Magnetic>
          )}
          <Magnetic strength={0.18}>
            <Button variant="outline" size="sm" onClick={() => setFocusNewRowSignal((n) => n + 1)}>
              <Plus className="w-4 h-4 text-[#D97706]" />
              Add Row
            </Button>
          </Magnetic>
        </>
      ),
    })
    return () => clearTopBar()
  }, [setTopBar, clearTopBar, load, loading, refreshing, eligibleForWagePost.length, postingWages, handleLogWages])

  const projectOptions = useMemo(
    () => [
      { value: '', label: 'Unassigned' },
      ...projects.map((p) => ({ value: String(p.id), label: p.name })),
    ],
    [projects]
  )

  const projectFilterOptions = useMemo(
    () => [
      { value: 'all', label: 'All Projects' },
      { value: '__none', label: 'Unassigned' },
      ...projects.map((p) => ({ value: String(p.id), label: p.name })),
    ],
    [projects]
  )

  const vehicleFilterOptions = useMemo(() => {
    const distinct = Array.from(
      new Set(crew.map((m) => (m.vehicleMachine || '').trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b))
    return [
      { value: 'all', label: 'All Vehicles' },
      { value: '__none', label: 'No Vehicle' },
      ...distinct.map((v) => ({ value: v, label: v })),
    ]
  }, [crew])

  // Convert sheet data object -> create/updateCrewMember payload
  const dataToCrewPayload = useCallback(
    (data = {}, existingCustom = {}) => {
      const payload = {}
      const nextCustom = { ...existingCustom }

      for (const [k, rawVal] of Object.entries(data || {})) {
        const f = fieldById.get(String(k))
        if (!f) {
          nextCustom[k] = rawVal
          continue
        }
        if (f.builtinKey === 'name') {
          payload.name = String(rawVal || '').trim()
        } else if (f.builtinKey === 'phone') {
          payload.phone = String(rawVal || '').trim() || null
        } else if (f.builtinKey === 'vehicle_machine') {
          payload.vehicleMachine = String(rawVal || '').trim() || null
        } else if (f.builtinKey === 'project_id') {
          const cleanProjName = String(rawVal || '').trim()
          if (!cleanProjName) {
            payload.projectId = null
          } else {
            const matched = projects.find(
              (p) => p.name.toLowerCase() === cleanProjName.toLowerCase()
            )
            payload.projectId = matched ? matched.id : null
          }
        } else if (f.builtinKey === 'wage_rate') {
          const rawStr = rawVal === null || rawVal === undefined ? '' : String(rawVal).trim()
          if (!rawStr) {
            payload.wageRate = null
          } else if (isCellFormula(rawStr)) {
            const res = evaluateCellFormulaDetailed(rawStr, data, effectiveFields)
            if (!res.ok || res.value < 0) {
              throw new Error(res.error || 'Enter a valid formula or daily rate')
            }
            payload.wageRate = Math.round(res.value * 100) / 100
          } else {
            const parsed = parseNumericValue(rawStr)
            if (parsed === null || parsed < 0) {
              throw new Error('Enter a valid daily rate')
            }
            payload.wageRate = Math.round(parsed * 100) / 100
          }
        } else {
          nextCustom[k] = rawVal
        }
      }

      payload.customData = nextCustom
      return payload
    },
    [fieldById, projects, effectiveFields]
  )

  // ─── Workforce Column Handlers ─────────────────────────────────────────────

  const handleAddField = async (payload) => {
    const res = await createCrewField(payload)
    setCrewBundle((prev) => ({
      ...prev,
      fields: [...(prev.fields || []), res.data],
    }))
    showToast(`Added column "${res.data.name}"`)
  }

  const handleUpdateField = async (fieldId, payload) => {
    const res = await updateCrewField(fieldId, payload)
    setCrewBundle((prev) => ({
      ...prev,
      fields: (prev.fields || []).map((f) => (f.id === fieldId ? res.data : f)),
    }))
    showToast(`Updated column "${res.data.name}"`)
  }

  const handleDeleteField = async (fieldId) => {
    try {
      await deleteCrewField(fieldId)
      setCrewBundle((prev) => ({
        ...prev,
        fields: (prev.fields || []).filter((f) => f.id !== fieldId),
      }))
      showToast('Column removed')
    } catch (err) {
      showToast(err.message, 'error')
    }
  }

  const handleReorderFields = async (fieldIds) => {
    const prevFields = rawCrewFields
    const byId = new Map(prevFields.map((f) => [f.id, f]))
    const optimistic = fieldIds.map((id, idx) => ({ ...byId.get(id), sortOrder: idx })).filter(Boolean)

    setCrewBundle((prev) => ({ ...prev, fields: optimistic }))
    try {
      const res = await reorderCrewFields(fieldIds)
      setCrewBundle((prev) => ({ ...prev, fields: res.data }))
      showToast('Column order updated')
    } catch (err) {
      setCrewBundle((prev) => ({ ...prev, fields: prevFields }))
      showToast(err.message, 'error')
      throw err
    }
  }

  // ─── Workforce Row CRUD Handlers ───────────────────────────────────────────

  const handleQuickCreateRow = async (data = {}) => {
    try {
      const payload = dataToCrewPayload(data)
      if (!payload.name) {
        const msg = 'Person Name is required'
        showToast(msg, 'error')
        throw new Error(msg)
      }
      const res = await createCrewMember(payload)
      setCrewBundle((prev) => ({ ...prev, crew: [...(prev.crew || []), res.data] }))
      invalidateQueryCache('dashboard')
      showToast('Row added')
      return res.data
    } catch (err) {
      showToast(err.message, 'error')
      throw err
    }
  }

  const handleSaveRecordModal = async (data) => {
    if (editingRecord) {
      const payload = dataToCrewPayload(data, editingRecord.member?.customData || {})
      if (!payload.name) {
        throw new Error('Person Name is required')
      }
      const res = await updateCrewMember(editingRecord.id, payload)
      setCrewBundle((prev) => ({
        ...prev,
        crew: (prev.crew || []).map((m) => (m.id === editingRecord.id ? res.data : m)),
      }))
      invalidateQueryCache('dashboard')
      showToast('Entry updated')
    } else {
      const payload = dataToCrewPayload(data)
      if (!payload.name) {
        throw new Error('Person Name is required')
      }
      const res = await createCrewMember(payload)
      setCrewBundle((prev) => ({ ...prev, crew: [...(prev.crew || []), res.data] }))
      invalidateQueryCache('dashboard')
      showToast('Row added')
    }
  }

  const handleInlineUpdate = async (memberId, updatedData) => {
    const existingMember = crew.find((m) => m.id === memberId)
    if (!existingMember) return
    try {
      const payload = dataToCrewPayload(updatedData, existingMember.customData || {})
      if (payload.name !== undefined && !payload.name) {
        showToast('Person Name cannot be empty', 'error')
        return
      }
      const res = await updateCrewMember(memberId, payload)
      setCrewBundle((prev) => ({
        ...prev,
        crew: (prev.crew || []).map((m) => (m.id === memberId ? res.data : m)),
      }))
      invalidateQueryCache('dashboard')
    } catch (err) {
      showToast(err.message, 'error')
    }
  }

  const handleDuplicate = async (data) => {
    try {
      const payload = dataToCrewPayload(data)
      if (!payload.name) {
        showToast('Person Name is required', 'error')
        return
      }
      const res = await createCrewMember(payload)
      setCrewBundle((prev) => ({ ...prev, crew: [...(prev.crew || []), res.data] }))
      invalidateQueryCache('dashboard')
      showToast('Row duplicated')
    } catch (err) {
      showToast(err.message, 'error')
      throw err
    }
  }

  const handleDeleteWithUndo = async (rec) => {
    const snapshot = rec.member || crew.find((m) => m.id === rec.id)
    if (!snapshot) return
    setDeletingRecordId(rec.id)
    setCrewBundle((prev) => ({
      ...prev,
      crew: (prev.crew || []).filter((m) => m.id !== rec.id),
    }))
    try {
      await deleteCrewMember(rec.id)
      invalidateQueryCache('dashboard')
      showToast(`Removed "${snapshot.name}"`, {
        type: 'info',
        duration: 5500,
        actionLabel: 'Undo',
        onAction: async () => {
          try {
            const restored = await createCrewMember({
              name: snapshot.name,
              phone: snapshot.phone,
              vehicleMachine: snapshot.vehicleMachine,
              projectId: snapshot.projectId,
              wageRate: snapshot.wageRate,
              customData: snapshot.customData || {},
            })
            setCrewBundle((prev) => ({
              ...prev,
              crew: [...(prev.crew || []), restored.data],
            }))
            invalidateQueryCache('dashboard')
            showToast('Row restored')
          } catch (restoreErr) {
            showToast(restoreErr.message, 'error')
          }
        },
      })
    } catch (err) {
      setCrewBundle((prev) => ({
        ...prev,
        crew: [...(prev.crew || []), snapshot],
      }))
      showToast(err.message, 'error')
    } finally {
      setDeletingRecordId(null)
    }
  }

  const handleBulkAssignProject = async (nextProjVal, clearSelection) => {
    const selectedIds = bulkSelectedIdsRef.current
    if (!selectedIds.length) return
    const nextProjId = nextProjVal ? Number(nextProjVal) : null
    setBulkBusy(true)
    try {
      const results = await Promise.all(
        selectedIds.map((id) => updateCrewMember(id, { projectId: nextProjId }))
      )
      const byId = new Map(results.map((r) => [r.data.id, r.data]))
      setCrewBundle((prev) => ({
        ...prev,
        crew: (prev.crew || []).map((m) => byId.get(m.id) || m),
      }))
      clearSelection?.()
      invalidateQueryCache('dashboard')
      showToast(`Updated project for ${selectedIds.length} ${selectedIds.length === 1 ? 'person' : 'people'}`)
    } catch (err) {
      showToast(err.message, 'error')
    } finally {
      setBulkBusy(false)
    }
  }

  const bulkSelectedIdsRef = { current: [] }

  const handleConfirmBulkDelete = async () => {
    const targets = bulkDeleteConfirm?.records || []
    if (!targets.length) return
    setBulkBusy(true)
    try {
      const ids = targets.map((r) => r.id)
      await Promise.all(ids.map((id) => deleteCrewMember(id)))
      const deletedSet = new Set(ids)
      setCrewBundle((prev) => ({
        ...prev,
        crew: (prev.crew || []).filter((m) => !deletedSet.has(m.id)),
      }))
      bulkDeleteConfirm?.clearSelection?.()
      setBulkDeleteConfirm(null)
      invalidateQueryCache('dashboard')
      showToast(`Deleted ${ids.length} ${ids.length === 1 ? 'row' : 'rows'}`)
    } catch (err) {
      showToast(err.message, 'error')
    } finally {
      setBulkBusy(false)
    }
  }

  const handleImportCsv = async ({ rows, mappings, columnsToCreate }) => {
    let currentFields = [...effectiveFields]
    const createdColIdByIdx = {}

    for (const col of columnsToCreate) {
      const res = await createCrewField({
        name: col.name,
        fieldType: col.fieldType,
        options: [],
        formula: null,
        isRequired: false,
      })
      currentFields.push(res.data)
      createdColIdByIdx[col.colIdx] = res.data.id
    }

    if (columnsToCreate.length > 0) {
      setCrewBundle((prev) => ({ ...prev, fields: currentFields }))
    }

    const fMap = new Map(currentFields.map((f) => [String(f.id), f]))
    const createdPeople = []

    for (const row of rows) {
      const data = {}
      Object.entries(mappings).forEach(([idxStr, target]) => {
        const idx = Number(idxStr)
        const rawCell = row[idx] ?? ''
        if (target === '__skip' || target === '__entryDate' || rawCell === '') return
        const fieldId = target === '__create' ? String(createdColIdByIdx[idx]) : String(target)
        const f = fMap.get(fieldId)
        if (!f) return
        if (f.fieldType === 'checkbox') {
          data[fieldId] = /^(true|yes|1|y)$/i.test(String(rawCell).trim())
        } else {
          data[fieldId] = rawCell
        }
      })

      const nameField = currentFields.find((f) => f.builtinKey === 'name')
      if (!nameField || !String(data[String(nameField.id)] || '').trim()) continue

      const payload = {}
      const custom = {}
      for (const [k, v] of Object.entries(data)) {
        const f = fMap.get(k)
        if (!f) continue
        if (f.builtinKey === 'name') payload.name = String(v).trim()
        else if (f.builtinKey === 'phone') payload.phone = String(v).trim() || null
        else if (f.builtinKey === 'vehicle_machine') payload.vehicleMachine = String(v).trim() || null
        else if (f.builtinKey === 'project_id') {
          const matched = projects.find((p) => p.name.toLowerCase() === String(v).trim().toLowerCase())
          payload.projectId = matched ? matched.id : null
        } else if (f.builtinKey === 'wage_rate') {
          const n = parseNumericValue(v)
          payload.wageRate = n !== null && n >= 0 ? Math.round(n * 100) / 100 : null
        } else {
          custom[k] = v
        }
      }
      payload.customData = custom
      const created = await createCrewMember(payload)
      createdPeople.push(created.data)
    }

    if (createdPeople.length > 0) {
      setCrewBundle((prev) => ({
        ...prev,
        crew: [...(prev.crew || []), ...createdPeople],
      }))
      invalidateQueryCache('dashboard')
    }
    showToast(`Imported ${createdPeople.length} ${createdPeople.length === 1 ? 'person' : 'people'}`)
  }

  return (
    <div className="relative overflow-x-clip">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 lg:left-64 overflow-hidden -z-0">
        <div className="absolute -top-24 -left-16 w-96 h-96 rounded-full bg-amber-300/20 blur-3xl" />
        <div className="absolute top-1/4 -right-24 w-[28rem] h-[28rem] rounded-full bg-orange-200/15 blur-3xl" />
      </div>

      <div className="relative z-10 space-y-4 max-w-7xl mx-auto">
        {error && (
          <div className="flex items-start gap-3 p-4 rounded-2xl liquid-glass-surface border-red-200/80 text-red-700 text-sm">
            <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
            <div>
              <p className="font-semibold">Could not load workforce</p>
              <p className="text-xs mt-0.5 text-red-500">{error}</p>
            </div>
          </div>
        )}

        <div className="rounded-2xl liquid-glass-surface overflow-hidden">
          <RecordRegisterTable
            projectName="BuildLogic"
            section={workforceSection}
            records={filteredCrewRecords}
            loading={loading}
            allowDateGrouping={false}
            searchPlaceholder="Search name, phone, vehicle, project..."
            focusBlankRowSignal={focusNewRowSignal}
            toolbarLeftExtra={
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-36 sm:w-40">
                  <AnimatedDropdown
                    value={projectFilter}
                    onChange={setProjectFilter}
                    options={projectFilterOptions}
                    buttonClassName="h-9 rounded-xl text-xs"
                  />
                </div>
                <div className="w-32 sm:w-36">
                  <AnimatedDropdown
                    value={vehicleFilter}
                    onChange={setVehicleFilter}
                    options={vehicleFilterOptions}
                    buttonClassName="h-9 rounded-xl text-xs"
                  />
                </div>
                {(projectFilter !== 'all' || vehicleFilter !== 'all') && (
                  <button
                    type="button"
                    onClick={() => {
                      setProjectFilter('all')
                      setVehicleFilter('all')
                    }}
                    className="px-2.5 h-9 rounded-xl text-xs font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 transition-colors cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>
            }
            extraBulkActions={(selectedRecords, clearSelection) => {
              bulkSelectedIdsRef.current = selectedRecords.map((r) => r.id)
              return (
                <>
                  <div className="flex items-center gap-1.5">
                    <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
                    <div className="w-40">
                      <AnimatedDropdown
                        value=""
                        placeholder="Deploy to Project..."
                        options={projectOptions}
                        onChange={(val) => handleBulkAssignProject(val, clearSelection)}
                        buttonClassName="h-8 rounded-lg text-xs bg-white/10 border-white/15 text-zinc-100"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={postingWages}
                    onClick={async () => {
                      await handleLogWages(selectedRecords.map((r) => r.id))
                      clearSelection?.()
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#E08A1E] hover:bg-[#C97814] text-white font-semibold transition-colors disabled:opacity-50"
                  >
                    {postingWages ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <IndianRupee className="w-3.5 h-3.5" />}
                    <span>Post Wages</span>
                  </button>
                </>
              )
            }}
            extraRowActions={(rec) => {
              const m = rec.member
              if (!m || !m.projectId || !(Number(m.wageRate) > 0)) return null
              return (
                <button
                  type="button"
                  disabled={postingWages}
                  onClick={() => handleLogWages([m.id])}
                  className="p-1.5 rounded text-emerald-600 hover:bg-emerald-50 transition-colors cursor-pointer"
                  title={`Post ₹${m.wageRate} to ${m.projectName}`}
                >
                  <IndianRupee className="w-3.5 h-3.5" />
                </button>
              )
            }}
            onAddEntry={() => {
              setEditingRecord(null)
              setRecordModalOpen(true)
            }}
            onEditEntry={(rec) => {
              setEditingRecord(rec)
              setRecordModalOpen(true)
            }}
            onDuplicateRecord={(data) => handleDuplicate(data)}
            onQuickCreateRecord={(data) => handleQuickCreateRow(data)}
            onInlineUpdateRecord={handleInlineUpdate}
            onDeleteRecord={handleDeleteWithUndo}
            onBulkDeleteRecords={(selectedRecords) => {
              setBulkDeleteConfirm({
                records: selectedRecords,
                clearSelection: () => {},
              })
            }}
            onImportCsv={handleImportCsv}
            onAddColumn={handleAddField}
            onUpdateField={handleUpdateField}
            onDeleteField={handleDeleteField}
            onReorderFields={handleReorderFields}
            onCustomizeFields={(fieldId = null, formulaMode = false) => {
              setEditingFieldId(fieldId)
              setFieldBuilderFormulaMode(Boolean(formulaMode))
              setFieldBuilderOpen(true)
            }}
            deletingRecordId={deletingRecordId}
          />
        </div>
      </div>

      <CustomFieldBuilderModal
        open={fieldBuilderOpen}
        onClose={() => {
          setFieldBuilderOpen(false)
          setEditingFieldId(null)
          setFieldBuilderFormulaMode(false)
        }}
        section={workforceSection}
        records={allCrewRecords}
        initialEditFieldId={editingFieldId}
        initialFormulaMode={fieldBuilderFormulaMode}
        onAddField={handleAddField}
        onUpdateField={handleUpdateField}
        onDeleteField={handleDeleteField}
        onReorderFields={handleReorderFields}
      />

      <RecordFormModal
        open={recordModalOpen}
        onClose={() => setRecordModalOpen(false)}
        section={workforceSection}
        records={allCrewRecords}
        hideEntryDate={true}
        initialRecord={editingRecord}
        onSubmit={handleSaveRecordModal}
        onDuplicate={(data) => handleDuplicate(data)}
        onDelete={(rec) => {
          setRecordModalOpen(false)
          handleDeleteWithUndo(rec)
        }}
      />

      <ConfirmModal
        open={Boolean(bulkDeleteConfirm)}
        onClose={() => setBulkDeleteConfirm(null)}
        onConfirm={handleConfirmBulkDelete}
        title="Delete Workforce Rows"
        message={`Remove ${bulkDeleteConfirm?.records?.length || 0} selected ${
          bulkDeleteConfirm?.records?.length === 1 ? 'person' : 'people'
        } from Workforce?`}
        loading={bulkBusy}
      />
    </div>
  )
}
