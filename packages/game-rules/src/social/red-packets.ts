import { REALM_STAGE_VALUES, REALM_VALUES } from '@daoyou/constants/realms';

// 已发出的红包可能指定了初期、中期或后期，继续按原上限结算。
const realmStages = REALM_VALUES.flatMap((realm) =>
  REALM_STAGE_VALUES.map((stage) => `${realm}${stage}`),
);

export function withinRedPacketRealmLimit(
  realm: string,
  stage: string,
  maxRealm: string | null,
): boolean {
  if (maxRealm === null) return true;
  const rank = realmStages.indexOf(`${realm}${stage}`);
  return rank >= 0 && rank <= realmStages.indexOf(maxRealm);
}

export const RED_PACKET_MIN_AMOUNT = 50_000;
export const RED_PACKET_MAX_AMOUNT = 2_000_000;
export const RED_PACKET_DAILY_SEND_LIMIT = 5;
export const RED_PACKET_MIN_COUNT = 1;
export const RED_PACKET_MAX_COUNT = 100;

export type RedPacketMode = 'equal' | 'random';

export interface RedPacketInput {
  amount: number;
  count: number;
  mode: RedPacketMode;
}

export function validateRedPacketInput(input: RedPacketInput): string | null {
  if (
    !Number.isSafeInteger(input.amount) ||
    input.amount < RED_PACKET_MIN_AMOUNT ||
    input.amount > RED_PACKET_MAX_AMOUNT
  ) {
    return `红包总额须为 ${RED_PACKET_MIN_AMOUNT.toLocaleString('zh-CN')} 至 ${RED_PACKET_MAX_AMOUNT.toLocaleString('zh-CN')} 的整数灵石`;
  }
  if (
    !Number.isSafeInteger(input.count) ||
    input.count < RED_PACKET_MIN_COUNT ||
    input.count > RED_PACKET_MAX_COUNT
  ) {
    return '红包份数须为 1 至 100 的整数';
  }
  if (input.mode !== 'equal' && input.mode !== 'random') {
    return '请选择等额红包或拼手气红包';
  }
  if (input.mode === 'equal' && input.amount % input.count !== 0) {
    return '等额红包的总额须能被份数整除';
  }
  return null;
}

/** The host supplies an integer draw with inclusive minimum and maximum bounds. */
export function allocateRedPacketAmounts(
  input: RedPacketInput,
  randomInteger: (min: number, max: number) => number,
): number[] {
  const error = validateRedPacketInput(input);
  if (error) throw new RangeError(error);
  if (input.mode === 'equal') {
    return Array<number>(input.count).fill(input.amount / input.count);
  }

  const amounts: number[] = [];
  let remainingAmount = input.amount;
  for (
    let remainingCount = input.count;
    remainingCount > 1;
    remainingCount -= 1
  ) {
    // 二倍均值法：从 1 到剩余均值的两倍减 1，给后续每份至少留 1 灵石。
    const min = 1;
    const max = Math.floor((remainingAmount * 2) / remainingCount) - 1;
    const amount = randomInteger(min, max);
    if (!Number.isSafeInteger(amount) || amount < min || amount > max) {
      throw new RangeError('红包随机金额超出分配范围');
    }
    amounts.push(amount);
    remainingAmount -= amount;
  }
  amounts.push(remainingAmount);
  return amounts;
}
