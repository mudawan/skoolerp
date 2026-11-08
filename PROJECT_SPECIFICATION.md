# PROJECT SPECIFICATION DOCUMENT (PSD / SRS)
## Institutional Student Information, Fee Lifecycle & Transportation Management Platform (Skooler)

---

## 1. Document Control

### 1.1 Metadata
- **Document Title:** Software Requirements Specification & Functional Architecture: School Fee Lifecycle, Student Information & Transportation Platform
- **System Code Name:** Skooler Enterprise SIS/FMS
- **Version:** 1.1.0
- **Status:** Updated to match the implemented system (November 2026)
- **Classification:** Confidential
- **Target Audience:** Engineering Leads, Database Architects, QA Engineers, Client Steering Committee

### 1.2 Revision History
| Version | Date | Author | Description of Changes |
| :--- | :--- | :--- | :--- |
| v0.1.0 | 2026-09-01 | Lead Systems Architect | Initial draft covering SIS and Voucher fundamentals |
| v0.5.0 | 2026-09-02 | Senior Business Analyst | Added Transportation, Defaulters Aging & Carry-Forward logic |
| v0.9.0 | 2026-09-03 | Technical Writer & QA Lead | Added 6-Tier Waterfall Fee Precedence, Month Closure & Audit Trail |
| v1.0.0 | 2026-09-04 | Principal Solutions Architect | Finalized contract baseline; updated financial rounding multiples to {1, 10, 20, 50} |
| v1.1.0 | 2026-11-03 | Engineering | Aligned with the implemented system: any whole-number rounding multiple, 30 permission codes and role presets, multi-institution operation and platform owner area, bank statement upload, voucher deletion and reversal rules, month locking, actual database schema, and the current minimal black-and-white voucher layout. Removed features that were never built (barcode, automatic defaulter suspension). |

### 1.3 Approval Signatures
| Stakeholder Role | Name | Signature | Date |
| :--- | :--- | :--- | :--- |
| Project Sponsor / Client Executive | ___________________ | ___________________ | ____________ |
| Lead Systems Analyst | ___________________ | ___________________ | ____________ |
| Software Engineering Director | ___________________ | ___________________ | ____________ |
| Principal QA Engineer | ___________________ | ___________________ | ____________ |

---

## 2. Purpose, Scope, and Objectives

### 2.1 Executive Summary
Educational institutions face significant operational friction and financial leakage from manual fee billing, inaccurate sibling concessions, unmonitored transportation logistics, and chaotic reconciliation of physical bank challans. 

The Skooler platform provides an automated, auditable, single-source-of-truth solution governing the complete student financial and administrative lifecycle—from registration and family linking to multi-tier fee inheritance, bulk 3-copy bank voucher printing, counter and batch CSV collections, bank statement upload with assisted matching, defaulter tracking with multi-month carry-forward, pro-rated bus transportation logistics, and month-end accounting locks. One installation can serve several institutions (schools), each fully isolated, and is supported by a separate platform owner area.

### 2.2 System Objectives
1. **Zero Financial Leakage:** Eliminate arbitrary discounts and undocumented fee waivers via a 6-Tier Waterfall pricing engine whose changes are recorded in the audit trail.
2. **Standardized Bank Challan Lifecycle:** Automate generation and tracking of sequential, 3-copy bank-grade fee vouchers with dual-language (English LTR / right-to-left script, such as Urdu) deposit terms.
3. **Rigorous Debt Resolution:** List students with unpaid balances, count the months unpaid, and provide balance carry-forward with cascading downstream reconciliation.
4. **Transport-to-Billing Coupling:** Directly bind vehicle routes and bus stop fares into monthly student tuition bills based on trip type and operational days.
5. **Month-End Integrity:** Prevent retroactive ledger manipulation through administrative month locking: a month can be locked only when every voucher in it is settled or carried forward.
6. **Bank Reconciliation:** Load bank statements, match credits to students and post them through the same fee engine as counter collections, with every change confirmed by the database and fully reversible.
7. **Multi-Institution Operation:** Serve several institutions from one installation with complete data isolation, supported by a separate platform owner area.

### 2.3 Boundary of Scope
- **In-Scope:**
  - Student Information Management & Document Attachment Metadata.
  - Household / Family Grouping with cross-sibling financial synchronization.
  - Academic Classes, Cohorts, and Base Fee Structures.
  - 6-Tier Fee Template Engine (Global, Class, Student, Monthly, and Recurring).
  - Monthly & Admission Voucher Generation with a configurable rounding multiple (any whole number from 1 to 100,000; 1, 10, 20 and 50 are offered as presets) and a separate multiple for transport fees.
  - Single & Bulk CSV Payment Collections with dual-tier validation.
  - Bank Statement Upload (PDF, CSV, XLSX): parsing, duplicate detection, student matching and suggestions, posting collections, and full reversal on delete.
  - Defaulter Listing, Multi-Month Carry-Forward & Cascading Healing.
  - Fleet, Bus Stop, and Route Logistics with dynamic student fare calculation.
  - Historical Double-Entry Fee Ledgers and Student Administrative Timelines.
  - Granular Role-Based Access Control (30 permission codes) and operator audit logging.
  - Multiple institutions per installation, operator invitations, session timeout, and the platform owner area (separate sign-in, dashboards, school suspension, support actions).
  - Database backup download and restore, and selective data cleanup, from Settings.
- **Explicitly Out-of-Scope:**
  - In-vehicle GPS live hardware tracking and IoT attendance card swiping.
  - School academic grading, LMS course content, and examination report cards.
  - Point-of-sale cafeteria/meal token redemptions and bookstore inventory sales.
  - Real-time payment gateway card-swipe terminals (system handles bank deposits, online transfers and school cashier payments; cheques are deposited to the school account and recorded as bank deposits).
  - Barcode printing and scanning on vouchers.

---

## 3. Stakeholders, Actors, and User Roles

### 3.1 Actors & Persona Descriptions

**School operators** sign in to one institution. Every operator has a **role** (`Admin`, `Accountant`, `Viewer` or `Custom`) and a list of **permission codes**. The role is a label derived from the permission set: a user holding every code is shown as `Admin`; an exact match of the Accountant or Viewer preset is shown as such; anything else is `Custom`. An `Admin` (or a user holding the `*` wildcard) is always allowed. For everyone else a permission counts only when it is listed explicitly; there are no aliases or implied permissions.

1. **System Administrator (`Admin`):** All permissions, including user management, settings, backups, cleanup and unlocking a locked month (unlocking is limited to the `Admin` role).
2. **Senior Accountant (`Accountant`):** Student, family and class management, fee generation, editing, collection, deletion and reversal, defaulters and carry-forward, transport management, reports and the audit trail. No settings management, user management, cleanup or backup.
3. **Auditor / Board Viewer (`Viewer`):** Read-only access to dashboards, students, families, classes, vouchers, defaulters, transport, reports, the audit trail and settings.
4. **Specialty presets (`Custom` role):** Ready-made permission sets that an Admin can assign: **Cashier / Counter Desk** (dashboard, student lookup, voucher view, collect, reports), **Admissions & Student Registrar**, **Transport Fleet Coordinator**, and **Internal Auditor** (the Viewer set). Any other combination can be built by ticking individual permissions.
5. **Operator invitation:** An Admin can issue a time-limited invitation code for a new operator with a chosen role and permission set.

**Platform staff** are a separate population. They sign in at `/platform` with their own accounts and sessions; a school account never works there and a platform account never works on a school screen.

6. **Platform `owner`:** Everything in the platform area, including adding and managing platform admins.
7. **Platform `support`:** Dashboards, school list, password resets (one-time password, valid 72 hours, must be replaced at next sign-in), sign users out, deactivate and reactivate users, suspend and reactivate schools, read the platform audit log.
8. **Platform `observer`:** Dashboards, school list and audit log, view only.
9. **System:** The server itself, for scheduled housekeeping such as session expiry and cleanup of platform metrics.

### 3.2 Permission Catalogue and Role Presets

There are 30 permission codes in 12 categories (dashboard, students, families, classes, fees, collections, defaulters, transport, reports, settings, users, system). Codes have the form `category.action`. The table shows what each preset holds; the Cashier, Registrar and Transport columns are the specialty presets above.

| Permission code | Risk | What it allows | Admin | Accountant | Viewer | Cashier | Registrar | Transport |
| :--- | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `dashboard.view` | LOW | Access real-time collection metrics, KPI summary cards, and monthly financial health. | YES | YES | YES | YES | YES | YES |
| `students.view` | LOW | Browse student roster, search records, filter by class/status, and view profile details. | YES | YES | YES | YES | YES | YES |
| `students.manage` | MEDIUM | Register admissions, edit particulars, link families, and assign custom fee discounts. | YES | YES | NO | NO | YES | NO |
| `students.promote` | MEDIUM | Execute batch class promotions, grade migrations, and academic year rollover. | YES | NO | NO | NO | YES | NO |
| `students.delete` | HIGH | Permanently delete student profiles (subject to voucher history checks). | YES | NO | NO | NO | NO | NO |
| `families.view` | LOW | Inspect family units, linked sibling trees, and primary guardian details. | YES | YES | YES | NO | YES | NO |
| `families.manage` | MEDIUM | Create family units, link or unlink siblings, and update guardian contacts. | YES | YES | NO | NO | YES | NO |
| `families.delete` | MEDIUM | Disband family units and unlink registered siblings. | YES | NO | NO | NO | NO | NO |
| `classes.view` | LOW | Inspect school classes, sections, and student headcount statistics. | YES | YES | YES | NO | YES | NO |
| `classes.manage` | MEDIUM | Add new grades, modify standard monthly tuition rates, and reorder curriculum priority. | YES | YES | NO | NO | NO | NO |
| `classes.delete` | HIGH | Remove empty classes that currently have zero enrolled students. | YES | NO | NO | NO | NO | NO |
| `fees.view` | LOW | Access monthly voucher registers, filter by class/status, and preview voucher documents. | YES | YES | YES | YES | NO | NO |
| `fees.generate` | MEDIUM | Run bulk monthly voucher generation and calculate standard fee charges. | YES | YES | NO | NO | NO | NO |
| `fees.edit` | MEDIUM | Customize fee heads, adjust concession discounts, and modify payment due dates. | YES | YES | NO | NO | NO | NO |
| `fees.delete` | HIGH | Permanently delete unpaid fee vouchers (governed by deletion resolution rules). | YES | YES | NO | NO | NO | NO |
| `fees.collect` | MEDIUM | Record fee payments, issue collection receipts, and accept partial deposits. | YES | YES | NO | YES | NO | NO |
| `fees.reverse` | HIGH | Void payment transactions, reverse deposited receipts, and restore unpaid balances. | YES | YES | NO | NO | NO | NO |
| `defaulters.view` | LOW | Access overdue fee registers, defaulters aging analysis, and unpaid balances. | YES | YES | YES | NO | NO | NO |
| `defaulters.manage` | MEDIUM | Roll unpaid arrears into subsequent months, apply late fee penalties, and finalize months. | YES | YES | NO | NO | NO | NO |
| `transport.view` | LOW | Access bus routes, stop locations, vehicles, and student passenger rosters. | YES | YES | YES | NO | NO | YES |
| `transport.manage` | MEDIUM | Add buses, configure route stops, assign student riders, and set fare rates. | YES | YES | NO | NO | NO | YES |
| `transport.delete` | HIGH | Remove buses, route stops, and transport rosters. | YES | NO | NO | NO | NO | NO |
| `fees.report` | LOW | Generate Class Matrices, Defaulters summaries, and detailed Student Fee Ledgers. | YES | YES | YES | YES | NO | NO |
| `audit.view` | LOW | Inspect comprehensive operator activity logs, fine adjustments, and bulk collection audits. | YES | YES | YES | NO | NO | NO |
| `audit.export` | LOW | Download CSV audit logs and generate certified PDF audit activity transcripts. | YES | YES | YES | NO | NO | NO |
| `settings.view` | LOW | Inspect institute profile, appearance themes, bank accounts, and policies. | YES | YES | YES | NO | NO | NO |
| `settings.manage` | HIGH | Update branding, voucher due date / surcharge policies, bank accounts, and fee templates. | YES | NO | NO | NO | NO | NO |
| `users.manage` | HIGH | Create operator accounts, reset passwords, and assign granular security permissions. | YES | NO | NO | NO | NO | NO |
| `system.cleanup` | HIGH | Execute selection-based table resets and factory database purges. | YES | NO | NO | NO | NO | NO |
| `system.backup` | HIGH | Download full institutional data backups and restore the database from a backup file. | YES | NO | NO | NO | NO | NO |

