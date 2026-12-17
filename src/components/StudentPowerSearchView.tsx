import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Edit2,
  History,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { useSortState, sortRows } from '../hooks/useTableSort';
import type { Student } from '../types';
import { downloadCsv } from '../utils/csv';
import {
  STUDENT_SEARCH_FIELD_GROUPS,
  STUDENT_SEARCH_FIELDS,
  buildClassLookup,
  buildFamilyLookup,
  filterStudentsByCriteria,
  getSearchFieldDef,
  getStudentFieldValue,
  type SearchCriterion,
  type StudentSearchCombineMode,
  type StudentSearchFieldKey,
  type StudentSearchMatchMode,
} from '../utils/studentPowerSearch';
import { RecordsPerPageSelector } from './RecordsPerPageSelector';
import { SortableTh } from './SortableTh';
import { StudentAvatar } from './StudentAvatar';
import { StudentDetailModal } from './StudentDetailModal';
import { StudentFeeLedger } from './StudentFeeLedger';
import { StudentFormModal } from './StudentFormModal';

interface StudentPowerSearchViewProps {
  onNavigateToLedger?: (studentId: string) => void;
}

/**
 * Quick-add field buttons ordered strictly as they occur in the Student Profile.
 */
const QUICK_FIELD_BUTTONS: { field: StudentSearchFieldKey; label: string }[] = [
  { field: 'name', label: 'Student Name' },
  { field: 'regNo', label: 'Reg #' },
  { field: 'className', label: 'Class' },
  { field: 'mobileNumber', label: 'Mobile Number' },
  { field: 'studentNationalId', label: "Student's National ID" },
  { field: 'address', label: 'Address' },
  { field: 'fatherNationalId', label: "Father's National ID" },
  { field: 'fatherName', label: 'Father Name' },
  { field: 'fatherPhone', label: 'Father Mobile No' },
  { field: 'motherNationalId', label: "Mother's National ID" },
  { field: 'motherName', label: 'Mother Name' },
  { field: 'motherPhone', label: 'Mother Mobile No' },
];

const CORE_DISPLAY_FIELDS = new Set<StudentSearchFieldKey>([
  'regNo',
  'name',
  'className',
  'fatherName',
  'fatherPhone',
  'motherName',
  'motherPhone',
  'status',
]);

const makeCriterionId = () => `crit-${Math.random().toString(36).slice(2, 9)}`;

const createCriterion = (field: StudentSearchFieldKey | '' = ''): SearchCriterion => ({
  id: makeCriterionId(),
  field,
  query: '',
  matchMode: 'contains',
});

