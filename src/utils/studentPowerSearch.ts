import type { Family, SchoolClass, Student } from '../types';

export type StudentSearchFieldGroup =
  | '1. Basic Information'
  | '2. Other Information'
  | "3. Father's / Guardian's Information"
  | "4. Mother's Information"
  | '5. Documents Upload';

export type StudentSearchFieldKey =
  | 'name'
  | 'regNo'
  | 'studentNo'
  | 'admissionDate'
  | 'firstBillingMonth'
  | 'attendanceStartDate'
  | 'className'
  | 'monthlyDiscount'
  | 'mobileNumber'
  | 'status'
  | 'notes'
  | 'dob'
  | 'gender'
  | 'studentNationalId'
  | 'family'
  | 'address'
  | 'fatherNationalId'
  | 'fatherName'
  | 'fatherPhone'
  | 'fatherOccupation'
  | 'motherNationalId'
  | 'motherName'
  | 'motherPhone'
  | 'document1Name'
  | 'document2Name'
  | 'document3Name';

export type StudentSearchMatchMode = 'contains' | 'startsWith' | 'exact' | 'empty';
export type StudentSearchCombineMode = 'all' | 'any';

export interface StudentSearchFieldDef {
  key: StudentSearchFieldKey;
  label: string;
  group: StudentSearchFieldGroup;
  placeholder: string;
  /** Strip dashes/spaces as a fallback match for phones and national IDs. */
  normalizePunctuation?: boolean;
}

export interface SearchCriterion {
  id: string;
  field: StudentSearchFieldKey | '';
  query: string;
  matchMode: StudentSearchMatchMode;
}

export const STUDENT_SEARCH_FIELD_GROUPS: StudentSearchFieldGroup[] = [
  '1. Basic Information',
  '2. Other Information',
  "3. Father's / Guardian's Information",
  "4. Mother's Information",
  '5. Documents Upload',
];

/**
 * Ordered strictly as the fields occur across the 5 sections of the Student Profile.
 */
