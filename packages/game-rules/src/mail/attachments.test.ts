import { describe, expect, it } from 'vitest';

import {
  attachmentsToResourceOperations,
  MailAttachmentsSchema,
} from './attachments.js';
import { ItemLibraryMaterialPayloadSchema } from '@daoyou/game-domain/items/catalog';

describe('ItemLibraryMaterialPayloadSchema', () => {
  it('preserves historical spirit-seed attachment snapshots', () => {
    const payload = ItemLibraryMaterialPayloadSchema.parse({
      name: '青纹眠籽',
      type: 'seed',
      rank: '玄品',
      element: '木',
      description: '种壳中蕴着尚未定形的生机。',
      details: {
        seedSpec: {
          version: 1,
          fingerprint: 'seed-v1-example',
          plant: { seedName: '青纹眠籽' },
        },
      },
    });
    const [attachment] = MailAttachmentsSchema.parse([
      {
        type: 'material',
        name: payload.name,
        quantity: 2,
        data: { ...payload, quantity: 2 },
      },
    ]);

    expect(attachment.type).toBe('material');
    if (attachment.type !== 'material') return;
    expect(attachment.data.details).toEqual(payload.details);
    expect(attachment.data.quantity).toBe(2);
  });

  it('refuses to turn stored vault attachments into resource gains', () => {
    const [attachment] = MailAttachmentsSchema.parse([
      {
        type: 'material',
        name: '青纹眠籽',
        quantity: 1,
        data: {
          name: '青纹眠籽',
          type: 'herb',
          rank: '凡品',
          quantity: 1,
        },
      },
    ]);
    expect(() => attachmentsToResourceOperations([attachment])).toThrow(
      '旧藏宝库已停止入库',
    );
  });
});
