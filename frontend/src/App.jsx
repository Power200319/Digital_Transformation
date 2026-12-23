import React, { useEffect, useMemo, useState } from 'react';
import L from '../logic.js';
import { callScheduleApi, getBridge } from './api.js';

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export default function App() {
  const bridge = useMemo(() => getBridge(), []);
  const [transport, setTransport] = useState(bridge ? 'electron' : 'django');
  const [djangoUrl, setDjangoUrl] = useState('/api/schedule/');

  const [state, setState] = useState(() => L.emptyState());
  const [revision, setRevision] = useState(0);
  const [dbPath, setDbPath] = useState('');
  const [asOfDate, setAsOfDate] = useState('');
  const [validFromDate, setValidFromDate] = useState(() => todayIso());
  const [changeNote, setChangeNote] = useState('');

  const [activeTab, setActiveTab] = useState('setup');
  const [status, setStatus] = useState({
    text: 'Ready. Load a schedule or add dynamic sections/teachers to begin.',
    kind: ''
  });
  const [lastError, setLastError] = useState('');

  const [selectedSections, setSelectedSections] = useState(() => new Set());
  const [gradeFilter, setGradeFilter] = useState('');
  const [viewMode, setViewMode] = useState('section');
  const [viewTarget, setViewTarget] = useState('');
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [swapSource, setSwapSource] = useState(null);
  const [replaceTeacher, setReplaceTeacher] = useState('');

  // Form inputs
  const [secForm, setSecForm] = useState({ campus: '', level: '', grade: '', section: '', id: '' });
  const [cfgDays, setCfgDays] = useState(5);
  const [cfgPeriods, setCfgPeriods] = useState(8);
  const [teacherForm, setTeacherForm] = useState({ id: '', maxWeek: '20', maxDay: '' });
  const [resForm, setResForm] = useState({ teacher: '', day: '1', period: '1', kind: 'teaching', section: '' });
  const [reqForm, setReqForm] = useState({ section: '', teacher: '', subject: '', hours: '2', room: '' });
  const [templatePath, setTemplatePath] = useState('');
  const [exportPath, setExportPath] = useState('');

  useEffect(() => {
    if (bridge && bridge.getDefaults) {
      bridge.getDefaults().then((d) => {
        if (d && d.db) setDbPath((prev) => prev || d.db);
      });
    }
  }, [bridge]);

  const conflicts = useMemo(() => L.findGridConflicts(state), [state]);
  const capacities = useMemo(() => L.computeCapacities(state), [state]);
  const hierarchy = useMemo(() => L.buildHierarchy(state.sections), [state.sections]);
  const availableGrades = useMemo(
    () => Array.from(new Set(state.sections.map((s) => s.grade))),
    [state.sections]
  );

  const assignedCounts = useMemo(() => {
    const map = {};
    for (const sl of state.slots) {
      const k = `${sl.section}|${sl.teacher}|${sl.subject}`;
      map[k] = (map[k] || 0) + 1;
    }
    return map;
  }, [state.slots]);

  const effectiveViewTarget = useMemo(() => {
    if (viewMode === 'section') {
      if (state.sections.some((s) => s.id === viewTarget)) return viewTarget;
      return state.sections[0] ? state.sections[0].id : '';
    }
    if (state.teachers.some((t) => t.id === viewTarget)) return viewTarget;
    return state.teachers[0] ? state.teachers[0].id : '';
  }, [viewMode, viewTarget, state.sections, state.teachers]);

  function notify(text, kind = '') {
    setStatus({ text, kind });
    if (kind === 'error') setLastError(text);
    else if (kind === 'success') setLastError('');
  }

  async function runAction(action, extra = {}) {
    if (transport === 'electron' && !dbPath.trim()) {
      notify('Choose a SQLite DB file first.', 'error');
      return null;
    }
    const params = {
      db: dbPath.trim(),
      as_of: asOfDate || undefined,
      valid_from: validFromDate || todayIso(),
      note: extra.note !== undefined ? extra.note : changeNote.trim(),
      revision,
      ...extra
    };
    const req = L.buildRequest(action, params);
    const res = await callScheduleApi(req, { mode: transport, djangoUrl });
    if (!res || !res.ok) {
      notify((res && res.error) || 'Backend request failed', 'error');
      return null;
    }
    if (res.state && Object.keys(res.state).length > 0) {
      const next = { ...L.emptyState(), ...res.state };
      setState(next);
      setCfgDays(next.days);
      setCfgPeriods(next.periods);
      setSelectedSections((prev) => new Set([...prev].filter((id) => next.sections.some((s) => s.id === id))));
    } else if (action === 'load') {
      setState(L.emptyState());
    }
    if (typeof res.revision === 'number') setRevision(res.revision);
    if (res.valid_from) setValidFromDate(res.valid_from);
    return res;
  }

  function addSection() {
    const campus = secForm.campus.trim();
    const level = secForm.level.trim();
    const grade = secForm.grade.trim();
    const section = secForm.section.trim();
    const id = secForm.id.trim() || `${campus}-${grade}-${section}`;
    for (const [k, v] of [['Campus', campus], ['Level', level], ['Grade', grade], ['Section', section], ['ID', id]]) {
      const chk = L.validateLabel(v);
      if (!chk.ok) return notify(`${k}: ${chk.error}`, 'error');
    }
    if (state.sections.some((s) => s.id === id)) {
      return notify(`Duplicate section ID: ${id}`, 'error');
    }
    setState((prev) => ({
      ...prev,
      sections: [...prev.sections, { id, campus, level, grade, section }]
    }));
    setSelectedSections((prev) => new Set([...prev, id]));
    setSecForm((prev) => ({ ...prev, id: '' }));
    notify(`Added section ${id}.`, 'success');
  }

  function removeSection(id) {
    setState((prev) => ({
      ...prev,
      sections: prev.sections.filter((s) => s.id !== id),
      requirements: prev.requirements.filter((r) => r.section !== id),
      slots: prev.slots.filter((sl) => sl.section !== id)
    }));
    setSelectedSections((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  function addTeacher() {
    const id = teacherForm.id.trim();
    const chk = L.validateLabel(id);
    if (!chk.ok) return notify(`Teacher ID: ${chk.error}`, 'error');
    if (state.teachers.some((t) => t.id === id)) return notify('Duplicate Teacher ID', 'error');
    const wk = L.validateHours(teacherForm.maxWeek, 0, 10000);
    if (!wk.ok) return notify(`Max/week: ${wk.error}`, 'error');
    const entry = { id, max_hours_per_week: wk.value };
    if (teacherForm.maxDay.trim() !== '') {
      const dy = L.validateHours(teacherForm.maxDay, 0, 10000);
      if (!dy.ok) return notify(`Max/day: ${dy.error}`, 'error');
      entry.max_hours_per_day = dy.value;
    }
    setState((prev) => ({ ...prev, teachers: [...prev.teachers, entry] }));
    setTeacherForm((prev) => ({ ...prev, id: '' }));
    notify(`Added teacher ${id}.`, 'success');
  }

  function addReserved() {
    const teacher = resForm.teacher || (state.teachers[0] && state.teachers[0].id);
    if (!teacher) return notify('Add a teacher first.', 'error');
    const entry = {
      teacher,
      day: Number(resForm.day),
      period: Number(resForm.period),
      kind: resForm.kind
    };
    if (resForm.section) entry.section = resForm.section;
    setState((prev) => ({ ...prev, reserved: [...prev.reserved, entry] }));
  }

  function addRequirement() {
    const section = reqForm.section || (state.sections[0] && state.sections[0].id);
    const teacher = reqForm.teacher || (state.teachers[0] && state.teachers[0].id);
    const subject = reqForm.subject.trim();
    const room = reqForm.room.trim();
    if (!section || !teacher) return notify('Select section and teacher.', 'error');
    const subChk = L.validateLabel(subject);
    if (!subChk.ok) return notify(`Subject: ${subChk.error}`, 'error');
    if (room) {
      const roomChk = L.validateLabel(room);
      if (!roomChk.ok) return notify(`Room: ${roomChk.error}`, 'error');
    }
    const hrs = L.validateHours(reqForm.hours, 1, 1000);
    if (!hrs.ok) return notify(hrs.error, 'error');
    const entry = { section, teacher, subject, hours: hrs.value };
    if (room) entry.room = room;
    setState((prev) => ({ ...prev, requirements: [...prev.requirements, entry] }));
    setReqForm((prev) => ({ ...prev, subject: '' }));
  }

  async function handleGenerate() {
    const chosen = [...selectedSections];
    if (chosen.length === 0) return notify('Select at least one section to generate.', 'error');
    const note = changeNote.trim() || `Generate ${chosen.length} section(s)`;
    const res = await runAction('generate', { state, selected: chosen, note });
    if (res) notify(`Generated schedule for ${chosen.length} section(s) (Rev ${res.revision}).`, 'success');
  }

  async function handleSlotClick(slot) {
    const clicked = { section: slot.section, day: slot.day, period: slot.period };
    if (swapSource) {
      const note = changeNote.trim() || 'Swap slots via React UI';
      const res = await runAction('swap', { at: swapSource, other: clicked, note });
      setSwapSource(null);
      if (res) notify('Slots swapped and saved to new revision.', 'success');
      return;
    }
    setSelectedSlot(clicked);
  }

  const activeSlotObj = useMemo(() => {
    if (!selectedSlot) return null;
    return state.slots.find(
      (s) => s.section === selectedSlot.section && s.day === selectedSlot.day && s.period === selectedSlot.period
    ) || null;
  }, [selectedSlot, state.slots]);

  return (
    <div>
      <header className="topbar">
        <div className="brand">
          <h1>MLCIS Dynamic Auto Generate Schedule — React.js (Phase 1A)</h1>
          <div className="subtitle">កាលវិភាគថ្នាក់ឌីណាមិក · Campus → Level → Grade → Section (K1–K3, G1–12)</div>
        </div>
        <div className="top-controls">
          <select value={transport} onChange={(e) => setTransport(e.target.value)} title="Backend transport">
            <option value="electron">Electron IPC (schedule.py)</option>
            <option value="django">Django HTTP API</option>
          </select>
          {transport === 'django' ? (
            <input type="text" className="wide" value={djangoUrl} onChange={(e) => setDjangoUrl(e.target.value)} placeholder="/api/schedule/" />
          ) : (
            <>
              <input type="text" className="wide" value={dbPath} onChange={(e) => setDbPath(e.target.value)} placeholder="SQLite DB path" />
              <button onClick={async () => { const p = bridge && await bridge.pickDb('save'); if (p) setDbPath(p); }}>DB…</button>
            </>
          )}
          <label>As of <input type="date" value={asOfDate} onChange={(e) => setAsOfDate(e.target.value)} /></label>
          <label>Valid from <input type="date" value={validFromDate} onChange={(e) => setValidFromDate(e.target.value)} /></label>
          <input type="text" className="note-input" value={changeNote} onChange={(e) => setChangeNote(e.target.value)} placeholder="Change note / កំណត់ចំណាំ" />
          <span className="badge">Rev {revision}</span>
          <button onClick={async () => { const r = await runAction('load'); if (r) notify(`Loaded revision ${r.revision}.`, 'success'); }}>Load</button>
          <button className="primary" onClick={async () => {
            if (!changeNote.trim()) return notify('Change note is required to save a revision.', 'error');
            const r = await runAction('save', { state });
            if (r) notify(`Saved revision ${r.revision}.`, 'success');
          }}>Save</button>
        </div>
      </header>

      <div className={`status-bar ${status.kind}`}>
        <span>{status.text}</span>
        <span className={`badge ${conflicts.length === 0 && !lastError ? 'ok' : 'err'}`}>
          {conflicts.length} conflict{conflicts.length === 1 ? '' : 's'}
        </span>
      </div>

      <nav className="tabs" role="tablist">
        {[
          ['setup', '1. Structure & Scope / រចនាសម្ព័ន្ធ'],
          ['teachers', '2. Teachers & Hours / គ្រូ និងម៉ោង'],
          ['schedule', '3. Schedule & Edit / កាលវិភាគ'],
          ['swift', '4. Time Swift & Export / ប្ដូរម៉ោង & Excel'],
          ['conflicts', '5. Conflicts / ជម្លោះ']
        ].map(([id, label]) => (
          <button key={id} className={`tab ${activeTab === id ? 'active' : ''}`} onClick={() => setActiveTab(id)}>
            {label}
          </button>
        ))}
      </nav>

      <main>
        {activeTab === 'setup' && (
          <section className="panel active">
            <div className="privacy-banner">
              Privacy Rule (AC-07): មិនបញ្ចូលលេខទូរស័ព្ទ អ៊ីមែល (@) ឬព័ត៌មានផ្ទាល់ខ្លួនបុគ្គលិកទេ។ Use Teacher IDs only.
            </div>
            <div className="grid-2">
              <div className="card">
                <h2>
                  <span>Add Section (Dynamic Hierarchy)</span>
                  <button className="small" onClick={() => {
                    const fx = L.buildSampleFixtures();
                    setState(fx);
                    setSelectedSections(new Set(fx.sections.map((s) => s.id)));
                    notify('Loaded optional 1A–6A test fixtures (7 synthetic sections, no personal data).', 'success');
                  }}>Load 1A–6A Test Fixtures (7)</button>
                </h2>
                <div className="form-row">
                  <input type="text" placeholder="Campus (e.g. PL)" size="10" value={secForm.campus} onChange={(e) => setSecForm({ ...secForm, campus: e.target.value })} />
                  <input type="text" placeholder="Level (e.g. Primary)" size="12" value={secForm.level} onChange={(e) => setSecForm({ ...secForm, level: e.target.value })} />
                  <input type="text" list="gradeSuggestions" placeholder="Grade (K1–K3, G1–12)" size="14" value={secForm.grade} onChange={(e) => setSecForm({ ...secForm, grade: e.target.value })} />
                  <datalist id="gradeSuggestions">{L.KNOWN_GRADES.map((g) => <option key={g} value={g} />)}</datalist>
                  <input type="text" placeholder="Section (e.g. A)" size="8" value={secForm.section} onChange={(e) => setSecForm({ ...secForm, section: e.target.value })} />
                  <input type="text" placeholder="ID (auto if blank)" size="14" value={secForm.id} onChange={(e) => setSecForm({ ...secForm, id: e.target.value })} />
                  <button className="primary" onClick={addSection}>Add</button>
                </div>
                <div className="form-row">
                  <label>Days/week <input type="number" min="1" max="6" style={{ width: 56 }} value={cfgDays} onChange={(e) => setCfgDays(e.target.value)} /></label>
                  <label>Periods/day <input type="number" min="1" max="8" style={{ width: 56 }} value={cfgPeriods} onChange={(e) => setCfgPeriods(e.target.value)} /></label>
                  <button className="small" onClick={() => {
                    const d = L.validateHours(cfgDays, 1, 6);
                    const p = L.validateHours(cfgPeriods, 1, 8);
                    if (!d.ok) return notify(d.error, 'error');
                    if (!p.ok) return notify(p.error, 'error');
                    setState((prev) => ({ ...prev, days: d.value, periods: p.value }));
                  }}>Apply</button>
                </div>
                <p className="hint">1A, 1B (sheet 1A&amp;1B), 2A–6A are test fixtures only. Add any Campus/Level/Grade/Section dynamically.</p>
              </div>

              <div className="card">
                <h2>Selective Generation Scope / ជ្រើសរើសថ្នាក់ដើម្បី Generate</h2>
                <div className="form-row">
                  <button className="small" onClick={() => setSelectedSections(new Set(state.sections.map((s) => s.id)))}>Select All</button>
                  <button className="small" onClick={() => setSelectedSections(new Set())}>Clear</button>
                  <select value={gradeFilter} onChange={(e) => setGradeFilter(e.target.value)}>
                    <option value="">Filter by grade…</option>
                    {availableGrades.map((g) => <option key={g} value={g}>{g}</option>)}
                  </select>
                  <button className="small" onClick={() => { if (gradeFilter) setSelectedSections(new Set(L.filterByGrade(state.sections, gradeFilter))); }}>Select Grade</button>
                  <button className="primary" onClick={handleGenerate}>Generate Selected</button>
                </div>
                <p className="hint">Unselected sections and locked slots stay untouched (AC-05 &amp; AC-08). Selected: <strong>{selectedSections.size}</strong></p>
                {Object.keys(hierarchy).length === 0 ? (
                  <p className="hint">No sections yet. Add sections dynamically or load 1A–6A test fixtures.</p>
                ) : Object.entries(hierarchy).map(([campus, levels]) => (
                  <div key={campus} className="tree-campus">
                    <strong>Campus: {campus}</strong>
                    {Object.entries(levels).map(([level, grades]) => (
                      <div key={level} className="tree-level">
                        <em>{level}</em>
                        {Object.entries(grades).map(([grade, secs]) => (
                          <div key={grade} className="tree-grade">
                            <span>{grade}:</span>
                            {secs.map((sec) => (
                              <label key={sec.id} className="chip">
                                <input
                                  type="checkbox"
                                  checked={selectedSections.has(sec.id)}
                                  onChange={(e) => setSelectedSections((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(sec.id);
                                    else next.delete(sec.id);
                                    return next;
                                  })}
                                />
                                <span>{sec.section} ({sec.id})</span>
                                <button className="small danger" onClick={(e) => { e.preventDefault(); removeSection(sec.id); }}>×</button>
                              </label>
                            ))}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {activeTab === 'teachers' && (
          <section className="panel active">
            <div className="grid-2">
              <div className="card">
                <h2>Teachers / គ្រូបង្រៀន (ID Only)</h2>
                <div className="form-row">
                  <input type="text" placeholder="Teacher ID (e.g. T01)" size="14" value={teacherForm.id} onChange={(e) => setTeacherForm({ ...teacherForm, id: e.target.value })} />
                  <input type="number" min="0" max="100" style={{ width: 80 }} value={teacherForm.maxWeek} onChange={(e) => setTeacherForm({ ...teacherForm, maxWeek: e.target.value })} />
                  <input type="number" min="0" max="8" placeholder="Max/day" style={{ width: 85 }} value={teacherForm.maxDay} onChange={(e) => setTeacherForm({ ...teacherForm, maxDay: e.target.value })} />
                  <button className="primary" onClick={addTeacher}>Add</button>
                </div>
                <table>
                  <thead><tr><th>Teacher ID</th><th>Max/Week</th><th>Max/Day</th><th>Load (Req/Asg/Res)</th><th /></tr></thead>
                  <tbody>
                    {state.teachers.map((t) => {
                      const c = capacities.byTeacher[t.id] || { requested: 0, assigned: 0, reservedTeaching: 0 };
                      return (
                        <tr key={t.id}>
                          <td><strong>{t.id}</strong></td>
                          <td>{t.max_hours_per_week}</td>
                          <td>{t.max_hours_per_day ?? '—'}</td>
                          <td>{c.requested} / {c.assigned} / {c.reservedTeaching}</td>
                          <td><button className="small danger" onClick={() => setState((prev) => ({ ...prev, teachers: prev.teachers.filter((x) => x.id !== t.id) }))}>Remove</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="card">
                <h2>Reserved Slots / ម៉ោងកក់ទុក</h2>
                <div className="form-row">
                  <select value={resForm.teacher} onChange={(e) => setResForm({ ...resForm, teacher: e.target.value })}>
                    {state.teachers.map((t) => <option key={t.id} value={t.id}>{t.id}</option>)}
                  </select>
                  <select value={resForm.day} onChange={(e) => setResForm({ ...resForm, day: e.target.value })}>
                    {Array.from({ length: state.days }, (_, i) => <option key={i + 1} value={i + 1}>{L.DAY_NAMES[i] || `Day ${i + 1}`}</option>)}
                  </select>
                  <select value={resForm.period} onChange={(e) => setResForm({ ...resForm, period: e.target.value })}>
                    {Array.from({ length: state.periods }, (_, i) => <option key={i + 1} value={i + 1}>P{i + 1} ({i + 1 <= 4 ? 'AM' : 'PM'})</option>)}
                  </select>
                  <select value={resForm.kind} onChange={(e) => setResForm({ ...resForm, kind: e.target.value })}>
                    <option value="teaching">teaching</option>
                    <option value="blocked">blocked</option>
                    <option value="home">home</option>
                  </select>
                  <select value={resForm.section} onChange={(e) => setResForm({ ...resForm, section: e.target.value })}>
                    <option value="">(No section)</option>
                    {state.sections.map((s) => <option key={s.id} value={s.id}>{s.id}</option>)}
                  </select>
                  <button className="primary" onClick={addReserved}>Add</button>
                </div>
                <table>
                  <thead><tr><th>Teacher</th><th>Day</th><th>Period</th><th>Kind</th><th>Section</th><th /></tr></thead>
                  <tbody>
                    {state.reserved.map((r, i) => (
                      <tr key={i}>
                        <td>{r.teacher}</td>
                        <td>{L.DAY_NAMES[r.day - 1] || r.day}</td>
                        <td>P{r.period}</td>
                        <td><span className="badge warn">{r.kind || 'teaching'}</span></td>
                        <td>{r.section || '—'}</td>
                        <td><button className="small danger" onClick={() => setState((prev) => ({ ...prev, reserved: prev.reserved.filter((_, idx) => idx !== i) }))}>×</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <h2>Subject &amp; Hours Requirements / មុខវិជ្ជា និងម៉ោងបង្រៀន</h2>
              <div className="form-row">
                <select value={reqForm.section} onChange={(e) => setReqForm({ ...reqForm, section: e.target.value })}>
                  {state.sections.map((s) => <option key={s.id} value={s.id}>{s.id}</option>)}
                </select>
                <select value={reqForm.teacher} onChange={(e) => setReqForm({ ...reqForm, teacher: e.target.value })}>
                  {state.teachers.map((t) => <option key={t.id} value={t.id}>{t.id}</option>)}
                </select>
                <input type="text" placeholder="Subject (e.g. Math)" size="14" value={reqForm.subject} onChange={(e) => setReqForm({ ...reqForm, subject: e.target.value })} />
                <input type="number" min="1" max="40" style={{ width: 64 }} value={reqForm.hours} onChange={(e) => setReqForm({ ...reqForm, hours: e.target.value })} />
                <input type="text" placeholder="Room (optional)" size="10" value={reqForm.room} onChange={(e) => setReqForm({ ...reqForm, room: e.target.value })} />
                <button className="primary" onClick={addRequirement}>Add</button>
              </div>
              <table>
                <thead><tr><th>Section</th><th>Teacher</th><th>Subject</th><th>Hours</th><th>Room</th><th>Assigned</th><th /></tr></thead>
                <tbody>
                  {state.requirements.map((r, i) => {
                    const got = assignedCounts[`${r.section}|${r.teacher}|${r.subject}`] || 0;
                    return (
                      <tr key={i}>
                        <td>{r.section}</td>
                        <td>{r.teacher}</td>
                        <td>{r.subject}</td>
                        <td>{r.hours}</td>
                        <td>{r.room || ''}</td>
                        <td><span className={`badge ${got === r.hours ? 'ok' : 'warn'}`}>{got}/{r.hours}</span></td>
                        <td><button className="small danger" onClick={() => setState((prev) => ({ ...prev, requirements: prev.requirements.filter((_, idx) => idx !== i) }))}>×</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {activeTab === 'schedule' && (
          <section className="panel active">
            <div className="card">
              <h2>
                <span>Timetable View &amp; Slot Editing / កាលវិភាគ និងកែសម្រួល</span>
                <span className="form-row" style={{ margin: 0 }}>
                  <select value={viewMode} onChange={(e) => setViewMode(e.target.value)}>
                    <option value="section">By Section</option>
                    <option value="teacher">By Teacher</option>
                  </select>
                  <select value={effectiveViewTarget} onChange={(e) => setViewTarget(e.target.value)}>
                    {(viewMode === 'section' ? state.sections : state.teachers).map((it) => (
                      <option key={it.id} value={it.id}>{it.id}{it.grade ? ` (${it.grade}${it.section})` : ''}</option>
                    ))}
                  </select>
                </span>
              </h2>
              {!effectiveViewTarget ? (
                <p className="hint">Add sections or teachers to view the timetable.</p>
              ) : (
                <table className="timetable">
                  <thead>
                    <tr>
                      <th>Period</th>
                      {Array.from({ length: state.days }, (_, d) => <th key={d}>{L.DAY_NAMES[d] || `Day ${d + 1}`}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {Array.from({ length: state.periods }, (_, pi) => {
                      const p = pi + 1;
                      return (
                        <React.Fragment key={p}>
                          {p === 5 && (
                            <tr className="break-row"><td colSpan={state.days + 1}>Lunch Break / ម៉ោងសម្រាកថ្ងៃត្រង់</td></tr>
                          )}
                          <tr>
                            <th>P{p} ({p <= 4 ? 'AM' : 'PM'})</th>
                            {Array.from({ length: state.days }, (_, di) => {
                              const d = di + 1;
                              const slot = state.slots.find((sl) =>
                                sl.day === d && sl.period === p &&
                                (viewMode === 'section' ? sl.section === effectiveViewTarget : sl.teacher === effectiveViewTarget)
                              );
                              const res = !slot && state.reserved.find((rv) =>
                                rv.day === d && rv.period === p &&
                                (viewMode === 'section' ? rv.section === effectiveViewTarget : rv.teacher === effectiveViewTarget)
                              );
                              const isSel = selectedSlot && slot && selectedSlot.section === slot.section && selectedSlot.day === d && selectedSlot.period === p;
                              const cls = ['slot-cell', slot && slot.locked ? 'locked' : '', res ? 'reserved' : '', isSel ? 'selected' : ''].filter(Boolean).join(' ');
                              if (slot) {
                                return (
                                  <td key={d} className={cls} onClick={() => handleSlotClick(slot)}>
                                    <div className="slot-subject">{slot.subject} {slot.locked && <span className="badge lock">Locked</span>}</div>
                                    <div className="slot-meta">{viewMode === 'section' ? slot.teacher : slot.section}{slot.room ? ` · ${slot.room}` : ''}</div>
                                  </td>
                                );
                              }
                              if (res) {
                                return (
                                  <td key={d} className={cls}>
                                    <div className="slot-subject">Reserved ({res.kind || 'teaching'})</div>
                                    <div className="slot-meta">{res.teacher}{res.section ? ` · ${res.section}` : ''}</div>
                                  </td>
                                );
                              }
                              return <td key={d} className="slot-cell" />;
                            })}
                          </tr>
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            <div className="card">
              <h2>Selected Slot Editor / កែសម្រួលម៉ោងដែលបានជ្រើស</h2>
              <div className="hint">
                {activeSlotObj
                  ? `Selected: ${activeSlotObj.section} · ${L.DAY_NAMES[activeSlotObj.day - 1] || activeSlotObj.day} P${activeSlotObj.period} · ${activeSlotObj.subject} (${activeSlotObj.teacher}) ${activeSlotObj.locked ? '[Locked]' : ''}`
                  : 'No slot selected.'}
              </div>
              <div className="form-row" style={{ marginTop: 8 }}>
                <button onClick={async () => {
                  if (!activeSlotObj) return notify('Click a timetable slot first.', 'error');
                  const note = changeNote.trim() || (activeSlotObj.locked ? 'Unlock slot' : 'Lock slot');
                  const res = await runAction('lock', { at: selectedSlot, locked: !activeSlotObj.locked, note });
                  if (res) notify(`Slot ${activeSlotObj.locked ? 'unlocked' : 'locked'} (Rev ${res.revision}).`, 'success');
                }}>Lock / Unlock</button>
                <select value={replaceTeacher} onChange={(e) => setReplaceTeacher(e.target.value)}>
                  {state.teachers.map((t) => <option key={t.id} value={t.id}>{t.id}</option>)}
                </select>
                <button onClick={async () => {
                  if (!activeSlotObj) return notify('Click a timetable slot first.', 'error');
                  const t = replaceTeacher || (state.teachers[0] && state.teachers[0].id);
                  if (!t) return;
                  const note = changeNote.trim() || `Replace teacher with ${t}`;
                  const res = await runAction('replace', { at: selectedSlot, teacher: t, note });
                  if (res) notify(`Teacher replaced with ${t} (Rev ${res.revision}).`, 'success');
                }}>Replace Teacher</button>
                <button onClick={() => {
                  if (!activeSlotObj) return notify('Click a timetable slot first.', 'error');
                  setSwapSource(selectedSlot);
                  notify('Now click another unlocked slot in the grid to swap.');
                }}>Pick Slot to Swap</button>
                {swapSource && <button className="small" onClick={() => { setSwapSource(null); notify('Swap canceled.'); }}>Cancel Swap</button>}
              </div>
            </div>
          </section>
        )}

        {activeTab === 'swift' && (
          <section className="panel active">
            <div className="card">
              <h2>
                <span>Monthly Time Swift (Sep–Aug) / ប្ដូរម៉ោងព្រឹក–រសៀលប្រចាំខែ</span>
                <span>
                  <button className="small" onClick={() => setState((prev) => ({ ...prev, time_swift: L.alternateTimeSwift('Khmer') }))}>Alternate (Sep: Khmer AM)</button>
                  <button className="small" onClick={() => setState((prev) => ({ ...prev, time_swift: L.alternateTimeSwift('Int.') }))}>Alternate (Sep: Int. AM)</button>
                </span>
              </h2>
              <div className="swift-grid">
                {L.MONTHS.map((m) => {
                  const am = state.time_swift[m] === 'Int.' ? 'Int.' : 'Khmer';
                  const pm = am === 'Khmer' ? 'Int.' : 'Khmer';
                  return (
                    <div key={m} className="swift-box">
                      <strong>{m}</strong>
                      <select value={am} onChange={(e) => setState((prev) => ({ ...prev, time_swift: { ...prev.time_swift, [m]: e.target.value } }))}>
                        <option value="Khmer">AM: Khmer</option>
                        <option value="Int.">AM: Int.</option>
                      </select>
                      <div className="pm">PM: {pm}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="card">
              <h2>Excel Export (Read-Only Master Template) / នាំចេញ Excel</h2>
              <div className="form-row">
                <label>Master Template (.xlsx): <input type="text" className="wide" value={templatePath} onChange={(e) => setTemplatePath(e.target.value)} placeholder="Read-only master .xlsx path" /></label>
                {bridge && <button onClick={async () => { const p = await bridge.pickTemplate(); if (p) setTemplatePath(p); }}>Browse…</button>}
              </div>
              <div className="form-row">
                <label>New Output File (.xlsx): <input type="text" className="wide" value={exportPath} onChange={(e) => setExportPath(e.target.value)} placeholder="New .xlsx output path" /></label>
                {bridge && <button onClick={async () => { const p = await bridge.pickExport(); if (p) setExportPath(p); }}>Browse…</button>}
                <button className="primary" onClick={async () => {
                  if (!templatePath.trim() || !exportPath.trim()) return notify('Choose both master template and new output .xlsx path.', 'error');
                  const r = await runAction('export', { state, template: templatePath.trim(), output: exportPath.trim() });
                  if (r) notify(`Exported Excel workbook to ${exportPath.trim()}`, 'success');
                }}>Export Excel</button>
              </div>
            </div>
          </section>
        )}

        {activeTab === 'conflicts' && (
          <section className="panel active">
            <div className="card">
              <h2>Conflicts &amp; Last Backend Failure / ជម្លោះ និងមូលហេតុបរាជ័យ</h2>
              {lastError && (
                <div className="privacy-banner" style={{ background: '#fee2e2', borderColor: '#fca5a5', color: '#b91c1c' }}>
                  Last backend error: {lastError}
                </div>
              )}
              {conflicts.length > 0 ? (
                <ul className="conflict-list">
                  {conflicts.map((c, i) => <li key={i}>{c}</li>)}
                </ul>
              ) : !lastError && (
                <p className="hint">No local conflicts detected.</p>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
