import test from 'node:test';
import assert from 'node:assert/strict';
import type { Family, SchoolClass, Student } from '../../src/types';
import {
  STUDENT_SEARCH_FIELDS,
  buildClassLookup,
  buildFamilyLookup,
  filterStudentsByCriteria,
  matchesHeaderStudentQuery,
  type SearchCriterion,
} from '../../src/utils/studentPowerSearch';
import { isTabAllowedFor } from '../../src/utils/tabAccess';

const classes: Pick<SchoolClass, 'id' | 'name'>[] = [
  { id: 'c1', name: 'Grade 5' },
  { id: 'c2', name: 'Grade 6' },
];

const families: Pick<Family, 'id' | 'familyNo' | 'headName'>[] = [
  { id: 'f1', familyNo: 'FAM-001', headName: 'Tariq Mahmood' },
  { id: 'f2', familyNo: 'FAM-002', headName: 'Kamran Siddiqui' },
];

const students: Student[] = [
  {
    id: 's1',
    studentNo: 'STU-101',
    regNo: '1001',
    name: 'Ayesha Tariq',
    classId: 'c1',
    monthlyDiscount: 500,
    dob: '2015-03-14',
    gender: 'Female',
    studentNationalId: '42101-1111111-2',
    familyId: 'f1',
    address: 'House 14, Block B, Gulshan',
    fatherName: 'Tariq Mahmood',
    fatherNationalId: '42101-9876543-1',
    fatherPhone: '0300-1122334',
    motherName: 'Sadia Begum',
    motherNationalId: '42101-5555555-2',
    motherPhone: '0333-4455667',
    document1: { name: 'Birth Certificate' },
    status: 'Active',
    createdDate: '2024-04-01',
  },
  {
    id: 's2',
    studentNo: 'STU-102',
    regNo: '1002',
    name: 'Bilal Kamran',
    classId: 'c2',
    monthlyDiscount: 0,
    dob: '2014-08-22',
    gender: 'Male',
    studentNationalId: '42201-2222222-3',
    familyId: 'f2',
    address: 'Flat 8, Clifton',
    fatherName: 'Kamran Siddiqui',
    fatherNationalId: '42201-7777777-1',
    fatherPhone: '0321-9988776',
    motherName: 'Sadia Khan',
    motherNationalId: '',
    motherPhone: '0345-1234567',
    document2: { name: 'School Leaving Certificate' },
    status: 'Withdrawn',
    createdDate: '2024-04-02',
  },
];

const classMap = buildClassLookup(classes);
const familyMap = buildFamilyLookup(families);

test('search fields are sorted in Student Profile section order starting with Basic Information', () => {
  const keys = STUDENT_SEARCH_FIELDS.map((f) => f.key);
  assert.equal(keys[0], 'name');
  assert.equal(keys[1], 'regNo');
  assert.ok(keys.indexOf('address') < keys.indexOf('fatherNationalId'));
  assert.ok(keys.indexOf('fatherNationalId') < keys.indexOf('fatherName'));
  assert.ok(keys.indexOf('fatherPhone') < keys.indexOf('motherNationalId'));
  assert.ok(keys.indexOf('motherNationalId') < keys.indexOf('motherName'));
  assert.ok(keys.indexOf('motherPhone') < keys.indexOf('document1Name'));
});

test('blank/unselected criteria produce no results until an active field criterion is supplied', () => {
  const unselected: SearchCriterion = { id: '0', field: '', query: 'anything', matchMode: 'contains' };
  assert.equal(filterStudentsByCriteria(students, [unselected], 'all', classMap, familyMap).results.length, 0);
  assert.equal(filterStudentsByCriteria(students, [], 'all', classMap, familyMap).results.length, 0);
});

test('filterStudentsByCriteria pins down mother name and combines with class (AND vs OR)', () => {
  const motherSadia: SearchCriterion = { id: '1', field: 'motherName', query: 'sadia', matchMode: 'contains' };
  const grade5: SearchCriterion = { id: '2', field: 'className', query: 'Grade 5', matchMode: 'exact' };

  const anyMatch = filterStudentsByCriteria(students, [motherSadia], 'all', classMap, familyMap);
  assert.deepEqual(
    anyMatch.results.map((s) => s.id),
    ['s1', 's2']
  );

  const narrowAnd = filterStudentsByCriteria(students, [motherSadia, grade5], 'all', classMap, familyMap);
  assert.deepEqual(
    narrowAnd.results.map((s) => s.id),
    ['s1']
  );

  const orMatch = filterStudentsByCriteria(
    students,
    [grade5, { id: '3', field: 'status', query: 'Withdrawn', matchMode: 'exact' }],
    'any',
    classMap,
    familyMap
  );
  assert.deepEqual(
    orMatch.results.map((s) => s.id),
    ['s1', 's2']
  );
});

test('filterStudentsByCriteria supports normalized ID/phone lookup, document names, startsWith, and empty mode', () => {
  const unformattedMotherId: SearchCriterion = {
    id: '1',
    field: 'motherNationalId',
    query: '4210155555552',
    matchMode: 'exact',
  };
  assert.deepEqual(
    filterStudentsByCriteria(students, [unformattedMotherId], 'all', classMap, familyMap).results.map((s) => s.id),
    ['s1']
  );

  const missingMotherId: SearchCriterion = { id: '2', field: 'motherNationalId', query: '', matchMode: 'empty' };
  assert.deepEqual(
    filterStudentsByCriteria(students, [missingMotherId], 'all', classMap, familyMap).results.map((s) => s.id),
    ['s2']
  );

  const startsName: SearchCriterion = { id: '3', field: 'name', query: 'aye', matchMode: 'startsWith' };
  assert.deepEqual(
    filterStudentsByCriteria(students, [startsName], 'all', classMap, familyMap).results.map((s) => s.id),
    ['s1']
  );

  const docSearch: SearchCriterion = { id: '4', field: 'document2Name', query: 'leaving', matchMode: 'contains' };
  assert.deepEqual(
    filterStudentsByCriteria(students, [docSearch], 'all', classMap, familyMap).results.map((s) => s.id),
    ['s2']
  );
});

test('studentSearch tab requires students.view permission', () => {
  assert.equal(isTabAllowedFor('studentSearch', (c) => c === 'students.view', 'Custom'), true);
  assert.equal(isTabAllowedFor('studentSearch', (c) => c === 'fees.view', 'Custom'), false);
});

test('matchesHeaderStudentQuery matches only student name and regNo', () => {
  assert.equal(matchesHeaderStudentQuery(students[0], 'ayesha'), true);
  assert.equal(matchesHeaderStudentQuery(students[0], '1001'), true);
  assert.equal(matchesHeaderStudentQuery(students[0], 'Mahmood'), false);
  assert.equal(matchesHeaderStudentQuery(students[0], 'Sadia'), false);
  assert.equal(matchesHeaderStudentQuery(students[0], '0300'), false);
  assert.equal(matchesHeaderStudentQuery(students[0], '42101'), false);
});
