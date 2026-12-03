import importlib.util
from pathlib import Path
import tempfile
import unittest
from xml.sax.saxutils import escape
import zipfile

spec = importlib.util.spec_from_file_location('recharge_import', Path(__file__).resolve().parents[1] / 'scripts/import-recharge.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def write_workbook(path, tables):
    ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
    with zipfile.ZipFile(path, 'w') as z:
        z.writestr('xl/workbook.xml', f'<workbook xmlns="{ns}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + ''.join(f'<sheet name="{name}" sheetId="{i}" r:id="rId{i}"/>' for i, name in enumerate(tables, 1)) + '</sheets></workbook>')
        z.writestr('xl/_rels/workbook.xml.rels', '<Relationships>' + ''.join(f'<Relationship Id="rId{i}" Target="worksheets/sheet{i}.xml"/>' for i in range(1, len(tables) + 1)) + '</Relationships>')
        for i, rows in enumerate(tables.values(), 1):
            xml = f'<worksheet xmlns="{ns}"><sheetData>'
            for n, row in enumerate(rows, 1):
                xml += f'<row r="{n}">'
                for col, value in enumerate(row):
                    xml += f'<c r="{chr(65 + col)}{n}" t="inlineStr"><is><t>{escape(value)}</t></is></c>'
                xml += '</row>'
            z.writestr(f'xl/worksheets/sheet{i}.xml', xml + '</sheetData></worksheet>')


class ImportTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / 'tasks.xlsx'
        # Both sheet order and columns differ from the real workbook.
        self.tables = {
            '精神回电': [['任务内容', 'Mimo说', '任务名称', 'Task ID'], [' 看一看 ', '', ' 看看 ', ' M009 '], ['微笑', '寄语', '', '']],
            '身体回电': [['任务内容', '图示', 'Mimo说', 'Task ID', '执行状态', '任务名称'], ['站稳，向上伸展。', '', '', 'P027', 'Both', '摘星'], ['内容', '', '寄语', 'P041', 'invalid', '坏状态']],
            'Context': [['After', '场景', 'Context ID', '备注', 'During', 'Before'], ['下次打印好后', '打印', 'C009', '', '等待文件打印时', '这个就不加动作了'], ['', '草稿', '', '', '', ''], ['', '', '', '', '', '']],
        }
    def run_import(self):
        write_workbook(self.path, self.tables)
        return module.import_workbook(self.path)
    def test_headers_whitespace_drafts_status_notes(self):
        data, report = self.run_import()
        self.assertEqual(data['mental'][0]['taskId'], 'M009')
        self.assertEqual(data['mental'][0]['name'], '看看')
        self.assertEqual(len(data['mental']), 1)
        self.assertEqual(len(data['physical']), 1)
        self.assertFalse(data['physical'][0]['walkingSafe'])
        self.assertEqual(len(data['contexts'][0]['triggers']), 2)
        self.assertTrue(all(t['state'] == 'Stationary' for t in data['contexts'][0]['triggers']))
        codes = {issue['code'] for issue in report['issues']}
        self.assertTrue({'editorial_trigger', 'walking_safety', 'missing_note', 'missing_required', 'invalid_state'}.issubset(codes))
        self.assertEqual(report['counts']['Context']['sourceRows'], 2)
    def test_duplicate_ids_all_excluded(self):
        self.tables['精神回电'].append(['另一条', '寄语', '重复', 'M009'])
        data, report = self.run_import()
        self.assertEqual(data['mental'], [])
        self.assertEqual(sum(i['code'] == 'duplicate_id' for i in report['issues']), 2)
    def test_missing_headers_fails_instead_of_overwriting_content(self):
        self.tables['身体回电'][0][0] = '错误表头'
        with self.assertRaises(ValueError): self.run_import()
    def test_unavailable_image(self):
        self.tables['身体回电'][1][1] = 'missing.png'
        data, report = self.run_import()
        self.assertNotIn('image', data['physical'][0])
        self.assertTrue(any(i['code'] == 'unavailable_image' for i in report['issues']))
    def test_local_image_import_uses_real_asset_and_stable_filename(self):
        original_root = module.ROOT
        module.ROOT = Path(self.temp.name) / 'project'
        self.addCleanup(setattr, module, 'ROOT', original_root)
        image = Path(self.temp.name) / 'real.png'
        image.write_bytes(b'\x89PNG\r\n\x1a\n')
        self.tables['身体回电'][1][1] = 'real.png'
        data, _ = self.run_import()
        url = data['physical'][0]['image']
        self.assertEqual((module.ROOT / 'public' / url.lstrip('/')).read_bytes(), image.read_bytes())
    def test_deterministic_repeat_import(self):
        first, _ = self.run_import()
        second, _ = self.run_import()
        self.assertEqual(first, second)

if __name__ == '__main__':
    unittest.main()
