import { cn } from '@app/lib/cn';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ReactNode } from 'react';

const noticeVariants = cva('text-center italic my-4', {
  variants: {
    tone: {
      muted: 'text-ink-secondary',
      info: 'text-wood',
      warning: 'text-crimson/80',
      danger: 'text-crimson',
    },
  },
  defaultVariants: {
    tone: 'muted',
  },
});

export interface NoticeProps extends VariantProps<typeof noticeVariants> {
  className?: string;
  children: ReactNode;
}

/**
 * 通知/提示组件
 * 用于空状态、加载提示、警告等
 */
export function Notice({
  tone = 'muted',
  className = '',
  children,
}: NoticeProps) {
  return (
    <div className={cn(noticeVariants({ tone }), className)}>{children}</div>
  );
}
