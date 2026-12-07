import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBattle, restoreBattle } from '@daoyou/combat-core/session';
import { SeededRng } from '@daoyou/combat-core/rng';
import { type Command, type CreateBattleInput, type SkillDef } from '@daoyou/combat-core/types';
import { createEmptySectCombatProgressV6 } from './build-state.js';
import { createDaoyouRuleset } from '../combat/daoyou/index.js';
import { COMBAT_V6_CHARACTER_BUILD_VERSIONS as versions } from '@daoyou/game-domain/combat';
import { DAO_EQUIPMENT_ARTS_V1 } from '@daoyou/game-content/equipment/special';
import {
  YOUDU_COMBAT,
  JIUJIE_COMBAT,
} from '@daoyou/game-content/authoring/sects';
import { JIUJIE_V6_DEFINITION as definition } from '@daoyou/game-content/sects/jiujie';
import { compileSectDefinitionV6 } from './compiler.js';

const S = (x: string) => `jiujie.skill.${x}`;
const T = (x: string) => `jiujie.status.${x}`;
const R = 'jiujie.resource.charge';
const cmd = (x: string, targets = ['t']): Command => ({type:'skill', skillId:S(x), targets});
function setup(pathName = 'law', nodes: string[] = []) {
  const path = definition.paths.find(p=>p.id.endsWith('.'+pathName))!;
  const chosen = nodes.map(id=>path.nodes.find(n=>n.id.endsWith('.'+id))!);
  const depth = Math.max(0,...chosen.map(n=>n.layer));
  const chain = Array.from({length:depth},(_,i)=> chosen.find(n=>n.layer===i+1) ?? path.nodes.find(n=>n.layer===i+1 && n.slot===2)!);
  const progress = createEmptySectCombatProgressV6('jiujie', path.id, Object.fromEntries(definition.methods.map(m=>[m.id,180])));
  progress.meridianDepth = 7;
  progress.meridianLoadouts.find(l=>l.pathId===path.id)!.nodeIds=chain.map(n=>n.id);
  const result = compileSectDefinitionV6({definition,progress,characterLevel:180});
  if(!result.ok) throw new Error(JSON.stringify(result));
  const p=result.projection;
  const attrs = {hp:100000,maxHp:100000,mp:100000,maxMp:100000,speed:1000,physicalAtk:1000,physicalDef:300,magicAtk:1000,magicDef:300,critRate:0,spellCritRate:0};
  const input:CreateBattleInput = {seed:19,versions,ruleset:createDaoyouRuleset({formulas:{physicalHitChance:()=>1,spellHitChance:()=>1,sealHitChance:()=>1,fluctuationMin:1,fluctuationMax:1,physicalFluctuationMin:1,physicalFluctuationMax:1}}),skills:[...p.skills,...DAO_EQUIPMENT_ARTS_V1.map(a=>a.skill)],statusDefs:[...p.statusDefs,...YOUDU_COMBAT.statuses],units:[
    {id:'s',name:'九劫',side:0,kind:'player',level:180,attrs,tags:p.unitTags,skills:p.activeSkillIds,passives:p.passiveSkillIds,skillLevels:p.skillLevels,skillOverrides:p.skillOverrides,resources:[...p.resources,{id:'combat.resource.rage',name:'战意',current:150,max:150}],combatFacts:{thunderMethodLevel:180,spiritPoints:100,lingyaoMagicAtk:80}},
    {id:'a',name:'队友',side:0,kind:'player',level:180,attrs:{...attrs,speed:500}},
    ...Array.from({length:6},(_,i)=>({id:i?'t'+i:'t',name:'敌人',side:1 as const,kind:'player' as const,level:180,attrs:{...attrs,speed:100-i}})),
  ]};
  return {b:createBattle(input),input,p};
}
type B=ReturnType<typeof setup>['b'];
function round(b:B, commands:Record<string,Command>={}) {
  for (const u of b.state.units) if(!u.flags.downed&&!u.flags.dead&&!u.flags.benched) b.submit(u.id,commands[u.id]??{type:'defend'});
  b.lockAndResolve();
}
const st=(b:B,id:string,name:string)=>b.unit(id).statuses.find(s=>s.id===T(name));
const res=(b:B)=>b.unit('s').resources.find(r=>r.id===R)!;
const noProc=()=>vi.spyOn(SeededRng.prototype,'chance').mockImplementation(p=>p>=1);
const restProc=()=>vi.spyOn(SeededRng.prototype,'chance').mockImplementation(p=>p>=0.5);
function grant(b:B,id:string) { b.unit('s').skills.push(id); }
const hits=(b:B,id='t')=>b.log().filter(e=>e.type==='damage' && e.sourceId==='s' && e.targetId===id).map(e=>e.type==='damage'?e.amount:0);
afterEach(()=>vi.restoreAllMocks());

