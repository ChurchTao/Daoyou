import type { GameSceneGroup } from '@app/lib/router/routeTitle';
import { storySceneOpen } from '@daoyou/game-domain/story/gates';

export interface GameSceneNavItem {
  id: string;
  sceneLabel: string;
  href?: string;
  coreDockLabel?: string;
  expandedDockLabel?: string;
  expandedDockIcon?: string;
  coreDockParentId?: string;
}

export interface GameNavGroup {
  key: GameSceneGroup;
  title: string;
  scenes: GameSceneNavItem[];
}

export interface GameSceneMeta {
  id: string;
  label: string;
  group: GameSceneGroup;
}

export interface GameDockLink {
  id: string;
  label: string;
  href: string;
  icon?: string;
}

export interface GameDockGroupLinks {
  key: GameSceneGroup;
  title: string;
  actions: GameDockLink[];
}

const coreDockSceneOrder = [
  'cultivator',
  'inventory',
  'cave',
  'friends',
] as const;

const expandedMenuColumns = [
  ['cultivation', 'sect', 'adventure', 'combat', 'legacy'],
  ['trade', 'social', 'message', 'service'],
] as const satisfies readonly (readonly GameSceneGroup[])[];

export const gameDockGroups: GameNavGroup[] = [
  {
    key: 'cultivation',
    title: '修行',
    scenes: [
      {
        id: 'cave',
        sceneLabel: '洞府',
        href: '/game',
        coreDockLabel: '洞府',
      },
      {
        id: 'storage',
        sceneLabel: '洞府储藏室',
        href: '/game/cave/storage/new?location=storage',
      },
      {
        id: 'cultivator',
        sceneLabel: '道身',
        href: '/game/cultivator',
        coreDockLabel: '角色',
      },
      {
        id: 'achievements',
        sceneLabel: '成就',
        href: '/game/achievements',
        expandedDockLabel: '成就',
        expandedDockIcon: '🏅',
        coreDockParentId: 'cultivator',
      },
      {
        id: 'cultivator-attributes',
        sceneLabel: '根基属性',
      },
      {
        id: 'portrait',
        sceneLabel: '写影阁',
      },
      {
        id: 'body-cultivation',
        sceneLabel: '肉身炼体',
      },
      {
        id: 'marrow-wash',
        sceneLabel: '洗髓池',
      },
      {
        id: 'retreat',
        sceneLabel: '修炼室',
        href: '/game/retreat',
      },
      {
        id: 'divination',
        sceneLabel: '每日占卜',
        href: '/game/divination',
        expandedDockLabel: '🎲 每日占卜',
      },
      {
        id: 'inn',
        sceneLabel: '灵眼之泉',
        href: '/game/inn',
      },
      {
        id: 'spirit-field',
        sceneLabel: '洞府灵田',
        href: '/game/spirit-field',
        expandedDockLabel: '🌱 洞府灵田',
      },
      {
        id: 'enlightenment',
        sceneLabel: '悟道室',
        href: '/game/enlightenment',
        expandedDockLabel: '📜 悟道室',
      },
      {
        id: 'manual-codex',
        sceneLabel: '功法图鉴',
        href: '/game/enlightenment/codex',
      },
      {
        id: 'inscriptions',
        sceneLabel: '阵纹室',
        href: '/game/inscriptions',
        expandedDockLabel: '🔶 阵纹室',
      },
      { id: 'story', sceneLabel: '入世' },
      { id: 'story-preview', sceneLabel: '看演出' },
      { id: 'identity-reshape', sceneLabel: '改天换地' },
      {
        id: 'training-room',
        sceneLabel: '练功房',
        href: '/game/training-room',
      },
      {
        id: 'task-challenge',
        sceneLabel: '破境试炼',
      },
      {
        id: 'beast-room',
        sceneLabel: '育兽室',
        href: '/game/beast-room',
      },
      { id: 'assistants', sceneLabel: '道友录', href: '/game/assistants', expandedDockLabel: '道友录' },
      {
        id: 'beasts',
        sceneLabel: '灵兽袋',
        href: '/game/beasts',
        expandedDockLabel: '🐯 灵兽袋',
      },
      {
        id: 'beast-warehouse',
        sceneLabel: '灵兽仓库',
        href: '/game/beasts/warehouse',
      },
      {
        id: 'fate-reshape',
        sceneLabel: '重塑命格',
        href: '/game/fate-reshape',
        expandedDockLabel: '🔮 重塑命格',
      },
      {
        id: 'beast-fusion',
        sceneLabel: '灵兽融合',
        href: '/game/beasts/fusion',
      },
      { id: 'beast-codex', sceneLabel: '灵兽图鉴', href: '/game/beasts/codex' },
      {
        id: 'inventory',
        sceneLabel: '储物袋',
        href: '/game/inventory',
        coreDockLabel: '储物袋',
      },
      {
        id: 'gongfa-enlightenment',
        sceneLabel: '功法参悟',
      },
    ],
  },
  {
    key: 'sect',
    title: '宗门',
    scenes: [
      {
        id: 'sect',
        sceneLabel: '宗门',
        href: '/game/sect',
        expandedDockLabel: '⛰️ 宗门',
      },
      {
        id: 'sect-abilities',
        sceneLabel: '宗门演武',
        href: '/game/sect/arena',
      },
      {
        id: 'sect-methods',
        sceneLabel: '宗门心法',
        href: '/game/cultivator?tab=sect',
        expandedDockLabel: '📜 宗门心法',
      },
      { id: 'sect-onboarding', sceneLabel: '诸宗山门' },
      { id: 'sect-transfer', sceneLabel: '欺天台 · 转宗' },
      { id: 'sect-visit', sceneLabel: '访宗舆图' },
      { id: 'sect-foreign-gate', sceneLabel: '外宗山门' },
      { id: 'sect-hall', sceneLabel: '宗门大殿' },
      { id: 'sect-affairs', sceneLabel: '宗门事务' },
      { id: 'sect-archive', sceneLabel: '宗门传承' },
      { id: 'sect-enlightenment-cliff', sceneLabel: '宗门悟道' },
      { id: 'sect-treasury', sceneLabel: '宗门宝库' },
      { id: 'sect-industries', sceneLabel: '宗门建设' },
      { id: 'sect-cultivation-room', sceneLabel: '宗门修炼室' },
      { id: 'sect-alchemy', sceneLabel: '宗门丹房' },
      { id: 'sect-refinery', sceneLabel: '宗门器坊' },
      { id: 'sect-spirit-vein', sceneLabel: '宗门灵脉' },
      { id: 'sect-herb-garden', sceneLabel: '宗门药田' },
      { id: 'sect-cave', sceneLabel: '弟子居所' },
      { id: 'sect-gate', sceneLabel: '宗门山门' },
      { id: 'sect-gate-sweep', sceneLabel: '清扫山门' },
      { id: 'sect-spirit-vein-mining', sceneLabel: '灵矿采掘' },
      { id: 'sect-task-battle', sceneLabel: '宗门战局' },
    ],
  },
  {
    key: 'adventure',
    title: '历练',
    scenes: [
      {
        id: 'map',
        sceneLabel: '山河舆图',
        href: '/game/map-v2',
        expandedDockLabel: '🗺️ 修仙界地图',
      },
      {
        id: 'dungeon',
        sceneLabel: '云游',
        href: '/game/dungeon',
        expandedDockLabel: '🏔️ 云游',
      },
      {
        id: 'tower',
        sceneLabel: '蜃楼幻境',
        href: '/game/tower',
        expandedDockLabel: '🪞 蜃楼幻境',
      },
      {
        id: 'inquiry',
        sceneLabel: '秘境探查',
        href: '/game/inquiry',
      },
      { id: 'alchemy-contest', sceneLabel: '炼丹大会' },
      { id: 'baixiao-meet', sceneLabel: '百晓盛会' },
      { id: 'ancient-demon-invasion', sceneLabel: '古魔入侵' },
      { id: 'wild', sceneLabel: '野外寻觅', href: '/game/map-v2' },
      { id: 'story-battle', sceneLabel: '交手' },
      {
        id: 'hunt',
        sceneLabel: '结伴讨伐',
      },
      {
        id: 'hunt-team',
        sceneLabel: '结伴讨伐',
        href: '/game/hunt-team',
      },
      {
        id: 'tower-battle',
        sceneLabel: '蜃楼战局',
      },
    ],
  },
  {
    key: 'craft',
    title: '造化',
    scenes: [
      {
        id: 'alchemy',
        sceneLabel: '炼丹房',
      },
      {
        id: 'refine',
        sceneLabel: '炼器室',
      },
      {
        id: 'equipment-codex',
        sceneLabel: '装备图鉴',
        href: '/game/craft/refine/codex',
      },
    ],
  },
  {
    key: 'trade',
    title: '交易',
    scenes: [
      {
        id: 'market',
        sceneLabel: '修仙坊市',
        href: '/game/map-v2?intent=market',
        expandedDockLabel: '🛖 修仙坊市',
      },
      {
        id: 'black-market',
        sceneLabel: '暗巷黑市',
      },
      {
        id: 'market-recycle',
        sceneLabel: '鉴宝回收',
        href: '/game/market/recycle',
        expandedDockLabel: '♻️ 鉴宝回收',
      },
      {
        id: 'tianjiao-vault',
        sceneLabel: '万界商行',
        href: '/game/tianjiao-vault',
        expandedDockLabel: '🏵️ 万界商行',
      },
      {
        id: 'auction',
        sceneLabel: '拍卖行',
        href: '/game/auction',
        expandedDockLabel: '⚖️ 拍卖行',
      },
    ],
  },
  {
    key: 'social',
    title: '交游',
    scenes: [
      {
        id: 'friends',
        sceneLabel: '道友',
        href: '/game/friends',
        coreDockLabel: '传音',
      },
      {
        id: 'friend-trade', sceneLabel: '道友交易', coreDockParentId: 'friends',
      },
      {
        id: 'friends-chat',
        sceneLabel: '道友私聊',
        coreDockParentId: 'friends',
      },
      {
        id: 'mentorship',
        sceneLabel: '师徒',
        href: '/game/mentorship',
        expandedDockLabel: '师徒',
        expandedDockIcon: '🎓',
      },
      {
        id: 'world-chat',
        sceneLabel: '世界传音',
        href: '/game/world-chat',
      },
    ],
  },
  {
    key: 'message',
    title: '见闻',
    scenes: [
      {
        id: 'journal',
        sceneLabel: '修仙日志',
        href: '/game/journal',
        expandedDockLabel: '📜 修仙日志',
      },
      {
        id: 'dungeon-history',
        sceneLabel: '探险札记',
        href: '/game/dungeon/history',
        expandedDockLabel: '🗂️ 探险札记',
      },
      {
        id: 'dungeon-history-detail',
        sceneLabel: '探险回顾',
      },
    ],
  },
  {
    key: 'combat',
    title: '争锋',
    scenes: [
      {
        id: 'rankings',
        sceneLabel: '天骄榜',
        href: '/game/rankings',
        expandedDockLabel: '🏆 天骄榜',
      },
      {
        id: 'arena-sparring',
        sceneLabel: '擂台切磋',
        href: '/game/arena',
        expandedDockLabel: '🥁 擂台切磋',
      },
      {
        id: 'battle-history',
        sceneLabel: '全部战绩',
        href: '/game/battle/history',
        expandedDockLabel: '⚔️ 全部战绩',
      },
      {
        id: 'battle-challenge',
        sceneLabel: '挑战天骄',
      },
      {
        id: 'battle-replay',
        sceneLabel: '战斗回放',
      },
    ],
  },
  {
    key: 'legacy',
    title: '旧道具转化',
    scenes: [
      {
        id: 'legacy-storage',
        sceneLabel: '洞府宝库',
        href: '/game/cave/storage',
        expandedDockLabel: '旧藏宝库',
        expandedDockIcon: '📦',
      },
      {
        id: 'artifact-migration',
        sceneLabel: '旧法宝焕新',
        href: '/game/artifact-migration',
        expandedDockLabel: '旧法宝焕新',
        expandedDockIcon: '⚒️',
      },
      {
        id: 'manual-migration',
        sceneLabel: '旧功法传承',
        href: '/game/manual-migration',
        expandedDockLabel: '旧功法传承',
        expandedDockIcon: '📜',
      },
      {
        id: 'seed-migration',
        sceneLabel: '旧灵种转化',
        href: '/game/seed-migration',
        expandedDockLabel: '旧灵种转化',
        expandedDockIcon: '🌱',
      },
    ],
  },
  {
    key: 'service',
    title: '玩家服务',
    scenes: [
      {
        id: 'download',
        sceneLabel: '下载游戏',
        href: '/game/download',
        expandedDockLabel: '📲 下载游戏',
      },
      {
        id: 'redeem',
        sceneLabel: '兑换码',
        href: '/game/redeem',
        expandedDockLabel: '🎁 兑换码',
      },
      {
        id: 'merit-ledger',
        sceneLabel: '功德簿',
        href: '/game/merit-ledger',
        expandedDockLabel: '📜 功德簿',
      },
      {
        id: 'community',
        sceneLabel: '玩家交流群',
        href: '/game/community',
        expandedDockLabel: '👥 玩家交流群',
      },
      {
        id: 'feedback',
        sceneLabel: '意见反馈',
        href: '/game/settings/feedback',
        expandedDockLabel: '📝 意见反馈',
      },
      {
        id: 'settings',
        sceneLabel: '系统设置',
        href: '/game/settings',
        expandedDockLabel: '⚙️ 系统设置',
      },
    ],
  },
];

