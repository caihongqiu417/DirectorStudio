from pathlib import Path
from html import escape
from collections import Counter
import json

root = Path(__file__).parent
data = json.loads((root/'matrix.json').read_text('utf8'))
counts, statuses = Counter(), Counter()
body = []
unique = set()
empty = 0
for hero in data['heroes']:
    for skill in hero['skills'] or [None]:
        if skill:
            unique.add((hero['id'],skill['slot']))
        else:
            empty += 1
        for tag, cue in (skill and skill['cues'] or {'未知':''}).items():
            rule = data['rules'].get(tag, {})
            status = rule.get('status','未知')
            counts[tag] += int(bool(skill))
            statuses[status] += 1
            cells = [hero['hero'],f"{skill['slot']} · {skill['skill']}" if skill else '技能栏未知', tag, cue or '—', status, rule.get('evidence') or ('未命中规则' if skill else ' / '.join(hero['unknown']))]
            body.append('<tr>'+''.join('<td>'+escape(v)+'</td>' for v in cells)+'<td><a href="'+escape(hero['url'],quote=True)+'">官网页</a></td></tr>')
stats = dict(heroes=len(data['heroes']), unavailableHeroes=empty, identifiedSkills=len(unique), requirementRows=len(body), skillsPerTag=counts, rowsPerStatus=statuses)
(root/'stats.json').write_text(json.dumps(stats,ensure_ascii=False,indent=2),encoding='utf8')
html = """<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>技能表现验收矩阵</title>
<style>body{font:16px/1.55 system-ui;margin:3vw;color:#172a32;background:#f8faf9}main{overflow:auto}input,select{font:inherit;padding:.4em}table{background:white;border-collapse:collapse;width:100%}td,th{padding:.55em;text-align:left;border-bottom:1px solid #ddd}th{background:#173e46;color:white}a{color:#146579}label{display:inline-block;margin:.4em}</style>
<h1>技能表现验收矩阵</h1><p>DATE · 中国大陆官网资料快照 · ROSTER 条名录，SKILLS 个已识别技能栏，EMPTY 条名录缺少匹配技能页。</p>
<p>每行记录一个通用机制线索。“有实测”指 SDK 试题通过。官网描述可能过时，关键词也可能出现在免疫或解除条件中。完整技能及玩家操作速度仍待验收。</p>
<label>检索英雄、技能或机制 <input id="query" type="search"></label><label>证据 <select id="status"><option>全部</option><option>有实测</option><option>仅可组合</option><option>缺能力</option><option>未知</option></select></label><output id="total" aria-live="polite"></output>
<main><table><thead><tr><th>英雄索引<th>技能栏<th>机制<th>来源线索<th>SDK 状态<th>核验依据<th>出处</tr></thead><tbody>ROWS</tbody></table></main>
<script>const rows=Array.from(document.querySelectorAll('tbody tr'));function filter(){let n=0;for(const r of rows){r.hidden=!(r.textContent.includes(query.value.trim())&&(statusSelect.value==='全部'||r.cells[4].textContent===statusSelect.value));if(!r.hidden)n++}total.textContent=n+' 条'}const query=document.querySelector('#query'),statusSelect=document.querySelector('#status'),total=document.querySelector('#total');query.oninput=filter;statusSelect.onchange=filter;filter()</script></html>"""
(root/'coverage.html').write_text(html.replace('DATE',data['date']).replace('ROSTER',str(stats['heroes'])).replace('SKILLS',str(len(unique))).replace('EMPTY',str(empty)).replace('ROWS',''.join(body)),encoding='utf8')
