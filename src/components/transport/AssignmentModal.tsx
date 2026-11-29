import React from 'react';
import { SchoolClass, Student, TransportAssignment, TransportBus, TransportStop } from '../../types';
import { formatCurrency, formatMonthName, getDaysInMonth, getCurrencyCode } from '../../utils/feeMath';
import { StudentAvatar } from '../StudentAvatar';
import { Bus, X, Search, Check, ChevronsUpDown, Repeat, ArrowRight } from 'lucide-react';
import { NumericInput } from '../NumericInput';

export interface AsgnFormData {
  studentId: string;
  busId: string;
  stopId: string;
  tripType: 'RoundTrip' | 'OneWay';
  daysCharged: number;
  discount: number;
  active: boolean;
}

interface AssignmentModalProps {
  show: boolean;
  onClose: () => void;
  editingAsgn: TransportAssignment | null;
  activeMonth: string;
  students: Student[];
  classes: SchoolClass[];
  transportAssignments: TransportAssignment[];
  buses: TransportBus[];
  stops: TransportStop[];
  asgnData: AsgnFormData;
  setAsgnData: React.Dispatch<React.SetStateAction<AsgnFormData>>;
  studentSearchQuery: string;
  setStudentSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  isStudentComboOpen: boolean;
  setIsStudentComboOpen: React.Dispatch<React.SetStateAction<boolean>>;
  studentComboRef: React.RefObject<HTMLDivElement>;
  onSelectStudent: (studentId: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  formError?: string;
}

export const AssignmentModal: React.FC<AssignmentModalProps> = ({
  show,
  onClose,
  editingAsgn,
  activeMonth,
  students,
  classes,
  transportAssignments,
  buses,
  stops,
  asgnData,
  setAsgnData,
  studentSearchQuery,
  setStudentSearchQuery,
  isStudentComboOpen,
  setIsStudentComboOpen,
  studentComboRef,
  onSelectStudent,
  onSubmit,
  formError,
}) => {
  if (!show) return null;

  const targetMonth = editingAsgn ? editingAsgn.month : activeMonth;
  const totalDaysInMonth = getDaysInMonth(targetMonth);
  const selectedStop = stops.find((s) => s.id === asgnData.stopId);
  const baseFare = selectedStop ? selectedStop.monthlyFare : 0;
  const discount = Math.max(0, Number(asgnData.discount) || 0);
  const baseDiscounted = Math.max(0, baseFare - discount);
  const daysAvailed = Math.min(Math.max(Number(asgnData.daysCharged) || 0, 0), totalDaysInMonth);
  const tripFactor = asgnData.tripType === 'OneWay' ? 0.5 : 1.0;
  const calculatedFare = baseDiscounted * (daysAvailed / totalDaysInMonth) * tripFactor;

  const missing = [
    !asgnData.studentId && 'a student',
    !asgnData.busId && 'a bus',
    !asgnData.stopId && 'a stop',
  ].filter(Boolean) as string[];

  const activeStudentsList = students.filter((s) => s.status === 'Active');
  const q = studentSearchQuery.toLowerCase().trim();
  const filteredStudents = activeStudentsList.filter((s) => {
    if (!q) return true;
    const cls = classes.find((c) => c.id === s.classId);
    return (
      s.name.toLowerCase().includes(q) ||
      s.regNo.toLowerCase().includes(q) ||
      (cls?.name && cls.name.toLowerCase().includes(q))
    );
  });

  const unassignedStudents = filteredStudents.filter(
    (s) =>
      !transportAssignments.some(
        (a) => a.studentId === s.id && a.month === targetMonth && a.id !== editingAsgn?.id
      )
  );

  const assignedStudents = filteredStudents.filter((s) =>
    transportAssignments.some(
      (a) => a.studentId === s.id && a.month === targetMonth && a.id !== editingAsgn?.id
    )
  );

  const selectedStudent = students.find((s) => s.id === asgnData.studentId);
  const selectedClass = classes.find((c) => c.id === selectedStudent?.classId);
  const isSelectedAssigned = selectedStudent
    ? transportAssignments.some(
        (a) => a.studentId === selectedStudent.id && a.month === targetMonth && a.id !== editingAsgn?.id
      )
    : false;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[92vh] shadow-2xl border border-slate-200 overflow-hidden flex flex-col animate-fadeIn">
        {/* Modal Header */}
        <div className="px-6 py-4 bg-white border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200/80 flex items-center justify-center text-teal-700 shrink-0">
              <Bus className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-900 leading-tight truncate">
                  {editingAsgn ? 'Edit Transport Assignment' : 'Assign Student Transport'}
                </h3>
                <span className="bg-teal-50 text-teal-800 border border-teal-200 text-[11px] font-bold px-2 py-0.5 rounded-full shrink-0 tabular-nums">
                  {targetMonth}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                Configure route, stop fare, trip type, and monthly proration
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-9 h-9 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="flex flex-col min-h-0 flex-1">
          {/* Scrollable Form Body */}
          <div className="p-6 overflow-y-auto custom-scrollbar grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
            {/* Left Column: Assignment Inputs */}
            <div className="md:col-span-7 space-y-5">
              {/* Student Grouped Combobox */}
              <div className="relative space-y-1.5" ref={studentComboRef}>
                <div className="flex items-baseline justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-800">
                    Student <span className="text-rose-500">*</span>
                  </label>
                  {selectedStudent && (
                    <span
                      className={`text-[11px] font-medium ${
                        isSelectedAssigned ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {isSelectedAssigned ? 'Already assigned — editing existing' : 'Not yet assigned'}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => !editingAsgn && setIsStudentComboOpen((prev) => !prev)}
                  disabled={!!editingAsgn}
                  className={`w-full min-h-[44px] flex items-center justify-between px-3 py-2 rounded-xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${
                    editingAsgn
                      ? 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                      : isStudentComboOpen
                      ? 'bg-white border-teal-500 ring-2 ring-teal-500/20 cursor-pointer'
                      : 'bg-slate-50 border-slate-200 hover:border-slate-300 hover:bg-white cursor-pointer'
                  }`}
                >
                  {selectedStudent ? (
                    <div className="flex items-center gap-2.5 min-w-0">
                      <StudentAvatar photoUrl={selectedStudent.photoUrl} name={selectedStudent.name} size="xs" />
                      <div className="min-w-0">
                        <span className="text-xs font-semibold text-slate-900 block truncate leading-tight">
                          {selectedStudent.name}
                        </span>
                        <span className="text-[11px] text-slate-500 block truncate leading-tight tabular-nums">
                          {selectedStudent.regNo}
                          <span aria-hidden="true" className="mx-1 text-slate-300">·</span>
                          {selectedClass?.name || 'Class'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-slate-500">
                      <Search className="w-4 h-4 text-slate-400 shrink-0" />
                      <span className="text-xs font-medium text-slate-600">
                        Select student by name, roll #, or class…
                      </span>
                    </div>
                  )}
                  {!editingAsgn && (
                    <ChevronsUpDown
                      className={`w-4 h-4 text-slate-400 shrink-0 ml-2 transition-transform duration-150 ${
                        isStudentComboOpen ? 'text-teal-600 rotate-180' : ''
                      }`}
                    />
                  )}
                </button>

                {/* Combobox Dropdown Popover */}
                {isStudentComboOpen && !editingAsgn && (
                  <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden animate-fadeIn">
                    <div className="p-2 border-b border-slate-100 bg-slate-50/80">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          autoFocus
                          placeholder="Search by name, roll # (e.g. 1001), class..."
                          value={studentSearchQuery}
                          onChange={(e) => setStudentSearchQuery(e.target.value)}
                          className="w-full h-9 pl-8 pr-8 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500"
                        />
                        {studentSearchQuery && (
                          <button
                            type="button"
                            onClick={() => setStudentSearchQuery('')}
                            aria-label="Clear search"
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="max-h-56 overflow-y-auto custom-scrollbar p-1.5 divide-y divide-slate-100">
                      {unassignedStudents.length === 0 && assignedStudents.length === 0 && (
                        <div className="p-4 text-center text-slate-400 text-xs">
                          No students {studentSearchQuery ? 'matching search' : 'available'}
                        </div>
                      )}

                      {unassignedStudents.map((s) => {
                        const cls = classes.find((c) => c.id === s.classId);
                        const isSelected = asgnData.studentId === s.id;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => {
                              onSelectStudent(s.id);
                              setIsStudentComboOpen(false);
                            }}
                            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer text-xs ${
                              isSelected ? 'bg-teal-50 text-teal-950' : 'hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <StudentAvatar photoUrl={s.photoUrl} name={s.name} size="xs" />
                              <div className="min-w-0">
                                <span className="font-semibold block truncate text-slate-900">{s.name}</span>
                                <span className="text-[11px] text-slate-500 tabular-nums">
                                  {s.regNo}
                                  <span aria-hidden="true" className="mx-1 text-slate-300">·</span>
                                  {cls?.name || 'No Class'}
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 ml-2">
                              <span className="text-[11px] font-medium text-emerald-700">Unassigned</span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-teal-600" />}
                            </div>
                          </button>
                        );
                      })}

                      {assignedStudents.map((s) => {
                        const cls = classes.find((c) => c.id === s.classId);
                        const isSelected = asgnData.studentId === s.id;
                        const currentAsgn = transportAssignments.find(
                          (a) => a.studentId === s.id && a.month === targetMonth && a.id !== editingAsgn?.id
                        );
                        const bus = buses.find((b) => b.id === currentAsgn?.busId);
                        const stop = stops.find((sp) => sp.id === currentAsgn?.stopId);

                        return (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => {
                              onSelectStudent(s.id);
                              setIsStudentComboOpen(false);
                            }}
                            className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer text-xs ${
                              isSelected ? 'bg-amber-50 text-amber-950' : 'hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <StudentAvatar photoUrl={s.photoUrl} name={s.name} size="xs" />
                              <div className="min-w-0">
                                <span className="font-semibold block truncate text-slate-900">{s.name}</span>
                                <span className="text-[11px] text-slate-500 block truncate tabular-nums">
                                  {s.regNo}
                                  <span aria-hidden="true" className="mx-1 text-slate-300">·</span>
                                  {cls?.name || 'Class'}
                                  <span aria-hidden="true" className="mx-1 text-slate-300">·</span>
                                  <span className="text-amber-700 font-medium">
                                    {bus?.busNumber || 'Bus'} ({stop?.name || 'Stop'})
                                  </span>
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 ml-2">
                              <span className="text-[11px] font-medium text-amber-700">Assigned</span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-amber-600" />}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Bus & Stop Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-800">
                    Bus <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={asgnData.busId}
                    onChange={(e) => setAsgnData({ ...asgnData, busId: e.target.value })}
                    className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 cursor-pointer transition-colors"
                  >
                    <option value="" disabled>Select bus…</option>
                    {buses.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.busNumber} — {b.routeName}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-800">
                    Stop &amp; Fare <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={asgnData.stopId}
                    onChange={(e) => setAsgnData({ ...asgnData, stopId: e.target.value })}
                    className="w-full h-10 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 cursor-pointer transition-colors tabular-nums"
                  >
                    <option value="" disabled>Select stop…</option>
                    {stops.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.name} ({formatCurrency(sp.monthlyFare)})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Trip Type */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-800">Trip Type</label>
                <div className="grid grid-cols-2 gap-2.5">
                  {([
                    ['RoundTrip', 'Round Trip', '1.0×', Repeat],
                    ['OneWay', 'One Way', '0.5×', ArrowRight],
                  ] as const).map(([val, text, factor, Icon]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setAsgnData({ ...asgnData, tripType: val })}
                      className={`h-10 px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-2 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${
                        asgnData.tripType === val
                          ? 'bg-teal-50 border-teal-500 text-teal-900 ring-1 ring-teal-500'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{text}</span>
                      <span className="text-[11px] font-mono tabular-nums font-bold text-slate-400">{factor}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Days Availed & Discount */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-800">
                    Days Availed <span className="text-rose-500">*</span>
                  </label>

                  <div className="h-10 flex items-center bg-slate-50 border border-slate-200 rounded-xl overflow-hidden focus-within:bg-white focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-500/20 transition-colors">
                    <NumericInput
                      aria-label="Days availed"
                      min="0"
                      max={totalDaysInMonth}
                      value={asgnData.daysCharged}
                      onWheel={(e) => (e.target as HTMLElement).blur()}
                      onChange={(e) =>
                        setAsgnData({
                          ...asgnData,
                          daysCharged: Math.min(Math.max(Number(e.target.value) || 0, 0), totalDaysInMonth),
                        })
                      }
                      className="w-full h-full px-3 font-mono tabular-nums font-bold text-xs text-slate-900 bg-transparent focus:outline-none"
                      placeholder="Days"
                    />
                    <span className="h-full px-2.5 inline-flex items-center text-[11px] font-medium text-slate-500 bg-slate-100/80 border-l border-slate-200 tabular-nums whitespace-nowrap select-none">
                      / {totalDaysInMonth}d
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-slate-800">
                    Discount ({getCurrencyCode()})
                  </label>
                  <div className="h-10 flex items-center bg-slate-50 border border-slate-200 rounded-xl overflow-hidden focus-within:bg-white focus-within:border-teal-500 focus-within:ring-2 focus-within:ring-teal-500/20 transition-colors">
                    <NumericInput
                      aria-label="Discount amount"
                      min="0"
                      value={asgnData.discount}
                      onWheel={(e) => (e.target as HTMLElement).blur()}
                      onChange={(e) =>
                        setAsgnData({
                          ...asgnData,
                          discount: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full h-full px-3 font-mono tabular-nums font-bold text-xs text-slate-900 bg-transparent focus:outline-none"
                      placeholder="0"
                    />
                    <span className="h-full px-2.5 inline-flex items-center text-[11px] font-medium text-slate-500 bg-slate-100/80 border-l border-slate-200 whitespace-nowrap select-none">
                      {getCurrencyCode()}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Fare Breakdown Ledger */}
            <div className="md:col-span-5 bg-slate-50/70 rounded-2xl border border-slate-200/80 p-5 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <h4 className="text-xs font-bold text-slate-900">Fare Breakdown</h4>

                <dl className="divide-y divide-slate-200/70 text-xs tabular-nums">
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-slate-600">Base Stop Fare</dt>
                    <dd className="font-semibold text-slate-900">{formatCurrency(baseFare)}</dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-slate-600">Discount</dt>
                    <dd className={`font-semibold ${discount > 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                      {discount > 0 ? formatCurrency(-discount) : formatCurrency(0)}
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-slate-600">Days Prorated</dt>
                    <dd className="font-semibold text-slate-900">
                      {daysAvailed}/{totalDaysInMonth}d
                    </dd>
                  </div>
                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <dt className="text-slate-600">Trip Factor</dt>
                    <dd className="font-semibold text-slate-900">
                      {asgnData.tripType === 'OneWay' ? '0.5× (One Way)' : '1.0× (Round Trip)'}
                    </dd>
                  </div>
                </dl>
              </div>

              <div className="pt-4 border-t border-slate-200 space-y-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">Effective Monthly Fare</span>
                  <span className="text-xl font-bold text-teal-700 tabular-nums tracking-tight">
                    {formatCurrency(calculatedFare)}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 font-mono tabular-nums leading-relaxed">
                  ({baseFare} − {discount}) × ({daysAvailed}/{totalDaysInMonth}) × {tripFactor} ={' '}
                  {formatCurrency(Math.round(calculatedFare))}
                </div>
              </div>
            </div>
          </div>

          {formError && (
            <div className="mx-6 mb-4 p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs font-medium">
              {formError}
            </div>
          )}

          {/* Modal Footer */}
          <div className="px-6 py-4 bg-slate-50/80 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
            <div className="text-xs text-slate-500 tabular-nums">
              {missing.length > 0 ? (
                <span className="text-amber-700 font-medium">Select {missing.join(', ')} to save</span>
              ) : (
                <span>
                  Billing month: <strong className="font-semibold text-slate-800">{formatMonthName(targetMonth)}</strong>
                </span>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="h-10 px-4 bg-white hover:bg-slate-50 active:bg-slate-100 border border-slate-200 hover:border-slate-300 rounded-xl text-xs font-semibold text-slate-700 transition-colors cursor-pointer shadow-2xs whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={missing.length > 0}
                className="h-10 px-5 bg-teal-600 hover:bg-teal-700 active:bg-teal-800 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-xl shadow-xs transition-colors cursor-pointer inline-flex items-center justify-center gap-2 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
              >
                <Check className="w-4 h-4 shrink-0" />
                <span>{editingAsgn ? 'Update Assignment' : 'Save Assignment'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