const gameSceneRegistry = gameDockGroups.flatMap((group) =>
  group.scenes.map((scene) => ({
    ...scene,
    group: group.key,
    groupTitle: group.title,
  })),
);

const gameSceneMetaById = new Map(
  gameSceneRegistry.map((scene) => [
    scene.id,
    {
      id: scene.id,
      label: scene.sceneLabel,
      group: scene.group,
    } satisfies GameSceneMeta,
  ]),
);

const gameSceneRegistryById = new Map(
  gameSceneRegistry.map((scene) => [scene.id, scene]),
);

const gameSceneGroupTitleByKey = new Map(
  gameDockGroups.map((group) => [group.key, group.title] as const),
);

function requireGameSceneRegistryItem(id: string) {
  const scene = gameSceneRegistryById.get(id);

  if (!scene) {
    throw new Error(`Missing game scene registry item for "${id}"`);
  }

  return scene;
}

export function getGameSceneMeta(id: string) {
  return gameSceneMetaById.get(id) ?? null;
}

export function getGameSceneGroupTitle(group: GameSceneGroup) {
  return gameSceneGroupTitleByKey.get(group) ?? null;
}

export function getCoreDockItems(): GameDockLink[] {
  return coreDockSceneOrder.map((id) => {
    const scene = requireGameSceneRegistryItem(id);

    if (!scene.href || !scene.coreDockLabel) {
      throw new Error(`Core dock scene "${id}" is missing href or label`);
    }

    return {
      id: scene.id,
      label: scene.coreDockLabel,
      href: scene.href,
    };
  });
}