Notes: Bank statement upload, matching and posting require `fees.collect`; deleting a statement that has posted payments also requires `fees.delete`, because reversing payments is a deletion in the fee engine. Month locking requires `defaulters.manage`; unlocking requires the `Admin` role.

---

## 4. Domain Glossary and Mathematical Definitions

1. **Active Billing Month (`activeMonth`):** The primary institutional working period, formatted strictly as `YYYY-MM` (e.g., `2026-09`).
2. **Registration Number (`regNo`):** The immutable, unique, human-readable primary institutional identifier assigned to a student upon admission (e.g., `REG-1049`).
3. **Student Number (`studentNo`):** An internal indexed sequence number assigned to each student.
4. **Fee Particular (`ParticularKind`):** An itemized financial component on a voucher. Valid kinds:
   - `Tuition`: Regular monthly academic instruction fee.
   - `Transport`: Pro-rated transit fee derived from bus route and stop assignment.
   - `Flex1`, `Flex2`, `Flex3`, `Flex4`: Configurable institutional heads (e.g., Exam Fee, Lab Fee, Sports Fund, Library Levy).
   - `Discount`: Subtractive credit concession applied against the gross total.
   - `PreviousBalance`: Unpaid arrears rolled over from prior billing periods.
   - `Fine`: Penalty charge imposed for late settlement or disciplinary surcharge.
5. **Rounding Multiple (`roundingMultiple`):** An institutional parameter defining the currency multiple to which the net payable total is rounded up. Rounding can be switched on or off; when off, or when the multiple is 1, billing is exact. **Permitted values: any whole number from 1 to 100,000** (the settings screen offers 1, 10, 20 and 50 as presets and also accepts a custom value). A **separate transport rounding multiple** (default 10, any whole number of 1 or more) is applied to the transport line item before it joins the voucher. The multiple in force is stored on each voucher when it is generated.
   - *Mathematical Formula:* 
     $$\text{netDue} = \lceil \frac{\text{rawNetDue}}{M} \rceil \times M \quad \text{where } M \in \mathbb{Z},\ 1 \le M \le 100{,}000$$
6. **6-Tier Waterfall Precedence:** The strict hierarchical algorithm determining the exact fee amount for a student in a target month:
   - *Tier 1:* Student Month-Specific Override (Highest priority)
   - *Tier 2:* Student Recurring Override (All months)
   - *Tier 3:* Class Month-Specific Override
   - *Tier 4:* Class Recurring Override (All months)
   - *Tier 5:* Global Month-Specific Template
   - *Tier 6:* Global Default Baseline (Lowest priority)
