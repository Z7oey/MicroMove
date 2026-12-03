#!/usr/bin/env python3
"""Import the local task workbook using Python's standard library (no API calls)."""
import argparse
import collections
import hashlib
import json
from pathlib import Path
import re
import shutil
import sys
import zipfile
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
NS = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
REL = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'
FIELDS = {
    'Context': ['Context ID', '场景', 'Before', 'During', 'After', '备注'],
    '身体回电': ['Task ID', '任务名称', '任务内容', '执行状态', 'Mimo说', '图示'],
    '精神回电': ['Task ID', '任务名称', '任务内容', 'Mimo说'],
}
# A Both label cannot override instructions requiring balance, visibility or arm space.
WALKING_RISK = re.compile(r'站稳|站定|坐好|坐稳|座椅|支撑|踮|重心|单脚|平衡|颈|头部|转头|抬头|低头|闭眼|视线|向上|向前|向两侧|伸平|环抱|上背|摆胯')
EDITORIAL = re.compile(r'不加动作|不配动作|不做动作|不适用|待定|待补|TODO', re.I)


def read_workbook(path):
    with zipfile.ZipFile(path) as z:
        strings = []
        if 'xl/sharedStrings.xml' in z.namelist():
            strings = [''.join(n.itertext()) for n in ET.fromstring(z.read('xl/sharedStrings.xml')).findall('s:si', NS)]
        rels = {r.attrib['Id']: r.attrib['Target'] for r in ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))}
        result = {}
        for sheet in ET.fromstring(z.read('xl/workbook.xml')).findall('s:sheets/s:sheet', NS):
            target = rels[sheet.attrib[REL]]
            target = target.lstrip('/') if target.startswith('/') else 'xl/' + target
            rows = []
            for row in ET.fromstring(z.read(target)).findall('s:sheetData/s:row', NS):
                values = {}
                for cell in row.findall('s:c', NS):
                    col = re.match(r'[A-Z]+', cell.attrib['r'])[0]
                    value = cell.find('s:v', NS)
                    value = value.text if value is not None else ''
                    if cell.attrib.get('t') == 's':
                        value = strings[int(value)]
                    elif cell.attrib.get('t') == 'inlineStr':
                        value = ''.join(cell.find('s:is', NS).itertext())
                    values[col] = str(value or '').strip()
                if any(values.values()):
                    rows.append((int(row.attrib['r']), values))
            result[sheet.attrib['name']] = rows
        return result


def import_workbook(path):
    sheets = read_workbook(path)
    catalog = {'contexts': [], 'physical': [], 'mental': []}
    report = {'source': path.name, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest(), 'counts': {}, 'issues': []}

    def issue(sheet, row, identifier, code, message):
        report['issues'].append(dict(sheet=sheet, row=row, id=identifier, code=code, message=message))

    for name, required in FIELDS.items():
        rows = sheets.get(name, [])
        header = next(((n, v) for n, v in rows if set(required).issubset(v.values())), None)
        if not header:
            raise ValueError(f'{name}: 缺少工作表或必需表头 {required}')
        columns = {v: k for k, v in header[1].items()}
        data = [(n, {h: v.get(columns[h], '').strip() for h in required}) for n, v in rows if n > header[0]]
        id_field = required[0]
        ids = collections.Counter(v[id_field] for _, v in data if v[id_field])
        report['counts'][name] = {'sourceRows': len(data), 'imported': 0, 'missingImages': 0}
        for row, values in data:
            identifier = values[id_field]
            if not identifier or not values[required[1]] or (name != 'Context' and not values['任务内容']):
                issue(name, row, identifier, 'missing_required', '缺少 ID、名称或内容；作为草稿排除，不生成 ID。')
                continue
            if ids[identifier] > 1:
                issue(name, row, identifier, 'duplicate_id', '重复 ID；所有同 ID 行均排除，请修正后重新导入。')
                continue
            if name == 'Context':
                triggers = []
                for timing in ['Before', 'During', 'After']:
                    text = values[timing]
                    if not text:
                        continue
                    if EDITORIAL.search(text):
                        issue(name, row, identifier, 'editorial_trigger', f'{timing} 含编辑备注，禁止此时机配动作。')
                        continue
                    state = 'Walking' if re.search(r'路上|走路|行走|步行', text) else 'Stationary'
                    triggers.append(dict(timing=timing, text=text, state=state))
                if not triggers:
                    issue(name, row, identifier, 'no_trigger', '无有效时机，排除场景。')
                    continue
                if values['备注'] and re.search(r'给自己打气', values['备注']):
                    issue(name, row, identifier, 'context_review', '备注含“给自己打气”；仅采用已填写的有效触发文案，不绑定精神任务，待产品确认。')
                catalog['contexts'].append(dict(contextId=identifier, name=values['场景'], triggers=triggers))
            else:
                kind = 'physical' if name == '身体回电' else 'mental'
                item = dict(taskId=identifier, type=kind, name=values['任务名称'], content=values['任务内容'], rechargeNote=values['Mimo说'])
                if not item['rechargeNote']:
                    issue(name, row, identifier, 'missing_note', '缺少 Mimo说，正式展示时隐藏寄语卡，待补全。')
                if kind == 'physical':
                    state = values['执行状态']
                    if state not in ['Stationary', 'Walking', 'Both']:
                        issue(name, row, identifier, 'invalid_state', '非法执行状态，排除任务。')
                        continue
                    walking_safe = not bool(WALKING_RISK.search(item['name'] + item['content']))
                    item.update(executionState=state, walkingSafe=walking_safe)
                    if state in ['Both', 'Walking'] and not walking_safe:
                        issue(name, row, identifier, 'walking_safety', '内容存在站定、平衡、视线或空间风险，禁止行走匹配；原执行状态不改写，待审核。')
                    image = values['图示']
                    if image:
                        asset = (path.parent / image).resolve()
                        if asset.is_file() and asset.suffix.lower() in ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']:
                            filename = hashlib.sha256(asset.read_bytes()).hexdigest()[:16] + asset.suffix.lower()
                            destination = ROOT / 'public/assets/recharge' / filename
                            destination.parent.mkdir(parents=True, exist_ok=True)
                            shutil.copyfile(asset, destination)
                            item['image'] = '/assets/recharge/' + filename
                        else:
                            issue(name, row, identifier, 'unavailable_image', '图示未解析为实际本地图片，使用文字展示。')
                    else:
                        report['counts'][name]['missingImages'] += 1
                catalog[kind].append(item)
            report['counts'][name]['imported'] += 1
    return catalog, report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('workbook', type=Path)
    parser.add_argument('--output-dir', type=Path, default=ROOT / 'src/data')
    parser.add_argument('--report', type=Path, default=ROOT / 'docs/recharge-import-report.json')
    args = parser.parse_args()
    catalog, report = import_workbook(args.workbook)
    args.output_dir.mkdir(parents=True, exist_ok=True)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    (args.output_dir / 'recharge.json').write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + '\n')
    args.report.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, zipfile.BadZipFile) as error:
        print(f'导入失败：{error}', file=sys.stderr)
        sys.exit(1)
