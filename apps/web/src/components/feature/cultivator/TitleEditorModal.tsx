import { Button } from '@app/components/design-system/button';
import { Dialog, DialogActions } from '@app/components/design-system/dialog';
import { InputField } from '@app/components/design-system/input';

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
      busy={isSaving}
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Surface
        footer={
          <DialogActions>
            <Dialog.Close render={<Button variant="secondary" />}>
              取消
            </Dialog.Close>
            <Button
              variant="primary"
              onClick={onSave}
              loading={isSaving}
              loadingLabel="镌刻中……"
            >
              确认修改
            </Button>
          </DialogActions>
        }
        title="定制名号"
      >
        <div className="space-y-4">
          <div className="text-sm opacity-80">给自己起个名号。</div>
          <InputField
            value={editingTitle}
            onValueChange={setEditingTitle}
            placeholder="输入名号"
            hint="限 2-8 字"
          />
        </div>
      </Dialog.Surface>
    </Dialog.Root>
  );
}
