export interface AdminNavItem {
  title: string;
  description: string;
  href: string;
}

export const adminNavItems: AdminNavItem[] = [
  {
    title: '总览',
    description: '后台入口与能力地图',
    href: '/admin',
  },
  {
    title: '玩家增长',
    description: '活跃、留存、新手成长与渠道质量',
    href: '/admin/growth',
  },
  {
    title: '用户反馈',
    description: '查看和管理用户反馈',
    href: '/admin/feedback',
  },
  {
    title: '账号管理',
    description: '查询账号与改绑登录邮箱',
    href: '/admin/accounts',
  },
  {
    title: '人机验证',
    description: '查看验证明细、统计和场景参数',
    href: '/admin/captcha',
  },
  {
    title: '世界聊天',
    description: '查看频道记录与管理玩家禁言',
    href: '/admin/world-chat',
  },
  {
    title: '跨服转入审核',
    description: '审核申请与维护来源服公钥白名单',
    href: '/admin/transfers',
  },
  {
    title: '系统邮件',
    description: '按条件发布公告与奖励',
    href: '/admin/broadcast/game-mail',
  },
  {
    title: '游戏公告',
    description: '认证页横幅公告配置',
    href: '/admin/announcement',
  },
  {
    title: '材料库',
    description: '材料与灵种来源维护',
    href: '/admin/item-library',
  },
  {
    title: '声望商店管理',
    description: '配置万界商行兑换商品',
    href: '/admin/reputation-shop',
  },
  {
    title: '宗门宝库管理',
    description: '配置宗门贡献兑换商品',
    href: '/admin/sect-shop',
  },
  {
    title: '兑换码管理',
    description: '活动兑换码创建与停用',
    href: '/admin/redeem-codes',
  },
  {
    title: '功德簿管理',
    description: '订单处理、方案配置与人工补记',
    href: '/admin/sponsorship',
  },
  {
    title: 'AI 用量',
    description: '按场景、模型查看用量与估算费用',
    href: '/admin/ai-usage',
  },
  {
    title: '在线监测',
    description: '查看在线趋势与角色明细',
    href: '/admin/online-users',
  },
  {
    title: '敌人生成模拟器',
    description: '查看生成范围、样本技能与古魔敌阵',
    href: '/admin/enemy-simulator',
  },
  {
    title: '蜃楼敌人',
    description: '查看每周阵容、机制与战斗属性',
    href: '/admin/tower-enemy-sets',
  },
  {
    title: '炼丹大会',
    description: '查看赛期题目、材料与备用题，手动补跑准备',
    href: '/admin/alchemy-contest',
  },
  {
    title: '百晓盛会',
    description: '检查组卷并批量导入题目',
    href: '/admin/baixiao-meet',
  },
  {
    title: '云游剧本',
    description: '解谜副本剧本库存、剧本详情与生成任务',
    href: '/admin/dungeon-scenarios',
  },
  {
    title: 'QQ交流群',
    description: '玩家社群 QQ 群号配置',
    href: '/admin/community-group',
  },
];