export const STUDENT_SEARCH_FIELDS: StudentSearchFieldDef[] = [
  // 1. Basic Information
  { key: 'name', label: 'Student Name', group: '1. Basic Information', placeholder: 'e.g. Ayesha Khan' },
  { key: 'regNo', label: 'Reg #', group: '1. Basic Information', placeholder: 'e.g. 1042 or BISE-12' },
  { key: 'studentNo', label: 'Student #', group: '1. Basic Information', placeholder: 'e.g. STU-001' },
  { key: 'admissionDate', label: 'Date of Admission', group: '1. Basic Information', placeholder: 'e.g. 2025-08-15' },
  { key: 'firstBillingMonth', label: 'First Fee Billing Month', group: '1. Basic Information', placeholder: 'e.g. 2026-01' },
  { key: 'attendanceStartDate', label: 'Attendance Starts From', group: '1. Basic Information', placeholder: 'e.g. 2026-02-01' },
  { key: 'className', label: 'Class', group: '1. Basic Information', placeholder: 'e.g. Grade 5' },
  { key: 'monthlyDiscount', label: 'Discount in Fee', group: '1. Basic Information', placeholder: 'e.g. 500' },
  {
    key: 'mobileNumber',
    label: 'Mobile Number',
    group: '1. Basic Information',
    placeholder: 'e.g. 0300-1234567',
    normalizePunctuation: true,
  },
  { key: 'status', label: 'Status', group: '1. Basic Information', placeholder: 'Active, Withdrawn, Graduated...' },
  { key: 'notes', label: 'Other Notes', group: '1. Basic Information', placeholder: 'Keywords in notes...' },

  // 2. Other Information
  { key: 'dob', label: 'Date of Birth', group: '2. Other Information', placeholder: 'e.g. 2015-04' },
  { key: 'gender', label: 'Gender', group: '2. Other Information', placeholder: 'Male or Female' },
  {
    key: 'studentNationalId',
    label: "Student's National ID",
    group: '2. Other Information',
    placeholder: 'e.g. 42101-1234567-1',
    normalizePunctuation: true,
  },
  { key: 'family', label: 'Family', group: '2. Other Information', placeholder: 'e.g. FAM-012 or head name' },
  { key: 'address', label: 'Address', group: '2. Other Information', placeholder: 'House #, street, city...' },

  // 3. Father's / Guardian's Information
  {
    key: 'fatherNationalId',
    label: "Father's National ID",
    group: "3. Father's / Guardian's Information",
    placeholder: 'e.g. 42101-9876543-1',
    normalizePunctuation: true,
  },
  { key: 'fatherName', label: 'Father Name', group: "3. Father's / Guardian's Information", placeholder: 'e.g. Muhammad Tariq' },
  {
    key: 'fatherPhone',
    label: 'Father Mobile No',
    group: "3. Father's / Guardian's Information",
    placeholder: 'e.g. 0321-7654321',
    normalizePunctuation: true,
  },
  {
    key: 'fatherOccupation',
    label: 'Father Occupation',
    group: "3. Father's / Guardian's Information",
    placeholder: 'e.g. Engineer',
  },

  // 4. Mother's Information
  {
    key: 'motherNationalId',
    label: "Mother's National ID",
    group: "4. Mother's Information",
    placeholder: 'e.g. 42101-5555555-2',
    normalizePunctuation: true,
  },
  { key: 'motherName', label: 'Mother Name', group: "4. Mother's Information", placeholder: 'e.g. Sadia Begum' },
  {
    key: 'motherPhone',
    label: 'Mother Mobile No',
    group: "4. Mother's Information",
    placeholder: 'e.g. 0333-1112233',
    normalizePunctuation: true,
  },

  // 5. Documents Upload
  { key: 'document1Name', label: 'Document 1 Name', group: '5. Documents Upload', placeholder: 'e.g. Birth Certificate' },
  { key: 'document2Name', label: 'Document 2 Name', group: '5. Documents Upload', placeholder: 'e.g. Leaving Certificate' },
  { key: 'document3Name', label: 'Document 3 Name', group: '5. Documents Upload', placeholder: 'e.g. Photo / ID copy' },
];

const FIELD_DEF_MAP = new Map<StudentSearchFieldKey, StudentSearchFieldDef>(
  STUDENT_SEARCH_FIELDS.map((f) => [f.key, f])
);

export function getSearchFieldDef(field: StudentSearchFieldKey): StudentSearchFieldDef {
  return FIELD_DEF_MAP.get(field) || STUDENT_SEARCH_FIELDS[0];
}

export function buildClassLookup(classes: Pick<SchoolClass, 'id' | 'name'>[]): Map<string, string> {
  return new Map(classes.map((c) => [c.id, c.name]));
}

export function buildFamilyLookup(families: Pick<Family, 'id' | 'familyNo' | 'headName'>[]): Map<string, string> {
  return new Map(
    families.map((f) => [f.id, [f.familyNo, f.headName].filter(Boolean).join(' · ')])
  );
}