describe('九劫还原修正回归', () => {
  it('九劫归一依实际掠霆重数选人并扣费', () => {
    for (const single of [true, false]) {
      vi.spyOn(SeededRng.prototype, 'next').mockReturnValue(0);
      vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(
        (p) => p >= 1 || (p === 0.5 && single),
      );
      const { b } = setup('law', ['7.2']);
      b.unit('s').cooldowns![S('tribulation')] = 0;
      round(b, { s: cmd('tribulation', ['t3']) });
      const count = single ? 3 : 5;
      expect(b.unit('s').combatFacts!.jiujie_sweep_rank).toBe(single ? 1 : 3);
      expect(
        b
          .log()
          .filter(
            (e) =>
              e.type === 'damage' && e.sourceId === 's' && e.targetId !== 's',
          ),
      ).toHaveLength(count);
      expect(hits(b, 't3')).toHaveLength(1);
      expect(b.unit('s').attrs.mp).toBe(100000 - 80 * count);
    }
  });

  it('雷醒包含反震掉血，护盾吸收与主动气血成本不计入', () => {
    noProc();
    const { input } = setup('law', ['4.2']);
    const reflect: SkillDef = { id: 'test.reflect', name: '反震', tags: ['passive'], targeting: { side: 'self' }, effects: [], hooks: [{ on: 'onBeHit', targetIsSelf: true, aim: 'hookSource', effects: [{ type: 'fixedHit', power: 30000 }] }] };
    input.skills!.push(reflect); input.units[2].passives = [reflect.id];
    const b = createBattle(input);
    b.applyStatus('s', T('suppress'), 5);
    round(b, { s: { type: 'attack', target: 't' } });
    expect(st(b, 's', 'suppress')).toBeUndefined();
    expect(b.unit('s').hpDamageThisRound).toEqual({ round: 1, amount: 30000 });
    b.applyStatus('s', T('suppress'), 5);
    b.unit('s').barriers.push({ id: 'test', kind: 'test', name: '护盾', sourceId: 's', current: 30000, remainingRounds: 3, appliedRound: b.state.round });
    round(b, { s: { type: 'attack', target: 't' } });
    expect(st(b, 's', 'suppress')).toBeDefined();
    round(b, { s: cmd('charge', ['s']) });
    expect(st(b, 's', 'suppress')).toBeDefined();
    expect(b.unit('s').hpDamageThisRound).toEqual({ round: 1, amount: 30000 });
  });

  it('九劫归一蓝不足不执行准备；最高掠霆可覆盖七人且只消费一层灌注', () => {
    noProc();
    const { input } = setup('law', ['7.2']);
    input.units.push({ ...input.units[2], id: 't6' });
    const b = createBattle(input);
    b.unit('s').cooldowns![S('tribulation')] = 0;
    res(b).current = 2;
    b.unit('s').attrs.mp = 559;
    const rngBefore = b.snapshot().rngState;
    expect(b.queryCommands('s').skills.find(s => s.skillId === S('tribulation'))?.canExecuteNow).toBe(false);
    expect(b.snapshot().rngState).toBe(rngBefore);
    round(b, { s: cmd('tribulation') });
    expect(b.unit('s').attrs.hp).toBe(100000);
    expect(res(b).current).toBe(2);
    expect(b.unit('s').combatFacts?.jiujie_single_rank).toBeUndefined();
    b.unit('s').attrs.mp = 560;
    vi.spyOn(SeededRng.prototype, 'next').mockReturnValue(0.999);
    round(b, { s: cmd('tribulation', ['t6']) });
    expect(b.unit('s').combatFacts!.jiujie_sweep_rank).toBe(5);
    expect(b.unit('s').attrs.mp).toBe(0);
    expect(res(b).current).toBe(1);
    const action = b.log().find(e => e.type === 'actionStart' && e.command.type === 'skill' && e.command.skillId === S('tribulation'));
    if (action?.type !== 'actionStart' || action.command.type !== 'skill') throw new Error('缺少大招行动');
    expect(action.command.targets).toHaveLength(7);
    expect(action.command.targets[0]).toBe('t6');
  });
});

