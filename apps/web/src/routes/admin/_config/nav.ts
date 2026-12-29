export const workbench = { title: '工作台', href: '/admin' };

export const adminGroups = [
  {
    title: '数据中心',
    icon: 'icon:admin-chart',
    items: [
      { path: 'growth', title: '玩家增长' },
      { path: 'online-users', title: '在线监测' },
      { path: 'ai-usage', title: 'AI 用量' },
    ],
  },
  {
    title: '玩家管理',
    icon: 'icon:admin-users',
    items: [
      { path: 'accounts', title: '账号管理' },
      { path: 'feedback', title: '用户反馈' },
      { path: 'world-chat', title: '世界聊天' },
      { path: 'transfers', title: '跨服转入审核' },
    ],
  },
  {
    title: '运营管理',
    icon: 'icon:admin-speaker',
    items: [
      { path: 'broadcast/game-mail', title: '系统邮件' },
      { path: 'announcement', title: '游戏公告' },
      { path: 'redeem-codes', title: '兑换码管理', label: '兑换码' },
      { path: 'sponsorship', title: '功德簿管理', label: '功德簿' },
      { path: 'community-group', title: 'QQ交流群', label: '社群配置' },
    ],
  },
  {
    title: '游戏内容',
    icon: 'icon:admin-box',
    items: [
      { path: 'item-library', title: '材料库' },
      { path: 'reputation-shop', title: '声望商店管理', label: '声望商店' },
      { path: 'sect-shop', title: '宗门宝库管理', label: '宗门宝库' },
    ],
  },
  {
    title: '活动管理',
    icon: 'icon:admin-calendar',
    items: [
      { path: 'alchemy-contest', title: '炼丹大会管理', label: '炼丹大会' },
      { path: 'baixiao-meet', title: '百晓盛会题库', label: '百晓盛会' },
      { path: 'dungeon-scenarios', title: '云游剧本管理', label: '云游剧本' },
    ],
  },
  {
    title: '系统与工具',
    icon: 'icon:admin-wrench',
    items: [
      { path: 'captcha', title: '人机验证' },
      { path: 'enemy-simulator', title: '敌人生成模拟器' },
      { path: 'tower-enemy-sets', title: '蜃楼敌人' },
    ],
  },
] as const;

export type AdminGroup = (typeof adminGroups)[number];
export type AdminItem = AdminGroup['items'][number];
export function navLabel(item: AdminItem) {
  return 'label' in item ? item.label : item.title;
}

export function adminRoute(
  path: AdminItem['path'],
  child?: { segment: string; title: string },
) {
  for (const group of adminGroups) {
    const item = group.items.find((entry) => entry.path === path);
    if (item)
      return {
        path: child ? `${path}/${child.segment}` : path,
        handle: { title: child?.title ?? item.title, group, item },
      };
  }
  throw new Error(`未注册的后台入口：${path}`);
}
export type AdminHandle = ReturnType<typeof adminRoute>['handle'];