/** unlocked 是主线眼下开放的场景；为空表示不设限。 */
export function getExpandedDockGroups(
  unlocked?: readonly string[] | null,
): GameDockGroupLinks[] {
  return gameDockGroups
    .map((group) => ({
      key: group.key,
      title: group.title,
      actions: group.scenes.flatMap((scene) => {
        if (!scene.href || !scene.expandedDockLabel) {
          return [];
        }
        if (!storySceneOpen(unlocked, scene.id)) {
          return [];
        }

        return [
          {
            id: scene.id,
            label: scene.expandedDockLabel,
            href: scene.href,
            icon: scene.expandedDockIcon,
          },
        ];
      }),
    }))
    .filter((group) => group.actions.length > 0);
}

export function getExpandedDockColumns(
  unlocked?: readonly string[] | null,
): GameDockGroupLinks[][] {
  const groups = getExpandedDockGroups(unlocked);
  const byKey = new Map(groups.map((group) => [group.key, group]));
  const used = new Set<GameSceneGroup>();
  const columns = expandedMenuColumns.map((keys) =>
    keys.flatMap((key) => {
      const group = byKey.get(key);

      if (!group) {
        return [];
      }

      used.add(key);
      return [group];
    }),
  );
  const rest = groups.filter((group) => !used.has(group.key));

  if (rest.length > 0) {
    columns[0]?.push(...rest);
  }

  return columns;
}

export function getActiveCoreDockSceneId(sceneId?: string | null) {
  return sceneId
    ? (gameSceneRegistryById.get(sceneId)?.coreDockParentId ?? sceneId)
    : null;
}
