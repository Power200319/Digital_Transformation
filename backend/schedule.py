"""One JSON request per process. Time is measured in teaching periods."""
from collections import Counter
from datetime import date
from contextlib import closing
import json
import re
import sqlite3
import sys


def require(ok, message):
    if not ok:
        raise ValueError(message)


def label(value):
    require(isinstance(value, str) and 0 < len(value) <= 80 and value.strip() == value
            and not re.search(r'[\x00-\x1f@]|^[=+\-]|(?:\d[\s().-]*){7}', value),
            'Invalid label or private identifier')
    return value


def number(value, low=1, high=10000):
    require(type(value) is int and low <= value <= high, 'Invalid hours or time')
    return value


def address(row):
    return row['section'], row['day'], row['period']


def load_key(row):
    return row['section'], row['teacher'], row['subject']


FIELDS = {
    'sections': 'id campus level grade section room_label has_monthly_swap template_type active_status',
    'teachers': 'id max_hours_per_week max_hours_per_day active_status employment_status',
    'requirements': 'section teacher subject hours room',
    'slots': 'section teacher subject day period locked room',
    'reserved': 'teacher day period kind section'
}
MONTHS = 'Sep Oct Nov Dec Jan Feb Mar Apr May Jun Jul Aug'.split()


def clean(raw):
    state = {k: [{f: row[f] for f in fields.split() if f in row}
                 for row in raw.get(k, [])] for k, fields in FIELDS.items()}
    state['days'] = number(raw.get('days', 5), 1, 6)
    state['periods'] = number(raw.get('periods', 8), 1, 8)
    state['time_swift'] = {}
    for month, value in raw.get('time_swift', {}).items():
        require(month in MONTHS and value in ('Khmer', 'Int.'), 'Invalid Time Swift')
        state['time_swift'][month] = value
    for key in ('teachers', 'sections'):
        ids = [label(r['id']) for r in state[key]]
        require(len(ids) == len(set(ids)), 'Duplicate ID')
    paths = {tuple(label(r[k]) for k in ('campus', 'level', 'grade', 'section'))
             for r in state['sections']}
    require(len(paths) == len(state['sections']), 'Duplicate section path')
    for sec in state['sections']:
        if sec.get('room_label'):
            label(sec['room_label'])
        require(type(sec.get('has_monthly_swap',True)) is bool, 'Invalid rotation flag')
    for row in state['slots']:
        require(type(row.get('locked', False)) is bool, 'Invalid lock')
    return state


class Calendar:
    def __init__(self, state):
        self.times = [(d, p) for p in range(1, state['periods'] + 1)
                      for d in range(1, state['days'] + 1)]
        self.sections = {r['id'] for r in state['sections']}
        self.default_rooms = {r['id']:r.get('room_label') or '' for r in state['sections']}
        self.week, self.day = {}, {}
        for r in state['teachers']:
            t = r['id']
            self.week[t] = number(r['max_hours_per_week'], 0) if r.get('active_status','Active')=='Active' else 0
            daily = r.get('max_hours_per_day')
            self.day[t] = state['periods'] if daily is None else number(daily, 0)
        self.busy, self.taken = set(), set()
        self.weekly, self.daily, self.count = Counter(), Counter(), Counter()
        self.need = Counter()
        self.rooms, self.occupied = {}, set()
        for r in state['requirements']:
            self.check_ids(r)
            key = load_key(r)
            room = label(r['room']) if r.get('room') else self.default_rooms[r['section']]
            require(self.rooms.setdefault(key, room) == room, 'Conflicting room specification')
            self.need[key] += number(r['hours'])
        for r in state['reserved']:
            self.insert(r, True)

    def check_ids(self, r):
        require(r['section'] in self.sections and r['teacher'] in self.week,
                'Unknown section or teacher')
        label(r['subject'])

    def free(self, s, t, d, p, room=''):
        return ((s, d, p) not in self.taken and (t, d, p) not in self.busy
                and (room, d, p) not in self.occupied
                and self.weekly[t] < self.week[t] and self.daily[t, d] < self.day[t])

    def insert(self, r, reserved=False):
        t, d, p = r['teacher'], number(r['day']), number(r['period'])
        s = None if reserved else r['section']
        if not reserved:
            self.check_ids(r)
        require(t in self.week and (d, p) in self.times, 'Invalid teacher or slot')
        if reserved:
            require(r.get('kind','teaching') in ('teaching','blocked','home'), 'Reservation kind')
            if r.get('kind') in ('blocked','home'):
                require((t,d,p) not in self.busy, 'Reserved conflict')
                self.busy.add((t,d,p))
                if r.get('kind') == 'home' and s is None and r.get('section'):
                    require(r['section'] in self.sections and address(r) not in self.taken, 'Home Room conflict')
                    self.taken.add(address(r))
                return
        room = '' if reserved else r.get('room') or self.rooms.get(load_key(r), self.default_rooms[s])
        if room:
            label(room)
        require(self.free(s, t, d, p, room), f'Conflict or hours exceeded: {t} day {d} period {p}')
        self.busy.add((t, d, p))
        if room:
            self.occupied.add((room,d,p))
        self.weekly[t] += 1
        self.daily[t, d] += 1
        if not reserved:
            self.taken.add(address(r))
            self.count[load_key(r)] += 1

    def remove(self, r):
        s, d, p = address(r)
        t = r['teacher']
        self.busy.remove((t, d, p))
        self.taken.remove(address(r))
        if r.get('room'):
            self.occupied.remove((r['room'],d,p))
        self.weekly[t] -= 1
        self.daily[t, d] -= 1
        self.count[load_key(r)] -= 1


