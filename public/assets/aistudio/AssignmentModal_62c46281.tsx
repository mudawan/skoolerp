import React from 'react';
import { SchoolClass, Student, TransportAssignment, TransportBus, TransportStop } from '../../types';
import { formatCurrency, getDaysInMonth, getCurrencyCode } from '../../utils/feeMath';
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
  const missing = [
    !asgnData.studentId && 'a student',
    !asgnData.busId && 'a bus',
    !asgnData.stopId && 'a stop',
  ].filter(Boolean) as string[];

  const targetMonth = editingAsgn ? editingAsgn.month : activeMonth;
  const totalDaysInMonth = getDaysInMonth(targetMonth);
  const selectedStop = stops.find((sp) => sp.id === asgnData.stopId);
  const baseFare = selectedStop ? selectedStop.monthlyFare : 0;
  const discount = Math.max(0, Number(asgnData.discount) || 0);
  const baseDiscounted = Math.max(0, baseFare - discount);
  const daysAvailed = Math.min(Math.max(Number(asgnData.daysCharged) || 0, 0), totalDaysInMonth);
  const tripFactor = asgnData.tripType === 'OneWay' ? 0.5 : 1.0;
  const calculatedFare = baseDiscounted * (daysAvailed / totalDaysInMonth) * tripFactor;

  const label = 'block text-xs font-semibold text-slate-700 mb-1.5';
  const field =
    'w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 font-medium hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500/20 focus:border-teal-500 transition';
  const chip = (active: boolean) =>
    `px-3 py-1.5 rounded-lg border text-xs font-bold transition cursor-pointer ${
      active ? 'bg-teal-600 text-white border-teal-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
    }`;
  const section = 'text-[11px] font-bold uppercase tracking-wider text-slate-400';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[calc(100vh-2rem)] shadow-2xl border border-slate-200 overflow-hidden flex flex-col animate-fadeIn">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-teal-100 flex items-center justify-center text-teal-700 shrink-0">
              <Bus className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-900 leading-tight">
                  {editingAsgn ? 'Edit Transport Assignment' : 'Assign Student Transport'}
                </h3>
                <span className="bg-teal-50 text-teal-800 border border-teal-200 text-[11px] font-bold px-2 py-0.5 rounded-full">
                  {targetMonth}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">Choose the student, route and days; the monthly fare is worked out for you.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Close"
            className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="flex flex-col min-h-0">
          <div className="grid grid-cols-1 md:grid-cols-5 flex-1 min-h-0 overflow-y-auto">
            {/* Left: what to enter */}
            <div className="md:col-span-3 p-6 space-y-6">
              <div className="space-y-3">
                <h4 className={section}>Student</h4>
                <div className="space-y-3.5">
              {/* Student Grouped Combobox */}
              {(() => {
                const targetMonth = editingAsgn ? editingAsgn.month : activeMonth;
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

                const assignedStudents = filteredStudents.filter(
                  (s) =>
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
                  <div className="relative space-y-1.5" ref={studentComboRef}>
                    <div className="flex items-center justify-between">
                      <label className="block font-semibold text-slate-700">Student <span className="text-rose-500">*</span></label>
                      {selectedStudent && (
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                            isSelectedAssigned
                              ? 'bg-amber-50 text-amber-900 border-amber-200'
                              : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          }`}
                        >
                          {isSelectedAssigned ? 'Assigned' : 'Unassigned'}
                        </span>
                      )}
                    </div>

                    {/* Combobox Trigger Button */}
                    <button
                      type="button"
                      onClick={() => !editingAsgn && setIsStudentComboOpen((prev) => !prev)}
                      disabled={!!editingAsgn}
                      className={`w-full flex items-center justify-between px-3 py-2.5 bg-white border rounded-xl text-left transition cursor-pointer shadow-2xs ${
                        editingAsgn
                          ? 'border-slate-200 opacity-80 cursor-not-allowed bg-slate-100'
                          : isStudentComboOpen
                          ? 'border-teal-500 ring-2 ring-teal-500/20 bg-white'
                          : 'border-slate-200 hover:border-teal-400 hover:bg-white'
                      }`}
                    >
                      {selectedStudent ? (
                        <div className="flex items-center gap-2 min-w-0">
                          <StudentAvatar photoUrl={selectedStudent.photoUrl} name={selectedStudent.name} size="xs" />
                          <div className="truncate">
                            <span className="font-bold text-slate-900 block truncate leading-tight">
                              {selectedStudent.name}
                            </span>
                            <span className="text-[10px] text-slate-500 leading-tight">
                              {selectedStudent.regNo} &bull; {selectedClass?.name || 'Class'}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 text-slate-500 py-0.5">
                          <Search className="w-4 h-4 text-teal-600 shrink-0" />
                          <span className="text-xs font-medium text-slate-600">
                            Select student here...
                          </span>
                        </div>
                      )}
                      {!editingAsgn && (
                        <ChevronsUpDown
                          className={`w-4 h-4 text-slate-400 shrink-0 ml-1 transition-transform duration-200 ${
                            isStudentComboOpen ? 'text-teal-600 rotate-180' : ''
                          }`}
                        />
                      )}
                    </button>

                    {/* Combobox Dropdown Popover */}
                    {isStudentComboOpen && !editingAsgn && (
                      <div className="absolute left-0 right-0 top-full mt-1 z-50 bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden animate-fadeIn">
                        {/* Search Input Box */}
                        <div className="p-2 border-b border-slate-100 bg-slate-50/80">
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="text"
                              autoFocus
                              placeholder="Search by name, roll # (e.g. 1001), class..."
                              value={studentSearchQuery}
                              onChange={(e) => setStudentSearchQuery(e.target.value)}
                              className="w-full pl-8 pr-7 py-1.5 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-teal-500 shadow-2xs"
                            />
                            {studentSearchQuery && (
                              <button
                                type="button"
                                onClick={() => setStudentSearchQuery('')}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Grouped Options List */}
                        <div className="max-h-48 overflow-y-auto scroll-smooth p-1 divide-y divide-slate-100">
                          {unassignedStudents.length === 0 && assignedStudents.length === 0 && (
                            <div className="p-2 text-center text-slate-400 text-[11px] italic">
                              No students {studentSearchQuery ? 'matching search' : 'available'}
                            </div>
                          )}
                          {unassignedStudents.length === 0 ? null : (
                            unassignedStudents.map((s) => {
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
                                  className={`w-full flex items-center justify-between p-2 rounded-lg text-left transition cursor-pointer text-xs ${
                                    isSelected
                                      ? 'bg-teal-50 border border-teal-300 font-bold text-teal-950 shadow-2xs'
                                      : 'hover:bg-slate-50 text-slate-700'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <StudentAvatar photoUrl={s.photoUrl} name={s.name} size="xs" />
                                    <div className="truncate">
                                      <span className="font-semibold block truncate text-slate-900">{s.name}</span>
                                      <span className="text-[10px] text-slate-500">
                                        {s.regNo} &bull; {cls?.name || 'No Class'}
                                      </span>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0 ml-2">
                                    <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] px-1.5 py-0.5 rounded font-medium">
                                      Unassigned
                                    </span>
                                    {isSelected && <Check className="w-3.5 h-3.5 text-teal-600 ml-1" />}
                                  </div>
                                </button>
                              );
                            })
                          )}

                          {unassignedStudents.length > 0 && assignedStudents.length > 0 && (
                            <div className="my-1 border-t border-slate-200" />
                          )}
                          {assignedStudents.length === 0 ? null : (
                            assignedStudents.map((s) => {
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
                                  className={`w-full flex items-center justify-between p-2 rounded-lg text-left transition cursor-pointer text-xs ${
                                    isSelected
                                      ? 'bg-amber-50 border border-amber-300 font-bold text-amber-950 shadow-2xs'
                                      : 'hover:bg-slate-50 text-slate-700'
                                  }`}
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <StudentAvatar photoUrl={s.photoUrl} name={s.name} size="xs" />
                                    <div className="truncate">
                                      <span className="font-semibold block truncate text-slate-900">{s.name}</span>
                                      <span className="text-[10px] text-slate-500">
                                        {s.regNo} &bull; {cls?.name || 'Class'} &bull;{' '}
                                        <span className="text-amber-700 font-medium">
                                          {bus?.busNumber || 'Bus'} ({stop?.name || 'Stop'})
                                        </span>
                                      </span>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0 ml-2">
                                    <span className="bg-amber-50 text-amber-700 border border-amber-200 text-[10px] px-1.5 py-0.5 rounded font-medium">
                                      Assigned
                                    </span>
                                    {isSelected && <Check className="w-3.5 h-3.5 text-amber-600 ml-1" />}
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

                </div>
              </div>

              <div className="space-y-3">
                <h4 className={section}>Route</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={label}>Bus <span className="text-rose-500">*</span></label>
                    <select
                      value={asgnData.busId}
                      onChange={(e) => setAsgnData({ ...asgnData, busId: e.target.value })}
                      className={field}
                    >
                      <option value="" disabled>Select bus…</option>
                      {buses.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.busNumber} - {b.routeName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={label}>Stop &amp; fare <span className="text-rose-500">*</span></label>
                    <select
                      value={asgnData.stopId}
                      onChange={(e) => setAsgnData({ ...asgnData, stopId: e.target.value })}
                      className={field}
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
                <div>
                  <label className={label}>Trip type</label>
                  <div className="grid grid-cols-2 gap-2">
                    {([
                      ['RoundTrip', 'Round trip', '1.0×', Repeat],
                      ['OneWay', 'One way', '0.5×', ArrowRight],
                    ] as const).map(([val, text, factor, Icon]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setAsgnData({ ...asgnData, tripType: val })}
                        className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-sm font-semibold transition cursor-pointer ${
                          asgnData.tripType === val
                            ? 'bg-teal-50 border-teal-500 text-teal-900 ring-1 ring-teal-500'
                            : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        {text} <span className="text-xs font-bold text-slate-400">{factor}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <h4 className={section}>Days &amp; discount</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={label}>
                      Days availed <span className="text-rose-500">*</span>
                      <span className="font-normal text-slate-400"> (max {totalDaysInMonth})</span>
                    </label>
                    <NumericInput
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
                      className={`${field} font-bold`}
                      placeholder="Days"
                    />
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      <button type="button" onClick={() => setAsgnData({ ...asgnData, daysCharged: totalDaysInMonth })} className={chip(asgnData.daysCharged === totalDaysInMonth)}>
                        Full ({totalDaysInMonth})
                      </button>
                      <button type="button" onClick={() => setAsgnData({ ...asgnData, daysCharged: Math.round(totalDaysInMonth / 2) })} className={chip(asgnData.daysCharged === Math.round(totalDaysInMonth / 2))}>
                        Half ({Math.round(totalDaysInMonth / 2)})
                      </button>
                      <button type="button" onClick={() => setAsgnData({ ...asgnData, daysCharged: 0 })} className={chip(asgnData.daysCharged === 0)}>
                        0
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className={label}>Discount ({getCurrencyCode()})</label>
                    <NumericInput
                      min="0"
                      value={asgnData.discount}
                      onWheel={(e) => (e.target as HTMLElement).blur()}
                      onChange={(e) =>
                        setAsgnData({
                          ...asgnData,
                          discount: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className={`${field} font-bold`}
                      placeholder="0"
                    />
                    <p className="text-xs text-slate-400 mt-2">Taken off the stop fare before the days are applied.</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Right: the live fare, in plain lines */}
            <div className="md:col-span-2 bg-slate-50 border-t md:border-t-0 md:border-l border-slate-200 p-6 flex flex-col">
              <h4 className={section}>Fare summary</h4>
              <dl className="mt-4 space-y-3 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Stop fare</dt>
                  <dd className="font-semibold text-slate-900">{formatCurrency(baseFare)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Discount</dt>
                  <dd className={`font-semibold ${discount > 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                    {discount > 0 ? formatCurrency(-discount) : formatCurrency(0)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Days charged</dt>
                  <dd className="font-semibold text-slate-900">
                    {daysAvailed} of {totalDaysInMonth} ({((daysAvailed / totalDaysInMonth) * 100).toFixed(0)}%)
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500">Trip factor</dt>
                  <dd className="font-semibold text-slate-900">{asgnData.tripType === 'OneWay' ? '0.5×' : '1.0×'}</dd>
                </div>
              </dl>

              <div className="mt-5 pt-5 border-t border-slate-200">
                <div className="text-xs font-semibold text-slate-500">Effective monthly fare</div>
                <div className="text-3xl font-extrabold text-teal-700 mt-1">{formatCurrency(calculatedFare)}</div>
                <div className="mt-2 text-[11px] text-slate-400 font-mono leading-relaxed">
                  ({baseFare} − {discount}) × ({daysAvailed}/{totalDaysInMonth}) × {tripFactor} = {formatCurrency(Math.round(calculatedFare))}
                </div>
              </div>
            </div>
          </div>

          {formError && (
            <div className="mx-6 mt-3 p-2.5 bg-rose-50 border border-rose-200 rounded-lg text-rose-700 text-xs font-medium">{formError}</div>
          )}

          {/* Footer */}
          <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
            <span className="text-xs text-slate-500">{missing.length > 0 ? `Select ${missing.join(', ')} to continue.` : ''}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-slate-200 text-slate-600 rounded-xl hover:bg-slate-100 transition cursor-pointer font-semibold text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={missing.length > 0}
                className="px-5 py-2 bg-teal-600 hover:bg-teal-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white font-bold rounded-xl shadow-xs transition cursor-pointer flex items-center gap-1.5 text-xs"
              >
                <Check className="w-4 h-4" />
                <span>{editingAsgn ? 'Update Assignment' : 'Save Assignment'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
