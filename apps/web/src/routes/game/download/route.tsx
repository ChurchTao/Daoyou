import { Button } from '@app/components/design-system/button';
import { ChoiceButton } from '@app/components/design-system/choices';
import { AndroidDownloadLink } from '@app/components/feature/AndroidDownloadLink';
import {
  GameSceneAsideSection,
  GameSceneFrame,
  GameSceneNote,
} from '@app/components/game-shell';
import { usePwaInstall } from '@app/components/providers/PwaInstallProvider';

import { cn } from '@app/lib/cn';
import { installPlatform, isEmbeddedBrowser } from '@app/lib/platform';
import type { PwaInstallOutcome, PwaInstallStatus } from '@app/lib/pwaInstall';
import { useEffect, useState } from 'react';
import { InstallGuideStage } from './InstallGuideStage';

type InstallPlatform = 'ios' | 'android' | 'desktop';

const FRAME_MS = 2600;

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

const PLATFORMS: { id: InstallPlatform; label: string }[] = [
  { id: 'ios', label: '苹果手机' },
  { id: 'android', label: '安卓手机' },
  { id: 'desktop', label: '电脑' },
];

const STEPS: Record<InstallPlatform, readonly string[]> = {
  ios: [
    '用 Safari 打开万界道友。',
    '点 Safari 的分享按钮。',
    '选择「添加到主屏幕」，再点「添加」。',
    '回到主屏幕，点「万界道友」图标进入。',
  ],
  android: [
    '用 Chrome 或手机自带浏览器打开万界道友。',
    '打开浏览器右上角菜单。',
    '选择「安装应用」「添加到主屏幕」或「添加至桌面」，再确认。',
    '从主屏幕的「万界道友」图标进入。',
  ],
  desktop: [
    '用 Chrome 或 Edge 打开万界道友。',
    '点地址栏右侧的安装图标。没有图标时，打开浏览器菜单，选择安装应用。',
    '确认后，从桌面、开始菜单或程序坞打开「万界道友」。',
  ],
};

function installOutcomeMessage(outcome: PwaInstallOutcome) {
  if (outcome === 'accepted') return '安装请求已接受。请从新出现的图标打开。';
  if (outcome === 'dismissed')
    return '已取消安装。也可以按下面的步骤手动添加。';
  if (outcome === 'unavailable') return '当前环境无法安装。';
  return null;
}

function InstallLead({
  standalone,
  status,
  onInstall,
}: {
  standalone: boolean;
  status: PwaInstallStatus;
  onInstall: () => void;
}) {
  if (standalone) {
    return (
      <p className="text-ink text-sm leading-7">
        你正在从主屏幕图标进入。换一台设备时，按下面的步骤再装一次。
      </p>
    );
  }

  if (status === 'installed') {
    return (
      <p className="text-ink text-sm leading-7">
        这台设备已经安装。请从主屏幕或程序坞打开「万界道友」。
      </p>
    );
  }

  if (status === 'unavailable') {
    return (
      <p className="text-ink text-sm leading-7">
        当前环境无法安装。请用手机或电脑的系统浏览器打开正式地址。
      </p>
    );
  }

  if (status === 'promptable') {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="text-ink text-sm leading-7">这台浏览器可以直接安装。</p>
        <Button variant="primary" onClick={onInstall}>
          安装到设备
        </Button>
      </div>
    );
  }

  return null;
}

