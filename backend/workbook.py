"""Rebuild from blank sheets. Only safe labels, geometry and vetted artwork cross over."""
from collections import Counter
from copy import copy
from datetime import date
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import re
import warnings

from lxml import etree as xml
from openpyxl import Workbook, load_workbook
from openpyxl.cell import MergedCell
from openpyxl.utils import get_column_letter
from schedule import MONTHS, require, validate

ART = {
    '40c3a79715864c92379c74caceaa744fa65759556f2b585e3cdfdc47f7f236e6',
    '5a5c91faaee69f1ccaf0c72fce90d6e62309b57b819813cf11a76030d6998ade',
    '334a73505936d2348cf734613eac8855e2885e080cbce6330be9cea6295d08cb',
    'df0683470699490ccb15f3c40d0ffdec5688b942929a5a69bc811b0af764803e',
    'a55dc0b24aba804ad78b53bb7d4bf0dd97dcee10bf328c1bf5474c7a801c1fa7'
}
MAIN = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
REL = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
PKG = '{http://schemas.openxmlformats.org/package/2006/relationships}'
CT = '{http://schemas.openxmlformats.org/package/2006/content-types}'
SAFE = set(MONTHS + 'Monday Tuesday Wednesday Thursday Friday Saturday Sunday'.split())
SAFE.update(['Time', 'Time Swift', 'Lunch break', 'Khmer', 'Int.', 'Morning', 'Afternoon',
             'Morning Session', 'Afternoon Session', 'Khmer Curriculums', 'Int. Curriculums',
             'Program', 'Note:', "Registrar's Office", 'CLASS SCHEDULE','TEACHER SCHEDULE',
             'HOMEROOM TEACHER SCHEDULE','Teaching Hours:', 'MLCIS-PL', 'Grade', 'Subject',
             'Home Room', '#T.Hrs', 'No.', 'កម្មវិធីជាតិ / Khmer Curriculums',
             'កម្មវិធីអន្តរជាតិ / Int. Curriculums'])


def attach(stream, master, mapping, target):
    # openpyxl cannot roundtrip grouped DrawingML. Keep original anchors separately.
    with ZipFile(stream) as clean, ZipFile(master) as src, ZipFile(target,'w',ZIP_DEFLATED) as out:
        types = xml.fromstring(clean.read('[Content_Types].xml'))
        xml.SubElement(types, CT+'Default', Extension='png', ContentType='image/png')
        for name in src.namelist():
            if name.startswith('xl/media/'):
                image = src.read(name)
                require(sha256(image).hexdigest() in ART, 'Unreviewed template image')
                out.writestr(name, image)
        for name in clean.namelist():
            if name == '[Content_Types].xml':
                continue
            data = clean.read(name)
            match = re.fullmatch(r'xl/worksheets/sheet(\d+).xml', name)
            if match:
                i = int(match[1])
                orig = mapping[i-1]
                path = f'xl/worksheets/_rels/sheet{orig}.xml.rels'
                if path in src.namelist():
                    rel = xml.fromstring(src.read(path))
                    ref = next((r.get('Target') for r in rel if r.get('Type','').endswith('/drawing')), None)
                    if ref:
                        base = ref.split('/')[-1]
                        drawing = xml.fromstring(src.read('xl/drawings/'+base))
                        for node in drawing.iter():
                            if xml.QName(node).localname == 't' and node.text not in (
                                    'Registrar’s Office', "Registrar's Office", 'MLC International School'):
                                node.text = ''
                            for attr in ('descr','title','name'):
                                if attr in node.attrib:
                                    node.set(attr, 'Artwork')
                        links = xml.fromstring(src.read('xl/drawings/_rels/'+base+'.rels'))
                        for link in links:
                            require(re.fullmatch(r'\.\./media/image\d+\.png',link.get('Target',''))
                                    and not link.get('TargetMode'), 'Unsafe drawing link')
                        dst = f'drawing{i}.xml'
                        out.writestr('xl/drawings/'+dst, xml.tostring(drawing))
                        out.writestr('xl/drawings/_rels/'+dst+'.rels', xml.tostring(links))
                        sheet = xml.fromstring(data)
                        xml.SubElement(sheet,MAIN+'drawing',{REL+'id':'rId1'})
                        data = xml.tostring(sheet)
                        refs = xml.Element(PKG+'Relationships',nsmap={None:PKG[1:-1]})
                        xml.SubElement(refs,PKG+'Relationship',Id='rId1',Type=REL[1:-1]+'/drawing',
                                       Target='../drawings/'+dst)
                        out.writestr(f'xl/worksheets/_rels/sheet{i}.xml.rels',xml.tostring(refs))
                        xml.SubElement(types,CT+'Override',PartName='/xl/drawings/'+dst,
                                       ContentType='application/vnd.openxmlformats-officedocument.drawing+xml')
            out.writestr(name,data)
        out.writestr('[Content_Types].xml',xml.tostring(types))


