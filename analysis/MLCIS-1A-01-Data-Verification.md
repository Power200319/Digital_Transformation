# MLCIS-1A-01 — ការផ្ទៀងផ្ទាត់ទិន្នន័យគំរូ និង Master Template (Analyst)

**Task:** `#L6 MLCIS-1A-01 | Schedule data and independent QA`  
**Owner:** Analyst  
**Date:** 2026-12-23  
**Source (Read-Only):** `MLCIS_PL_Student_And_Teacher_Schedule_2026_2027_Update_16_12_26.xlsx` (មិនបានកែឯកសារដើម)  
**Privacy:** ដកចេញលេខទូរស័ព្ទ និងព័ត៌មានទំនាក់ទំនងផ្ទាល់ខ្លួនបុគ្គលិកទាំងស្រុង។  
**JSON Fixture:** `analysis/mlcis_1a_sample_fixtures.json`

---

## 1. រចនាសម្ព័ន្ធ Fixture (`1A, 1B, 2A–6A` — 4+4)

> **សំខាន់៖** ថ្នាក់ទាំង 7 ខាងក្រោមគ្រាន់តែជា **ទិន្នន័យគំរូដំបូង (sample fixtures)** សម្រាប់តេស្ត Phase 1A ប៉ុណ្ណោះ — ប្រព័ន្ធ **មិនត្រូវ** កំណត់ជាប់កូដទេ ត្រូវ Dynamic (`Campus → Level → Grade → Section`, `K1–K3`, `G1–12`, `A/B/C/D...`)។

| Class | Sheet ប្រភព | ទម្រង់ | Room ក្នុង Excel | វេនខែ Sep (AM / PM) | Time Swift (`D20:O20`) |
|---|---|---|---|---|---|
| `1A` | `1A&1B` (top) | `4+4` | *(ទំនេរ)* | Khmer / Int. | `Sep–Aug` ✅ |
| `1B` | `1A&1B` (bottom) | `4+4` | *(ទំនេរ)* | Khmer / Int. | `Sep–Aug` ✅ |
| `2A` | `2A` | `4+4` | *(ទំនេរ)* | Khmer / Int. | `Sep–Aug` ✅ |
| `3A` | `3A` | `4+4` | *(ទំនេរ)* | Int. / Khmer | `Sep–Aug` ✅ |
| `4A` | `4A` | `4+4` | *(ទំនេរ)* | Khmer / Int. | `Sep–Aug` ✅ |
| `5A` | `5A` | `4+4` | *(ទំនេរ)* | Int. / Khmer | `Sep–Aug` ✅ |
| `6A` | `6A` | `4+4` | `តាព្រហ្ម` | Int. / Khmer | `Sep–Aug` ✅ |

**ការបែងចែកម៉ោង `4+4` (ច័ន្ទ–សុក្រ, 45 នាទី/ម៉ោង):**
- **Morning:** `7:30–8:15`, `8:35–9:20`, `9:30–10:15`, `10:25–11:10` (4 slots)
- **Lunch break:** `11:10 AM–1:00 PM`
- **Afternoon:** `1:00–1:45`, `1:55–2:40`, `2:50–3:35`, `3:45–4:30` (4 slots)

---

## 2. បញ្ជី Teacher IDs, `#T.Hrs` និង Reserved Slots (គ្មាន PII)

| Teacher ID | ឈ្មោះគោល (EN) | ស្ថានភាព | មុខវិជ្ជា | `#T.Hrs` (សរុប) | Home Room | ម៉ោង Reserved ក្រៅ `1A–6A` | ម៉ោងនៅសល់សម្រាប់ `1A–6A` |
|---|---|---|---|---:|---:|---:|---:|
| `00527` | PHATH PHA | SFT | Eng / Grammar | 35 | 1 | 0 | 35 |
| `00528` | LEY HANNAFY | SFT | Eng-Math (`1A–5A`) | 30 | 1 | 0 | 30 |
| `00540` | KEANG SREYPICH | PT | Eng-Math (`6A–8A`) | 20 *(15+5 CAR)* | 1 | 9 (`7A`:5, `8A`:4) | 5 *(+Flag CAR)* |
| `00525` | MINH LINA | SFT | Science (`1A–6A`) | 21 | 1 | 0 | 21 |
| `00538` | HAR LYLY | PT | Chinese (`1A–8A`) | 25 | 1 | 4 (`7A`:2, `8A`:2) | 21 |
| `00529` | SENG PHANU | SFT | Comp / Proj / TechBot | 23 *(15+4+4)* | 1 | 12 (`7A`:6, `8A`:6) | 10 *(+1 Flag)* |
| `00530` | BUNTHORN SANTRA | SFT | RoboThink (`1A–6A`) | 14 | 2 | 0 | 14 |
| `00539` | SEA KIMSOUR | PT | Arts (`1A–3A`) / Sport (`7A–8A`) | 6 *(4+2)* | 0 | 2 (`7A`:1, `8A`:1) | 4 |
| `00518` | PAK VANNARO | SFT* | Khmer (`1A`) | 20 | 0 | 0 | 20 |
| `00524` | YOU BOPHA | SFT* | Khmer (`1B`) | 20 | 0 | 0 | 20 |
| `00519` | NEN SENGHOR | SFT* | Khmer (`K2-A`, `2A`) | 40 | 0 | 20 (`K2-A`) | 20 |
| `00517` | CHEA NAVY | SFT | Khmer (`3A`) | 20 | 0 | 0 | 20 |
| `00522` | SOK SOKUNTHEA | SFT* | Khmer (`4A`) | 20 | 0 | 0 | 20 |
| `00520` | KHIEV SOKHAN | SFT* | Khmer (`5A`) | 20 | 0 | 0 | 20 |
| `00516` | CHHAN CHANNA | SFT* | Khmer (`6A`) | 20 | 0 | 0 | 20 |

