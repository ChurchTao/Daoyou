import { Button, ButtonLink } from '@app/components/design-system/button';
import { Card } from '@app/components/design-system/card';
import { Notice } from '@app/components/design-system/notice';
import { GameSceneLoading } from '@app/components/game-shell';
import type { AssistantSelection } from '@daoyou/game-domain/assistants';

import type { BattleCallbackData } from '@app/lib/hooks/dungeon/types';
import { DungeonViewState } from '@app/lib/hooks/dungeon/useDungeonViewModel';
import { getMapNode } from '@daoyou/game-content/world/map';
import type {
  Cultivator,
  CultivatorDisplaySnapshot,
} from '@daoyou/game-domain/character';
import type {
  DungeonRecoverAction,
  DungeonState,
} from '@daoyou/game-domain/dungeon';
import type { ExorcismSupplyChoice } from '@daoyou/game-domain/dungeon/exorcism';
import type {
  MysteryAction,
  MysteryAnswers,
  MysteryEvidence,
} from '@daoyou/game-domain/dungeon/mystery';
import { dungeonReadiness } from '@daoyou/game-rules/dungeon';
import { canChallengeDungeonRealm } from '@daoyou/game-rules/world/dungeon';
import { DungeonSceneScreen } from '../dungeonScene';
import {
  resolveDungeonSceneDescriptor,
  type DungeonSceneState,
} from '../dungeonSceneRegistry';
import { BattlePreparation } from './BattlePreparation';
import { DungeonBattle } from './DungeonBattle';
import { DungeonMapSelector } from './DungeonMapSelector';
import { DungeonModeSwitch } from './DungeonModeSwitch';
import { DungeonMystery } from './DungeonMystery';
import { DungeonSettlement } from './DungeonSettlement';
import { ExorcismEncounter } from './ExorcismEncounter';
import { ExorcismSupply } from './ExorcismSupply';
import { exorcismBattleTitle } from './exorcismView';

type DungeonDisplayResources = CultivatorDisplaySnapshot['resources'];

interface DungeonViewRendererProps {
  viewState: DungeonViewState;
  cultivator: Pick<
    Cultivator,
    'id' | 'realm' | 'attributes' | 'condition'
  > | null;
  displayResources?: DungeonDisplayResources;
  processing: boolean;
  actions: {
    beginBattle: (reloadParty: () => Promise<void>) => Promise<void>;
    previewBattle: (
      selection: AssistantSelection,
      reloadParty: () => Promise<void>,
    ) => Promise<void>;
    startDungeon: (
      nodeId: string,
      mode?: 'mystery' | 'exorcism',
    ) => Promise<void>;
    exorcismSupply: (choice: ExorcismSupplyChoice) => Promise<void>;
    exorcismRetreat: (title: string, content: string) => Promise<void>;
    refreshState: () => Promise<void>;
    quitDungeon: () => Promise<boolean>;
    recoverDungeon: (action: DungeonRecoverAction) => Promise<void>;
    completeBattle: (data: BattleCallbackData | null) => void;
    mysteryAct: (action: MysteryAction) => Promise<void>;
    mysteryDeduce: (
      answers: MysteryAnswers,
      evidence: MysteryEvidence,
    ) => Promise<void>;
    mysteryTalk: (npcId: string, question: string) => Promise<boolean>;
    mysteryGuard: (guardId: string) => Promise<void>;
  };
  onSettlementConfirm: () => void;
  mode?: 'mystery' | 'exorcism';
  onModeChange?: (mode: 'mystery' | 'exorcism') => void;
}

function exorcismRunScene(state: DungeonState) {
  const node = getMapNode(state.mapNodeId);
  return {
    location: node?.name ?? '云游·除祟',
    scene: node?.dungeon_config?.scenario?.scene,
  };
}

function resolveDungeonRunSceneDescriptor(
  sceneState: DungeonSceneState,
  state: DungeonState,
) {
  const descriptor = resolveDungeonSceneDescriptor(sceneState);
  const mapNode = getMapNode(state.mapNodeId);

  if (!mapNode?.name) return descriptor;

  return {
    ...descriptor,
    sceneLabel: mapNode.name,
  };
}

const HOW_TO = [
  {
    title: '调查',
    text: '点正文里带虚线的字：调查物件、与人交谈、前往别处。多数动作耗 1 点行动力，回到去过的地方不耗；提示每局 3 次。',
  },
  {
    title: '推理',
    text: '线索自动记进案情板，可以作为推理题的证据。',
  },
  {
    title: '结案',
    text: '行动力用尽前提交推理。答对且有线索为证，评分才高。',
  },
];

const EXORCISM_HOW_TO = [
  {
    title: '连战',
    text: '一局四场，一场比一场强，最后是祟主。节点难度越高，敌人越强，奖励也越多。',
  },
  {
    title: '取舍',
    text: '每场之后选调息或搜寻：要血，还是要东西。丹药和灵果也能用，但要花你自己的库存。',
  },
  {
    title: '评级',
    text: '打到哪一步决定评级。胜祟主且状态良好评 S，也可以随时收手。',
  },
];

