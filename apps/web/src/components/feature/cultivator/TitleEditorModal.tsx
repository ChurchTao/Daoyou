import { Dialog } from '@app/components/design-system/dialog';
import { InputField } from '@app/components/design-system/input';
import { Button } from '@app/components/design-system/button';

interface TitleEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingTitle: string;
  setEditingTitle: (title: string) => void;
  isSaving: boolean;
  onSave: () => void;
}

export function TitleEditorModal({
  isOpen,
  onClose,
  editingTitle,
  setEditingTitle,
  isSaving,
  onSave,
}: TitleEditorModalProps) {
  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Surface title="定制名号">
        <div className="mt-4 space-y-4">
          <div className="text-sm opacity-80">给自己起个名号。</div>
          <InputField
            value={editingTitle}
            onValueChange={setEditingTitle}
            placeholder="输入名号"
            hint="限 2-8 字"
          />
          <div className="mt-4 flex justify-end gap-2">
            <Button onClick={onClose}>取消</Button>
            <Button
              variant="primary"
              onClick={onSave}
              loading={isSaving}
              loadingLabel="镌刻中……"
            >
              确认修改
            </Button>
          </div>
        </div>
      </Dialog.Surface>
    </Dialog.Root>
  );
}
