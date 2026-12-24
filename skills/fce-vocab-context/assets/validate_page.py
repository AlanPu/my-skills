#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
FCE 学习页的交付前静态校验（第 6 步的前三项）。

用法：
    python3 assets/validate_page.py <页面.html>

检查项（任何一项失败都会以非零码退出）：
  ① 词数 90–120（从 <body> 之后的 #en 提取，剔除破折号）
  ② 结构配平：<div> 与 </div> 数量相等（这条能抓住「替换区间吞掉卡片闭合标签」的 bug）
  ③ 三方对齐：所有 .hl 的 data-v 都在 V 里；V / ORDER / SHORT / CL 四张表 key 集合一致；
              英文与中文的 .hl key 序列完全一致
  ④ 无 Markdown `**` 残留
  ⑤ 打印支持齐全（@page / #printAppendix / buildPrintAppendix / btnPrint）
  ⑥ 与 state.json 里所有已交付篇目的词表零重叠
"""
import json
import pathlib
import re
import sys

PAGE = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '').expanduser()
if not PAGE.exists():
    print(f'❌ 找不到文件：{PAGE}'); sys.exit(2)
STATE = pathlib.Path(__file__).resolve().parent.parent / 'references' / 'state.json'

html = PAGE.read_text(encoding='utf-8')
fails = []


def need(cond, msg):
    print(('  ✅ ' if cond else '  ❌ ') + msg)
    if not cond:
        fails.append(msg)


# ⚠️ 模板顶部的编写说明注释里也含 id="en" / id="cn" 示例标记，
#    所以所有元素提取都必须在 <body> 之后做，否则正则会命中注释那一处。
body = html.split('<body>', 1)[1] if '<body>' in html else html

print('== ① 词数 ==')
m = re.search(r'<p class="passage" id="en">(.*?)</p>', body, re.S)
need(m is not None, '找到 #en 正文元素')
if m:
    t = re.sub(r'<[^>]+>', '', m.group(1))
    t = t.replace('&mdash;', ' ').replace('&ndash;', ' ')
    t = re.sub(r'[\u2014\u2013]', '', t)
    t = re.sub(r'\s+', ' ', t).strip()
    n = len([w for w in t.split(' ') if re.search(r'[A-Za-z0-9]', w)])
    need(90 <= n <= 120, f'正文 {n} 词（要求 90–120）')

print('== ② 结构配平 ==')
o = len(re.findall(r'<div\b', html)); c = len(re.findall(r'</div>', html))
need(o == c, f'div 配平：<div>={o}  </div>={c}  差异 {o-c:+d}')

print('== ③ 三方对齐 ==')
v_keys = re.findall(r'^  (\w+):\{', html, re.M)
om = re.search(r'const ORDER = \[(.*?)\];', html, re.S)
order = re.findall(r"'([^']+)'", om.group(1)) if om else []
sm = re.search(r'const SHORT = \{(.*?)\n\};', html, re.S)
cm = re.search(r'const CL = \{(.*?)\n\};', html, re.S)
need(len(v_keys) == 12, f'V 有 {len(v_keys)} 个词条（要求 12）')
need(len(order) == 12, f'ORDER 有 {len(order)} 项')
need(sorted(v_keys) == sorted(order), 'V 的 key 集合 == ORDER')
if sm:
    sk = re.findall(r"(\w+):['\"]", sm.group(1))       # 注意：一行可能有多个 key，不能按行首匹配
    need(sorted(sk) == sorted(order), f'SHORT 覆盖 ORDER（{len(sk)} 项）')
if cm:
    ck = re.findall(r"(\w+):['\"]", cm.group(1))
    need(sorted(ck) == sorted(order), f'CL 覆盖 ORDER（{len(ck)} 项）')

hl_en = re.findall(r'<span class="hl hl-[ab]" data-v="([^"]+)"', m.group(1)) if m else []
cnm = re.search(r'<p class="passage cn" id="cn">(.*?)</p>', body, re.S)
hl_cn = re.findall(r'<span class="hl hl-[ab]" data-v="([^"]+)"', cnm.group(1)) if cnm else []
need(sorted(set(hl_en)) == sorted(order), f'英文高亮 key 集合 == ORDER（{len(hl_en)} 处 / {len(set(hl_en))} 个）')
need(hl_en == hl_cn, f'英中高亮 key 序列完全一致（英 {len(hl_en)} / 中 {len(hl_cn)}）')
unknown = [k for k in set(hl_en) | set(hl_cn) if k not in v_keys]
need(not unknown, f'所有高亮都能在 V 里找到（未找到：{unknown}）')

print('== ④ 残留扫描 ==')
need('**' not in html, '无 Markdown `**` 残留')

print('== ⑤ 打印支持 ==')
need(all(k in html for k in ('@page', 'printAppendix', 'buildPrintAppendix', 'id="btnPrint"')),
     '@page / printAppendix / buildPrintAppendix / btnPrint 齐全')
# ⑥ 易错表的长句在 td.w 里；若 td.w 还是 nowrap，表格最小宽度会超出 A4 可打印宽度，
# Chromium 打印时会把整页按比例缩小（字号 9pt → 6~7pt）。必须允许换行。
need('td.w{white-space:normal' in html and 'td.w{white-space:nowrap' not in html,
     'td.w 允许换行（防止打印时整页缩放、字号变小）')

print('== ⑥ 台账零重叠 ==')
if STATE.exists():
    state = json.loads(STATE.read_text(encoding='utf-8'))
    old = set()
    skipped = None
    for dd in state['delivered']:
        # 台账里包含本页自己的记录，必须跳过，否则会「自己和自己重叠」
        if pathlib.Path(dd.get('file', '')).name == PAGE.name:
            skipped = dd.get('n')
            continue
        old |= set(dd['terms'])
    if skipped:
        print(f'  · 已跳过台账中本页自己的记录（第 {skipped} 篇）')
    # term 的引号有两种写法（含撇号的词条会用双引号包起来），必须都覆盖
    raw = re.findall(r'term:("(?:[^"\\]|\\.)*"|\'(?:[^\'\\]|\\.)*\')', html)
    terms = [t[1:-1].replace('\\u2019', '\u2019').replace('\\\'', "'") for t in raw]
    inter = sorted(set(terms) & old)
    need(len(terms) == 12, f'提取到 {len(terms)} 个 term（要求 12）')
    need(not inter, f'本篇 {len(terms)} 词条 vs 其余已交付 {len(old)} 词条，交集 {inter}')
else:
    print('  · 跳过（未找到 state.json）')

print()
if fails:
    print(f'❌ 未通过 {len(fails)} 项'); sys.exit(1)
print(f'✅ {PAGE.name} 全部静态校验通过')
