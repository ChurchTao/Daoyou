import { tierColorMap } from '@app/components/design-system/badge-colors';
import { FORMATIONS } from '@daoyou/game-content/formations';
import { FormationManualFactsSchema } from '@daoyou/game-domain/formations';
import { formationEffectLabels } from '@daoyou/game-rules/formations';
import { field } from './helpers';
import type { ItemAdapter } from './types';

export const formationManualAdapter: ItemAdapter = (item, definition) => {
  const { formationId } = FormationManualFactsSchema.parse(item.instanceData);
  const formation = FORMATIONS[formationId];
  return {
    summary: {
      icon: '📖',
      color: tierColorMap['仙品'],
      tier: '',
      type: definition.name,
    },
    preview: (options) => ({
      header: [
        field('类型', definition.name),
        ...(item.formationLearned
          ? [{ kind: 'status' as const, value: '已学会' }]
          : []),
        ...(!options.hideQuantity
          ? [
              {
                kind: 'quantity' as const,
                label: options.quantityLabel ?? '数量',
                value: item.quantity,
              },
            ]
          : []),
      ],
      sections: [
        {
          title: formation.purpose,
          entries: formation.seats.map((seat) => ({
            kind: 'line',
            label: seat.name,
            value: formationEffectLabels(seat.effects).join(' · '),
          })),
        },
      ],
      description: formation.description,
    }),
  };
};