export function getStudentFieldValue(
  student: Student,
  field: StudentSearchFieldKey,
  classMap: Map<string, string>,
  familyMap: Map<string, string>
): string {
  switch (field) {
    case 'name':
      return student.name || '';
    case 'regNo':
      return student.regNo || '';
    case 'studentNo':
      return student.studentNo || '';
    case 'admissionDate':
      return student.admissionDate || '';
    case 'firstBillingMonth':
      return student.firstBillingMonth || '';
    case 'attendanceStartDate':
      return student.attendanceStartDate || '';
    case 'className':
      return classMap.get(student.classId) || '';
    case 'monthlyDiscount':
      return student.monthlyDiscount !== undefined && student.monthlyDiscount !== null
        ? String(student.monthlyDiscount)
        : '';
    case 'mobileNumber':
      return student.mobileNumber || '';
    case 'status':
      return student.status || '';
    case 'notes':
      return student.notes || '';
    case 'dob':
      return student.dob || '';
    case 'gender':
      return student.gender || '';
    case 'studentNationalId':
      return student.studentNationalId || '';
    case 'family':
      return student.familyId ? familyMap.get(student.familyId) || '' : '';
    case 'address':
      return student.address || '';
    case 'fatherNationalId':
      return student.fatherNationalId || '';
    case 'fatherName':
      return student.fatherName || '';
    case 'fatherPhone':
      return student.fatherPhone || '';
    case 'fatherOccupation':
      return student.fatherOccupation || '';
    case 'motherNationalId':
      return student.motherNationalId || '';
    case 'motherName':
      return student.motherName || '';
    case 'motherPhone':
      return student.motherPhone || '';
    case 'document1Name':
      return student.document1?.name || '';
    case 'document2Name':
      return student.document2?.name || '';
    case 'document3Name':
      return student.document3?.name || '';
    default:
      return '';
  }
}

function stripSeparators(value: string): string {
  return value.toLowerCase().replace(/[\s\-_().+/]/g, '');
}

export function isCriterionActive(c: SearchCriterion): c is SearchCriterion & { field: StudentSearchFieldKey } {
  if (!c.field) return false;
  return c.matchMode === 'empty' || c.query.trim().length > 0;
}

export function matchesStudentCriterion(
  student: Student,
  criterion: SearchCriterion,
  classMap: Map<string, string>,
  familyMap: Map<string, string>
): boolean {
  if (!criterion.field) return true;
  const raw = getStudentFieldValue(student, criterion.field, classMap, familyMap);

  if (criterion.matchMode === 'empty') {
    return raw.trim() === '';
  }

  const q = criterion.query.trim().toLowerCase();
  if (!q) return true;

  const val = raw.trim().toLowerCase();
  if (!val) return false;

  const def = getSearchFieldDef(criterion.field);
  const valNorm = def.normalizePunctuation ? stripSeparators(raw) : '';
  const qNorm = def.normalizePunctuation ? stripSeparators(criterion.query) : '';

  switch (criterion.matchMode) {
    case 'exact':
      if (val === q) return true;
      return !!(def.normalizePunctuation && qNorm && valNorm === qNorm);
    case 'startsWith':
      if (val.startsWith(q)) return true;
      return !!(def.normalizePunctuation && qNorm && valNorm.startsWith(qNorm));
    case 'contains':
    default:
      if (val.includes(q)) return true;
      return !!(def.normalizePunctuation && qNorm && valNorm.includes(qNorm));
  }
}

export function filterStudentsByCriteria(
  students: Student[],
  criteria: SearchCriterion[],
  combineMode: StudentSearchCombineMode,
  classMap: Map<string, string>,
  familyMap: Map<string, string>
): { activeCriteria: (SearchCriterion & { field: StudentSearchFieldKey })[]; results: Student[] } {
  const activeCriteria = criteria.filter(isCriterionActive);
  if (activeCriteria.length === 0) {
    return { activeCriteria, results: [] };
  }

  const results = students.filter((student) =>
    combineMode === 'all'
      ? activeCriteria.every((c) => matchesStudentCriterion(student, c, classMap, familyMap))
      : activeCriteria.some((c) => matchesStudentCriterion(student, c, classMap, familyMap))
  );

  return { activeCriteria, results };
}

/**
 * Narrow header search matching only student name and registration #.
 * Broader / multi-field queries belong in Power Search.
 */
export function matchesHeaderStudentQuery(
  student: Pick<Student, 'name' | 'regNo'>,
  query: string
): boolean {
  const clean = query.trim().toLowerCase();
  if (!clean) return true;
  return (
    (student.name || '').toLowerCase().includes(clean) ||
    (student.regNo || '').toLowerCase().includes(clean)
  );
}
