"""Extract tracking identifiers and short mechanism cues from Tencent public pages."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from datetime import timezone, timedelta
from pathlib import Path
import re, json
import requests
from bs4 import BeautifulSoup

ROOT = Path(__file__).parent
ROSTER = 'https://pvp.qq.com/web201605/js/herolist.json'
# Each expression identifies a generic requirement, never a hero or skill name.
RULES = {
    '移动减速': ('减速|降低.{0,4}移速|减少.{0,4}移动速度', '有实测', 'effect=slow；目标脚底速度'),
    '标记叠层': ('叠加.{0,3}层|叠加标记|叠满', '有实测', 'tests/runtime.test.ts 与 tests/area.test.ts 核验叠层激活、过期和 active 边'),
    '出手前蓄势': ('蓄力', '仅可组合', 'action=gather + release；固定时长'),
    '连接与断开': ('魂链|连接.{0,4}敌人|连接.{0,4}队友|挣脱.{0,3}链', '缺能力', '缺跨演员持续端点与断开事件'),
    '形态切换': ('切换形态|变身|切换为.{0,4}形态', '缺能力', '缺运行时更换外形及动作集合'),
    '场景碰撞': ('碰到墙体|碰撞墙体|撞到墙|触碰墙体', '缺能力', 'sample 输入缺场景障碍'),
    '定身': ('定身', '仅可组合', 'effect=root + duration'),
    '沉默': ('沉默', '仅可组合', 'effect=silence + duration'),
    '返程轨迹': ('飞回|折返|返回自身', '有实测', 'tests/runtime.test.ts 核验返程二次接触'),
    '追踪飞行': ('追踪目标|追踪敌人', '有实测', 'tests/runtime.test.ts 核验横移目标的追踪接触'),
    '强制位移': ('击退|击飞|拉回|击落|牵引', '缺能力', 'Frame.motion 缺受击推拉轨迹'),
    '施法位移': ('冲锋|突进|瞬移|位移|向前冲', '缺能力', 'Skill 缺自主位移终点与碰撞规则'),
    '护盾外观与破裂': ('护盾', '缺能力', '缺附身护盾实体及破裂事件'),
    '再次施放': ('再次释放|再次施放|第二次释放', '缺能力', '图边缺玩家再次输入事件'),
    '派生实体': ('傀儡|召唤物|分身', '缺能力', 'Frame 缺运行期实体生成与回收'),
    '视野显隐': ('隐身|隐匿|获得.{0,4}视野', '缺能力', '缺观察者相关的可见性状态'),
    '目标间弹跳': ('弹射|弹跳', '缺能力', '缺下一跳的动态选取'),
}
def inspect(hero):
    ident, name = hero['ename'], hero['cname']
    errors = []
    for edition in ('mobile','web201605','web201706'):
        url = f'https://pvp.qq.com/{edition}/herodetail/{ident}.shtml'
        if edition == 'mobile':
            url = f'https://pvp.qq.com/web201605/herodetail/m/{ident}.html'
        try:
            r = requests.get(url, timeout=12)
            r.raise_for_status()
            enc = 'utf-8-sig' if re.search(b'charset=["\x27]?utf-8', r.content[:1500], re.I) else 'gb18030'
            soup = BeautifulSoup(r.content.decode(enc, errors='replace'), 'html.parser')
            mobile = edition == 'mobile'
            heading = soup.select_one('.hero-name') if mobile else soup.title
            page_name = heading.get_text(strip=True) if heading else ''
            normalize = lambda n: re.sub(r'[（）()\s]', '', n)
            if normalize(name) not in normalize(page_name):
                errors.append('英雄名称与名录不符')
                continue
            rows = []
            for slot, item in enumerate(soup.select('li:has(.plus-box .plus-name)' if mobile else '.skill-show .show-list'), 1):
                title = item.select_one('.plus-name' if mobile else '.skill-name b')
                if not title or not title.get_text(strip=True): continue
                desc = item.select_one('.plus-int' if mobile else '.skill-desc')
                cues = {}
                for tag,(pattern,_,_) in RULES.items():
                    m = re.search(pattern, desc.get_text(strip=True) if desc else '')
                    if m: cues[tag] = m.group()
                rows.append(dict(slot=slot, skill=title.get_text(strip=True), cues=cues))
            if rows:
                author = soup.select_one('meta[name=author]')
                return dict(id=ident, hero=name, url=url, author=author.get('content') if author else None, skills=rows, title=page_name)
            errors.append('无可读技能栏')
        except requests.RequestException as exc:
            errors.append(str(exc).split(' for url')[0])
    return dict(id=ident, hero=name, url=url, skills=[], unknown=errors)

if __name__ == '__main__':
    roster = requests.get(ROSTER, timeout=20).json()
    with ThreadPoolExecutor(max_workers=6) as pool:
        heroes = list(pool.map(inspect, roster))
    data = dict(date=datetime.now(timezone(timedelta(hours=8))).date().isoformat(), region='中国大陆官网资料页，客户端补丁号未知', roster=ROSTER,
                rules={k:dict(pattern=v[0],status=v[1],evidence=v[2]) for k,v in RULES.items()}, heroes=heroes)
    (ROOT/'matrix.json').write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf8')