describe('九劫基础循环与指令',()=>{
  it('一重稳定出手；二重休息禁门派技能，允许普攻和器诀',()=>{
    restProc(); const {b}=setup(); grant(b,'dao_equipment.skill.diefeng');
    round(b,{s:cmd('strike_1')}); expect(st(b,'s','rest_minor')).toBeUndefined();
    round(b,{s:cmd('strike_2')}); expect(st(b,'s','rest_minor')).toBeDefined();
    const o=b.queryCommands('s');
    expect(o.attackTargetIds.length).toBeGreaterThan(0);
    expect(o.skills.find(s=>s.skillId===S('strike_1'))?.canExecuteNow).toBe(false);
    expect(o.skills.find(s=>s.skillId==='dao_equipment.skill.diefeng')?.canExecuteNow).toBe(true);
    const mp=b.unit('s').attrs.mp;round(b,{s:cmd('strike_1')});expect(b.unit('s').attrs.mp).toBe(mp);
    expect(b.log().some(e=>e.type==='actionFailed'&&e.reason==='command-restricted')).toBe(true);
  });
  it('三重休息只有防御；净化不能解除休息',()=>{
    restProc();const {b}=setup();round(b,{s:cmd('strike_3')});
    expect(st(b,'s','rest_major')).toBeDefined();
    const o=b.queryCommands('s');expect(o.canDefend).toBe(true);expect(o.attackTargetIds).toEqual([]);expect(o.canFlee).toBe(false);expect(o.skills.every(s=>!s.canExecuteNow)).toBe(true);
    const calm=JIUJIE_COMBAT.skill(S('calm')).definition; b.unit('a').skills.push(calm.id);b.unit('a').skillOverrides[calm.id]=calm;
    b.unit('a').attrs.speed=2000;
    round(b,{a:{type:'skill',skillId:calm.id,targets:['s']},s:cmd('strike_1')});
    expect(b.log().filter(e=>e.type==='actionFailed'&&e.unitId==='s')).toHaveLength(1);
  });
});

describe('九劫灌注与霹雳经脉',()=>{
  it('劫后逢生有护体条件且每场仅一次',()=>{
    noProc();const {b}=setup('law',['6.1']);round(b,{s:cmd('divine_guardian',['s'])});
    b.unit('s').attrs.hp=10;b.unit('t').attrs.physicalAtk=100000;
    round(b,{s:cmd('five_thunder'),t:{type:'attack',target:'s'}});expect(b.unit('s').attrs.hp).toBe(10000);expect(b.unit('s').flags.downed).toBe(false);
    round(b,{t:{type:'attack',target:'s'}});expect(b.unit('s').flags.downed).toBe(true);
  });
  it('九劫归一自损可致死、中断输出，且入场4回合冷却',()=>{
    noProc();const {b}=setup('law',['7.2']);expect(b.queryCommands('s').skills.find(s=>s.skillId===S('tribulation'))?.canExecuteNow).toBe(false);
    b.unit('s').cooldowns![S('tribulation')]=0;b.unit('s').attrs.hp=1;
    round(b,{s:cmd('tribulation')});expect(b.unit('s').flags.downed).toBe(true);expect(hits(b)).toHaveLength(0);
  });
});