def validate(state, selected=()):
    cal = Calendar(state)
    for r in state['slots']:
        cal.insert(r)
    for k in cal.need.keys() | cal.count.keys():
        if k[0] in selected:
            require(cal.need[k] == cal.count[k], 'Postcheck failed: hours mismatch')
    return cal


def generate(state, request):
    # 1. Resolve explicit IDs or a grade across the supplied hierarchy.
    cal = Calendar(state)
    eligible = {s['id'] for s in state['sections'] if s.get('active_status','Active')=='Active'
                and s.get('template_type','PRIMARY_4x4')=='PRIMARY_4x4'}
    selected = set(request.get('selected', eligible))
    if 'grade' in request:
        selected &= {s['id'] for s in state['sections'] if s['grade'] == request['grade']}
    require(selected and selected <= eligible, 'Invalid selection')
    # 2. Keep every unselected or locked assignment.
    slots = [r for r in state['slots'] if r['section'] not in selected or r.get('locked')]
    for r in slots:
        cal.insert(r)
    # 3. Reject impossible loads before search.
    left = Counter({k: n for k, n in cal.need.items() if k[0] in selected})
    require(selected == {k[0] for k in left}, 'Missing section requirements')
    for k, n in cal.count.items():
        if k[0] in selected:
            left[k] -= n
            require(left[k] >= 0, 'Locked hours exceed requirements')
    for (s,t,subject), n in left.items():
        available = sum(min(cal.day[t]-cal.daily[t,d],
                            sum(cal.free(s,t,d,p,cal.rooms[s,t,subject])
                                for p in range(1,state['periods']+1)))
                        for d in range(1,state['days']+1))
        available = min(available, cal.week[t]-cal.weekly[t])
        require(n <= available, f'{s} {subject} {t}: availability shortfall {n-available}')
    for t in cal.week:
        capacity = sum(min(cal.day[t] - cal.daily[t, d], state['periods'] -
                       sum((t, d, p) in cal.busy for p in range(1, state['periods'] + 1)))
                       for d in range(1, state['days'] + 1))
        work = [(s,sub,n) for (s,teacher,sub),n in left.items() if teacher==t and n]
        short = sum(n for _,_,n in work) - min(capacity,cal.week[t]-cal.weekly[t])
        require(short <= 0, f'Teacher {t} shortfall {short} across {work}')
    for s in selected:
        work = [(t,sub,n) for (sec,t,sub),n in left.items() if sec==s and n]
        short = sum(n for _,_,n in work) - sum((s,d,p) not in cal.taken for d,p in cal.times)
        require(short <= 0, f'Section {s} shortfall {short} across {work}')
    # 4. Iterative backtracking. Identical hours use increasing slot indices.
    floor, stack = Counter(), []
    budget = 100000

    failure = 'No feasible schedule'

    def choices():
        nonlocal failure
        best, score = None, None
        for key, n in left.items():
            if not n:
                continue
            s, t, _ = key
            options = [i for i in range(floor[key], len(cal.times))
                       if cal.free(s, t, *cal.times[i], cal.rooms[key])]
            if len(options) < n:
                failure = f'{s} {key[2]} {t}: shortfall {n-len(options)} under current conflicts'
                return None
            rank = (len(options) - n, -n)
            if score is None or rank < score:
                best, score = (key, options), rank
        if best:
            key, options = best
            return key, iter(options[:len(options)-left[key]+1]), floor[key]

    remaining = sum(left.values())
    while remaining:
        frame = choices()
        while True:
            if frame:
                key, options, start = frame
                i = next(options, None)
                if i is not None:
                    break
            require(stack, failure)
            frame = stack.pop()
            key, _, start = frame
            cal.remove(slots.pop())
            floor[key] = start
            left[key] += 1
            remaining += 1
        budget -= 1
        require(budget >= 0, 'Search limit reached; narrow selection')
        s, t, subject = key
        d, p = cal.times[i]
        row = dict(section=s, teacher=t, subject=subject, day=d, period=p)
        if cal.rooms[key]:
            row['room'] = cal.rooms[key]
        cal.insert(row)
        slots.append(row)
        stack.append(frame)
        floor[key] = i + 1
        left[key] -= 1
        remaining -= 1
    # 5. Independently reconstruct occupancy before the transaction can commit.
    state['slots'] = slots
    validate(state, selected)