> *សម្គាល់៖* ជួរ Status របស់គ្រូខ្មែរខ្លះនៅទំនេរក្នុង `TIMESHEET - PL` — សម្មតិកម្មបណ្ដោះអាសន្នជា `SFT` (ត្រូវបញ្ជាក់ពី Samnang)។ `max_hours_per_day` កំណត់ `null` (optional) លុះត្រាតែ Admin កំណត់។

---

## 3. ការផ្ទៀងផ្ទាត់ Master Template (`Sep–Aug` & `Lunch` Note)

1. **`K1-A` (`Time Swift` cell `O20`):** សរសេរ **`Sep`** ជំនួស **`Aug`** — ចំណែក `1A&1B`, `2A`, `3A`, `4A`, `5A`, `6A` សុទ្ធតែសរសេរ `Sep–Aug` ត្រឹមត្រូវទាំងអស់។ **ស្នើកែលើ Master Template copy តែប៉ុណ្ណោះ** (មិនប៉ះឯកសារដើម)។
2. **`7A (2)` និង `8A (2)` (Row 12 `Lunch break`):** ទាំង 2 sheet សរសេរ `Lunch break 11:10 AM - 1:00 PM` ប៉ុន្តែម៉ោងរសៀលទី ១ (`B15`) ចាប់ផ្ដើម **`12:05 - 12:50 PM`**។ **ត្រូវបញ្ជាក់/កែលើ Template copy** មុន Phase 1B។
3. **អក្ខរាវិរុទ្ធឈ្មោះគ្រូមិនដូចគ្នា (Mapped ទៅ `teacher_id`):**
   - `00525`: `Minh Lina` / `Mith lina`
   - `00538`: `Har Lyly` / `Ha Lyly`
   - `00527`: `Phath Pha` / `Phat Pha`
   - `00518`: `Pak Vannaro` / `Mok Vannaro` / `Mok Vannara` (ត្រូវបញ្ជាក់!)
   - `00516`: `Chhan Channa` / `Chhorn Channa`
4. **ភាពខុសគ្នានៃម៉ោងត្រូវផ្ទៀងផ្ទាត់ (Data Quality Flags):**
   - `00529` (`SENG PHANU`): `TIMESHEET - PL` សរសេរ Computer `15 hrs`, តែក្នុង `1A–6A` មាន `10 hrs` + `7A–8A` មាន `4 hrs` = `14 hrs` (ខ្វះ `1 hr`)។
   - `00540` (`KEANG SREYPICH`): `TIMESHEET - PL` មាន `15 hrs (PL) + 5 hrs (CAR)` — ក្នុង `6A`(5) + `7A`(5) + `8A`(4) = `14 hrs`។

---

## 4. សម្មតិកម្ម និងចំណុច Deferred (រង់ចាំបញ្ជាក់)

- **ម៉ោងមិនទំនេរគ្រូ PT (Unavailable Slots):** មិនមានក្នុង Excel — ដាក់ `reserved_slots` តែម៉ោង `7A–8A` និង `K2-A` ដែលឃើញពិតសិន។
- **បន្ទប់រៀន (`Room`):** មានតែ `6A` (`តាព្រហ្ម`), ថ្នាក់ផ្សេងទំនេរ — ដាក់ `nullable` សម្រាប់ V1។
- **Double Period Rules:** មិនទាន់បញ្ជាក់មុខវិជ្ជាណាជា Mandatory — Defer ជា config boolean លើ `subjects`។
- **Excel Original Unchanged:** ផ្ទៀងផ្ទាត់ថាមិនបានកែឯកសារ `D:\1-Schedule...\MLCIS_PL_Student_And_Teacher_Schedule_2026_2027_Update_16_12_26.xlsx` ឡើយ។
