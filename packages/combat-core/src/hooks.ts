/**
 * 战斗内钩子总线。被动技能在 bindDataHooks 里订阅。
 * cancelled / damage 是钩子回写通道（跳过出手、改最终伤害）。
 */
import type { DamageKind, DamageOrigin, HookName, StatusCategory, StatusFlag } from "./enums.js"
import type { BattleEvent, SkillId, StatusApplyResult, Unit } from "./types.js"

export type { HookName }

export type HookContext = {
  statusId?: string
  statusKind?: string
  statusCategory?: StatusCategory
  statusHit?: import('./enums.js').StatusHit
  statusResult?: StatusApplyResult
  statusChance?: number
  statusDuration?: number
  statusReason?: string
  removedStatusKind?: string
  removedStatusId?: string
  removedStatusSourceId?: string
  removedStatusRounds?: number
  removedStatusSkillLevel?: number
  removedStatusCategory?: StatusCategory
  removedStatusDispellable?: boolean
  removedStatusWasSeal?: boolean
  removedStatusFlags?: StatusFlag[]
  statusRemovedByAlly?: boolean
  dotStatusId?: string
  statusRemoveReason?: string
  source?: Unit
  target?: Unit
  petEntryKind?: 'initial' | 'switch'
  event?: BattleEvent
  /** BeforeAction cancellation, or a terminal AfterActionWindow closure with no data effects. */
  cancelled?: boolean
  /** 钩子可改最终伤害 */
  damage?: number
  /** Multiplier applied to the final strike result before protection and absorption. */
  damageResultFactor?: number
  /** Flat addition after all result multipliers. */
  finalDamageAdd?: number
  /** 本次伤害实际扣除的气血，不包含过量部分。 */
  hpDamage?: number
  /** Landed damage allocated to the selected target before barriers. */
  unprotectedDamage?: number
  hitResourceFactor?: number
  /** 钩子可改物理忽防比例，最终由伤害入口夹取到 0～1。 */
  defenseIgnore?: number
  /** 钩子可改治疗量 */
  heal?: number
  /** 受疗倍率之前的治疗基数。 */
  healBase?: number
  /** 钩子可改护盾量。 */
  barrier?: number
  /** 钩子可改疗伤量。 */
  wound?: number
  kind?: DamageKind
  origin?: DamageOrigin
  skillId?: SkillId
  isPrimary?: boolean
  crit?: boolean
  chance?: number
  percentageDamage?: boolean
  retaliationDamage?: boolean
  /** The original target reached zero from an eligible direct physical strike. */
  directPhysical?: boolean
}

export type HookFn = (ctx: HookContext) => void

export class HookBus {
  private listeners = new Map<HookName, { fn: HookFn; order: number }[]>()

  on(name: HookName, fn: HookFn, order = 0): void {
    const list = this.listeners.get(name)
    if (!list) {
      this.listeners.set(name, [{ fn, order }])
      return
    }
    const insertBefore = list.findIndex(entry => entry.order > order)
    if (insertBefore < 0) list.push({ fn, order })
    else list.splice(insertBefore, 0, { fn, order })
  }

  emit(name: HookName, ctx: HookContext = {}): HookContext {
    for (const { fn } of this.listeners.get(name) ?? []) fn(ctx)
    return ctx
  }
}