export default function DownloadGamePage() {
  const pwa = usePwaInstall();
  const device = installPlatform(pwa.ios);
  const [selection, setPlatform] = useState<InstallPlatform>();
  const platform = selection ?? device;
  const [embeddedBrowser] = useState(isEmbeddedBrowser);
  const [installMessage, setInstallMessage] = useState<string | null>(null);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(() => !prefersReducedMotion());
  const steps = STEPS[platform];
  const platformLabel =
    PLATFORMS.find((item) => item.id === platform)?.label ?? '当前设备';

  useEffect(() => {
    if (!playing) return undefined;
    const timer = window.setInterval(() => {
      setFrame((current) => (current + 1) % steps.length);
    }, FRAME_MS);
    return () => window.clearInterval(timer);
  }, [playing, steps.length]);

  const handleInstall = async () => {
    const outcome = await pwa.install();
    setInstallMessage(installOutcomeMessage(outcome));
  };

  return (
    <GameSceneFrame
      variant="workflow"
      title="下载游戏"
      aside={
        <GameSceneAsideSection title="进入之后" className="text-sm leading-7">
          <p>从图标打开后没有地址栏，登录的仍是原来的账号。</p>
          <p className="mt-2">
            修炼和战斗需要网络。安卓客户端会在后台下载游戏更新，下次启动时生效。
          </p>
        </GameSceneAsideSection>
      }
    >
      <div className="space-y-5">
        {embeddedBrowser ? (
          <GameSceneNote>
            微信、QQ 等应用内页面不能安装。请先点菜单，选择在系统浏览器中打开。
          </GameSceneNote>
        ) : null}

        <div
          role="group"
          aria-label="选择设备"
          className="flex flex-wrap gap-2"
        >
          {PLATFORMS.map((item) => (
            <ChoiceButton
              key={item.id}
              pressed={platform === item.id}
              onClick={() => {
                setPlatform(item.id);
                setFrame(0);
                setPlaying(!prefersReducedMotion());
              }}
              className="py-1.5"
            >
              {item.label}
            </ChoiceButton>
          ))}
        </div>

        {platform === 'android' && !embeddedBrowser && (
          <div className="space-y-1 text-sm leading-7">
            <AndroidDownloadLink />
            <p>
              打开下载的
              daoyou.apk，按系统提示安装。首次启动会下载完整游戏资源，建议连接
              Wi-Fi。
            </p>
            <p className="text-ink-secondary">
              请用原账号的邮箱重新登录，客户端不支持 GitHub 直接登录。
            </p>
          </div>
        )}

        {platform === 'android' && (
          <h3 className="text-ink font-semibold">也可以将网页版添加到主屏幕</h3>
        )}
        {platform === device && !embeddedBrowser && (
          <InstallLead
            standalone={pwa.standalone}
            status={pwa.status}
            onInstall={() => void handleInstall()}
          />
        )}

        {platform === device && installMessage ? (
          <p className="text-ink-secondary text-sm leading-7">
            {installMessage}
          </p>
        ) : null}

        <div className="space-y-4">
          <div className="mx-auto w-full max-w-xs">
            <InstallGuideStage
              platform={platform}
              frame={frame}
              playing={playing}
            />
            <div className="mt-2 flex items-center justify-center gap-3">
              <div className="flex items-center gap-1.5" aria-hidden="true">
                {steps.map((step, index) => (
                  <span
                    key={step}
                    className={cn(
                      'h-1.5 rounded-full',
                      frame === index ? 'bg-crimson w-4' : 'bg-ink/20 w-1.5',
                    )}
                  />
                ))}
              </div>
              <button
                type="button"
                className="text-ink-secondary hover:text-crimson text-sm leading-6"
                onClick={() => setPlaying((current) => !current)}
              >
                {playing ? '暂停' : '播放'}
              </button>
            </div>
          </div>
          <ol
            aria-label={`${platformLabel}安装步骤`}
            className="text-ink list-decimal space-y-3 pl-5 text-sm leading-7"
          >
            {steps.map((step, index) => (
              <li key={step} className={frame === index ? 'text-crimson' : ''}>
                <button
                  type="button"
                  className="block w-full cursor-pointer text-left text-inherit"
                  aria-current={frame === index ? 'step' : undefined}
                  onClick={() => {
                    setFrame(index);
                    setPlaying(false);
                  }}
                >
                  {step}
                </button>
              </li>
            ))}
          </ol>
        </div>

        {platform === 'desktop' ? (
          <p className="text-ink-secondary text-sm leading-7">
            Mac 上的 Safari 可从「文件」菜单选择「添加到程序坞」。
          </p>
        ) : null}
      </div>
    </GameSceneFrame>
  );
}
