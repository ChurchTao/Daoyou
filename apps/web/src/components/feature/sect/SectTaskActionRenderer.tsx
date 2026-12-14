import { Notice } from '@app/components/design-system/notice';
import { createElement } from 'react';
import type { SectTaskActionRendererProps } from './SectTaskActions';
import { getSectTaskActionRenderer } from './sectTaskActionRegistry';

export type {
  SectTaskActionRendererProps,
  SectTaskViewAction,
} from './SectTaskActions';

export function SectTaskActionRenderer(props: SectTaskActionRendererProps) {
  const Renderer = getSectTaskActionRenderer(props.action.renderer);
  if (!Renderer)
    return (
      <Notice className="mt-3">这桩事务眼下无法办理，请稍后再试。</Notice>
    );
  return createElement(Renderer, props);
}
