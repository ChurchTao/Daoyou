// 只概括各境界共有的打法，具体出招条件由详情接口按境界提供。
export const combatProfiles: Partial<
  Record<string, { specialty: string; summary: string }>
> = {
  'assistant.sumuzhe': {
    specialty: '追斩残敌',
    summary: '专攻伤重之敌，敌方气血低于四成时剑伤更高。',
  },
  'assistant.xuanyuan_jingcheng': {
    specialty: '绝境一击',
    summary: '引风雨攻群敌，自身气血低于三成时首击更猛。',
  },
  'assistant.nvzhanshen': {
    specialty: '破甲追击',
    summary: '优先撞破强敌护甲，助同伴打出更高物伤。',
  },
  'assistant.aliang': {
    specialty: '先声夺人',
    summary: '首击更强，群敌用刀横扫，独敌用剑直取。',
  },
  'assistant.xuangu': {
    specialty: '燃血焚敌',
    summary: '耗血引圣火焚阵，也能以阴火持续灼伤一人。',
  },
  'assistant.huolinger': {
    specialty: '烈焰开场',
    summary: '首回合法术更强，敌众时以真火焚阵。',
  },
  'assistant.bingfeng': {
    specialty: '寒霜减速',
    summary: '寒霜群攻兼减速，助同伴抢占先机。',
  },
  'assistant.qingshui': {
    specialty: '黑风追魂',
    summary: '黑风席卷群敌，对气血低于三成者伤害更高。',
  },
  'assistant.yaoshi': {
    specialty: '回生解毒',
    summary: '先救倒地修士，再为伤者疗伤、驱散持续伤害。',
  },
  'assistant.xiaoyixian': {
    specialty: '医毒兼施',
    summary: '先为伤者敷药，得闲便撒毒粉持续伤敌。',
  },
  'assistant.yuanyao': {
    specialty: '舍血还魂',
    summary: '耗血救起倒地修士，以养魂木为一人疗伤。',
  },
  'assistant.sipopo': {
    specialty: '银针封术',
    summary: '优先封印气血充沛的敌人，自身也较难被封。',
  },
  'assistant.qingyi_yuechan': {
    specialty: '封术破法',
    summary: '月婵封印伤重之敌，清漪以青焰削弱法防。',
  },
  'assistant.longzi': {
    specialty: '画卷双封',
    summary: '画卷可封普攻与神通，墨兵还能拖慢敌阵。',
  },
  'assistant.dayan': {
    specialty: '御傀破甲',
    summary: '破甲持续三回合，间隙驱使傀儡群攻。',
  },
  'assistant.gaijiuyou': {
    specialty: '削弱双攻',
    summary: '先降一敌物攻，再以仙曲削弱群敌法攻。',
  },
  'assistant.maye': {
    specialty: '厚盾救急',
    summary: '优先为重伤同伴加盾，出拳还能削弱物攻。',
  },
  'assistant.jiangtaixu': {
    specialty: '净土护阵',
    summary: '同伴气血降至七成时，为无盾者撑开净土。',
  },
};
