import copy, glob, hashlib, json, os, tempfile, unittest, warnings
from pathlib import Path
from zipfile import ZipFile
from schedule import execute, validate, MONTHS


def seed(n=7):
    names = ['1A','1B','2A','3A','4A','5A','6A','1E','1D'][:n]
    return dict(sections=[dict(id=k,campus='X',level='Primary',grade='G'+k[0],section=k[1]) for k in names],
                teachers=[dict(id=t,max_hours_per_week=40,phone='+1-202-555-0142',
                               private='QA_PRIVATE_7') for t in ['T01','T02','T03']],
                requirements=[dict(section=k,teacher='T01',subject='Math',hours=2) for k in names],
                slots=[],reserved=[])


class Cases(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name)
        self.db = str(self.path/'local.db')

    def call(self,action='generate',**kw):
        return execute(dict(dict(action=action,db=self.db,valid_from='2026-09-01',note='test'),**kw))

    def test_full_load(self):
        s = seed()
        s['teachers'] = [dict(id='T'+str(i),max_hours_per_week=40) for i in range(7)]
        s['requirements'] = [dict(section=k['id'],subject='S'+str(j),teacher='T'+str((i+j)%7),
                                  hours=5) for i,k in enumerate(s['sections']) for j in range(7)]
        out = self.call(state=s)['state']
        self.assertEqual(len(out['slots']),245)
        validate(out,[r['id'] for r in s['sections']])

    def test_scope(self):
        s = seed(8)
        s['sections'].append(dict(id='Y1A',campus='Y',level='P',grade='G1',section='A'))
        s['requirements'].append(dict(section='Y1A',teacher='T02',subject='Music',hours=2))
        saved = self.call(state=s)['state']
        for chosen in [['1A'],['1A','3A'],['1A','1B','1E']]:
            result = self.call(selected=chosen)['state']
            other = lambda st:[r for r in st['slots'] if r['section'] not in chosen]
            self.assertEqual(other(saved),other(result))
            saved = result
        self.assertEqual(len(self.call(grade='G1')['state']['slots']),18)

    def test_reserved_shortfall_and_rollback(self):
        s = seed(1)
        s['periods'],s['days']=3,1
        s['requirements'][0]['hours']=3
        s['reserved']=[dict(teacher='T01',day=1,period=i,kind='blocked') for i in [1,2]]
        self.call('save',state=s)
        with self.assertRaisesRegex(ValueError,'1A Math T01: availability shortfall 2'):
            self.call()
        self.assertEqual(self.call('load')['revision'],1)
        s['reserved'].append(dict(teacher='T01',day=1,period=3,kind='home',section='1A'))
        with self.assertRaisesRegex(ValueError,'shortfall 3'):
            self.call(state=s)

    def test_room_and_daily(self):
        s = seed(2)
        s.update(days=1,periods=2)
        s['requirements'][1]['teacher']='T02'
        for r in s['requirements']:
            r['room']='R1'
        with self.assertRaises(ValueError):
            self.call(state=s)
        for r in s['requirements']:
            r.pop('room')
        s['teachers'][0]['max_hours_per_day']=1
        with self.assertRaises(ValueError):
            self.call(state=s)
        s['teachers'][0]['max_hours_per_day']=None
        self.assertEqual(len(self.call(state=s)['state']['slots']),4)

    def test_lock_replace_swap(self):
        self.call(state=seed(2))
        at = dict(section='1A',day=1,period=1)

        self.call('lock',at=at,locked=True)
        for _ in range(2):
            self.assertTrue(self.call()['state']['slots'][0]['locked'])
        with self.assertRaises(ValueError):
            self.call('replace',at=at,teacher='T03')
        unlocked = self.call('lock',at=at,locked=False)['state']
        other = next(r for r in unlocked['slots'] if r['section']=='1A' and (r['day'],r['period'])!=(1,1))
        self.assertNotEqual((other['day'],other['period']),(1,1))
        self.call('replace',at=at,teacher='T03',valid_from='2026-10-01')
        before = self.call('load',as_of='2026-09-30')['state']
        self.assertEqual(before['slots'][0]['teacher'],'T01')
        after = self.call('swap',at=at,other=other,valid_from='2026-10-02')['state']
        self.assertEqual(after['slots'][0]['day'],other['day'])
        self.assertEqual(after['slots'][0]['period'],other['period'])
        self.assertEqual(after['slots'][0]['teacher'],'T03')
        with self.assertRaises(ValueError):
            self.call('replace',at=at,teacher='T03',valid_from='2026-09-01')

    def test_conflicting_replace_and_revision(self):
        s=seed(2)
        s['requirements'][1]['teacher']='T02'
        self.call(state=s)
        at=dict(section='1A',day=1,period=1)
        with self.assertRaisesRegex(ValueError,'Conflict'):
            self.call('replace',at=at,teacher='T02')
        with self.assertRaisesRegex(ValueError,'Stale'):
            self.call('lock',at=at,locked=True,revision=0)
        self.assertEqual(self.call('load')['revision'],1)

    def test_cli(self):
        import subprocess,sys
        q=dict(action='generate',state=seed(1),db=self.db,valid_from='2026-09-01',note='តេស្ត')
        raw=subprocess.check_output([sys.executable,str(Path(__file__).with_name('schedule.py'))],
                                    input=json.dumps(q,ensure_ascii=False).encode())
        self.assertTrue(json.loads(raw)['ok'])
        self.assertNotIn(b'QA_PRIVATE',raw)
        self.assertEqual(self.call('load')['note'],q['note'])

    def test_weekly(self):
        s=seed(2)
        s['reserved']=[dict(day=2,period=i,teacher='T01') for i in (1,2)]
        s['teachers'][0]['max_hours_per_week']=5
        with self.assertRaises(ValueError):
            self.call(state=s)
        s['teachers'][0]['max_hours_per_week']=6
        self.call(state=s)
        with self.assertRaises(ValueError):
            self.call(selected=[])

    def test_export(self):
        from openpyxl import load_workbook
        paths=glob.glob('D:/1-Schedule*/MLCIS_PL*Update_16_12_26.xlsx')
        if not paths:
            self.skipTest('PL master unavailable')
        master=Path(paths[0])
        digest=lambda:hashlib.sha256(master.read_bytes()).digest()
        old=digest()
        out=self.path/'new.xlsx'
        state=seed(8)
        state['time_swift']={'Sep':'Khmer','Oct':'Int.'}
        state['reserved']=[dict(teacher='T03',day=1,period=1,kind='home',section='2A')]
        self.call(state=state)
        self.call('export',template=str(master),output=str(out))
        self.assertEqual(old,digest())
        with ZipFile(out) as z, ZipFile(master) as src:
            self.assertIsNone(z.testzip())
            for k in z.namelist():
                data=z.read(k)
                self.assertNotIn(b'QA_PRIVATE_7',data)
                self.assertNotIn(b'555-0142',data)
                if k.startswith('xl/media/'):
                    self.assertEqual(src.read(k),data)
            self.assertIn('xl/drawings/drawing4.xml',z.namelist())
        with warnings.catch_warnings():
            warnings.simplefilter('ignore')
            actual=load_workbook(out)
            base=load_workbook(master)
        self.assertEqual(actual.sheetnames[:26],base.sheetnames)
        for sheet in base:
            a=actual[sheet.title]
            self.assertEqual(a.merged_cells,sheet.merged_cells)
            self.assertEqual(a.print_area,sheet.print_area)
        a=actual['1A&1B']
        self.assertEqual(a['D8'].value,'Math')
        self.assertEqual(a['H37'].value,'Math')
        self.assertEqual(a['D21'].value,'Khmer')
        self.assertEqual(a['E50'].value,'Int.')
        self.assertEqual(a['D12'].value,'Lunch break')
        self.assertEqual([a.cell(20,c).value for c in range(4,16)],MONTHS)
        self.assertEqual(actual['10-KH-MATH']['D8'].value,'1A Math')
        self.assertEqual(actual['Home Room']['D9'].value,'T03 2A')
        self.assertEqual(actual['TIMESHEET - PL']['I8'].value,16)
        self.assertIn('X-1E',actual.sheetnames)
        oct_file = self.path/'oct.xlsx'
        self.call('export',template=str(master),output=str(oct_file),month='Oct')
        with warnings.catch_warnings():
            warnings.simplefilter('ignore')
            oct_book=load_workbook(oct_file)
        self.assertEqual(oct_book['1A&1B']['D15'].value,'Math')
        self.assertIsNone(oct_book['1A&1B']['D8'].value)
        self.assertEqual(oct_book['10-KH-MATH']['D16'].value,'1A Math')
        self.assertEqual(oct_book['Home Room']['D17'].value,'T03 2A')
        self.assertEqual(self.call('load')['revision'],1)


if __name__ == '__main__':
    unittest.main()
