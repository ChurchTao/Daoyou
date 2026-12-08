import { InputField } from '@app/components/design-system/input';
import { Button } from '@app/components/design-system/button';

import { useEffect, useEffectEvent, useRef, useState } from 'react';

export function AuctionCatalogSearch({
  value,
  onSearch,
  onRefresh,
}: {
  value: string;
  onSearch: (value: string) => void;
  onRefresh: () => void;
}) {
  const [draft, setDraft] = useState(value);
  const [previousValue, setPreviousValue] = useState(value);
  const [submittedValue, setSubmittedValue] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  if (value !== previousValue) {
    setPreviousValue(value);
    if (value !== submittedValue) setDraft(value);
    setSubmittedValue(null);
  }

  function apply(query: string) {
    setSubmittedValue(query);
    onSearch(query);
  }
  const commitSearch = useEffectEvent(apply);
  useEffect(() => {
    const query = draft.trim();
    if (composing || query === value) return;
    timer.current = window.setTimeout(() => commitSearch(query), 350);
    return () => window.clearTimeout(timer.current);
  }, [draft, value, composing]);

  function submit(refresh: boolean) {
    if (composing) return;
    window.clearTimeout(timer.current);
    if (draft.trim() !== value) apply(draft.trim());
    else if (refresh) onRefresh();
  }

  return (
    <div className="flex shrink-0 items-center gap-1 sm:gap-2">
      <InputField
        type="search"
        enterKeyHint="search"
        variant="underlined"
        size="sm"
        containerClassName="w-[4.25rem] sm:w-40"
        className="px-0"
        aria-label="按完整商品名搜索"
        placeholder="商品名"
        autoComplete="off"
        maxLength={200}
        value={draft}
        onValueChange={setDraft}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            submit(false);
          }
        }}
      />
      <Button
        className="min-h-11"
        variant="secondary"
        onClick={() => submit(true)}
      >
        刷新
      </Button>
    </div>
  );
}