7. **Challan / Fee Voucher (`FeeVoucher`):** An official financial debit instrument issued to a student for a specific month, bearing a unique sequential voucher code, due date, itemized particulars, and 3 counterfoil segments (**Bank Copy**, **Institute Copy**, **Student Copy**).
8. **Voucher Status Lifecycle:**
   - `Issued`: Generated and awaiting payment; no transactions recorded.
   - `Partial`: Partially settled; $0 < \text{amountPaid} < \text{netDue}$.
   - `Paid`: Fully settled; $\text{amountPaid} \ge \text{netDue}$.
   - `Carried`: Left unpaid and rolled forward into a subsequent billing voucher as arrears; closed from further direct payment.
   - `Reversed`: A reserved status for a cancelled voucher. No current screen sets it (vouchers are deleted instead), but the system still honours it: such a voucher is excluded from balance chains and the one-voucher-per-month rule, and it cannot be modified, reissued or receive payments.
   - A voucher also has a type, `Monthly` or `Admission` (a one-time voucher issued before the student's billing start month).
9. **Unpaid Months and Defaulters:** A defaulter is a student whose voucher still has an unpaid balance. Reports show the number of unpaid months per student. The Defaulters screen has three tabs: **Uncarried** (unpaid balances not yet rolled forward), **Zero due** and **Carried** (already rolled forward). There are no severity buckets and no automatic suspension of students for unpaid fees.
10. **Downstream Cascade Resolution:** The mechanism whereby altering or rolling forward an unpaid balance automatically updates subsequent downstream vouchers already issued to that student, preventing double-counting or orphaned arrears.

---

## 5. System Context and High-Level Logical Architecture

```
+-----------------------------------------------------------------------------------+
|                               SKOOLER PLATFORM                                    |
|                                                                                   |
|  +--------------------+   +---------------------+   +--------------------------+  |
|  | Student & Family   |   | Academic Classes &  |   | 6-Tier Fee Template      |  |
|  | Management (SIS)   |-->| Base Structures     |-->| Engine (Waterfall)       |  |
|  +--------------------+   +---------------------+   +--------------------------+  |
|            |                                                     |                |
|            |                                                     v                |
|            |              +---------------------+   +--------------------------+  |
|            +------------->| Transport Logistics |-->| Batch Voucher Generation |  |
|                           | (Stops, Days, Fares)|   | & 3-Copy Challan Engine  |  |
|                           +---------------------+   +--------------------------+  |
|                                                                  |                |
|                                                                  v                |
|  +--------------------+   +---------------------+   +--------------------------+  |
|  | Month-End Closure  |<--| Defaulter Aging &   |<--| Collections & Payment    |  |
|  | & Period Lock      |   | Carry-Forward Engine|   | Reconciliation Engine    |  |
|  +--------------------+   +---------------------+   +--------------------------+  |
|            |                         |                           |                |
|            +-------------------------+---------------------------+                |
|                                      |                                            |
|                                      v                                            |
|                  +---------------------------------------+                        |
|                  | Double-Entry Ledgers, Reporting       |                        |
|                  | & Immutable Operator Audit Trail      |                        |
|                  +---------------------------------------+                        |
|                                      |                                            |
|                                      v                                            |
|                  +---------------------------------------+                        |
|                  | Relational Database (Source of Truth) |                        |
|                  +---------------------------------------+                        |
+-----------------------------------------------------------------------------------+
```

The diagram shows the original fee lifecycle. Around it the system also has the Bank Statement upload plugin (feeds the Collections engine, COL-005), per-institution policy settings, and a separate platform owner area (6.10).

### 5.1 Architectural Invariants
1. **Database as Single Source of Truth:** All institutional data, fee templates, transactions, and audit records are persisted in PostgreSQL. The client keeps no uncommitted financial state: after any data-changing action the screen waits for the server's confirmation and reloads from the database.
2. **Transaction Isolation:** Financial operations—batch voucher generation, payment collection, carry-forward, payment reversal, bank statement posting and bank statement deletion—execute in atomic database transactions with row locks. Operations that touch a locked month are refused.
3. **Audit Append-Only:** The application has no endpoint that edits an audit entry (`audit_logs`) or a ledger history entry (`student_account_history`). The only removal is an Admin-run retention purge of audit entries older than a chosen date; security, restore and cleanup entries are exempt from that purge.
4. **Tenant Isolation:** Every business table carries an `institution_id`, and every query is scoped to the signed-in institution. Platform accounts and school accounts are separate and cannot be used in each other's area.
5. **Optimistic Concurrency:** Editable master records (classes, families, students, buses, stops, transport assignments, fee templates, bank accounts) carry a `version`; a write based on an out-of-date version is rejected.
6. **Self-Maintaining Schema:** The server creates and updates its own tables on start. There are no manual migration scripts.

---

## 6. Functional Requirements Specification

### 6.1 Student Database & Family Household Management

#### [STU-001] Student Registration & Profile Management
- **Description:** Capture student demographics, institutional identification, family links, and a recurring fee discount.
- **Preconditions:** Operator holds `students.manage`; the class exists.
- **Required fields:** Registration number, name, date of admission, first fee billing month (`YYYY-MM`), class, discount in fee (enter 0 if none), father name, father national ID, father contact mobile.
- **Optional fields:** Date of birth, gender, student national ID, mother's name, national ID and phone, father's occupation, address, student mobile, notes, photo, family link, and up to three attached documents.
- **Validation Rules:**
  - The registration number must be non-empty and unique within the institution (checked case-insensitively); a duplicate is rejected with "Duplicate Registration ID".
  - The monthly discount must be $\ge 0$.
  - `firstBillingMonth` must be a valid `YYYY-MM` month; no voucher is generated before it.
- **Other actions:** Batch class promotion (`students.promote`) and deletion (`students.delete`, refused when voucher history exists). Bulk student import from CSV with a preview; an import that names a family that does not exist creates the family.

#### [STU-002] Document Attachments
- **Description:** Each student can carry up to three attached documents. Each stores a name, file data (or URL), file type, file size and upload date. There is no fixed list of document kinds and no verification workflow.

#### [STU-003] Household / Family Management
- **Description:** Group related students (siblings) under a Family.
- **Business Rules:**
  - A Family record has a family number, head name (father or guardian), contact phone, father national ID, address and notes.
  - Several students may link to one family. Creating and linking families needs `families.manage`; disbanding needs `families.delete`.
  - A student's profile shows the linked family. The system does not compute a consolidated household balance.

#### [STU-004] Student Status Lifecycle
- **Allowed States:** `Active`, `Inactive`, `AutoDeactivated`, `Withdrawn`, `Graduated`.
- **Transitions:**
  - Operators change a student's status on the student record or the account history screen (`students.manage`). Each change is written to the student's account history.
  - `Active` → `AutoDeactivated`: set automatically for all active students of a class when that class is deactivated; reactivating the class restores them to `Active`.
  - Unpaid fees never change a student's status automatically.

#### [STU-005] Search & Directory Export
- **Description:** A global search across students by name, registration number, father name and mobile number, plus filters in the student directory and CSV export of student lists.

---

### 6.2 Academic Classes & Baseline Structure

#### [CLA-001] Class Configuration
- **Description:** Manage grade levels and their standard monthly tuition.
- **Attributes:** Class name, monthly fee, display order, and an active flag.
- **Business Rules:**
  - Monthly fee must be $\ge 0$.
  - A class cannot be deleted while any student record, including inactive ones, still references it; reassign them first. Deleting needs `classes.delete`.
  - Deactivating a class sets its active students to `AutoDeactivated`; reactivating restores them.

---

### 6.3 Fee Pricing Engine & 6-Tier Waterfall Precedence

#### [FEE-001] 6-Tier Waterfall Resolution Logic
- **Description:** For every student and target month, the system evaluates fee heads across 6 prioritized tiers to compute the applicable rate.
- **Resolution Precedence Algorithm:**
  ```
  For each ParticularKind in [Tuition, Transport, Flex1, Flex2, Flex3, Flex4, Discount, Fine]:
    If exists FeeTemplate(studentId == Student.id AND month == targetMonth):
      Use Student-Month Override
    Else if exists FeeTemplate(studentId == Student.id AND month == 'all'):
      Use Student-Recurring Override
    Else if exists FeeTemplate(classId == Student.classId AND month == targetMonth):
      Use Class-Month Override
    Else if exists FeeTemplate(classId == Student.classId AND month == 'all'):
      Use Class-Recurring Override
    Else if exists FeeTemplate(studentId == NULL AND classId == NULL AND month == targetMonth):
      Use Global-Month Override
    Else if exists FeeTemplate(studentId == NULL AND classId == NULL AND month == 'all'):
      Use Global Baseline Template
    Else:
      Fallback to Class.monthlyFee (for Tuition) or 0 (for other heads)
  ```

#### [FEE-002] 9-Item Particulars Roster
- **Description:** Vouchers and templates support exactly 9 distinct fee particular heads:
  1. `Tuition`: Regular monthly academic instruction fee.
  2. `Transport`: Dynamic transportation fee derived from bus logistics module.
  3. `Flex1`: Configurable head 1 (default label: "Admission Fee").
  4. `Flex2`: Configurable head 2 (default label: "Registration Fee").
  5. `Flex3`: Configurable head 3 (default label: "Exam Fee").
  6. `Flex4`: Configurable head 4 (default label: "Other").
  7. `Discount`: Total student concession (aggregating waterfall discount and sibling rules).
  8. `PreviousBalance`: Arrears rolled forward from preceding billing cycles.
  9. `Fine`: Surcharge for late payment or disciplinary penalties.
- **Display Ordering:** Each fee template stores a `sortOrder`; the order set in Settings (Fee Templates) decides the order of rows on a printed voucher. Labels can be renamed per template, per class or per student.

#### [FEE-003] Bulk CSV Template Override Import
- **Description:** Ingest student-specific overrides in bulk via CSV.
- **Validation:** Matches `regNo`, validates target month, displays pre-commit dry-run preview, flags unmatched students, and commits valid rows in a single atomic transaction.

---

### 6.4 Voucher Generation, Calculation & 3-Copy Bank Challan Engine

#### [VOU-001] Batch Monthly Voucher Generation Wizard
- **Description:** Generate monthly fee vouchers for all active students or selected classes for a target billing month.
- **Preconditions:** Operator holds `fees.generate`; the target month is not locked.
- **Pre-Execution Conflict Detection:**
  - Students who already have a voucher for the target month are skipped. A student can have only one voucher per month that is not `Reversed`.
  - Students whose first billing month is after the target month are excluded.
  - Students whose status is not `Active` are excluded.
  - Prior-month arrears are carried according to the voucher rules in VOU-006.

#### [VOU-002] Mathematical Calculation & Net Due Rounding Algorithm
- **Raw Fee Summation:**
  $$\text{grossPositive} = \text{Tuition} + \text{Transport} + \text{Flex1} + \text{Flex2} + \text{Flex3} + \text{Flex4} + \text{PreviousBalance} + \text{Fine}$$
  $$\text{rawNetDue} = \max(0, \text{grossPositive} - \text{Discount})$$
- **Currency Rounding:**
  The system rounds $\text{rawNetDue}$ **UP** to the nearest multiple $M$ in force:
  $$\text{netDue} = \text{roundUpToMultiple}(\text{rawNetDue}, M)$$
  **Where $M$ is a whole number from 1 to 100,000.** Rounding can be turned off in Settings, which is the same as $M = 1$. The multiple used is stored on the voucher. Transport is rounded separately (see TRN-003).
  - *Example 1:* If $M = 10$ and $\text{rawNetDue} = 4,521 \implies \text{netDue} = 4,530$.
  - *Example 2:* If $M = 20$ and $\text{rawNetDue} = 4,521 \implies \text{netDue} = 4,540$.
  - *Example 3:* If $M = 50$ and $\text{rawNetDue} = 4,521 \implies \text{netDue} = 4,550$.
  - *Example 4:* If $M = 1$ and $\text{rawNetDue} = 4,521 \implies \text{netDue} = 4,521$.

#### [VOU-003] Due Date & Late Fee
- **Issue Date:** The date the voucher is generated for its billing month.
- **Due Date:** A default due day of the month (1 to 31, default 15) can be switched on in Settings; otherwise the operator chooses the date. Operators with `fees.edit` can change a voucher's due date.
- **Late Fee:** A default late fee amount is set in Settings and stored on each voucher as its late-fee rate. The late fine that applies after the due date is the voucher's `Fine` line item if there is one, otherwise the late-fee rate rounded up to the voucher's rounding multiple. The voucher shows **Payable after due date** = net due + that fine.

#### [VOU-004] 3-Copy Bank Challan Printout
- **Page Layout:** A4 landscape with three equal copies side by side (Bank, Institute, Student). The copy order and which copies are included by default are set in Settings (Voucher Print Layout), and the operator can change the selection when printing. A dashed tear-off line runs between neighbouring copies.
- **Style:** Printer-friendly black and white. Text is black or dark grey; light grey fills mark the student box, the particulars header and the net due row; borders are light grey. Copy badges, the date row, the payable-after-due row and the bank box have no fill. One font family with three sizes. The on-screen preview and the PDF use the same style definitions, so they match.
- **Copy Contents (top to bottom):**
  - Copy badge (BANK COPY, INSTITUTE COPY or STUDENT COPY) and the voucher number.
  - Institute logo (unchanged), institute name, address, and "FEE VOUCHER • MONTH".
  - Student particulars box, one row each, in this order: Student Name, Father Name, Registration No, Class, with the value on the same line as its heading and the values aligned.
  - Issue Date and Due Date.
  - Particulars table: header "Particulars" and "Amount (currency code)", then each fee head with a number only (credits show a minus sign), then NET DUE AMOUNT and PAYABLE AFTER DUE DATE. The currency code appears only in the table header, the net due amount and the payable-after-due amount.
  - Bank box for the institution's default active bank account: bank name, account number, title, branch code, English instructions (left to right) and optional instructions in a right-to-left script.
  - Signature lines: "Bank Stamp" and "Accounts Office".
- **Output:** Preview in the application, save as PDF, print, or export many vouchers as one PDF or as a ZIP of PDFs. There is no barcode, tax number or section on the voucher.

#### [VOU-005] Admission Voucher
- **Description:** A one-time voucher of type `Admission`, issued before the student's first billing month (admission and registration charges), separate from monthly runs. An admission voucher cannot be reissued.

#### [VOU-006] Voucher Generation Rules (Settings → Voucher Rules)
- **Prior-month rule** (generating a month earlier than the student's newest voucher): `strict` blocks it while newer vouchers exist; `recalculate` generates it and updates the previous balances of the later vouchers.
- **Skipped-month rule** (generating a month when earlier months were never issued): `strict` blocks it; `warning` asks for confirmation that the skipped months stay unbilled; `allow` generates it without a prompt.
- **Deletion rule** (deleting a voucher when newer vouchers exist): `cascade` deletes the later vouchers of that student as well; `auto-heal` deletes only the chosen voucher and recalculates the later ones; `manual` (reverse order) refuses until the newer vouchers have been deleted from newest to oldest.
- Deleting needs `fees.delete`. A voucher in a locked month cannot be created, edited or deleted.

#### [VOU-007] Voucher Editing and Reissue
- With `fees.edit` an operator can change line items, discounts and the due date of a voucher that is not `Carried` or `Reversed` and not in a locked month. Later vouchers are recalculated so balances stay consistent.
- A voucher can be reissued (regenerated from current templates) unless it is `Carried`, `Reversed` or an `Admission` voucher.

---

### 6.5 Collections, Cashiering & Payment Reconciliation

#### [COL-001] Single Voucher Payment Settlement
- **Description:** Record a payment against a voucher.
- **Permission:** `fees.collect`.
- **Fields:** Payment date, amount, payment mode, reference number, notes, and optional late fine added.
- **Payment modes:** `SchoolCashier` (cash at the school counter), `BankDeposit` (default; cheques are deposited to the school account and recorded here) and `OnlineTransfer`.
- **Validation & State Transitions:**
  - The amount must be greater than zero.
  - A payment is accepted only against the student's **newest** voucher that is not `Reversed`. A `Carried` voucher refuses payment and points to the voucher its balance moved to; a `Reversed` voucher refuses payment; a voucher in a locked month refuses payment.
  - If the paid amount is less than the balance the voucher becomes `Partial`; if it covers the balance the voucher becomes `Paid`.
  - Each save creates a collection (`collectionNo`) with one or more transactions (`txnNo`), recalculates the voucher chain and writes an audit entry.

#### [COL-002] Payment Receipts
- **Description:** After a collection the operator can preview and print a receipt in one of three layouts: a dual-copy sheet, a single copy, or a compact thermal-width slip. Receipts show the bank details only for payment modes that go through the school account.

#### [COL-003] Bulk CSV Collections
- **Description:** Reconcile a payment spreadsheet.
- **Header Mapping:** Columns are detected automatically for registration number, paid amount, fine, payment date, payment mode and reference number. Payment mode text is matched to the three modes ignoring case, spaces, hyphens and underscores.
- **Two-Tier Validation Workflow:**
  1. **Dry-run preview:** every row is checked against the student database and the student's newest voucher. A row is **invalid** when the registration number is unknown, there is no voucher for the month, the voucher is carried or reversed, it is not the student's newest voucher, the amount is not above zero, or the payment mode is not one of the three modes. Invalid rows show their reason (for example `No student found with Reg # "<ID>"`). The preview counts valid, duplicate and invalid rows. A registration number that appears twice in the file is flagged as a duplicate but remains importable, since two payments for one student can be legitimate. Each valid row shows whether it clears the balance, is partial, or is an overpayment.
  2. **Atomic batch execution:** the confirm button stays disabled while any row is invalid, so the operator corrects the file and loads it again. Only checked rows are submitted, and they are posted in a single transaction as one bulk-import collection.

#### [COL-004] Payment Reversal (High Risk)
- **Description:** Undo an erroneous collection. Requires `fees.reverse`.
- **Behavior:** Removes the payments of that collection, recalculates the affected vouchers (including later ones in the chain) so statuses and balances return to what they were without the payment, and writes an audit entry. A collection in a locked month cannot be reversed.

#### [COL-005] Bank Statement Upload (Plugin)
- **Description:** Load a bank statement, match each credit to a student, and post the matches as collections through the same fee engine as COL-001. Screen: Fee Operations → Bank Statements. Every route requires `fees.collect`.
- **Upload:** The operator picks a fee month and a file in PDF, CSV or XLSX format. The system computes a hash of the file and a fingerprint for each transaction.
  - A file whose bytes are identical to one already loaded is **rejected at upload**, as is a file in which every transaction is already known.
  - Individual transactions already seen in an earlier statement are marked `duplicate` and cannot be posted twice.
  - If the layout is not recognised the upload is recorded as failed, with the reason shown.
- **Parsing:** Generic adapters for PDF, CSV and XLSX extract credit transactions (date, amount, description, reference, balance). The original file is stored in the database.
- **Transaction statuses:** `pending` → `assigned` (a student chosen) → `applied` (posted); or `ignored` (with a reason) or `duplicate`.
- **Assignment:** The operator assigns each credit to a student on a keyboard-driven screen. The system suggests students from words, phrases and numbers learned from earlier assignments of the same narration. For each row the operator also chooses the payment mode from a drop-down, pre-selected by a guess from the narration (marked "guessed"), and can split an amount between dues and late fine.
- **Posting:** "Review & Apply Collections" opens a confirmation dialog that shows totals only (no student list). On confirmation the server posts all assigned rows in one transaction, linking each transaction to its collection, payment and voucher.
- **Delete (hard, cascading):** A statement can be deleted only when none of its collections falls in a locked month. Deletion runs in one database transaction that reverses every posted collection (as in COL-004), removes the transactions, events, learned suggestions and the stored file, and writes an audit entry, so the system returns to the state it had before the statement was uploaded. Reversing posted payments additionally requires `fees.delete`. A dry-run preview shows exactly what will be removed.
- **Confirmation model:** Every change waits for the server's confirmation and the screen is then reloaded from the database; the screen never edits its own copy of the data. Only one write runs at a time.

---

### 6.6 Defaulters Management, Carry-Forward & Month-End Closure

#### [DEF-001] Defaulters Register
- **Description:** The Defaulters & Arrears screen lists students whose vouchers still have an unpaid balance, in three tabs: **Uncarried** (balance not yet rolled forward), **Zero due** and **Carried** (already rolled forward). It supports class filtering, search, sorting, paging, CSV and PDF export, and bulk selection.
- **Reports:** The Outstanding Arrears report shows each student's total outstanding and the number of months unpaid.
- **No automatic action:** The system does not classify students into severity levels and does not suspend students for unpaid fees.

#### [DEF-002] Unpaid Voucher Carry-Forward & Debt Rolling
- **Permission:** `defaulters.manage`.
- **Description:** Move uncollected fees into the next billing voucher as `PreviousBalance`.
- **Workflow:**
  1. The source voucher's outstanding balance is tallied: $\text{unpaidBalance} = \text{netDue} - \text{amountPaid}$.
  2. The operator can optionally apply a late fine (`carriedLateFine`), defaulting to the configured late fee.
  3. The source voucher becomes `Carried`.
  4. The next month's voucher is created or updated with `PreviousBalance = unpaidBalance + carriedLateFine`, recomputing `netDue` with the rounding multiple.
  5. **Downstream cascade:** if later vouchers already exist, they are recalculated in order.
- **Undo:** A carry-forward can be undone, individually or in bulk, subject to the downstream check that the destination voucher has not been settled.

#### [DEF-003] Month Locking (Month-End Wizard)
- **Description:** Lock a billing month so its figures cannot change. Screen: Month End Wizard.
- **Locking:** Requires `defaulters.manage`. The server refuses with a message listing sample voucher numbers when any voucher in that month still has an unpaid balance: "`<month>` cannot be locked: N voucher(s) still have an unpaid balance (...). Collect payment or carry the balance forward first." Locking records who locked it and optional notes, and is audited.
- **Effect of a lock:** The system refuses to create, edit, reissue or delete vouchers in that month, record or reverse payments for it, and delete a bank statement that touches it. Messages tell the operator to ask an Admin to unlock the month.
- **Unlocking:** Only an `Admin` can unlock, a reason is required, and the newest locked month must be unlocked first (a month cannot be unlocked while later months are locked). Unlocking is audited.

---

### 6.7 Transportation Logistics & Automated Fee Calculation

#### [TRN-001] Fleet Vehicle & Bus Stop Management
- **Permissions:** view `transport.view`; add and edit `transport.manage`; remove `transport.delete`.
- **Bus:** Bus number, model, registration number, driver name, driver phone, route name, active flag and display order.
- **Bus Stop:** Name, area, landmark, monthly fare and display order.

#### [TRN-002] Month-Scoped Student Transport Assignments
- **Description:** Transport is assigned per student per billing month, accommodating seasonal changes and seat shifts.
- **Attributes:** student, month, bus, stop, trip type (`RoundTrip` or `OneWay`), days charged (default: every day of the month; limited to 0 to the number of days in the month), discount (currency waiver), and an active flag.

#### [TRN-003] Dynamic Transport Fee Calculation Formula
- When a voucher is generated, the `Transport` line item is computed:
  $$\text{tripFactor} = \begin{cases} 1.0 & \text{RoundTrip} \\ 0.5 & \text{OneWay} \end{cases}$$
  $$\text{raw} = \max(0,\ \text{Stop.monthlyFare} - \text{discount}) \times \frac{\text{daysCharged}}{\text{daysInMonth}} \times \text{tripFactor}$$
  $$\text{TransportFee} = \text{roundUpToMultiple}(\text{raw},\ T)$$
  where $T$ is the transport rounding multiple (default 10; 1 means exact billing). An inactive assignment or a missing stop gives 0.
- The result is added to the voucher's particulars.

#### [TRN-004] Transport Batch Operations
- **Copy previous month:** Clone the assignments of the previous month into the active month.
- **Bulk days adjustment:** Set days charged for all assignments of a month at once.
- **CSV import:** Bulk import of stops and of student assignments, each with a preview before commit.
- **Reordering:** Drag-and-drop ordering of buses and stops.

---

### 6.8 Reporting, Financial Analytics & Student Ledger

#### [REP-001] Student Fee Ledger
- Chronological statement for one student: vouchers (debits), payments (credits), fines and running balance; printable.

#### [REP-002] Student Account History
- A timeline of life-cycle events with categories `status`, `transport`, `academic`, `discount`, `family` and `enrollment`: status changes, class changes, family links, transport changes and discount changes, each with the previous and new value and the operator.

#### [REP-003] Financial Reports (`fees.report`)
1. **Class matrix** registers.
2. **Outstanding arrears:** each student's total outstanding and months unpaid, with status filter and sorting, exportable to PDF and CSV.
3. **Student fee ledgers** (REP-001).
4. **Defaulters summaries** (DEF-001).

---

### 6.9 Security, Audit Trail & System Administration

#### [SEC-001] Operator Audit Trail
- **Permissions:** view `audit.view`; CSV and PDF export `audit.export`.
- Every state change is recorded in `audit_logs` with: timestamp (UTC), operator id, username, name and role, action type, action title, description, module (Collections, Vouchers, Defaulters, Students, Settings, Security, System), target id and label (voucher number, collection number, student registration number, user id, ...), billing month, amount, previous and new value, and a metadata payload.
- **Action types:** `fine_modification`, `bulk_collection`, `collection_payment`, `collection_reversal`, `voucher_generation`, `voucher_edit`, `voucher_deletion`, `carry_forward`, `month_closure`, `student_discount`, `student_creation`, `student_update`, `student_bulk`, `student_deletion`, `operator_security`, `system_cleanup`, `system_restore`, `settings_change`. Bank statement actions are also recorded.
- Actions taken by platform support staff on a school's accounts are recorded in the school's trail as "Platform support".
- **Retention purge:** An operator with `settings.manage` can delete audit entries older than a chosen date (with a dry-run count first). Security, restore and cleanup entries are exempt. There is no other way to remove or edit an entry.
- Student-level history is kept separately in `student_account_history` (REP-002).

#### [SEC-002] Institutional Profile, Currency & Banks
- **Campus profile:** Name, registration number, address, phone, email, website, logo, and the institution's **currency code** (shown on vouchers, receipts and reports).
- **Bank accounts:** Any number per institution, each with bank name, account title, account number, branch code, optional logo, English (left-to-right) instructions, optional right-to-left instructions, an active flag and a default flag. The default active account is printed on vouchers.
- **Appearance:** Theme settings for the screens.
- Changes need `settings.manage` (viewing needs `settings.view`).

#### [SEC-003] Configurable Financial Policy Rules
- **Rounding:** an on/off switch and a multiple from 1 to 100,000 (presets 1, 10, 20, 50), and a separate transport rounding multiple.
- **Default late fee** amount and **default due day** (with an on/off switch).
- **Voucher rules:** prior-month, skipped-month and deletion rules (VOU-006).
- **Print layout:** copy order and default copies (VOU-004).
- **Fee templates:** global, class and student fee heads and labels (6-tier waterfall).
- Policy changes are saved as a group after a confirmation that explains the consequence, and are audited.

#### [SEC-004] Authentication, Sessions & Operator Accounts
- **Sign-in:** Username and password within an institution. Login attempts are rate-limited; the counters are stored in the database so the limit holds across several server instances.
- **Session timeout:** After a period of inactivity (default 10 minutes, configurable from 1 to 180) the operator is signed out with an explanation.
- **Accounts:** Created by an Admin (`users.manage`) or through an invitation code with an expiry date. Platform staff can issue a one-time temporary password that must be changed at next sign-in. Accounts can be deactivated.
- **Passwords** are stored as hashes and are never written to the audit trail.

#### [SEC-005] Backup, Restore & Data Cleanup
- **Backup and restore** (`system.backup`): An Admin can download a full institutional data backup and restore the institution from a backup file (Settings → Database & Backups). A restore is audited. Server-level database backups are a separate deployment task (see `DEPLOYMENT.md`).
- **Data cleanup** (`system.cleanup`): Selection-based clearing of operational data (students, vouchers, collections, classes, families, templates, transport, bank accounts, users), protected by confirmation steps and audited. An institution's deletion has its own confirmation dialog.

---

### 6.10 Multi-Institution Operation & Platform Owner Area

#### [PLT-001] Multiple Institutions
- One installation serves several institutions. Each has its own code, profile, currency, users, data and settings, and every row is tied to its `institution_id`. An institution can be suspended; a suspended institution cannot sign in and nothing is deleted.
- Record numbers (voucher, collection and transaction numbers) come from a per-institution, per-year sequence.

#### [PLT-002] Platform Area (`/platform`)
- A separate sign-in, separate sessions and separate accounts (`platform_admins`) with roles `owner`, `support` and `observer` (see 3.1). The first owner is created on the server with `npm run platform:create-admin`.
- **Dashboards:** Overview, API health, Database and Errors. They keep 14 days of request and database samples, 30 days of error events and 180 days of database size snapshots, and clean up after themselves.
- **Schools:** list schools and their users; reset a user's password (one-time, shown once, valid 72 hours), sign a user out, deactivate or reactivate a user, suspend or reactivate a school.
- **Platform audit log:** every platform action (`platform_audit_logs`); passwords are never recorded.
- **Health endpoint:** `/api/health` reports `ok`, or `degraded` with HTTP 503 when the database cannot be reached.

---

## 7. Data Model Specification

This section describes the PostgreSQL schema the server creates and maintains itself. Business tables carry `institution_id` and are always queried per institution. Editable master tables also carry `version` and `updated_at`.

### 7.1 Entity-Relationship Overview

```
 [institutions] 1 --- * [users] / [operator_invites] / [user_sessions]
      |
      +--- * every business table below (institution_id)

 [classes]  1 --- * [students] * --- 1 [families]
 [students] 1 --- * [fee_templates]        (class, student or global level)
 [students] 1 --- * [vouchers] 1 --- * [voucher_particulars]
 [students] 1 --- * [transport_assignments] * --- 1 [buses]
                                            * --- 1 [stops]
 [collections] 1 --- * [transactions] * --- 1 [vouchers]
 [students] 1 --- * [student_account_history]
 [institutions] 1 --- * [locked_months] / [audit_logs] / [bank_accounts]

 Bank statements:
 [bank_statement_files] 1 --- * [bank_statement_uploads] 1 --- * [bank_statement_transactions]
        transactions --> students, collections, transactions, vouchers (once applied)
        [bank_statement_fragments] (learned matches)   [bank_statement_events] (history)

 Platform area (separate from schools):
 [platform_admins] 1 --- * [platform_sessions];  [platform_audit_logs], [platform_db_*], [platform_api_metrics], [platform_error_events]
```

There is no `month_closures` table: locked months are rows in `locked_months`. Foreign keys connect students to classes and families (a deleted family is cleared from its students), vouchers to students, and transactions and assignments to their parents; transport assignments and fee templates are removed with their student or class, while a student with vouchers cannot be deleted. A shared `rate_limit_counters` table (key, count, reset time) backs login rate limiting across server instances.

### 7.2 Tables and Columns

#### `institutions`
One row per school. Holds the profile, currency, status (active or suspended) and a JSON settings document (rounding, due day, late fee, voucher rules, print layout, session timeout and similar policies).

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `name` | VARCHAR(255) | NOT NULL |
| `code` | VARCHAR(32) | NOT NULL, UNIQUE |
| `registration_no` | VARCHAR(128) |  |
| `address` | TEXT |  |
| `phone` | VARCHAR(64) |  |
| `email` | VARCHAR(128) |  |
| `website` | VARCHAR(255) |  |
| `currency` | VARCHAR(16) | default USD |
| `logo_url` | TEXT |  |
| `status` | VARCHAR(32) | default active |
| `suspended_at` | TIMESTAMPTZ |  |
| `suspended_by` | VARCHAR(128) |  |
| `suspend_reason` | TEXT |  |
| `settings` | JSONB | NOT NULL, default {} |
| `created_at` | TIMESTAMPTZ | default NOW() |
| `updated_at` | TIMESTAMPTZ | default NOW() |

#### `users`
School operators. `role` is Admin, Accountant, Viewer or Custom; `permissions` is the list of permission codes.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `username` | VARCHAR(128) | NOT NULL |
| `email` | VARCHAR(255) |  |
| `password_hash` | TEXT | NOT NULL |
| `full_name` | VARCHAR(128) | NOT NULL |
| `role` | VARCHAR(32) | NOT NULL |
| `permissions` | JSONB | default [] |
| `preferences` | JSONB | default {} |
| `status` | VARCHAR(32) | default active |
| `must_change_password` | BOOLEAN | NOT NULL, default FALSE |
| `temp_password_expires_at` | TIMESTAMPTZ |  |
| `platform_locked` | BOOLEAN | NOT NULL, default FALSE |
| `created_by` | VARCHAR(64) |  |
| `last_login_at` | TIMESTAMPTZ |  |
| `created_at` | TIMESTAMPTZ | default NOW() |
| `updated_at` | TIMESTAMPTZ | default NOW() |

#### `operator_invites`
Time-limited invitation codes for new operators.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `invite_code` | VARCHAR(32) | NOT NULL, UNIQUE |
| `full_name` | VARCHAR(128) | NOT NULL |
| `assigned_role` | VARCHAR(32) | NOT NULL |
| `permissions` | JSONB | default [] |
| `expires_at` | TIMESTAMPTZ | NOT NULL |
| `status` | VARCHAR(32) | default pending |
| `created_by` | VARCHAR(64) | NOT NULL |
| `created_at` | TIMESTAMPTZ | default NOW() |

#### `user_sessions`
Signed-in school sessions.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `session_token` | VARCHAR(128) | PK |
| `user_id` | VARCHAR(64) | NOT NULL, FK → users.id |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `expires_at` | TIMESTAMPTZ | NOT NULL |
| `created_at` | TIMESTAMPTZ | default NOW() |

#### `system_sequences`
Per-institution, per-year counters that produce voucher, collection and transaction numbers.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `institution_id` | VARCHAR(64) | NOT NULL |
| `prefix` | VARCHAR(16) | NOT NULL |
| `year` | VARCHAR(8) | NOT NULL |
| `last_value` | BIGINT | NOT NULL, default 0 |
| `updated_at` | TIMESTAMPTZ | default NOW() |

#### `classes`
Classes with their standard monthly fee. Master records carry `version` for optimistic concurrency.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `name` | VARCHAR(255) | NOT NULL |
| `monthly_fee` | NUMERIC | NOT NULL, default 0 |
| `sort_order` | INTEGER | NOT NULL, default 0 |
| `active` | BOOLEAN | NOT NULL, default TRUE |
| `created_at` | TIMESTAMPTZ | default NOW() |
| `version` | INTEGER | NOT NULL, default 1 |
| `updated_at` | TIMESTAMPTZ | default NOW() |

#### `families`
Family households.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `family_no` | VARCHAR(64) |  |
| `head_name` | VARCHAR(255) | NOT NULL |
| `contact_phone` | VARCHAR(64) |  |
| `father_national_id` | VARCHAR(64) |  |
| `address` | TEXT |  |
| `notes` | TEXT |  |
| `created_at` | TIMESTAMPTZ | default NOW() |
| `version` | INTEGER | NOT NULL, default 1 |
| `updated_at` | TIMESTAMPTZ | default NOW() |

#### `students`
Student records. `status` is Active, Inactive, AutoDeactivated, Withdrawn or Graduated; documents are stored as JSON.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `student_no` | VARCHAR(64) |  |
| `reg_no` | VARCHAR(64) |  |
| `name` | VARCHAR(255) | NOT NULL |
| `admission_date` | VARCHAR(32) |  |
| `first_billing_month` | VARCHAR(16) |  |
| `class_id` | VARCHAR(64) |  |
| `monthly_discount` | NUMERIC | NOT NULL, default 0 |
| `mobile_number` | VARCHAR(64) |  |
| `notes` | TEXT |  |
| `photo_url` | TEXT |  |
| `dob` | VARCHAR(32) |  |
| `gender` | VARCHAR(16) |  |
| `student_national_id` | VARCHAR(64) |  |
| `family_id` | VARCHAR(64) |  |
| `address` | TEXT |  |
| `father_name` | VARCHAR(255) |  |
| `father_national_id` | VARCHAR(64) |  |
| `father_phone` | VARCHAR(64) |  |
| `father_occupation` | VARCHAR(255) |  |
| `mother_name` | VARCHAR(255) |  |
| `mother_national_id` | VARCHAR(64) |  |
| `mother_phone` | VARCHAR(64) |  |
| `documents` | JSONB | NOT NULL, default {} |
| `status` | VARCHAR(32) | NOT NULL, default Active |
| `created_date` | VARCHAR(32) |  |
| `created_at` | TIMESTAMPTZ | default NOW() |
| `version` | INTEGER | NOT NULL, default 1 |
| `updated_at` | TIMESTAMPTZ | default NOW() |

#### `fee_templates`
Fee heads at global (no class or student), class or student level; `month` is `all` for recurring or `YYYY-MM`. `default_amount` is the rate.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(128) | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `kind` | VARCHAR(32) | NOT NULL |
| `label` | VARCHAR(255) | NOT NULL |
| `default_amount` | NUMERIC | NOT NULL, default 0 |
| `sort_order` | INTEGER | NOT NULL, default 0 |
| `class_id` | VARCHAR(64) |  |
| `student_id` | VARCHAR(64) |  |
| `month` | VARCHAR(16) |  |
| `created_at` | TIMESTAMPTZ | default NOW() |
| `version` | INTEGER | NOT NULL, default 1 |
| `updated_at` | TIMESTAMPTZ | default NOW() |

#### `vouchers`
Fee vouchers. `status` is Issued, Partial, Paid, Carried or Reversed; `voucher_type` is Monthly or Admission. At most one voucher per student and month that is not Reversed.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `voucher_no` | VARCHAR(64) |  |
| `student_id` | VARCHAR(64) | NOT NULL |
| `month` | VARCHAR(16) | NOT NULL |
| `class_id` | VARCHAR(64) |  |
| `issue_date` | VARCHAR(32) |  |
| `due_date` | VARCHAR(32) |  |
| `gross_total` | NUMERIC | NOT NULL, default 0 |
| `discount_total` | NUMERIC | NOT NULL, default 0 |
| `prev_balance` | NUMERIC | NOT NULL, default 0 |
| `late_fee_rate` | NUMERIC | NOT NULL, default 0 |
| `rounding_multiple` | NUMERIC |  |
| `net_due` | NUMERIC | NOT NULL, default 0 |
| `amount_paid` | NUMERIC | NOT NULL, default 0 |
| `status` | VARCHAR(32) | NOT NULL, default Issued |
| `voucher_type` | VARCHAR(32) |  |
| `carry_forward_month` | VARCHAR(16) |  |
| `carried_late_fine` | NUMERIC |  |
| `fine_since_payment` | NUMERIC | NOT NULL, default 0 |
| `notes` | TEXT |  |
| `created_date` | VARCHAR(32) |  |
| `created_at` | TIMESTAMPTZ | default NOW() |
| `updated_at` | TIMESTAMPTZ | default NOW() |

#### `voucher_particulars`
Line items of a voucher (kind, label, amount, order).

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `voucher_id` | VARCHAR(64) | NOT NULL, FK → vouchers.id |
| `kind` | VARCHAR(32) | NOT NULL |
| `label` | VARCHAR(255) | NOT NULL |
| `amount` | NUMERIC | NOT NULL |
| `sort_order` | INTEGER | NOT NULL, default 0 |

#### `collections`
Collection batches (one per counter payment, bulk import or bank statement posting).

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `collection_no` | VARCHAR(64) |  |
| `date` | VARCHAR(32) |  |
| `total_amount` | NUMERIC | NOT NULL, default 0 |
| `transaction_count` | INTEGER | NOT NULL, default 0 |
| `notes` | TEXT |  |
| `is_bulk_import` | BOOLEAN | NOT NULL, default FALSE |
| `created_at` | TIMESTAMPTZ | default NOW() |

#### `transactions`
Individual payments applied to vouchers. `payment_mode` is SchoolCashier, BankDeposit or OnlineTransfer.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `txn_no` | VARCHAR(64) |  |
| `collection_id` | VARCHAR(64) |  |
| `voucher_id` | VARCHAR(64) | NOT NULL |
| `student_id` | VARCHAR(64) | NOT NULL |
| `month` | VARCHAR(16) |  |
| `amount` | NUMERIC | NOT NULL |
| `fine_added` | NUMERIC |  |
| `payment_mode` | VARCHAR(32) |  |
| `reference_no` | VARCHAR(128) |  |
| `notes` | TEXT |  |
| `date` | VARCHAR(32) |  |
| `created_at` | TIMESTAMPTZ | default NOW() |

#### `buses`
Vehicles.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `bus_number` | VARCHAR(64) |  |
| `model` | VARCHAR(128) |  |
| `reg_number` | VARCHAR(64) |  |
| `driver_name` | VARCHAR(255) |  |
| `driver_phone` | VARCHAR(64) |  |
| `route_name` | VARCHAR(255) |  |
| `active` | BOOLEAN | NOT NULL, default TRUE |
| `sort_order` | INTEGER | NOT NULL, default 0 |
| `created_at` | TIMESTAMPTZ | default NOW() |
| `version` | INTEGER | NOT NULL, default 1 |
| `updated_at` | TIMESTAMPTZ | default NOW() |

#### `stops`
Bus stops and their monthly fares.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `name` | VARCHAR(255) |  |
| `area` | VARCHAR(255) |  |
| `landmark` | VARCHAR(255) |  |
| `monthly_fare` | NUMERIC | NOT NULL, default 0 |
| `sort_order` | INTEGER | NOT NULL, default 0 |
| `created_at` | TIMESTAMPTZ | default NOW() |
| `version` | INTEGER | NOT NULL, default 1 |
| `updated_at` | TIMESTAMPTZ | default NOW() |

#### `transport_assignments`
Per student per month: bus, stop, trip type (RoundTrip or OneWay), days charged and discount.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `student_id` | VARCHAR(64) | NOT NULL |
| `month` | VARCHAR(16) | NOT NULL |
| `bus_id` | VARCHAR(64) |  |
| `stop_id` | VARCHAR(64) |  |
| `trip_type` | VARCHAR(32) |  |
| `days_charged` | INTEGER | NOT NULL, default 0 |
| `discount` | NUMERIC | NOT NULL, default 0 |
| `active` | BOOLEAN | NOT NULL, default TRUE |
| `created_at` | TIMESTAMPTZ | default NOW() |
| `version` | INTEGER | NOT NULL, default 1 |
| `updated_at` | TIMESTAMPTZ | default NOW() |

#### `bank_accounts`
Bank accounts printed on vouchers; the default active account is used.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `bank_name` | VARCHAR(255) |  |
| `title` | VARCHAR(255) |  |
| `account_number` | VARCHAR(64) |  |
| `branch_code` | VARCHAR(32) |  |
| `instructions_ltr` | TEXT |  |
| `instructions_rtl` | TEXT |  |
| `instructions_line1` | TEXT |  |
| `instructions_line2` | TEXT |  |
| `logo_url` | TEXT |  |
| `active` | BOOLEAN | NOT NULL, default TRUE |
| `is_default` | BOOLEAN | NOT NULL, default FALSE |
| `created_at` | TIMESTAMPTZ | default NOW() |
| `version` | INTEGER | NOT NULL, default 1 |
| `updated_at` | TIMESTAMPTZ | default NOW() |

#### `audit_logs`
Operator audit trail (see SEC-001).

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `timestamp` | TIMESTAMPTZ | NOT NULL, default NOW() |
| `operator_id` | VARCHAR(64) |  |
| `operator_username` | VARCHAR(128) |  |
| `operator_name` | VARCHAR(255) |  |
| `operator_role` | VARCHAR(32) |  |
| `action_type` | VARCHAR(64) | NOT NULL |
| `action_title` | VARCHAR(255) |  |
| `description` | TEXT |  |
| `module` | VARCHAR(64) |  |
| `target_id` | VARCHAR(128) |  |
| `target_label` | VARCHAR(255) |  |
| `month` | VARCHAR(16) |  |
| `amount` | NUMERIC |  |
| `previous_value` | TEXT |  |
| `new_value` | TEXT |  |
| `metadata` | JSONB |  |

#### `student_account_history`
Per-student event timeline (see REP-002).

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `student_id` | VARCHAR(64) | NOT NULL |
| `timestamp` | TIMESTAMPTZ | default NOW() |
| `date` | VARCHAR(32) |  |
| `category` | VARCHAR(32) |  |
| `action_title` | VARCHAR(255) |  |
| `description` | TEXT |  |
| `previous_value` | TEXT |  |
| `new_value` | TEXT |  |
| `operator_name` | VARCHAR(255) |  |
| `operator_role` | VARCHAR(32) |  |
| `month` | VARCHAR(16) |  |
| `metadata` | JSONB |  |

#### `locked_months`
Locked billing months per institution (see DEF-003).

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `institution_id` | VARCHAR(64) | NOT NULL |
| `month` | VARCHAR(16) | NOT NULL |
| `locked_at` | TIMESTAMPTZ | default NOW() |
| `locked_by` | VARCHAR(128) |  |
| `locked_by_name` | VARCHAR(255) |  |
| `notes` | TEXT |  |

#### `bank_statement_files`
The original uploaded statement file (bytes) and its hash; unique per institution and hash.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `file_hash` | CHAR(64) | NOT NULL |
| `filename` | VARCHAR(255) | NOT NULL |
| `mime_type` | VARCHAR(128) |  |
| `size_bytes` | INTEGER | NOT NULL |
| `content` | BYTEA | NOT NULL |
| `created_at` | TIMESTAMPTZ | NOT NULL, default NOW() |

#### `bank_statement_uploads`
One row per loaded statement: fee month, adapter, bank, period, parse status, counts and who uploaded it.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `fee_month` | VARCHAR(7) | NOT NULL |
| `filename` | VARCHAR(255) | NOT NULL |
| `file_hash` | CHAR(64) | NOT NULL |
| `file_id` | VARCHAR(64) | FK → bank_statement_files.id |
| `adapter_id` | VARCHAR(64) |  |
| `adapter_version` | VARCHAR(32) |  |
| `bank_name` | VARCHAR(128) |  |
| `account_number` | VARCHAR(64) |  |
| `period_from` | VARCHAR(10) |  |
| `period_to` | VARCHAR(10) |  |
| `parse_status` | VARCHAR(16) | NOT NULL |
| `parse_error` | TEXT |  |
| `warnings` | JSONB | NOT NULL, default [] |
| `total_credits` | INTEGER | NOT NULL, default 0 |
| `new_count` | INTEGER | NOT NULL, default 0 |
| `duplicate_count` | INTEGER | NOT NULL, default 0 |
| `uploaded_by` | VARCHAR(64) |  |
| `uploaded_by_name` | VARCHAR(255) |  |
| `uploaded_at` | TIMESTAMPTZ | NOT NULL, default NOW() |

#### `bank_statement_transactions`
Credits from statements. `status` is pending, assigned, applied, ignored or duplicate; the fingerprint is unique per institution except for duplicates. Applied rows link to the collection, payment and voucher.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `upload_id` | VARCHAR(64) | NOT NULL, FK → bank_statement_uploads.id |
| `row_index` | INTEGER | NOT NULL, default 0 |
| `fingerprint` | CHAR(64) | NOT NULL |
| `txn_date` | VARCHAR(10) | NOT NULL |
| `amount` | NUMERIC(14,2) | NOT NULL |
| `description` | TEXT | NOT NULL, default  |
| `reference` | VARCHAR(255) |  |
| `balance` | NUMERIC(16,2) |  |
| `raw` | JSONB | NOT NULL, default {} |
| `status` | VARCHAR(16) | NOT NULL, default pending |
| `duplicate_of` | VARCHAR(64) |  |
| `student_id` | VARCHAR(64) |  |
| `assigned_by` | VARCHAR(64) |  |
| `assigned_by_name` | VARCHAR(255) |  |
| `assigned_at` | TIMESTAMPTZ |  |
| `ignore_reason` | TEXT |  |
| `ignored_by` | VARCHAR(64) |  |
| `ignored_at` | TIMESTAMPTZ |  |
| `collection_id` | VARCHAR(64) |  |
| `payment_txn_id` | VARCHAR(64) |  |
| `voucher_id` | VARCHAR(64) |  |
| `dues_amount` | NUMERIC(14,2) |  |
| `fine_amount` | NUMERIC(14,2) |  |
| `payment_mode` | VARCHAR(16) |  |
| `applied_by` | VARCHAR(64) |  |
| `applied_by_name` | VARCHAR(255) |  |
| `applied_at` | TIMESTAMPTZ |  |
| `created_at` | TIMESTAMPTZ | NOT NULL, default NOW() |

#### `bank_statement_fragments`
What the matcher has learned: words, phrases and numbers from narrations linked to students.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | BIGSERIAL | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `student_id` | VARCHAR(64) | NOT NULL |
| `fragment` | VARCHAR(60) | NOT NULL |
| `kind` | VARCHAR(8) | NOT NULL |
| `hits` | INTEGER | NOT NULL, default 1 |
| `source_txn_id` | VARCHAR(64) |  |
| `created_at` | TIMESTAMPTZ | NOT NULL, default NOW() |
| `last_seen_at` | TIMESTAMPTZ | NOT NULL, default NOW() |

#### `bank_statement_events`
History of assign, ignore, apply and similar actions on statement transactions.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | BIGSERIAL | PK |
| `institution_id` | VARCHAR(64) | NOT NULL, FK → institutions.id |
| `upload_id` | VARCHAR(64) |  |
| `txn_id` | VARCHAR(64) |  |
| `action` | VARCHAR(24) | NOT NULL |
| `from_student_id` | VARCHAR(64) |  |
| `to_student_id` | VARCHAR(64) |  |
| `user_id` | VARCHAR(64) |  |
| `user_name` | VARCHAR(255) |  |
| `detail` | JSONB | NOT NULL, default {} |
| `at` | TIMESTAMPTZ | NOT NULL, default NOW() |

#### `platform_admins`
Platform staff (roles owner, support, observer).

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `username` | VARCHAR(128) | NOT NULL |
| `password_hash` | TEXT | NOT NULL |
| `full_name` | VARCHAR(128) | NOT NULL |
| `role` | VARCHAR(32) | NOT NULL |
| `status` | VARCHAR(32) | NOT NULL, default active |
| `last_login_at` | TIMESTAMPTZ |  |
| `created_by` | VARCHAR(64) |  |
| `created_at` | TIMESTAMPTZ | default NOW() |
| `updated_at` | TIMESTAMPTZ | default NOW() |

#### `platform_sessions`
Platform sessions.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `session_token` | VARCHAR(128) | PK |
| `admin_id` | VARCHAR(64) | NOT NULL, FK → platform_admins.id |
| `expires_at` | TIMESTAMPTZ | NOT NULL |
| `created_at` | TIMESTAMPTZ | default NOW() |

#### `platform_audit_logs`
Platform action log.

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | VARCHAR(64) | PK |
| `timestamp` | TIMESTAMPTZ | NOT NULL, default NOW() |
| `admin_id` | VARCHAR(64) |  |
| `admin_username` | VARCHAR(128) |  |
| `admin_role` | VARCHAR(32) |  |
| `action_type` | VARCHAR(64) | NOT NULL |
| `action_title` | VARCHAR(255) |  |
| `description` | TEXT |  |
| `target_institution_id` | VARCHAR(64) |  |
| `target_user_id` | VARCHAR(64) |  |
| `metadata` | JSONB |  |

#### `platform_db_snapshots`
Database size snapshots (kept 180 days).

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `ts` | TIMESTAMPTZ | PK |
| `payload` | JSONB | NOT NULL |

#### `platform_api_metrics`
Per-minute API request counts, errors and latency buckets (14 days).

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `instance` | VARCHAR(64) | NOT NULL |
| `minute` | TIMESTAMPTZ | NOT NULL |
| `method` | VARCHAR(8) | NOT NULL |
| `route` | VARCHAR(200) | NOT NULL |
| `count` | INTEGER | NOT NULL, default 0 |
| `errors_4xx` | INTEGER | NOT NULL, default 0 |
| `errors_5xx` | INTEGER | NOT NULL, default 0 |
| `total_ms` | BIGINT | NOT NULL, default 0 |
| `max_ms` | INTEGER | NOT NULL, default 0 |
| `buckets` | INTEGER[] | NOT NULL |

#### `platform_error_events`
Error events (30 days).

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `id` | BIGSERIAL | PK |
| `ts` | TIMESTAMPTZ | NOT NULL, default NOW() |
| `instance` | VARCHAR(64) |  |
| `kind` | VARCHAR(32) | NOT NULL |
| `institution_id` | VARCHAR(64) |  |
| `user_id` | VARCHAR(64) |  |
| `method` | VARCHAR(8) |  |
| `route` | VARCHAR(200) |  |
| `status` | INTEGER |  |
| `code` | VARCHAR(64) |  |
| `message` | TEXT |  |
| `request_id` | VARCHAR(32) |  |
| `duration_ms` | INTEGER |  |
| `meta` | JSONB |  |

#### `platform_db_samples`
Database health samples: latency, pool, connections, size, transaction counters (14 days).

| Column | Type | Constraints |
| :--- | :--- | :--- |
| `instance` | VARCHAR(64) | NOT NULL |
| `ts` | TIMESTAMPTZ | NOT NULL |
| `ok` | BOOLEAN | NOT NULL |
| `latency_ms` | INTEGER |  |
| `pool_total` | INTEGER |  |
| `pool_idle` | INTEGER |  |
| `pool_waiting` | INTEGER |  |
| `connections` | INTEGER |  |
| `db_size_bytes` | BIGINT |  |
| `xact_commit` | BIGINT |  |
| `xact_rollback` | BIGINT |  |
| `deadlocks` | BIGINT |  |
| `blks_hit` | BIGINT |  |
| `blks_read` | BIGINT |  |
| `error` | TEXT |  |

---

## 8. Business Rules Catalog

| Rule ID | Domain | Name | Formal Rule Definition |
| :--- | :--- | :--- | :--- |
| **BR-FEE-001** | Fee Math | **Rounding Multiple** | The net due of a voucher is rounded UP to the nearest multiple $M$, a whole number with $1 \le M \le 100{,}000$ ($M = 1$ when rounding is off). The multiple used is stored on the voucher. Transport has its own multiple. |
| **BR-FEE-002** | Fee Math | **Non-Negative Net Due** | Net payable on a voucher cannot be negative: $\text{netDue} \ge 0$. If total deductions exceed charges, $\text{netDue} = 0$. |
| **BR-FEE-003** | Waterfall | **Override Exclusivity** | More specific tiers in the 6-Tier Waterfall completely shadow less specific tiers for that `ParticularKind`. They do not sum together. |
| **BR-VOU-001** | Vouchers | **First Billing Month Guard** | No voucher may be generated for a student for a month before that student's first billing month. |
| **BR-VOU-002** | Vouchers | **One Voucher per Month** | A student cannot have more than one voucher for the same month other than `Reversed` ones (enforced by a unique index). |
| **BR-VOU-003** | Vouchers | **Period Lock Guard** | No voucher may be created, edited, reissued or deleted for a locked month. |
| **BR-VOU-004** | Vouchers | **Generation and Deletion Rules** | Generating a prior or skipped month and deleting a voucher that has newer vouchers follow the institution's voucher rules (VOU-006). |
| **BR-COL-001** | Collections | **Payments Target the Newest Voucher** | A payment is accepted only against the student's newest voucher that is not `Reversed`, for an unlocked month, and only if that voucher is not `Carried`. The amount must be above zero. |
| **BR-COL-002** | Collections | **Reversal Restores Balances** | Reversing a collection removes its payments and recalculates the affected vouchers and every later voucher in the chain. It is refused for a locked month. |
| **BR-DEF-001** | Defaulters | **Carry-Forward Precedence** | When a balance is carried into the next month the source voucher becomes `Carried` and cannot accept direct payments; its balance moves to the next voucher's `PreviousBalance`. |
| **BR-CLS-001** | Month Lock | **No Open Balances** | A month can be locked only when no voucher in it has an unpaid balance (each must be paid or carried forward). |
| **BR-CLS-002** | Month Lock | **Admin Unlock, Newest First** | Only an `Admin` can unlock a month, a reason is required, and a month cannot be unlocked while later months are locked. |
| **BR-TRN-001** | Transport | **One-Way Halving Rule** | If a transport assignment's trip type is `OneWay`, the fare is multiplied by 0.5. |
| **BR-AUD-001** | Audit | **Append-Only Through the Application** | The application offers no way to edit an audit entry. The only removal is the retention purge of entries older than a chosen date, which never removes security, restore or cleanup entries. |
| **BR-BST-001** | Bank Statements | **No Double Loading** | A statement file with identical bytes, or one in which every transaction is already known, is rejected at upload. A transaction fingerprint is unique per institution, so the same credit cannot be posted twice. |
| **BR-BST-002** | Bank Statements | **Delete Reverses Everything** | Deleting a statement reverses all its posted collections and removes all its data in one transaction, and is refused if any affected month is locked. Reversing posted payments also needs `fees.delete`. |
| **BR-BST-003** | Bank Statements | **Database-Confirmed Changes** | Assigning, ignoring, posting and deleting are confirmed by the server before the screen changes; the screen shows only data loaded from the database. |
| **BR-TEN-001** | Tenancy | **Institution Isolation** | Every read and write is scoped to the signed-in institution. School accounts cannot reach the platform area and platform accounts cannot act as school operators. |
| **BR-SEC-001** | Security | **Explicit Permissions** | A non-Admin operator may do only what their listed permission codes allow; there are no implied permissions. |

---

## 9. Non-Functional Requirements

### 9.1 Performance & Throughput (design targets)
These are targets for sizing; they are not covered by automated tests.
- **Batch Voucher Generation:** Generate vouchers for an institution of 5,000 students in under **30 seconds**.
- **Search Response:** Student search queries return in under **100 milliseconds** over 50,000 student records.
- **Bulk CSV Ingestion:** Validate a 1,000-row collection CSV in under **3 seconds**.

### 9.2 Financial Precision & Data Integrity
- **Numeric Types:** Money is stored in PostgreSQL `NUMERIC` columns, and net due, fines and transport fares are rounded up to whole multiples, so billed amounts are whole currency units.
- **ACID Transactions:** Every financial settlement, carry-forward, payment reversal, bank statement posting and bank statement deletion runs in one database transaction with row locks (`SELECT ... FOR UPDATE`), and refuses to touch a locked month.
- **Concurrency:** Master records carry a `version`; a stale write is rejected. Only one bank statement write runs at a time on a screen.

### 9.3 Security & Regulatory Compliance
- **Authorization:** Every API route checks the session and the specific permission before running (`requireAuth(<permission>)`); platform routes are separately guarded and are checked by an automated guard script (`npm run check`).
- **Passwords:** Salted PBKDF2-HMAC-SHA256 (100,000 iterations). Minimum lengths apply to platform admin passwords (12 to 128 characters).
- **Sessions & CSRF:** HTTP-only, SameSite=Lax cookies; unsafe requests from a foreign origin are rejected; the secure-cookie flag is switched on when HTTPS is used.
- **Rate limiting:** Login attempts are limited using counters kept in the database.
- **Data at rest:** National identification numbers are stored as ordinary text; the system does not encrypt them. Disk-level encryption and database access control are deployment responsibilities.
- **Session timeout:** Inactivity sign-out, default 10 minutes (1 to 180).

### 9.4 Availability & Disaster Recovery
- **Backups:** Schedule `pg_dump` backups of the database (`scripts/backup.sh` on Linux, `scripts/backup.bat` on Windows) and copy them off the server. Point-in-time recovery is not provided by the application.
- **Per-institution backup and restore** from Settings (`system.backup`).
- **Health:** `/api/health` and the platform dashboards report database reachability, latency and pool figures.

---

## 10. External Interfaces and Logical Integrations

### 10.1 Bank Deposit Voucher
- The system prints 3-copy vouchers for over-the-counter deposit at bank branches (VOU-004). The voucher carries the voucher number, the student's registration number and the amounts; it has no barcode, so reconciliation is by registration number and voucher number.

### 10.2 Bulk Collection CSV
- A `.csv` file with columns detected automatically (registration number, paid amount, fine, payment date, payment mode, reference number), previewed and then posted in one transaction (COL-003).

### 10.3 Bank Statement Files
- **Formats:** PDF, CSV and XLSX, read by generic adapters (`generic-pdf`, `generic-csv`, `generic-xlsx`) that extract credit transactions. The adapter name and version are stored with each upload so a layout-specific adapter can be added later without changing stored data.
- **Output:** Posted collections in the normal collection tables (COL-005).

### 10.4 Other Imports and Exports
- CSV import of students, fee template overrides, transport stops and transport assignments, each with a preview.
- CSV and PDF export of defaulters, arrears, the audit trail, student lists and vouchers (single PDF or ZIP of PDFs).
- Institution backup download and restore (SEC-005).

### 10.5 Operations
- `/api/health` for monitoring; `scripts/backup.sh` and `scripts/backup.bat` for database backups; `npm run platform:create-admin` to create the first platform owner.

---

## 11. Workflows and State Machines

### 11.1 Fee Voucher Lifecycle State Diagram
```
                     [ Start ]
                         |
                         | (Batch or Individual Generation; Monthly or Admission)
                         v
                    +----------+
                    |  Issued  |<-------------------------------+
                    +----------+                                |
                         |                                      |
         +---------------+---------------+                      |
         | (Partial Payment)             | (Full Payment)       | (Payment Reversal
         v                               v                      |  restores the balance)
   +-----------+                   +-----------+                |
   |  Partial  |------------------>|   Paid    |----------------+
   +-----------+  (Full Settlement)+-----------+
         |
         | (Carry-Forward of an unpaid balance; Issued or Partial)
         v
   +-----------+
   |  Carried  | (Balance moved to the next voucher's PreviousBalance;
   +-----------+  closed to direct payment; can be undone)

 A voucher can also be deleted (per the deletion rule). `Reversed` is a reserved
 status that is honoured but not set by any current screen.
 A locked month freezes every state change for the vouchers in it.
```

### 11.2 Month Lock State Diagram
```
  [ Open month ] --(no voucher has an unpaid balance; defaulters.manage)--> [ Locked ]
        ^                                                                       |
        |                                                                       |
        +------(Admin only, reason required, newest locked month first)--------+
```

### 11.3 Bank Statement Transaction State Diagram
```
  [ Uploaded credit ] --(fingerprint already known)--> [ duplicate ]  (cannot be posted)
          |
          v
     [ pending ] --(assign student)--> [ assigned ] --(Review & Apply)--> [ applied ]
          |                                |                                  |
          +----------(ignore, reason)------+--> [ ignored ]                   |
                                                                              |
  Deleting the whole statement reverses every applied row's collection -------+
  and removes all rows, events, learned suggestions and the stored file.
```

---

## 12. Acceptance Criteria and Test Scenarios

### Test Scenario 1: Family Linking
- **Given:** Two students `STU-A` and `STU-B` are linked under Family `FAM-100`.
- **When:** An operator opens the profile of `STU-A`.
- **Then:** The profile shows the linked family `FAM-100` and its head name. Each student keeps their own vouchers and balances; no household total is calculated.

### Test Scenario 2: 6-Tier Waterfall Inheritance Conflict
- **Given:**
  - Global Tuition baseline is set to $5,000$.
  - Class 5 Recurring Tuition template is set to $4,500$.
  - Student `REG-001` (in Class 5) has a Student-Recurring Tuition override of $4,000$.
  - Student `REG-001` has a Student Month-Specific override for September 2026 of $3,500$.
- **When:** September 2026 vouchers are generated.
- **Then:** The system bills `REG-001` exactly $3,500$ for Tuition, proving Tier 1 takes strict precedence over Tiers 2, 4, and 6.

### Test Scenario 3: Financial Rounding Multiples
- **Given:** A student has Tuition = $4,120$, Flex1 = $105$, and Discount = $200$. Raw net due is $4,120 + 105 - 200 = 4,025$.
- **When:** Vouchers are generated under different rounding multiples:
  - $M = 1$: $\text{netDue} = 4,025$.
  - $M = 5$: $\text{netDue} = 4,025$.
  - $M = 10$: $\text{netDue} = 4,030$.
  - $M = 20$: $\text{netDue} = 4,040$.
  - $M = 50$: $\text{netDue} = 4,050$.
  - $M = 100$: $\text{netDue} = 4,100$.
- **Then:** Values match these figures. A multiple of $0$, a negative or fractional number, or a number above $100,000$ is rejected by the settings validation.

### Test Scenario 4: Pro-Rated Transport Fee
- **Given:** Bus Stop "Sector 4" monthly fare is $3,000$. A student is assigned `OneWay` transit in a 30-day month with `daysCharged = 15` and a transport discount of $100$.
- **When:** Generating the monthly voucher.
- **Then:**
  $$\text{raw} = (3,000 - 100) \times \frac{15}{30} \times 0.5 = 725$$
  With a transport rounding multiple of $1$ the `Transport` line item is $725$; with the default multiple of $10$ it is $730$. In a 31-day month the ratio is $15/31$.

### Test Scenario 5: Bulk CSV Collection with an Invalid Row
- **Given:** A collection CSV with 3 rows: `REG-01` for $5,000$, `REG-GHOST` for $3,000$ and `REG-03` for $4,000$.
- **When:** The file is loaded in the bulk collection screen.
- **Then:**
  1. The preview flags row 2 as invalid with `No student found with Reg # "REG-GHOST"`, and the invalid count shows 1.
  2. The confirm button is disabled while any row is invalid.
  3. After the operator removes row 2 and loads the file again, both rows are valid and "Confirm & Record 2 Selected Collection(s)" posts $9,000$ in one transaction.

### Test Scenario 6: Month Lock Blocking
- **Given:** Month `2026-08` has 120 vouchers: 118 `Paid`, 1 `Carried` and 1 `Issued` with $1,500$ unpaid.
- **When:** An accountant tries to lock `2026-08`.
- **Then:** The server refuses with `2026-08 cannot be locked: 1 voucher(s) still have an unpaid balance (<voucher no>). Collect payment or carry the balance forward first.` After the balance is collected or carried forward, the lock succeeds, and an attempt to record a payment in that month is refused until an Admin unlocks it with a reason.

### Test Scenario 7: Bank Statement Duplicate Upload
- **Given:** A statement file has been loaded for `2026-10`.
- **When:** The same file (identical bytes) is uploaded again, or a different file in which every transaction was already loaded.
- **Then:** The upload is rejected with a message; no new statement record is created. A file that contains some known and some new transactions is accepted, the known ones are marked `duplicate`, and only the new ones can be assigned.

### Test Scenario 8: Delete a Posted Statement
- **Given:** A statement has been posted, creating collections and payments for 12 students in an unlocked month.
- **When:** An operator with `fees.collect` and `fees.delete` confirms deleting the statement after reading the preview.
- **Then:** In one transaction the 12 payments are reversed, the vouchers return to their earlier balances and statuses, and the statement, its transactions, events, learned suggestions and stored file disappear. If any affected month is locked, or the operator lacks `fees.delete`, nothing changes.

---

## 13. Assumptions, Dependencies, and Constraints

1. **PostgreSQL:** The system requires PostgreSQL (with the `pg_trgm` extension) reachable through `DATABASE_URL` or the `POSTGRES_*` settings. Tables are created and updated by the server on start.
2. **Runtime and hosting:** Node.js; deployable with Docker Compose, on Linux with systemd and Nginx, or natively on Windows as a service (see `DEPLOYMENT.md`).
3. **Currency:** One currency per institution, chosen in the campus profile. Money is shown without decimals.
4. **Printing:** The 3-copy voucher is laid out for A4 landscape on a black-and-white printer.
5. **Time:** Audit and ledger timestamps are stored with time zone; billing months are `YYYY-MM` strings.
6. **Browsers:** A current desktop browser; bank statement PDFs are read on the server, and right-to-left bank instructions on vouchers are drawn by the browser.

---

## 14. Appendices

### Appendix A: Permitted Particular Heads Enum
```
ParticularKind:
  - Tuition
  - Transport
  - Flex1
  - Flex2
  - Flex3
  - Flex4
  - Discount
  - PreviousBalance
  - Fine
```

### Appendix B: Rounding Settings
```
RoundingMultiple:          whole number, 1 to 100000 (presets: 1, 10, 20, 50)
RoundingEnabled:           true / false (false behaves as multiple 1)
TransportRoundingMultiple: whole number, 1 or more (default 10)
RoundingMode:              CEIL (always round up)
```

### Appendix C: Enumerations
```
UserRole:                 Admin | Accountant | Viewer | Custom
PlatformRole:             owner | support | observer
StudentStatus:            Active | Inactive | AutoDeactivated | Withdrawn | Graduated
VoucherStatus:            Issued | Partial | Paid | Carried | Reversed (reserved)
VoucherType:              Monthly | Admission
PaymentMode:              SchoolCashier | BankDeposit | OnlineTransfer
TripType:                 RoundTrip | OneWay
PriorMonthVoucherRule:    strict | recalculate
SkippedMonthVoucherRule:  strict | warning | allow
VoucherDeletionResolution: cascade | auto-heal | manual
VoucherCopyType:          bank | institute | student
BankStatementTxnStatus:   pending | assigned | applied | ignored | duplicate
```

### Appendix D: Document Maintenance
This document describes the system as implemented. When behaviour changes, update the matching section and add a row to the revision history in 1.2.
