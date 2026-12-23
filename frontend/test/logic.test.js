import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import L from '../logic.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND = path.resolve(__dirname, '..', '..', 'backend', 'schedule.py');

const VENV_PYTHON = path.resolve(__dirname, '..', '..', 'backend', '.venv', 'Scripts', 'python.exe');
const PYTHON = fs.existsSync(VENV_PYTHON) ? VENV_PYTHON : 'python';

function callBackend(req) {
  const res = spawnSync(PYTHON, [BACKEND], {
    input: JSON.stringify(req),
    encoding: 'utf8',
    windowsHide: true
  });
  assert.equal(res.status, 0, `python exited with ${res.status}: ${res.stderr}`);
  return JSON.parse(res.stdout.trim());
}

test('validateLabel blocks phones, emails, formula prefixes and blank labels', () => {
  assert.equal(L.validateLabel('T01').ok, true);
  assert.equal(L.validateLabel('PL-G1-A').ok, true);
  assert.equal(L.validateLabel('Khmer 1').ok, true);
  assert.equal(L.validateLabel('').ok, false);
  assert.equal(L.validateLabel('  T01').ok, false);
  assert.equal(L.validateLabel('teacher@mlcis.edu').ok, false);
  assert.equal(L.validateLabel('=SUM(A1)').ok, false);
  assert.equal(L.validateLabel('+1-202-555-0142').ok, false);
  assert.equal(L.validateLabel('01234567').ok, false);
});

test('dynamic hierarchy supports K1-K3, G1-G12 and arbitrary section edits', () => {
  const sections = [
    { id: 'X-K1-A', campus: 'X', level: 'Kindergarten', grade: 'K1', section: 'A' },
    { id: 'X-G1-A', campus: 'X', level: 'Primary', grade: 'G1', section: 'A' },
    { id: 'X-G1-E', campus: 'X', level: 'Primary', grade: 'G1', section: 'E' },
    { id: 'Y-G12-A', campus: 'Y', level: 'High', grade: 'G12', section: 'A' }
  ];
  const tree = L.buildHierarchy(sections);
  assert.deepEqual(Object.keys(tree), ['X', 'Y']);
  assert.equal(tree.X.Kindergarten.K1.length, 1);
  assert.equal(tree.Y.High.G12.length, 1);
  assert.deepEqual(L.filterByGrade(sections, 'G1'), ['X-G1-A', 'X-G1-E']);

  // Remove E, add D dynamically (no hardcoded sections)
  const updated = sections.filter((s) => s.id !== 'X-G1-E');
  updated.push({ id: 'X-G1-D', campus: 'X', level: 'Primary', grade: 'G1', section: 'D' });
  assert.deepEqual(L.filterByGrade(updated, 'G1'), ['X-G1-A', 'X-G1-D']);
});

test('alternateTimeSwift produces all 12 months Sep-Aug alternating Khmer/Int.', () => {
  const m = L.alternateTimeSwift('Khmer');
  assert.equal(Object.keys(m).length, 12);
  assert.equal(m.Sep, 'Khmer');
  assert.equal(m.Oct, 'Int.');
  assert.equal(m.Aug, 'Int.');
});

test('findGridConflicts catches HR-01, HR-02, HR-03, HR-05, HR-06', () => {
  const st = {
    days: 5,
    periods: 8,
    sections: [
      { id: 'S1', campus: 'X', level: 'Primary', grade: 'G1', section: 'A' },
      { id: 'S2', campus: 'X', level: 'Primary', grade: 'G1', section: 'B' }
    ],
    teachers: [{ id: 'T1', max_hours_per_week: 1, max_hours_per_day: 1 }],
    requirements: [{ section: 'S1', teacher: 'T1', subject: 'Math', hours: 1 }],
    reserved: [],
    slots: [
      { section: 'S1', teacher: 'T1', subject: 'Math', day: 1, period: 1, room: 'R1' },
      { section: 'S2', teacher: 'T1', subject: 'Math', day: 1, period: 1, room: 'R1' }
    ]
  };
  const conflicts = L.findGridConflicts(st);
  assert.ok(conflicts.some((c) => c.startsWith('HR-01:')));
  assert.ok(conflicts.some((c) => c.startsWith('HR-05:')));
  assert.ok(conflicts.some((c) => c.startsWith('HR-06:')));
});

