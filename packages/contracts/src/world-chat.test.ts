import { describe, expect, it } from 'vitest';
import { WorldChatCreateMessageSchema } from './world-chat.js';

describe('chat message creation', () => {
  it('checks red packet amounts and whole-realm upper limits', () => {
    const input = {
      messageType: 'red_packet',
      clientMessageId: '00000000-0000-4000-8000-000000000001',
      amount: 50_000,
      count: 10,
      mode: 'random',
    };
    const accepts = (limit: object) =>
      WorldChatCreateMessageSchema.safeParse({ ...input, ...limit }).success;
    expect(accepts({})).toBe(true);
    expect(accepts({ amount: 2_000_000 })).toBe(true);
    expect(accepts({ amount: 2_000_001 })).toBe(false);
    expect(accepts({ maxRealm: '炼气圆满' })).toBe(true);
    expect(accepts({ maxRealm: '化神圆满' })).toBe(true);
    expect(accepts({ maxRealm: '筑基中期' })).toBe(false);
    expect(accepts({ maxRealm: '炼虚圆满' })).toBe(false);
    expect(accepts({ minRealm: '筑基' })).toBe(false);
  });

  it('rejects moderation messages at the player entry point', () => {
    for (const messageType of ['system_notice', 'world_clear']) {
      expect(
        WorldChatCreateMessageSchema.safeParse({ messageType, textContent: '公告' }).success,
      ).toBe(false);
    }
  });
  it('accepts a V6 battle reference but rejects client supplied replay facts', () => {
    const input = {
      messageType: 'combat_v6_replay',
      battleId: '00000000-0000-4000-8000-000000000001',
    };
    expect(WorldChatCreateMessageSchema.safeParse(input).success).toBe(true);
    expect(WorldChatCreateMessageSchema.safeParse({ ...input, shareCode: 'forged' }).success).toBe(false);
    expect(WorldChatCreateMessageSchema.safeParse({ ...input, battleId: 'invalid' }).success).toBe(false);
  });
  it('requires an owned beast reference rather than client supplied beast facts', () => {
    const input = {
      messageType: 'beast_showcase',
      beastId: '00000000-0000-4000-8000-000000000001',
      revision: 0,
    };
    expect(WorldChatCreateMessageSchema.safeParse(input).success).toBe(true);
    for (const change of [
      { revision: -1 },
      { beastId: 'invalid' },
      { beast: { name: '伪造灵兽' } },
    ])
      expect(
        WorldChatCreateMessageSchema.safeParse({ ...input, ...change }).success,
      ).toBe(false);
  });
  it('requires a versioned inventory reference and rejects client snapshots and legacy types', () => {
    const input = { messageType: 'item_showcase', itemId: 'item', revision: 0 };
    expect(WorldChatCreateMessageSchema.safeParse(input).success).toBe(true);
    for (const change of [
      { revision: undefined },
      { revision: -1 },
      { revision: 1.5 },
      { snapshot: { name: '伪造道装' } },
      { itemType: 'artifact' },
    ])
      expect(
        WorldChatCreateMessageSchema.safeParse({ ...input, ...change }).success,
      ).toBe(false);
  });
});
