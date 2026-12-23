/* Shared pure logic for MLCIS Phase 1A Schedule UI (React/Vite + Node ESM tests). */
const MONTHS = ['Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug'];
  const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const KNOWN_GRADES = ['K1', 'K2', 'K3', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9', 'G10', 'G11', 'G12'];

  const UNSAFE_LABEL_RE = /[\x00-\x1f@]|^[=+\-]|(?:\d[\s().-]*){7}/;

  function validateLabel(value) {
    if (typeof value !== 'string' || value.length === 0 || value.length > 80) {
      return { ok: false, error: 'Label must be 1 to 80 characters' };
    }
    if (value.trim() !== value) {
      return { ok: false, error: 'Label must not have leading or trailing spaces' };
    }
    if (UNSAFE_LABEL_RE.test(value)) {
      return { ok: false, error: 'Invalid label or private identifier (no @, phone digits, or formula prefix)' };
    }
    return { ok: true, value };
  }

  function validateHours(value, low, high) {
    const min = low === undefined ? 0 : low;
    const max = high === undefined ? 10000 : high;
    const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) {
      return { ok: false, error: `Hours must be an integer between ${min} and ${max}` };
    }
    return { ok: true, value: n };
  }

  function emptyState() {
    return {
      days: 5,
      periods: 8,
      time_swift: alternateTimeSwift('Khmer'),
      sections: [],
      teachers: [],
      requirements: [],
      slots: [],
      reserved: []
    };
  }

  function alternateTimeSwift(startMorning) {
    const first = startMorning === 'Int.' ? 'Int.' : 'Khmer';
    const second = first === 'Khmer' ? 'Int.' : 'Khmer';
    const map = {};
    MONTHS.forEach((m, i) => {
      map[m] = i % 2 === 0 ? first : second;
    });
    return map;
  }

  function buildHierarchy(sections) {
    const tree = {};
    for (const s of sections || []) {
      const c = s.campus;
      const l = s.level;
      const g = s.grade;
      if (!tree[c]) tree[c] = {};
      if (!tree[c][l]) tree[c][l] = {};
      if (!tree[c][l][g]) tree[c][l][g] = [];
      tree[c][l][g].push(s);
    }
    return tree;
  }

  function filterByGrade(sections, grade) {
    return (sections || []).filter((s) => s.grade === grade).map((s) => s.id);
  }

  function findGridConflicts(state) {
    const conflicts = [];
    const byTeacher = new Map();
    const bySection = new Map();
    const byRoom = new Map();
    const teacherWeekly = new Map();
    const teacherDaily = new Map();
    const teacherMap = new Map((state.teachers || []).map((t) => [t.id, t]));
    const reqCount = new Map();
    const slotCount = new Map();

    for (const r of state.requirements || []) {
      const k = `${r.section}|${r.teacher}|${r.subject}`;
      reqCount.set(k, (reqCount.get(k) || 0) + r.hours);
    }

    for (const r of state.reserved || []) {
      const tKey = `${r.teacher}|${r.day}|${r.period}`;
      if (byTeacher.has(tKey)) {
        conflicts.push(`HR-01/HR-04: Teacher ${r.teacher} double-booked at day ${r.day} P${r.period}`);
      } else {
        byTeacher.set(tKey, `reserved:${r.kind || 'teaching'}`);
      }
      if (r.kind === 'home' && r.section) {
        const sKey = `${r.section}|${r.day}|${r.period}`;
        if (bySection.has(sKey)) {
          conflicts.push(`HR-02: Section ${r.section} home room clash at day ${r.day} P${r.period}`);
        } else {
          bySection.set(sKey, 'home');
        }
      }
      if (!r.kind || r.kind === 'teaching') {
        teacherWeekly.set(r.teacher, (teacherWeekly.get(r.teacher) || 0) + 1);
        const dKey = `${r.teacher}|${r.day}`;
        teacherDaily.set(dKey, (teacherDaily.get(dKey) || 0) + 1);
      }
    }

    for (const s of state.slots || []) {
      const tKey = `${s.teacher}|${s.day}|${s.period}`;
      const sKey = `${s.section}|${s.day}|${s.period}`;
      if (byTeacher.has(tKey)) {
        conflicts.push(`HR-01: Teacher ${s.teacher} clash at day ${s.day} P${s.period} (${s.section})`);
      } else {
        byTeacher.set(tKey, s.section);
      }
      if (bySection.has(sKey)) {
        conflicts.push(`HR-02: Section ${s.section} clash at day ${s.day} P${s.period}`);
      } else {
        bySection.set(sKey, s.subject);
      }
      if (s.room) {
        const rKey = `${s.room}|${s.day}|${s.period}`;
        if (byRoom.has(rKey)) {
          conflicts.push(`HR-05: Room ${s.room} clash at day ${s.day} P${s.period}`);
        } else {
          byRoom.set(rKey, s.section);
        }
      }
      teacherWeekly.set(s.teacher, (teacherWeekly.get(s.teacher) || 0) + 1);
      const dKey = `${s.teacher}|${s.day}`;
      teacherDaily.set(dKey, (teacherDaily.get(dKey) || 0) + 1);
      const lk = `${s.section}|${s.teacher}|${s.subject}`;
      slotCount.set(lk, (slotCount.get(lk) || 0) + 1);
    }

    for (const [tid, count] of teacherWeekly.entries()) {
      const t = teacherMap.get(tid);
      if (t && count > t.max_hours_per_week) {
        conflicts.push(`HR-06: Teacher ${tid} exceeds weekly max (${count}/${t.max_hours_per_week})`);
      }
    }
    for (const [dKey, count] of teacherDaily.entries()) {
      const [tid, day] = dKey.split('|');
      const t = teacherMap.get(tid);
      const cap = t && t.max_hours_per_day !== undefined && t.max_hours_per_day !== null
        ? t.max_hours_per_day
        : state.periods;
      if (t && count > cap) {
        conflicts.push(`HR-06: Teacher ${tid} exceeds daily max on day ${day} (${count}/${cap})`);
      }
    }

    for (const [k, need] of reqCount.entries()) {
      const got = slotCount.get(k) || 0;
      if (got !== need) {
        const [sec, t, sub] = k.split('|');
        conflicts.push(`HR-03: ${sec} ${sub} (${t}) has ${got}/${need} assigned periods`);
      }
    }
    return conflicts;
  }

  function computeCapacities(state) {
    const totalSlots = (state.days || 5) * (state.periods || 8);
    const bySection = {};
    for (const s of state.sections || []) {
      bySection[s.id] = { requested: 0, assigned: 0, locked: 0, totalSlots };
    }
    const byTeacher = {};
    for (const t of state.teachers || []) {
      byTeacher[t.id] = {
        requested: 0,
        assigned: 0,
        reservedTeaching: 0,
        reservedBlocked: 0,
        maxWeek: t.max_hours_per_week,
        maxDay: t.max_hours_per_day === undefined ? null : t.max_hours_per_day
      };
    }
    for (const r of state.requirements || []) {
      if (bySection[r.section]) bySection[r.section].requested += r.hours;
      if (byTeacher[r.teacher]) byTeacher[r.teacher].requested += r.hours;
    }
    for (const sl of state.slots || []) {
      if (bySection[sl.section]) {
        bySection[sl.section].assigned += 1;
        if (sl.locked) bySection[sl.section].locked += 1;
      }
      if (byTeacher[sl.teacher]) byTeacher[sl.teacher].assigned += 1;
    }
    for (const rv of state.reserved || []) {
      if (!byTeacher[rv.teacher]) continue;
      if (!rv.kind || rv.kind === 'teaching') byTeacher[rv.teacher].reservedTeaching += 1;
      else byTeacher[rv.teacher].reservedBlocked += 1;
    }
    return { totalSlots, bySection, byTeacher };
  }

  function buildRequest(action, params) {
    const p = params || {};
    const base = { action, db: p.db };
    if (p.as_of) base.as_of = p.as_of;
    if (action === 'load') return base;
    if (action === 'export') {
      return Object.assign(base, {
        template: p.template,
        output: p.output,
        state: p.state
      });
    }
    base.valid_from = p.valid_from;
    base.note = p.note;
    if (p.revision !== undefined) base.revision = p.revision;
    if (action === 'save') {
      base.state = p.state;
      return base;
    }
    if (action === 'generate') {
      base.state = p.state;
      if (Array.isArray(p.selected) && p.selected.length > 0) base.selected = p.selected;
      if (p.grade) base.grade = p.grade;
      return base;
    }
    if (action === 'lock') {
      return Object.assign(base, { at: p.at, locked: Boolean(p.locked) });
    }
    if (action === 'replace') {
      return Object.assign(base, { at: p.at, teacher: p.teacher });
    }
    if (action === 'swap') {
      return Object.assign(base, { at: p.at, other: p.other });
    }
    return base;
  }

  // Optional synthetic test fixtures only (1A, 1B, 2A–6A). Never hardcoded in core logic.
  function buildSampleFixtures() {
    const sections = [
      { id: 'PL-G1-A', campus: 'PL', level: 'Primary', grade: 'G1', section: 'A' },
      { id: 'PL-G1-B', campus: 'PL', level: 'Primary', grade: 'G1', section: 'B' },
      { id: 'PL-G2-A', campus: 'PL', level: 'Primary', grade: 'G2', section: 'A' },
      { id: 'PL-G3-A', campus: 'PL', level: 'Primary', grade: 'G3', section: 'A' },
      { id: 'PL-G4-A', campus: 'PL', level: 'Primary', grade: 'G4', section: 'A' },
      { id: 'PL-G5-A', campus: 'PL', level: 'Primary', grade: 'G5', section: 'A' },
      { id: 'PL-G6-A', campus: 'PL', level: 'Primary', grade: 'G6', section: 'A' }
    ];
    const teachers = [
      { id: 'T01', max_hours_per_week: 20, max_hours_per_day: 5 },
      { id: 'T02', max_hours_per_week: 20, max_hours_per_day: 5 },
      { id: 'T03', max_hours_per_week: 20 },
      { id: 'T04', max_hours_per_week: 12, max_hours_per_day: 3 }
    ];
    const requirements = [
      { section: 'PL-G1-A', teacher: 'T01', subject: 'Math', hours: 3 },
      { section: 'PL-G1-A', teacher: 'T02', subject: 'English', hours: 3 },
      { section: 'PL-G1-B', teacher: 'T01', subject: 'Math', hours: 3 },
      { section: 'PL-G1-B', teacher: 'T02', subject: 'English', hours: 3 },
      { section: 'PL-G2-A', teacher: 'T03', subject: 'Khmer', hours: 3 },
      { section: 'PL-G3-A', teacher: 'T03', subject: 'Science', hours: 2 },
      { section: 'PL-G4-A', teacher: 'T01', subject: 'Math', hours: 2 },
      { section: 'PL-G5-A', teacher: 'T02', subject: 'English', hours: 2 },
      { section: 'PL-G6-A', teacher: 'T04', subject: 'Art', hours: 2 }
    ];
    return {
      days: 5,
      periods: 8,
      time_swift: alternateTimeSwift('Khmer'),
      sections,
      teachers,
      requirements,
      slots: [],
      reserved: []
    };
  }

export default {
  MONTHS,
  DAY_NAMES,
  KNOWN_GRADES,
  validateLabel,
  validateHours,
  emptyState,
  alternateTimeSwift,
  buildHierarchy,
  filterByGrade,
  findGridConflicts,
  computeCapacities,
  buildRequest,
  buildSampleFixtures
};
