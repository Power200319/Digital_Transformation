# MLCIS Dynamic Auto Schedule Generator — V1 Functional Specification

**Owner:** Analyst (Business & System Analyst)  
**Date:** 2026-12-23  
**Status:** Approved baseline for Phase 1A (`MLCIS-1A-01` handoff)  
**Source Reference (read-only):** `D:\1-Schedule ( កាលវិភាគ )\MLCIS_PL_Student_And_Teacher_Schedule_2026_2027_Update_16_12_26.xlsx`  
**Privacy Note:** No staff phone numbers or personal contact details are included in this document.

---

## 1. Goal & Scope

### Confirmed by Samnang
- Build a **dynamic Auto Generate Schedule** system with **selective/scoped generation**: user can choose **any single class, subset of classes, or all classes** (e.g., only `G1`/`1A`), and for each chosen class pick **which teachers, subjects, and hours/week** to include before generating.
- **V1 Phase 1A Sample Fixtures:** `1A`, `1B` (from sheet `1A&1B`), `2A`, `3A`, `4A`, `5A`, `6A` (7 classes with uniform `4+4` structure) — **strictly sample test fixtures, NOT hardcoded**. The system must generate dynamically for whatever classes exist.
- Each teacher has a **different weekly teaching hour limit/load** (`#T.Hrs` in `TIMESHEET - PL`, approved as the V1 baseline `max_hours_per_week`, editable dynamically, plus separate `Home Room` hours) and optional per-teacher `max_hours_per_day` support.
- When teachers change (resign, hire, reassign, adjust hours), the system must handle updates dynamically without breaking schedules.
- Export output in the **exact existing MLCIS Excel template format** (preserving logos, colors, merged cells, `Time Swift` table, and `Registrar's Office` block) by replacing only dynamic data.
- **Confirmed Tech Stack (from Samnang):** Backend **Django**, Frontend **React.js**.

### Next Phase Scope (Phase 1B)
- Add `K1-A–K3-A`, `7A–8A` (`4+5` starting `12:05 PM`), and evening `Teacher Part time` (`5:00–6:30 PM`).

---

## 2. Dynamic Data Model

1. **`teachers`**: `teacher_id` (unique PK, e.g., `00523`), `name_en`, `name_kh`, `employment_status` (`SFT` | `PT`), `max_hours_per_week` (baseline from `#T.Hrs`, dynamic per teacher), `max_hours_per_day` (optional per teacher, nullable until set by admin), `homeroom_hours_per_week`, `campus_note`, `active_status` (`Active` | `Resigned` | `Inactive`), `effective_from`, `effective_to`.
2. **`campuses` & `classes`**:
   - `campuses`: `campus_id`, `campus_code` (e.g., `PL`, `CAR`, `GPP`), `campus_name`.
   - `classes`: `class_id`, `campus_id`, `level` (`Kinder` | `Primary` | `Secondary` | `HighSchool`), `grade` (`K1`–`K3`, `1`–`12`), `section` (`A`, `B`, `C`, `D`...), `grade_label`, `room_label` (nullable), `template_type` (`PRIMARY_4x4` | `SECONDARY_4x5` | custom), `has_monthly_swap` (boolean), `active_status`.
3. **`subjects`**: `subject_id`, `name_en`, `name_kh`, `curriculum` (`Khmer` | `Int.` | `HomeRoom` | `PartTimeEvening`), `default_double_period` (boolean, TBD).
4. **`time_slots`**: `template_type`, `session` (`Morning` | `Afternoon` | `Evening`), `period_no`, `start_time`, `end_time`, `day_of_week` (`Mon`–`Fri`).
5. **`teaching_assignments`**: `assignment_id`, `academic_year`, `class_id`, `subject_id`, `teacher_id`, `hours_per_week`, `effective_from`.
6. **`teacher_unavailability` (incl. Reserved Slots)**: `teacher_id`, `day_of_week`, `time_slot_id`, `reason` (`PT_Unavailable` | `Other_Campus` | `Reserved_OutOfScope_Grade`).
7. **`schedule_versions`**: `version_id`, `academic_year`, `valid_from_date`, `created_date`, `change_note`, `status` (`Draft` | `Published` | `Archived`).
8. **`schedule_entries`**: `version_id`, `class_id`, `day_of_week`, `time_slot_id`, `subject_id`, `teacher_id`, `room_label`, `is_locked` (boolean).

---

## 3. Hard Rules & Generation Algorithm (5 Steps)

- **HR-01 (No teacher clash):** One `teacher_id` cannot be assigned to two classes in the same slot.
- **HR-02 (No class clash):** One `class_id` cannot have two subjects in the same slot.
- **HR-03 (Weekly hours match):** Total assigned periods per `(class_id, subject_id)` equals `hours_per_week`.
- **HR-04 (Unavailability & reserved slots respected):** Never place a teacher in blocked/reserved slots.
- **HR-05 (Room clash when rooms provided):** No two classes share the same non-empty `room_label` in the same slot.
- **HR-06 (Per-teacher weekly hour limit):** Total assigned hours per `teacher_id` `<= max_hours_per_week` (accounting for reserved out-of-scope hours). Optional `max_hours_per_day` enforced when set.

### Generation Flow
1. **Load & Lock (Selective Scope):** Load user-selected class(es) and custom teacher/subject/hour inputs. Keep unselected classes untouched as read-only reserved slots for shared teachers.
2. **Pre-Validation (Fail Fast):** Session hours per class equal available slots (e.g., 20); teacher total hours `<= max_hours_per_week` and `<=` remaining unblocked slots.
3. **Priority Placement & Backtracking:** Most-constrained first (double periods → PT/restricted → highest-hour teachers across multiple classes), respecting Hard Rules + Soft Rules (even subject spread, fewer idle gaps).
4. **Post-Validation & Reporting:** Verify 0 hard-rule violations and 100% placed before saving as `Draft`; report exact unplaceable entries if infeasible.
5. **Template Render & Export:** Render Class Sheets, Subject/Teacher Sheets, and `Home Room` from the same `schedule_entries`, applying monthly `Time Swift` rotation at display/export time.

---

## 4. Acceptance Criteria (AC-01 to AC-08)

- **AC-01:** 0 violations of HR-01–HR-06 on generated draft.
- **AC-02:** Exported `.xlsx` preserves logos, colors, fonts, merged cells, `Time Swift`, and `Registrar's Office` block from the master template copy.
- **AC-03:** Cross-sheet consistency across Class, Subject/Teacher, and `Home Room` sheets.
- **AC-04:** Dynamic teacher replacement updates all affected sheets, blocks clashes, preserves previous version (`valid_from_date` + `change_note`).
- **AC-05:** Locked slots remain unchanged after re-generation.
- **AC-06:** Infeasible schedules report exact failing class/subject/teacher/hours (no silent drops).
- **AC-07:** Privacy — no staff phone numbers or personal contact details in exported schedules, reports, or fixtures under any circumstance.
- **AC-08:** Selective generation updates only chosen class(es), leaves unselected classes untouched, and prevents shared-teacher clashes.