def export(state, req, valid):
    start = date.fromisoformat(valid)
    target = Path(req['output'])
    require(target.suffix.lower()=='.xlsx' and not target.exists(), 'Choose a new .xlsx file')
    require(state['days'] <= 5, 'Master has five teaching days')
    master = Path(req['template'])
    with warnings.catch_warnings():
        warnings.simplefilter('ignore', UserWarning)
        source = load_workbook(master, keep_links=False)
    require('1A&1B' in source and 'TIMESHEET - PL' in source and len(source.worksheets)==26,
            'Expected PL 2026-27 master')
    book = Workbook()
    book.remove(book.active)
    book.loaded_theme = source.loaded_theme
    mapping, styles = [], {}

    def layout(src, title):
        dst = book.create_sheet(title)
        mapping.append(source.index(src)+1)
        for rg in src.merged_cells.ranges:
            dst.merge_cells(str(rg))
        for attr in ('column_dimensions','row_dimensions'):
            for key, value in getattr(src,attr).items():
                dim = copy(value)
                dim.parent = dst
                dim._style = None
                getattr(dst,attr)[key] = dim
        for attr in ('sheet_format','page_margins','page_setup','print_options','views','sheet_properties'):
            setattr(dst,attr,copy(getattr(src,attr)))
        dst.page_setup.id = None
        if src.print_area:
            dst.print_area = [str(r) for r in src._print_area.ranges]
        for row in src:
            for cell in row:
                out = dst[cell.coordinate]
                if cell.has_style:
                    if cell.style_id not in styles:
                        for attr in ('font','fill','border','alignment','number_format','protection'):
                            setattr(out,attr,copy(getattr(cell,attr)))
                        styles[cell.style_id] = copy(out._style)
                    out._style = copy(styles[cell.style_id])
                val = cell.value
                if isinstance(val,str) and (val.strip() in SAFE or
                        re.fullmatch(r'Academic Year: \d{4}-\d{4}',val) or
                        (cell.column==2 and re.fullmatch(r'[\d: \n\-APM]+',val) and ':' in val)):
                    out.value = val
        return dst

    for src in source:
        layout(src,src.title)
    sections = {}
    templates = {}
    for src in source.worksheets[:11]:
        for row in src:
            cell = row[1]
            match = re.match(r'Grade:\s*([A-Za-z0-9-]+)',str(cell.value))
            if match and src.cell(cell.row+15,2).value == 'Time Swift':
                templates[match[1].replace('-','')] = (book[src.title],cell.row-5)
            if match:
                book[src.title][cell.coordinate] = 'Grade: '+match[1]+' / Room: '
    used = set()
    # The draft remains in base (September) order. Rotate only the projection.
    slots = [dict(r) for r in state['slots']]
    month = req.get('month', MONTHS[(start.month-9)%12])
    require(month in MONTHS, 'Invalid export month')
    def rotate(row):
        row['period'] = (row['period']+3)%8+1
    rotated = set()
    rows = (8,9,10,11,15,16,17,18)

    def dates(sheet, r):
        sheet.cell(r,12).value = 'This schedule is valid from '+start.strftime('%d-%b-%Y')
        sheet.cell(r+1,12).value = date.today().strftime('Date: %B %d,%Y')
        sheet.cell(r+2,12).value = "Registrar's Office"

    for sec in state['sections']:
        code = sec['grade'].removeprefix('G') + sec['section']
        if code in templates and code not in used:
            sheet, offset = templates[code]
        else:
            title = re.sub(r'[\\/*?:\[\]]','_',sec['campus']+'-'+code)[:27]
            sheet, offset = layout(source['2A'],title), 0
        used.add(code)
        sid = sec['id']
        sections[sid] = code if code==sheet.title or '&' in sheet.title else sheet.title
        sheet.cell(offset+5,2).value = f'Grade: {code} / Room: '
        dates(sheet,23+offset)
        for i, name in enumerate(MONTHS):
            morning = state['time_swift'].get(name, sheet.cell(offset+21,4+i).value)
            if morning not in ('Khmer','Int.'):
                morning = ('Khmer','Int.')[i%2]
            if not sec.get('has_monthly_swap',True):
                morning = state['time_swift'].get('Sep',sheet.cell(offset+21,4).value) or 'Khmer'
            for j, value in enumerate((name,morning,'Int.' if morning=='Khmer' else 'Khmer')):
                sheet.cell(offset+20+j,4+i).value = value
        if sheet.cell(offset+21,4+MONTHS.index(month)).value != sheet.cell(offset+21,4).value:
            require(state['periods']==8, 'Rotation requires 4+4')
            rotated.add(sid)
            for r in slots:
                if r['section']==sid:
                    rotate(r)
        for half in range(2):
            ids = set()
            for r in slots:
                if r['section']==sid and (r['period']-1)//4 == half:
                    sheet.cell(offset+rows[r['period']-1],2+2*r['day']).value = r['subject']
                    ids.add(r['teacher'])
            sheet.cell(offset+26+half,5).value = ', '.join(sorted(ids))

    reservations = [dict(r) for r in state['reserved']]
    for r in reservations:
        if r.get('kind')=='home' and r.get('section') in rotated:
            rotate(r)
    validate(dict(state,slots=slots,reserved=reservations))
    home = book['Home Room']
    dates(home,21)
    for r in reservations:
        if r.get('kind')=='home':
            cell = home.cell((9,10,11,12,17,18,19,20)[r['period']-1],2+2*r['day'])
            item = r['teacher']+' '+sections.get(r.get('section'),'')
            cell.value = '\n'.join(filter(None,[cell.value,item]))
    totals = book['TIMESHEET - PL']
    totals['C7'] = 'Teacher ID'
    teach = Counter(r['teacher'] for r in slots)
    teach.update(r['teacher'] for r in state['reserved'] if r.get('kind','teaching')=='teaching')
    hr = Counter(r['teacher'] for r in state['reserved'] if r.get('kind')=='home')
    blocks = []
    for src in source.worksheets[13:24]:
        for row in src.iter_rows(max_col=2):
            if row[1].value=='TEACHER SCHEDULE':
                offset = row[1].row-3
                hours = next(i for i in range(offset+19,offset+23)
                             if src.cell(i,2).value=='Teaching Hours:')
                blocks.append((src.title,offset,hours))
    line = 7
    for teacher in state['teachers']:
        t = teacher['id']
        line += 1
        while any(isinstance(totals.cell(line,c),MergedCell) for c in (3,9,10)):
            line += 1
        for col,value in ((3,t),(9,teach[t]),(10,hr[t])):
            totals.cell(line,col).value = value
        own = [r for r in slots if r['teacher']==t]
        if not own:
            continue
        subjects = {r['subject'].upper() for r in own}
        requested = req.get('teacher_sheets',{}).get(t)
        block = next((b for b in blocks if (b[0]==requested if requested else
                      any(subject in b[0].upper() for subject in subjects))),None)
        if block:
            blocks.remove(block)
            name,offset,hours = block
            sheet = book[name]
        else:
            require(not requested, 'Unavailable teacher block')
            title = re.sub(r'[\\/*?:\[\]]','_', 'Teacher-'+t)[:27]
            sheet = layout(source['1-ENGLISH'],title)
            offset,hours = 0,19
        sheet.cell(offset+5,2).value = 'Teacher ID: '+t
        sheet.cell(hours,4).value = teach[t]
        dates(sheet,hours)
        late = str(sheet.cell(offset+15,2).value or '').startswith('12:05')
        for r in own:
            y = offset+rows[r['period']-1]+int(late and r['period']>4)
            sheet.cell(y,2+2*r['day']).value = sections[r['section']]+' '+r['subject']
    stream = BytesIO()
    book.save(stream)
    result = BytesIO()
    attach(stream,master,mapping,result)
    with target.open('xb') as f:
        f.write(result.getbuffer())
