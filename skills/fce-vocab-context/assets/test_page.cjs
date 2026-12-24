/* FCE 学习页的 jsdom 功能验证（第 6 步的第 4 项）。
 *
 * 用法：
 *   cd /Users/alan/.workbuddy/binaries/node/workspace
 *   NODE_PATH=/Users/alan/.workbuddy/binaries/node/workspace/node_modules \
 *     /Users/alan/.workbuddy/binaries/node/versions/22.22.2-3/bin/node \
 *     <技能目录>/assets/test_page.cjs <页面.html>
 *
 * 为什么需要它：validate_page.py 只能证明「文件内容对」，证明不了「内联 JS 真的把
 * 词汇表和打印附录渲染出来了、点击链路是通的」。静态检查全绿但页面空白是可能的。
 *
 * 断言全部从页面自身推导（词条数取 ORDER 长度、词数取 #wc），所以换一篇也能直接用。
 */
const fs = require('fs');
const { JSDOM, VirtualConsole } = require('jsdom');

const SRC = process.argv[2];
if (!SRC) { console.error('用法：node test_page.cjs <页面.html>'); process.exit(2); }
const html = fs.readFileSync(SRC, 'utf-8');

let pass = 0, fail = 0;
const eq = (label, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  ok ? pass++ : fail++;
  console.log(`${ok ? '  ✅' : '  ❌'} ${label}${ok ? '' : `\n       期望 ${JSON.stringify(expected)}\n       实际 ${JSON.stringify(actual)}`}`);
};
const ok = (label, cond) => eq(label, !!cond, true);

const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => errors.push(e.message));
vc.on('error', (...a) => errors.push(String(a[0])));

const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://example.com/', virtualConsole: vc });
const w = dom.window, d = w.document;
const txt = id => (d.getElementById(id)?.textContent || '').trim();
const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));

// —— 从页面自身推导期望值 ——
const order = (html.match(/const ORDER = \[(.*?)\];/s) || [, ''])[1].match(/'([^']+)'/g)?.map(s => s.slice(1, -1)) || [];
const N = order.length;

// 独立复算词数（同一套规则：token 需含字母或数字，剔除破折号）
const passageText = d.getElementById('en').textContent.replace(/\s+/g, ' ').trim();
const expectWords = passageText ? passageText.split(' ').filter(x => /[A-Za-z0-9]/.test(x)).length : 0;

// —— 从页面自身的 V 对象里抽出 key → term 映射，供断言比对 ——
const termMap = {};
for (const k of order) {
  const re = new RegExp(k + ':\\{[\\s\\S]*?term:("(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\')');
  const m = html.match(re);
  if (m) termMap[k] = m[1].slice(1, -1);
}

console.log(`页面：${SRC.split('/').pop()}   词条数 N=${N}   抽出 term 映射 ${Object.keys(termMap).length} 个`);
console.log('== 加载期 JS 错误 ==');
eq('无 jsdomError', errors, []);

console.log('== ① 词数自动统计 ==');
eq('#wc 已填充', txt('wc'), String(expectWords));
eq('#wc2 与 #wc 一致', txt('wc2'), txt('wc'));

console.log('== ② 词汇精讲表（⑤ 区块由 JS 生成） ==');
const rows = [...d.querySelectorAll('#vocabBody tr')];
eq('表格行数 == N', rows.length, N);
eq('每行都有 data-v', rows.every(r => !!r.dataset.v), true);
eq('行 key 无重复且与 ORDER 同集合', rows.map(r => r.dataset.v).sort(), [...order].sort());
ok('每行都渲染了词条与搭配', rows.every(r => r.querySelector('code') && r.querySelector('td.w')));
ok('表格里能看到核心词徽章', rows.some(r => /核心词/.test(r.textContent)));
ok('表格里能看到高级搭配徽章', rows.some(r => /高级/.test(r.textContent)));

console.log('== ③ 打印附录（#printAppendixBody 由 JS 生成） ==');
const pes = [...d.querySelectorAll('#printAppendixBody .pe')];
eq('附录词条数 == N', pes.length, N);
ok('每条都有搭配 ul（≥3 条）', pes.every(p => p.querySelectorAll('li').length >= 3));
ok('每条都有例句 + 易错 + 升级',
   pes.every(p => p.querySelector('.pe-ex') && p.querySelector('.pe-warn') && p.querySelector('.pe-swap')));