def edit(state, req):
    by_time = {address(x): x for x in state['slots']}
    row = by_time.get(address(req['at']))
    require(row, 'Missing assignment')
    if req['action'] == 'lock':
        require(type(req['locked']) is bool, 'Invalid lock')
        row['locked'] = req['locked']
        return
    require(not row.get('locked'), 'Locked assignment')
    if req['action'] == 'replace':
        match = next((r for r in state['requirements'] if load_key(r) == load_key(row)), None)
        require(match, 'Missing requirement')
        match['hours'] -= 1
        if not match['hours']:
            state['requirements'].remove(match)
        row['teacher'] = req['teacher']
        state['requirements'].append(dict(section=row['section'], teacher=row['teacher'],
                                          subject=row['subject'], hours=1, room=match.get('room','')))
    else:
        other = by_time.get(address(req['other']))
        require(other and other is not row and not other.get('locked'), 'Invalid swap')
        for f in ('day', 'period'):
            row[f], other[f] = other[f], row[f]


def execute(req):
    action = req['action']
    require(action in ('generate','save','load','lock','replace','swap','export'), 'Unknown action')
    with closing(sqlite3.connect(req['db'])) as db, db:
        db.execute('BEGIN IMMEDIATE')
        db.execute('CREATE TABLE IF NOT EXISTS revisions (id INTEGER PRIMARY KEY, valid_from TEXT, note TEXT, data TEXT)')
        asof = date.fromisoformat(req.get('as_of', '9999-12-31')).isoformat()
        last = db.execute('SELECT id,valid_from,note,data FROM revisions WHERE valid_from<=? ORDER BY valid_from DESC,id DESC LIMIT 1', (asof,)).fetchone()
        raw = json.loads(last[3]) if last else {}
        if action == 'load':
            return dict(state=raw or clean({}), revision=last[0] if last else 0,
                        valid_from=last[1] if last else None, note=last[2] if last else '')
        state = clean(req.get('state', raw) if action in ('save','generate','export') else raw)
        if action == 'export':
            from workbook import export
            validate(state, {r['section'] for r in state['slots']})
            export(state, req, last[1] if last else req.get('valid_from'))
            return dict(state=state)
        valid = date.fromisoformat(req['valid_from']).isoformat()
        note = req['note'].strip()
        require(note and len(note) <= 500, 'Change note required')
        latest = db.execute('SELECT max(id),max(valid_from) FROM revisions').fetchone()
        require(not latest[0] or valid >= latest[1], 'Backdated revision')
        require(req.get('revision', latest[0] or 0) == (latest[0] or 0) and asof >= valid, 'Stale revision')
        if last and action in ('generate','save'):
            old = {address(r):r for r in raw['slots']}
            new = {address(r):r for r in state['slots']}
            chosen = set(req.get('selected', [r['id'] for r in state['sections']]))
            if 'grade' in req:
                chosen &= {r['id'] for r in state['sections'] if r['grade']==req['grade']}
            for key in old.keys() | new.keys():
                if old.get(key, {}).get('locked') or (action=='generate' and key[0] not in chosen):
                    require(old.get(key)==new.get(key), 'Protected assignment changed')
        if action == 'generate':
            generate(state, req)
        elif action != 'save':
            edit(state, req)
        validate(state)
        cur = db.execute('INSERT INTO revisions(valid_from,note,data) VALUES (?,?,?)',
                         (valid, note, json.dumps(state)))
        return dict(state=state, revision=cur.lastrowid)


if __name__ == '__main__':
    try:
        result = dict(ok=True, **execute(json.loads(sys.stdin.buffer.read())))
    except (KeyError, TypeError, AttributeError, IndexError, OverflowError):
        result = dict(ok=False, error='Invalid request fields')
    except (ValueError, sqlite3.Error, OSError, ImportError) as exc:
        result = dict(ok=False, error=str(exc))
    except Exception:
        result = dict(ok=False, error='Invalid request or workbook')
    print(json.dumps(result))
