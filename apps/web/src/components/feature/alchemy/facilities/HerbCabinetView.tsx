import { Toast } from '@app/components/design-system/toast';
import type { Material } from '@daoyou/game-domain/character';
import { AlchemyToolWorkspace } from '../AlchemyToolWorkspace';
import { useAlchemyCraftSession } from '../alchemyCraftContext';
import { AlchemyMaterialShelf } from './AlchemyMaterialShelf';

export function HerbCabinetView({
  onBack,
  onOpenFurnace,
}: {
  onBack(): void;
  onOpenFurnace(): void;
}) {
  const session = useAlchemyCraftSession();
  const { add: addToast } = Toast.useToastManager();
  const carry = (material: Material, dose: number) => {
    const outcome = session.addMaterialToFurnace(material, dose);
    if (outcome === 'limit-reached') {
      addToast({
        title: '本炉材料种类已满，请先到丹炉调整。',
        type: 'warning',
      });
      return;
    }
    addToast({
      title:
        outcome === 'already-added'
          ? `【${material.name}】已在炉中，份量已更新。`
          : `已将【${material.name}】添加到丹炉。`,
      type: 'success',
    });
    onOpenFurnace();
  };
  return (
    <AlchemyToolWorkspace
      title="查看炼丹材料"
      backLabel="百草药柜"
      onBack={onBack}
    >
      <AlchemyMaterialShelf onCarry={carry} />
    </AlchemyToolWorkspace>
  );
}