/** 秘境首页的玩法速览：两种玩法各三步。 */
function ModeHowTo({ mode }: { mode: 'mystery' | 'exorcism' }) {
  const steps = mode === 'exorcism' ? EXORCISM_HOW_TO : HOW_TO;
  return (
    <section className="space-y-3">
      <h2 className="text-ink-secondary text-sm">怎么玩</h2>
      <ol className="space-y-3">
        {steps.map((step, index) => (
          <li key={step.title} className="flex gap-3 text-sm leading-7">
            <span className="text-crimson font-mono">{index + 1}</span>
            <span>
              <span className="font-semibold">{step.title}</span>
              <span className="text-ink-secondary"> · {step.text}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * 副本视图渲染器
 */
export function DungeonViewRenderer({
  viewState,
  cultivator,
  displayResources,
  processing,
  actions,
  onSettlementConfirm,
  mode = 'mystery',
  onModeChange = () => undefined,
}: DungeonViewRendererProps) {
  if (viewState.type === 'loading') {
    const descriptor = resolveDungeonSceneDescriptor('loading');

    return (
      <DungeonSceneScreen descriptor={descriptor}>
        <GameSceneLoading message={descriptor.loadingMessage} />
      </DungeonSceneScreen>
    );
  }

  if (viewState.type === 'not_authenticated') {
    const descriptor = resolveDungeonSceneDescriptor('not_authenticated');

    return (
      <DungeonSceneScreen descriptor={descriptor}>
        <div className="mx-auto w-full max-w-xl">
          <Notice tone="warning">请先登录或创建角色</Notice>
        </div>
      </DungeonSceneScreen>
    );
  }

  if (viewState.type === 'exorcism_supply') {
    return (
      <DungeonSceneScreen
        descriptor={{
          ...resolveDungeonRunSceneDescriptor('exploring', viewState.state),
          density: 'wide',
          hideTitle: true,
        }}
      >
        <ExorcismSupply
          {...exorcismRunScene(viewState.state)}
          run={viewState.run}
          processing={processing}
          onSupply={actions.exorcismSupply}
          onRetreat={actions.exorcismRetreat}
        />
      </DungeonSceneScreen>
    );
  }

  if (
    viewState.type === 'battle_preparation' &&
    viewState.state.encounter &&
    viewState.state.exorcism
  ) {
    return (
      <DungeonSceneScreen
        descriptor={{
          ...resolveDungeonRunSceneDescriptor(
            'battle_preparation',
            viewState.state,
          ),
          density: 'wide',
          hideTitle: true,
        }}
      >
        <ExorcismEncounter
          {...exorcismRunScene(viewState.state)}
          // 每一场重新挂载，首领现形只在开局和首领战各播一次。
          key={`${viewState.state.runId}-${viewState.state.exorcism.wins}`}
          onPreview={actions.previewBattle}
          run={viewState.state.exorcism}
          encounter={viewState.state.encounter}
          processing={processing}
          onBegin={actions.beginBattle}
          onRetreat={actions.exorcismRetreat}
        />
      </DungeonSceneScreen>
    );
  }

  if (viewState.type === 'battle_preparation' && viewState.state.encounter) {
    return (
      <DungeonSceneScreen
        descriptor={{
          ...resolveDungeonRunSceneDescriptor(
            'battle_preparation',
            viewState.state,
          ),
          hideChrome: Boolean(viewState.state.mysteryView),
        }}
      >
        <BattlePreparation
          onPreview={actions.previewBattle}
          encounter={viewState.state.encounter}
          processing={processing}
          onBegin={actions.beginBattle}
          onQuit={actions.quitDungeon}
          mode={viewState.state.mysteryView?.pendingBattle}
          portrait={viewState.state.mysteryView?.pendingFoePortrait}
        />
      </DungeonSceneScreen>
    );
  }

  if (viewState.type === 'in_battle' && cultivator) {
    return (
      <DungeonSceneScreen
        descriptor={resolveDungeonRunSceneDescriptor(
          'in_battle',
          viewState.state,
        )}
        className="h-full"
      >
        <DungeonBattle
          battleId={viewState.battleId}
          player={cultivator}
          {...(viewState.state.exorcism
            ? exorcismBattleTitle(viewState.state.exorcism)
            : {})}
          onBattleComplete={actions.completeBattle}
        />
      </DungeonSceneScreen>
    );
  }

  if (viewState.type === 'settlement') {
    return (
      <DungeonSceneScreen
        descriptor={
          viewState.exorcism
            ? {
                ...resolveDungeonSceneDescriptor('settlement'),
                sceneLabel: '除祟结束',
              }
            : resolveDungeonSceneDescriptor('settlement')
        }
      >
        <DungeonSettlement
          settlement={viewState.settlement}
          realGains={viewState.realGains}
          mysteryResult={viewState.mystery?.result}
          exorcism={viewState.exorcism}
          onConfirm={onSettlementConfirm}
        />
      </DungeonSceneScreen>
    );
  }

  if (viewState.type === 'recoverable_error') {
    const actionsAvailable =
      viewState.state.recoverableActions ??
      (['safe_retreat', 'force_quit'] satisfies DungeonRecoverAction[]);
    const recoverActionLabels: Record<DungeonRecoverAction, string> = {
      retry: '重新推演',
      retry_continue: '重试推进',
      retry_settle: '重试结算',
      safe_retreat: '安全撤退',
      force_quit: '放弃副本',
    };
    const recoverActionVariants: Record<
      DungeonRecoverAction,
      'primary' | 'secondary' | 'ghost'
    > = {
      retry: 'primary',
      retry_continue: 'primary',
      retry_settle: 'primary',
      safe_retreat: 'secondary',
      force_quit: 'ghost',
    };
    return (
      <DungeonSceneScreen
        descriptor={resolveDungeonRunSceneDescriptor(
          'exploring',
          viewState.state,
        )}
      >
        <Card className="space-y-4 p-6">
          <div>
            <h2 className="text-crimson mb-2 text-xl font-bold">
              秘境推演中断
            </h2>
            <p className="text-ink-secondary leading-7">
              {viewState.state.statusReason ||
                '本次探索尚可处理，请选择下方操作。'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {actionsAvailable.map((action) => (
              <Button
                key={action}
                variant={recoverActionVariants[action]}
                disabled={processing}
                onClick={() => actions.recoverDungeon(action)}
              >
                {recoverActionLabels[action]}
              </Button>
            ))}
          </div>
        </Card>
      </DungeonSceneScreen>
    );
  }

  if (viewState.type === 'mystery') {
    return (
      <DungeonSceneScreen
        descriptor={{
          ...resolveDungeonRunSceneDescriptor('exploring', viewState.state),
          hideChrome: true,
        }}
      >
        <DungeonMystery
          view={viewState.view}
          runId={viewState.state.runId}
          processing={processing}
          onAct={actions.mysteryAct}
          onTalk={actions.mysteryTalk}
          onGuard={actions.mysteryGuard}
          onDeduce={actions.mysteryDeduce}
          onQuit={actions.quitDungeon}
          scene={
            getMapNode(viewState.state.mapNodeId)?.dungeon_config?.scenario
              ?.scene
          }
        />
      </DungeonSceneScreen>
    );
  }

  if (viewState.type === 'legacy') {
    return (
      <DungeonSceneScreen
        descriptor={resolveDungeonRunSceneDescriptor(
          'exploring',
          viewState.state,
        )}
      >
        <Card className="space-y-4 p-6">
          <p className="text-ink leading-7">
            这是旧版云游留下的未完成探索。云游探秘已改为解谜玩法，旧探索无法继续推进；结束后此前已确定的收获照常带回。
          </p>
          <Button
            variant="primary"
            disabled={processing}
            onClick={() => void actions.quitDungeon()}
          >
            结束探索
          </Button>
        </Card>
      </DungeonSceneScreen>
    );
  }

  if (viewState.type === 'map_selection') {
    const selectedNode = viewState.preSelectedNodeId
      ? getMapNode(viewState.preSelectedNodeId)
      : null;
    const selectedNodeRealm =
      selectedNode && 'realm_requirement' in selectedNode
        ? selectedNode.realm_requirement
        : null;
    const realmBlockReason =
      cultivator &&
      selectedNodeRealm &&
      !canChallengeDungeonRealm(cultivator.realm, selectedNodeRealm)
        ? `当前为${cultivator.realm}，尚不能挑战要求${selectedNodeRealm}的秘境。`
        : null;
    const readiness =
      cultivator && displayResources
        ? dungeonReadiness({
            realm: cultivator.realm,
            selectedNodeRealm,
            hp: displayResources.hp,
            mp: displayResources.mp,
            firstVisit: false,
          })
        : null;

    return (
      <DungeonSceneScreen
        descriptor={resolveDungeonSceneDescriptor('map_selection')}
      >
        <div className="mb-6">
          <DungeonModeSwitch mode={mode} onChange={onModeChange} />
        </div>
        {/* 宽屏两栏：左侧选定的秘境与开局，右侧玩法说明。 */}
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
          <DungeonMapSelector
            selectedNode={selectedNode ?? null}
            onStart={(nodeId) => actions.startDungeon(nodeId, mode)}
            mode={mode}
            isStarting={processing}
            readiness={readiness}
            realmBlockReason={realmBlockReason}
            playerRealm={cultivator?.realm}
          />
          <aside className="space-y-6">
            <ModeHowTo mode={mode} />
            {mode === 'exorcism' && (
              <p className="border-crimson/40 border-l-2 pl-3 text-sm leading-7">
                每场使用人物与灵兽当前的气血和法力，战后保留消耗。补给时可以调息、服用丹药或灵果，也可付费休养灵兽。
              </p>
            )}
            <ButtonLink href="/game/dungeon/history" variant="ghost">
              {mode === 'exorcism' ? '过往云游记录' : '过往探秘记录'}
            </ButtonLink>
          </aside>
        </div>
      </DungeonSceneScreen>
    );
  }

  return null;
}
