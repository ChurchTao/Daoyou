import { Notice } from '@app/components/design-system/notice';
import {
  SelectField,
  SelectOption,
} from '@app/components/design-system/select';
import { Input } from '@app/components/design-system/input';
import { Drawer } from '@app/components/design-system/drawer';
import { fieldStyle } from '@app/components/design-system/field-style';
import { Button } from '@app/components/design-system/button';
import { getPillFamilyLabel } from '@app/components/feature/consumables';
import { InkBadge } from '@app/components/ui';
import { formatAlchemyPropertyVector } from '@daoyou/game-rules/alchemy';
import {
  PILL_FAMILY_VALUES,
  type AlchemyFormula,
  type PillFamily,
} from '@daoyou/game-domain/consumables';
import { useState } from 'react';
import { AlchemyToolWorkspace } from '../AlchemyToolWorkspace';
import { useAlchemyCraftSession } from '../alchemyCraftContext';
import { useAlchemyFormulaLibrary } from '../useAlchemyFormulaLibrary';

export function FormulaArchiveView({
  onBack,
  onOpenFurnace,
}: {
  onBack(): void;
  onOpenFurnace(): void;
}) {
  const session = useAlchemyCraftSession();
  const library = useAlchemyFormulaLibrary();
  const [detail, setDetail] = useState<AlchemyFormula | null>(null);
  const openFurnace = (formula: AlchemyFormula) => {
    session.selectFormula(formula);
    onOpenFurnace();
  };
  return (
    <>
      <AlchemyToolWorkspace
        title="查看已有丹方"
        backLabel="丹方玉简"
        onBack={onBack}
      >
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem_auto]">
            <Input
              className={fieldStyle()}
              value={library.search}
              placeholder="以丹方名检索玉简"
              onValueChange={(nextValue) => library.setSearch(nextValue)}
            />
            <SelectField
              className={fieldStyle()}
              value={library.family}
              onValueChange={(nextValue) =>
                library.setFamily(nextValue as PillFamily | 'all')
              }
            >
              <SelectOption value="all">全部丹类</SelectOption>
              {PILL_FAMILY_VALUES.map((family) => (
                <SelectOption key={family} value={family}>
                  {getPillFamilyLabel(family)}
                </SelectOption>
              ))}
            </SelectField>
            <Button
              variant="secondary"
              loading={library.loading}
              onClick={library.reload}
            >
              刷新
            </Button>
          </div>

          {library.error ? (
            <Notice tone="warning">{library.error}</Notice>
          ) : null}

          {library.formulas.length ? (
            <div className="grid gap-3 lg:grid-cols-2">
              {library.formulas.map((formula) => {
                const propertyText = formatAlchemyPropertyVector(
                  formula.pattern.targetPropertyVector,
                );
                return (
                  <article
                    key={formula.id}
                    className="border-ink/15 bg-ink/[0.012] flex min-w-0 flex-col border p-4"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <strong className="truncate text-base font-medium">
                            {formula.name}
                          </strong>
                          <InkBadge compact>
                            {getPillFamilyLabel(formula.family)}
                          </InkBadge>
                        </div>
                        <p className="text-ink-secondary mt-1 line-clamp-2 text-xs leading-5">
                          {formula.description || '暂无丹方说明。'}
                        </p>
                      </div>
                    </div>

                    <FormulaFacts
                      formula={formula}
                      propertyText={propertyText}
                    />

                    <div className="border-ink/10 mt-auto flex flex-wrap items-center justify-end gap-2 border-t pt-3">
                      <Button
                        variant="secondary"
                        onClick={() => setDetail(formula)}
                      >
                        查看详情
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() => library.deleteFormula(formula)}
                      >
                        删除
                      </Button>
                      <Button
                        variant="primary"
                        onClick={() => openFurnace(formula)}
                      >
                        使用此丹方
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : !library.loading ? (
            <Notice tone="info">
              尚未留存丹方。可在丹炉选择随心炼丹，成功后有机会悟得新方。
            </Notice>
          ) : null}

          <div className="flex items-center justify-between">
            <Button
              variant="secondary"
              disabled={!library.pagination.hasPreviousPage || library.loading}
              onClick={() => library.setPage(library.page - 1)}
            >
              上一页
            </Button>
            <span className="text-ink-secondary text-xs">
              {library.pagination.page} /{' '}
              {Math.max(1, library.pagination.totalPages)}
            </span>
            <Button
              variant="secondary"
              disabled={!library.pagination.hasNextPage || library.loading}
              onClick={() => library.setPage(library.page + 1)}
            >
              下一页
            </Button>
          </div>
        </div>

        <FormulaDetailDrawer
          formula={detail}
          onClose={() => setDetail(null)}
          onUse={openFurnace}
          onDelete={(formula) => {
            setDetail(null);
            library.deleteFormula(formula);
          }}
        />
      </AlchemyToolWorkspace>
      {library.dialogOutlet}
    </>
  );
}

function FormulaFacts({
  formula,
  propertyText,
}: {
  formula: AlchemyFormula;
  propertyText: string;
}) {
  return (
    <div className="border-ink/10 mt-3 grid gap-x-3 gap-y-2 border-t border-dashed pt-3 text-xs sm:grid-cols-3">
      <FormulaFact label="材料数量" value={`${formula.pattern.slotCount} 味`} />
      <FormulaFact
        label="最低品质"
        value={formula.pattern.minQuality ?? '不限'}
      />
      <FormulaFact label="熟练度" value={`Lv.${formula.mastery.level}`} />
      <p className="leading-5 sm:col-span-3">
        <span className="text-ink-secondary">药效方向：</span>
        <span>{propertyText || '未记录'}</span>
        {formula.pattern.dominantElement ? (
          <span className="text-ink-secondary ml-2">
            · 主要属性：{formula.pattern.dominantElement}
          </span>
        ) : null}
      </p>
    </div>
  );
}

function FormulaFact({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex items-baseline justify-between gap-2 sm:block">
      <span className="text-ink-secondary">{label}</span>
      <strong className="font-medium sm:ml-2">{value}</strong>
    </span>
  );
}

function FormulaDetailDrawer({
  formula,
  onClose,
  onUse,
  onDelete,
}: {
  formula: AlchemyFormula | null;
  onClose(): void;
  onUse(formula: AlchemyFormula): void;
  onDelete(formula: AlchemyFormula): void;
}) {
  const propertyText = formula
    ? formatAlchemyPropertyVector(formula.pattern.targetPropertyVector)
    : '';
  return (
    <Drawer.Root
      open={Boolean(formula)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Drawer.Surface
        title={formula?.name ?? '丹方详情'}
        description="查看这份丹方的用途、材料要求和药效方向。"
        size="md"
        footer={
          formula ? (
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => onDelete(formula)}>
                删除丹方
              </Button>
              <Button variant="primary" onClick={() => onUse(formula)}>
                使用此丹方
              </Button>
            </div>
          ) : null
        }
      >
        {formula ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <InkBadge>{getPillFamilyLabel(formula.family)}</InkBadge>
            </div>
            <p className="text-ink-secondary text-sm leading-7">
              {formula.description || '这份丹方暂未留下更多说明。'}
            </p>
            <FormulaFacts formula={formula} propertyText={propertyText} />
          </div>
        ) : null}
      </Drawer.Surface>
    </Drawer.Root>
  );
}