describe('踏雷雷印与经脉',()=>{
  it('普通雷印不会覆盖同一施印者的赤雷印', () => {
    for (const { nodes, action } of [
      { name: '感电', nodes: ['1.2'], action: { type: 'defend' } },
      { name: '乱流', nodes: ['1.3'], action: cmd('thunderstorm') },
      {
        name: '雷波',
        nodes: ['1.1', '6.3'],
        action: { type: 'attack', target: 't' },
      },
    ] satisfies readonly { name: string; nodes: string[]; action: Command }[]) {
      vi.spyOn(SeededRng.prototype, 'chance').mockImplementation(
        (p) => p >= 1 || (action.type === 'skill' && p === 0.1),
      );
      const random = vi.spyOn(SeededRng.prototype, 'next').mockReturnValue(0);
      const { b } = setup('thunder', nodes);
      random.mockReturnValue(0.2);
      if (action.type !== 'defend') b.applyStatus('t', T('electric'), 5, 's');
      b.applyStatus('t4', T('red'), 5, 's');
      if (action.type === 'attack') b.unit('t').attrs.hp = 1;

      round(b, { s: action });

      expect(b.log()).toContainEqual(
        expect.objectContaining({
          type: 'chanceResolved',
          branchId: 'jiujie.branch.red_mark',
          targetId: 't4',
          success: false,
        }),
      );
      expect(st(b, 't4', 'red')).toBeDefined();
      expect(st(b, 't4', 'electric')).toBeUndefined();
    }
  });
  it('赤印增伤70%后退化，护盾全吸收仍触发，吸收采用替代倍率',()=>{
    noProc();const {b}=setup('thunder',['1.3','7.2']);
    const red:SkillDef={id:'test.red',name:'挂印',tags:['spell'],targeting:{side:'enemy'},effects:[{type:'applyStatus',statusId:T('red'),duration:3}]};grant(b,red.id);b.unit('s').skillOverrides[red.id]=red;
    round(b,{s:{type:'skill',skillId:red.id,targets:['t']}});
    round(b,{s:cmd('absorb')});expect(st(b,'t','red')).toBeUndefined();expect(st(b,'t','electric')).toBeUndefined();
    const enhanced=hits(b)[0];round(b,{s:cmd('absorb')});expect(enhanced/hits(b)[1]).toBeCloseTo(3,2);
    round(b,{s:{type:'skill',skillId:red.id,targets:['t']}});
    b.unit('t').barriers.push({id:'test',kind:'test',name:'护盾',current:100000,remainingRounds:3,sourceId:'t',appliedRound:b.state.round});
    const normal:SkillDef={id:'test.spell',name:'法术',tags:['spell'],targeting:{side:'enemy'},effects:[{type:'spellHit',coeff:1}]};grant(b,normal.id);b.unit('s').skillOverrides[normal.id]=normal;
    round(b,{s:{type:'skill',skillId:normal.id,targets:['t']}});expect(st(b,'t','red')).toBeUndefined();expect(st(b,'t','electric')).toBeDefined();
  });
  it('存档恢复保留灌注、实际重数记录和冷却',()=>{
    noProc();const {b,input}=setup('law');res(b).current=3;round(b,{s:cmd('strike_2')});
    const restored=restoreBattle(input,b.snapshot(),[...b.log()]);
    expect(restored.unit('s').resources).toEqual(b.unit('s').resources);expect(restored.unit('s').combatFacts).toEqual(b.unit('s').combatFacts);
  });
});

describe('九劫触发边界回归',()=>{
  it('雷醒累计伤害达标才解除封印和拘灵，保留休息；倒地不触发',()=>{
    noProc();const {b,input}=setup('law',['4.2']);
    const hit:SkillDef={id:'test.damage',name:'重创',tags:['spell'],targeting:{side:'enemy'},effects:[{type:'applyStatus',statusId:T('suppress'),duration:3},{type:'applyStatus',statusId:'youdu.status.soul_seal',duration:3},{type:'fixedHit',power:30000}]};
    input.skills!.push(hit);input.units[2].skills=[hit.id];const battle=createBattle(input);
    battle.applyStatus('s',T('rest_minor'),3,'s');
    round(battle,{t:{type:'skill',skillId:hit.id,targets:['s']}});expect(st(battle,'s','suppress')).toBeUndefined();expect(st(battle,'s','rest_minor')).toBeDefined();expect(battle.unit('s').statuses.some(s=>s.id==='youdu.status.soul_seal')).toBe(false);
    expect(b.unit('s').statuses).toEqual([]);
    battle.unit('s').attrs.hp=1;round(battle,{t:{type:'skill',skillId:hit.id,targets:['s']}});expect(battle.unit('s').flags.downed).toBe(true);expect(battle.unit('s').statuses.some(s=>s.id==='youdu.status.soul_seal')).toBe(true);
  });
});