ok('附录带 A/B 分类标签',
   pes.some(p => p.querySelector('.pe-tag.t-A')) && pes.some(p => p.querySelector('.pe-tag.t-B')));
ok('附录里没有 undefined / [object',
   !/undefined|\[object/.test(d.getElementById('printAppendixBody').innerHTML));

console.log('== ④ 高亮点击 → 详情卡 ==');
const hlAll = [...d.querySelectorAll('#en .hl')];
eq('正文高亮数 == N', hlAll.length, N);
const sample = d.querySelector('#en .hl');
click(sample);
const det = txt('detail');
ok(`详情卡出现该词条「${termMap[sample.dataset.v]}」`, det.includes(termMap[sample.dataset.v]));
ok('详情卡含音标（IPA 斜杠包裹）', /\/[^\/]{2,}\//.test(det));   // 注意短语音标含空格，别排除 \s
ok('详情卡含「用法」区块', /用法/.test(det));
ok('详情卡含「常用搭配」区块', /常用搭配/.test(det));
ok('详情卡含「例句」区块', /例句/.test(det));
ok('详情卡含「易错提醒」区块', /易错提醒/.test(det));
ok('详情卡含「升级替换」区块', /升级替换/.test(det));
eq('被点的高亮进入 active 态', sample.classList.contains('active'), true);
eq('其它高亮未 active', d.querySelectorAll('#en .hl.active').length, 1);

const other = hlAll[1];
click(other);
eq('active 态转移到新词', d.querySelectorAll('#en .hl.active').length, 1);
eq('新词是 active', other.classList.contains('active'), true);

console.log('== ⑤ 点词汇表某一行 → 同步高亮原文 ==');
const lastKey = order[order.length - 1];
const rowLast = d.querySelector(`#vocabBody tr[data-v="${lastKey}"]`);
const detailBefore = txt('detail');
click(rowLast.querySelector('td'));
ok('详情卡内容已切换', txt('detail') !== detailBefore);
eq('原文里该词同步 active', d.querySelector(`#en .hl[data-v="${lastKey}"]`).classList.contains('active'), true);
eq('表格行本身也 active', rowLast.classList.contains('active'), true);

console.log('== ⑥ 中文译文与英文高亮一一对应 ==');
const enKeys = hlAll.map(e => e.dataset.v);
const cnKeys = [...d.querySelectorAll('#cn .hl')].map(e => e.dataset.v);
eq('中文高亮数 == 英文高亮数', cnKeys.length, enKeys.length);
eq('中英 key 序列完全一致', cnKeys, enKeys);

console.log('== ⑦ 工具栏开关 ==');
click(d.getElementById('btnCn'));
eq('隐藏译文后 #cardCn 被隐藏', d.getElementById('cardCn').style.display, 'none');
click(d.getElementById('btnCn'));
eq('再点一次恢复显示', d.getElementById('cardCn').style.display, '');
click(d.getElementById('btnHl'));
eq('关高亮给 body 加 no-hl', d.body.classList.contains('no-hl'), true);
click(d.getElementById('btnHl'));
eq('开高亮移除 no-hl', d.body.classList.contains('no-hl'), false);

console.log('== ⑧ 展开全部讲解 ==');
click(d.getElementById('btnAll'));
const all = txt('detail');
ok(`出现「全部 ${N} 个词条」标题`, all.includes(`全部 ${N} 个词条`));
ok(`展开后含第一条「${termMap[order[0]]}」`, all.includes(termMap[order[0]]));
ok(`展开后含末一条「${termMap[order[N - 1]]}」`, all.includes(termMap[order[N - 1]]));
eq('详情卡位置改为 static', d.getElementById('detail').style.position, 'static');
click(d.getElementById('btnAll'));
eq('收起后恢复 sticky 定位', d.getElementById('detail').style.position, '');

console.log('== ⑨ 打印按钮 ==');
ok('打印按钮存在', !!d.getElementById('btnPrint'));

console.log();
console.log(`通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail ? 1 : 0);