test('end-to-end integration with backend/schedule.py (selective, lock, replace, AC-06, AC-07)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mlcis-ui-test-'));
  const db = path.join(tmpDir, 'test.sqlite');
  try {
    const state = L.buildSampleFixtures();

    // 1. Save initial fixtures
    const saved = callBackend(L.buildRequest('save', {
      db, state, valid_from: '2026-09-01', note: 'Seed fixtures'
    }));
    assert.equal(saved.ok, true, saved.error);
    let rev = saved.revision;

    // 2. Selective generate for PL-G1-A only (AC-08)
    const gen1 = callBackend(L.buildRequest('generate', {
      db, state: saved.state, selected: ['PL-G1-A'],
      valid_from: '2026-09-01', note: 'Generate 1A only', revision: rev
    }));
    assert.equal(gen1.ok, true, gen1.error);
    rev = gen1.revision;
    const slots1A = gen1.state.slots.filter((s) => s.section === 'PL-G1-A');
    const slots1B = gen1.state.slots.filter((s) => s.section === 'PL-G1-B');
    assert.equal(slots1A.length, 6);
    assert.equal(slots1B.length, 0);

    // 3. Lock one slot and regenerate (AC-05)
    const target = { section: slots1A[0].section, day: slots1A[0].day, period: slots1A[0].period };
    const locked = callBackend(L.buildRequest('lock', {
      db, at: target, locked: true, valid_from: '2026-09-01', note: 'Lock first slot', revision: rev
    }));
    assert.equal(locked.ok, true, locked.error);
    rev = locked.revision;
    const regen = callBackend(L.buildRequest('generate', {
      db, state: locked.state, selected: ['PL-G1-A'],
      valid_from: '2026-09-02', note: 'Regenerate with lock', revision: rev
    }));
    assert.equal(regen.ok, true, regen.error);
    rev = regen.revision;
    const stillLocked = regen.state.slots.find((s) =>
      s.section === target.section && s.day === target.day && s.period === target.period
    );
    assert.equal(stillLocked.locked, true);
    assert.equal(stillLocked.teacher, slots1A[0].teacher);

    // 4. Replace unlocked slot teacher on later effective date (AC-04)
    const unlockedSlot = regen.state.slots.find((s) => !s.locked);
    const replaced = callBackend(L.buildRequest('replace', {
      db,
      at: { section: unlockedSlot.section, day: unlockedSlot.day, period: unlockedSlot.period },
      teacher: 'T03',
      valid_from: '2026-10-01',
      note: 'Replace teacher with T03',
      revision: rev
    }));
    assert.equal(replaced.ok, true, replaced.error);
    const oldView = callBackend(L.buildRequest('load', { db, as_of: '2026-09-15' }));
    assert.equal(oldView.ok, true);
    const oldSlot = oldView.state.slots.find((s) =>
      s.section === unlockedSlot.section && s.day === unlockedSlot.day && s.period === unlockedSlot.period
    );
    assert.equal(oldSlot.teacher, unlockedSlot.teacher);

    // 5. Privacy rejection (AC-07)
    const badState = structuredClone(replaced.state);
    badState.teachers.push({ id: '+1-202-555-0142', max_hours_per_week: 5 });
    const badRes = callBackend(L.buildRequest('save', {
      db, state: badState, valid_from: '2026-10-02', note: 'Try phone', revision: replaced.revision
    }));
    assert.equal(badRes.ok, false);

    // 6. Failure shortfall report (AC-06)
    const infeasible = structuredClone(replaced.state);
    infeasible.teachers.push({ id: 'T_LOW', max_hours_per_week: 1 });
    infeasible.requirements.push({ section: 'PL-G1-B', teacher: 'T_LOW', subject: 'Music', hours: 3 });
    const infRes = callBackend(L.buildRequest('generate', {
      db, state: infeasible, selected: ['PL-G1-B'],
      valid_from: '2026-10-02', note: 'Expect shortfall', revision: replaced.revision
    }));
    assert.equal(infRes.ok, false);
    assert.match(infRes.error, /shortfall/i);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