function renderHighlighted(text: string, queries: string[]): React.ReactNode {
  if (!text) return <span className="text-slate-400">&mdash;</span>;
  const cleanQueries = Array.from(
    new Set(queries.map((q) => q.trim()).filter((q) => q.length > 0))
  );
  if (cleanQueries.length === 0) return text;

  const escaped = cleanQueries
    .sort((a, b) => b.length - a.length)
    .map((q) => q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(re);
  if (parts.length <= 1) return text;

  return parts.map((part, idx) => {
    const isHit = cleanQueries.some((q) => part.toLowerCase() === q.toLowerCase());
    return isHit ? (
      <mark key={idx} className="bg-amber-200/75 text-slate-900 rounded-xs px-0.5 font-semibold">
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    );
  });
}

function statusTextClass(status: Student['status']): string {
  switch (status) {
    case 'Active':
      return 'text-emerald-700 font-semibold';
    case 'Graduated':
      return 'text-indigo-700 font-semibold';
    case 'Withdrawn':
      return 'text-rose-700 font-semibold';
    case 'AutoDeactivated':
      return 'text-amber-700 font-semibold';
    default:
      return 'text-slate-600 font-medium';
  }
}

export const StudentPowerSearchView: React.FC<StudentPowerSearchViewProps> = ({
  onNavigateToLedger,
}) => {
  const { students, classes, families, hasPermission } = useApp();

  // Start with NO search fields auto-added so the operator chooses explicitly.
  const [criteria, setCriteria] = useState<SearchCriterion[]>([]);
  const [combineMode, setCombineMode] = useState<StudentSearchCombineMode>('all');
  const [statusScope, setStatusScope] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(25);
  const [copied, setCopied] = useState(false);

  const [detailStudent, setDetailStudent] = useState<Student | null>(null);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [viewLedgerStudentId, setViewLedgerStudentId] = useState<string | null>(null);

  const { sort, toggleSort } = useSortState({ key: 'regNo', dir: 'asc' });
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEscapeKey(() => {
    if (viewLedgerStudentId) setViewLedgerStudentId(null);
    else if (editingStudent) setEditingStudent(null);
    else if (detailStudent) setDetailStudent(null);
  }, !!(viewLedgerStudentId || editingStudent || detailStudent));

  const classMap = useMemo(() => buildClassLookup(classes), [classes]);
  const familyMap = useMemo(() => buildFamilyLookup(families), [families]);

  const scopedStudents = useMemo(() => {
    if (statusScope === 'all') return students;
    return students.filter((s) => s.status === statusScope);
  }, [students, statusScope]);

  const { activeCriteria, results: matchedStudents } = useMemo(
    () => filterStudentsByCriteria(scopedStudents, criteria, combineMode, classMap, familyMap),
    [scopedStudents, criteria, combineMode, classMap, familyMap]
  );

  // Additional searched fields not already shown in the core columns
  const extraSearchedFields = useMemo(() => {
    const seen = new Set<StudentSearchFieldKey>();
    const list: StudentSearchFieldKey[] = [];
    for (const c of activeCriteria) {
      if (CORE_DISPLAY_FIELDS.has(c.field) || seen.has(c.field)) continue;
      seen.add(c.field);
      list.push(c.field);
    }
    return list;
  }, [activeCriteria]);

  // Queries indexed by field for highlighting matched values in table cells
  const queriesByField = useMemo(() => {
    const map = new Map<StudentSearchFieldKey, string[]>();
    for (const c of activeCriteria) {
      if (c.matchMode === 'empty' || !c.query.trim()) continue;
      const arr = map.get(c.field) || [];
      arr.push(c.query.trim());
      map.set(c.field, arr);
    }
    return map;
  }, [activeCriteria]);

  const sortedResults = useMemo(() => {
    const accessors: Record<string, (s: Student) => string | number> = {
      regNo: (s) => s.regNo || '',
      name: (s) => s.name || '',
      className: (s) => classMap.get(s.classId) || '',
      fatherName: (s) => s.fatherName || '',
      motherName: (s) => s.motherName || '',
      status: (s) => s.status || '',
    };
    for (const field of extraSearchedFields) {
      accessors[`extra:${field}`] = (s) => getStudentFieldValue(s, field, classMap, familyMap);
    }
    return sortRows(matchedStudents, sort, accessors);
  }, [matchedStudents, sort, classMap, familyMap, extraSearchedFields]);

  const totalPages = Math.max(1, Math.ceil(sortedResults.length / Math.max(1, itemsPerPage)));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedResults = useMemo(() => {
    const start = (safePage - 1) * itemsPerPage;
    return sortedResults.slice(start, start + itemsPerPage);
  }, [sortedResults, safePage, itemsPerPage]);

  const updateCriterion = (id: string, patch: Partial<SearchCriterion>) => {
    setCriteria((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    setCurrentPage(1);
  };

  const addCriterion = (field: StudentSearchFieldKey | '' = '') => {
    const next = createCriterion(field);
    setCriteria((prev) => [...prev, next]);
    setCurrentPage(1);
    if (field) {
      setTimeout(() => inputRefs.current[next.id]?.focus(), 20);
    }
  };

  const handleQuickAddField = (field: StudentSearchFieldKey) => {
    const existingSameEmpty = criteria.find(
      (c) => c.field === field && c.matchMode !== 'empty' && !c.query.trim()
    );
    if (existingSameEmpty) {
      inputRefs.current[existingSameEmpty.id]?.focus();
      return;
    }
    const firstUnselected = criteria.find((c) => !c.field);
    if (firstUnselected) {
      updateCriterion(firstUnselected.id, { field });
      setTimeout(() => inputRefs.current[firstUnselected.id]?.focus(), 20);
      return;
    }
    addCriterion(field);
  };

  const removeCriterion = (id: string) => {
    setCriteria((prev) => prev.filter((c) => c.id !== id));
    setCurrentPage(1);
  };

  const resetAll = () => {
    setCriteria([]);
    setCombineMode('all');
    setStatusScope('all');
    setCurrentPage(1);
  };

  const hasChanges =
    criteria.length > 0 || combineMode !== 'all' || statusScope !== 'all';

  const datalistOptionsFor = (field: StudentSearchFieldKey | ''): string[] => {
    if (field === 'className') return classes.map((c) => c.name);
    if (field === 'status') return ['Active', 'Withdrawn', 'Graduated', 'Inactive', 'AutoDeactivated'];
    if (field === 'gender') return ['Male', 'Female'];
    if (field === 'family') {
      return families.map((f) => [f.familyNo, f.headName].filter(Boolean).join(' · '));
    }
    return [];
  };

  const buildExportMatrix = () => {
    const headers = [
      'Reg #',
      'Student #',
      'Student Name',
      'Class',
      'Father Name',
      'Father Mobile',
      'Mother Name',
      'Mother Mobile',
      ...extraSearchedFields.map((f) => getSearchFieldDef(f).label),
      'Status',
    ];
    const rows = sortedResults.map((s) => [
      s.regNo || '',
      s.studentNo || '',
      s.name || '',
      classMap.get(s.classId) || '',
      s.fatherName || '',
      s.fatherPhone || '',
      s.motherName || '',
      s.motherPhone || '',
      ...extraSearchedFields.map((f) => getStudentFieldValue(s, f, classMap, familyMap)),
      s.status || '',
    ]);
    return { headers, rows };
  };

  const handleExportCsv = () => {
    if (sortedResults.length === 0) return;
    const { headers, rows } = buildExportMatrix();
    const esc = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
    const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
    downloadCsv(`student_power_search_${new Date().toISOString().split('T')[0]}.csv`, csv);
  };

  const handleCopyResults = async () => {
    if (sortedResults.length === 0) return;
    const { headers, rows } = buildExportMatrix();
    const tsv = [
      headers.join('\t'),
      ...rows.map((r) => r.map((v) => String(v).replace(/[\t\r\n]+/g, ' ')).join('\t')),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(tsv);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore clipboard error */
    }
  };

  const renderFieldLabel = (field: StudentSearchFieldKey) => getSearchFieldDef(field).label;

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 tracking-tight">Power Student Search</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Add one or more specific student profile fields and enter a search value for each to narrow down exact records.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={resetAll}
            disabled={!hasChanges}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={sortedResults.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={handleCopyResults}
            disabled={sortedResults.length === 0}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 ${
              copied
                ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy Results'}</span>
          </button>
        </div>
      </div>

      {/* Criteria Builder Surface */}
      <section className="bg-white rounded-xl border border-slate-200">
        {/* Builder Toolbar */}
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold text-slate-700">Match Rule</span>
            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg border border-slate-200/80">
              <button
                type="button"
                onClick={() => {
                  setCombineMode('all');
                  setCurrentPage(1);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition cursor-pointer whitespace-nowrap shrink-0 ${
                  combineMode === 'all'
                    ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All selected fields (AND)
              </button>
              <button
                type="button"
                onClick={() => {
                  setCombineMode('any');
                  setCurrentPage(1);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition cursor-pointer whitespace-nowrap shrink-0 ${
                  combineMode === 'any'
                    ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Any selected field (OR)
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <label htmlFor="power-search-status-scope" className="text-slate-600 font-medium whitespace-nowrap">
              Status scope
            </label>
            <select
              id="power-search-status-scope"
              value={statusScope}
              onChange={(e) => {
                setStatusScope(e.target.value);
                setCurrentPage(1);
              }}
              className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:border-teal-500 cursor-pointer"
            >
              <option value="all">All Statuses</option>
              <option value="Active">Active Only</option>
              <option value="Withdrawn">Withdrawn</option>
              <option value="Graduated">Graduated</option>
              <option value="Inactive">Inactive</option>
              <option value="AutoDeactivated">Auto-Deactivated</option>
            </select>
          </div>
        </div>

        {/* Field Criterion Rows & Picker */}
        <div className="p-4 space-y-3">
          {criteria.length === 0 ? (
            <div className="py-3 text-xs text-slate-500">
              No profile fields selected yet. Choose a field from the dropdown or click a quick field below to start.
            </div>
          ) : (
            <div className="space-y-2.5">
              {criteria.map((c, idx) => {
                const def = c.field ? getSearchFieldDef(c.field) : null;
                const listId = `ps-datalist-${c.id}`;
                const options = datalistOptionsFor(c.field);
                const isEmptyMode = c.matchMode === 'empty';
                const inputDisabled = !c.field || isEmptyMode;

                return (
                  <div
                    key={c.id}
                    className="flex flex-col md:flex-row md:items-center gap-2"
                  >
                    <span className="hidden md:inline-block w-12 text-[11px] font-semibold text-slate-400 tabular-nums shrink-0">
                      {idx === 0 ? 'Where' : combineMode === 'all' ? 'AND' : 'OR'}
                    </span>

                    {/* Profile Field Selector */}
                    <select
                      aria-label={`Field ${idx + 1}`}
                      value={c.field}
                      onChange={(e) => {
                        const nextField = e.target.value as StudentSearchFieldKey | '';
                        updateCriterion(c.id, { field: nextField });
                        if (nextField) {
                          setTimeout(() => inputRefs.current[c.id]?.focus(), 20);
                        }
                      }}
                      className="md:w-64 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 cursor-pointer"
                    >
                      <option value="">-- Select profile field --</option>
                      {STUDENT_SEARCH_FIELD_GROUPS.map((group) => (
                        <optgroup key={group} label={group}>
                          {STUDENT_SEARCH_FIELDS.filter((f) => f.group === group).map((f) => (
                            <option key={f.key} value={f.key}>
                              {f.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>

                    {/* Match Mode Selector */}
                    <select
                      aria-label={`Match rule ${idx + 1}`}
                      value={c.matchMode}
                      disabled={!c.field}
                      onChange={(e) =>
                        updateCriterion(c.id, { matchMode: e.target.value as StudentSearchMatchMode })
                      }
                      className="md:w-36 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <option value="contains">Contains</option>
                      <option value="startsWith">Starts with</option>
                      <option value="exact">Exact match</option>
                      <option value="empty">Is empty</option>
                    </select>

                    {/* Search String Input */}
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        ref={(el) => {
                          inputRefs.current[c.id] = el;
                        }}
                        type="text"
                        list={options.length > 0 ? listId : undefined}
                        disabled={inputDisabled}
                        value={isEmptyMode ? '' : c.query}
                        onChange={(e) => updateCriterion(c.id, { query: e.target.value })}
                        placeholder={
                          !def
                            ? 'Select a profile field first...'
                            : isEmptyMode
                            ? `${def.label} is blank / not recorded`
                            : `Type ${def.label.toLowerCase()} (${def.placeholder})`
                        }
                        className="w-full pl-8 pr-8 py-2 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 disabled:bg-slate-50 disabled:text-slate-400"
                      />
                      {!inputDisabled && c.query && (
                        <button
                          type="button"
                          onClick={() => {
                            updateCriterion(c.id, { query: '' });
                            inputRefs.current[c.id]?.focus();
                          }}
                          title="Clear field text"
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {options.length > 0 && (
                        <datalist id={listId}>
                          {options.map((opt) => (
                            <option key={opt} value={opt} />
                          ))}
                        </datalist>
                      )}
                    </div>

                    {/* Remove Criterion Row */}
                    <button
                      type="button"
                      onClick={() => removeCriterion(c.id)}
                      title="Remove field row"
                      className="self-end md:self-auto p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg border border-transparent hover:border-rose-200 transition cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Add Field Controls & Profile-Ordered Quick Fields */}
          <div className="pt-2.5 border-t border-slate-100 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Add student profile field"
                value=""
                onChange={(e) => {
                  const chosen = e.target.value as StudentSearchFieldKey | '';
                  if (chosen) addCriterion(chosen);
                }}
                className="px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-teal-500/30 cursor-pointer"
              >
                <option value="" className="bg-white text-slate-900">
                  + Add field from student profile...
                </option>
                {STUDENT_SEARCH_FIELD_GROUPS.map((group) => (
                  <optgroup key={group} label={group} className="bg-white text-slate-900 font-bold">
                    {STUDENT_SEARCH_FIELDS.filter((f) => f.group === group).map((f) => (
                      <option key={f.key} value={f.key} className="bg-white text-slate-800 font-normal">
                        {f.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>

              <button
                type="button"
                onClick={() => addCriterion('')}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Blank Filter Row</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-slate-400 pr-1">Quick fields:</span>
              {QUICK_FIELD_BUTTONS.map((q) => (
                <button
                  key={q.field}
                  type="button"
                  onClick={() => handleQuickAddField(q.field)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  + {q.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Results Surface */}
      <section className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {/* Clean unboxed summary header */}
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-600">
            {activeCriteria.length === 0 ? (
              <span>
                <strong className="text-slate-900 tabular-nums">{scopedStudents.length}</strong> searchable student
                {scopedStudents.length === 1 ? '' : 's'}
                <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                <span>Add one or more profile fields above to search</span>
              </span>
            ) : (
              <span>
                <strong className="text-slate-900 tabular-nums">{sortedResults.length}</strong> matching student
                {sortedResults.length === 1 ? '' : 's'}
                <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                <span className="tabular-nums">{activeCriteria.length}</span> active{' '}
                {activeCriteria.length === 1 ? 'criterion' : 'criteria'} ({combineMode === 'all' ? 'AND' : 'OR'})
                {statusScope !== 'all' && (
                  <>
                    <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                    <span>Status: {statusScope}</span>
                  </>
                )}
              </span>
            )}
          </div>
        </div>

        {activeCriteria.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
              <Search className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900">Select profile fields to begin</h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Add any combination of fields from the student profile above—such as Student Name, Reg #, Class, Address, Father details, or Mother details—and enter the value to match.
            </p>
          </div>
        ) : sortedResults.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">No students match the current criteria</h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Try relaxing a match rule from Exact to Contains, switching to Any selected field (OR), or resetting the status scope.
            </p>
            <button
              type="button"
              onClick={resetAll}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Search</span>
            </button>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-slate-700 min-w-[820px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider select-none">
                  <tr>
                    <SortableTh label="Reg #" sortKey="regNo" sort={sort} onSort={toggleSort} />
                    <SortableTh label="Student Profile" sortKey="name" sort={sort} onSort={toggleSort} />
                    <SortableTh label="Class" sortKey="className" sort={sort} onSort={toggleSort} />
                    <SortableTh label="Father / Guardian" sortKey="fatherName" sort={sort} onSort={toggleSort} />
                    <SortableTh label="Mother" sortKey="motherName" sort={sort} onSort={toggleSort} />
                    {extraSearchedFields.map((field) => (
                      <SortableTh
                        key={field}
                        label={renderFieldLabel(field)}
                        sortKey={`extra:${field}`}
                        sort={sort}
                        onSort={toggleSort}
                      />
                    ))}
                    <SortableTh label="Status" sortKey="status" sort={sort} onSort={toggleSort} />
                    <th className="p-3 text-center whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedResults.map((s) => {
                    const className = classMap.get(s.classId) || 'Unassigned';
                    const nameQueries = queriesByField.get('name') || [];
                    const regQueries = queriesByField.get('regNo') || [];
                    const classQueries = queriesByField.get('className') || [];
                    const fatherQueries = queriesByField.get('fatherName') || [];
                    const fatherPhoneQueries = queriesByField.get('fatherPhone') || [];
                    const motherQueries = queriesByField.get('motherName') || [];
                    const motherPhoneQueries = queriesByField.get('motherPhone') || [];

                    return (
                      <tr key={s.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="p-3 whitespace-nowrap font-mono tabular-nums font-semibold text-slate-800">
                          {renderHighlighted(s.regNo, regQueries)}
                        </td>

                        <td className="p-3">
                          <div className="flex items-center gap-2.5 min-w-[180px]">
                            <StudentAvatar photoUrl={s.photoUrl} name={s.name} size="sm" />
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => setDetailStudent(s)}
                                className="font-semibold text-slate-900 hover:text-teal-700 hover:underline text-left cursor-pointer truncate max-w-[190px] block"
                              >
                                {renderHighlighted(s.name, nameQueries)}
                              </button>
                              <div className="text-[11px] text-slate-500 tabular-nums truncate">
                                {[s.gender, s.dob].filter(Boolean).join(' · ') || 'DOB N/A'}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="p-3 whitespace-nowrap text-slate-800 font-medium">
                          {renderHighlighted(className, classQueries)}
                        </td>

                        <td className="p-3">
                          <div className="min-w-[140px]">
                            <div className="font-medium text-slate-900 truncate max-w-[180px]">
                              {renderHighlighted(s.fatherName, fatherQueries)}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums truncate">
                              {s.fatherPhone ? renderHighlighted(s.fatherPhone, fatherPhoneQueries) : 'No phone'}
                            </div>
                          </div>
                        </td>

                        <td className="p-3">
                          <div className="min-w-[140px]">
                            <div className="font-medium text-slate-900 truncate max-w-[180px]">
                              {s.motherName ? (
                                renderHighlighted(s.motherName, motherQueries)
                              ) : (
                                <span className="text-slate-400">Not recorded</span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums truncate">
                              {s.motherPhone ? renderHighlighted(s.motherPhone, motherPhoneQueries) : 'No phone'}
                            </div>
                          </div>
                        </td>

                        {extraSearchedFields.map((field) => {
                          const val = getStudentFieldValue(s, field, classMap, familyMap);
                          const qs = queriesByField.get(field) || [];
                          return (
                            <td key={field} className="p-3 max-w-[220px]">
                              <div className="truncate text-slate-800 tabular-nums" title={val || undefined}>
                                {val ? renderHighlighted(val, qs) : <span className="text-slate-400">&mdash;</span>}
                              </div>
                            </td>
                          );
                        })}

                        <td className={`p-3 whitespace-nowrap ${statusTextClass(s.status)}`}>
                          {s.status}
                        </td>

                        <td className="p-2 text-center whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                if (onNavigateToLedger) onNavigateToLedger(s.id);
                                else setViewLedgerStudentId(s.id);
                              }}
                              title="View Fee Collections & Ledger"
                              className="p-1.5 text-slate-500 hover:text-teal-700 hover:bg-teal-50 rounded-lg transition cursor-pointer"
                            >
                              <History className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDetailStudent(s)}
                              title="View Full Profile"
                              className="p-1.5 text-slate-500 hover:text-teal-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                            >
                              <User className="w-3.5 h-3.5" />
                            </button>
                            {hasPermission('students.manage') && (
                              <button
                                type="button"
                                onClick={() => setEditingStudent(s)}
                                title="Edit Student"
                                className="p-1.5 text-slate-500 hover:text-indigo-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination Bar */}
            <div className="p-3.5 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
              <div className="flex items-center gap-3">
                <RecordsPerPageSelector
                  value={itemsPerPage}
                  onChange={(nextSize) => {
                    setItemsPerPage(nextSize);
                    setCurrentPage(1);
                  }}
                  totalRecords={sortedResults.length}
                  presetOptions={[25, 50, 100]}
                  idPrefix="power-search-per-page"
                />
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="tabular-nums">
                  Total: <strong className="text-slate-900">{sortedResults.length}</strong> students
                </span>
              </div>

              <div className="flex items-center gap-1.5 tabular-nums">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={safePage === 1}
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                  title="Previous Page"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-2 font-medium">
                  Page {safePage} of {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safePage === totalPages}
                  className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
                  title="Next Page"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Full 5-Section Profile Modal */}
      {detailStudent && (
        <StudentDetailModal
          student={detailStudent}
          onClose={() => setDetailStudent(null)}
          onEdit={(st) => {
            setDetailStudent(null);
            setEditingStudent(st);
          }}
          onViewLedger={(studentId) => {
            setDetailStudent(null);
            if (onNavigateToLedger) onNavigateToLedger(studentId);
            else setViewLedgerStudentId(studentId);
          }}
        />
      )}

      {/* Edit Student Modal */}
      {editingStudent && (
        <StudentFormModal
          student={editingStudent}
          onClose={() => setEditingStudent(null)}
          onSuccess={() => setEditingStudent(null)}
        />
      )}

      {/* Fallback Fee Ledger Modal */}
      {viewLedgerStudentId && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
          <div className="bg-slate-100 rounded-2xl max-w-5xl w-full p-4 sm:p-6 shadow-2xl space-y-4 my-6 border border-slate-200">
            <div className="flex items-center justify-between bg-white p-4 rounded-xl border border-slate-200">
              <div className="flex items-center gap-2">
                <History className="w-5 h-5 text-teal-700" />
                <div>
                  <h3 className="text-base font-bold text-slate-900">Student Fee Collections & Ledger</h3>
                  <p className="text-xs text-slate-500">
                    Billing, payment records, and account statement.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewLedgerStudentId(null)}
                className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl transition cursor-pointer"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <StudentFeeLedger
              initialStudentId={viewLedgerStudentId}
              inModal
              onClose={() => setViewLedgerStudentId(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
};
