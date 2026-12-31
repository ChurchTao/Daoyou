import { Button, ButtonLink } from '@app/components/design-system/button';
import { Switch } from '@app/components/design-system/choices';
import { ValueSlider } from '@app/components/design-system/slider';
import { OptionStrip } from '@app/components/design-system/tabs';
import { usePwaInstall } from '@app/components/providers/PwaInstallProvider';
import { getApkUpdate, subscribeApkUpdate } from '@app/lib/apkUpdateStore';
import { checkForApkUpdate, platformCapabilities } from '@app/lib/platform';

import { updateGameSettings, useGameSettings } from '@app/lib/game-setting';
import { useCultivatorIdentity } from '@app/lib/resources/player';
import { useState, useSyncExternalStore } from 'react';
import { AppearanceChoices } from './AppearanceChoices';
import { PaperTextureChoices } from './PaperTextureChoices';
import {
  SettingsField,
  SettingsMessage,
  SettingsSection,
  settingsLabelClass,
} from './SettingsFields';
import { formatDateTime } from './utils';

function ApkSettings() {
  const { current, latest, checking, message } = useSyncExternalStore(
    subscribeApkUpdate,
    getApkUpdate,
  );
  return (
    <SettingsSection>
      <SettingsField
        label="安卓客户端"
        value={
          <>
            {current && <span className="font-mono">{current}</span>}
            {latest && (
              <span className="text-crimson">
                {' '}
                · 发现新版本{' '}
                <span className="font-mono">{latest.versionName}</span>
              </span>
            )}
          </>
        }
        action={
          <Button
            variant="secondary"
            disabled={checking}
            onClick={() => void checkForApkUpdate()}
          >
            {checking ? '检查中…' : '检查更新'}
          </Button>
        }
      />
      {message && <SettingsMessage>{message}</SettingsMessage>}
    </SettingsSection>
  );
}

export function GameSettingsTab() {
  const { colorScheme, mapMode, imageOpacity, paperTexture, keepCombatAuto } =
    useGameSettings();
  const cultivator = useCultivatorIdentity().data?.cultivator;
  const pwa = usePwaInstall();
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const [installMessage, setInstallMessage] = useState<string | null>(null);
  const cultivatorId = cultivator?.id ?? '';

  const handleCopyCultivatorId = async () => {
    if (!cultivatorId) return;

    try {
      await navigator.clipboard.writeText(cultivatorId);
      setCopyMessage('已复制');
    } catch {
      setCopyMessage('复制失败');
    }
  };

  const handleInstall = async () => {
    const outcome = await pwa.install();
    setInstallMessage(
      outcome === 'accepted'
        ? '安装请求已接受'
        : outcome === 'dismissed'
          ? '已取消安装'
          : outcome === 'unavailable'
            ? '当前环境无法安装'
            : null,
    );
  };

  const installValue =
    pwa.status === 'installed'
      ? pwa.standalone
        ? '已从主屏幕启动'
        : '已安装到设备'
      : pwa.status === 'promptable'
        ? '可直接安装'
        : pwa.status === 'manual'
          ? '可手动添加到主屏幕'
          : '当前环境不可安装';

  return (
    <div className="space-y-6">
      <SettingsSection>
        <AppearanceChoices
          value={colorScheme}
          onChange={(colorScheme) => updateGameSettings({ colorScheme })}
        />
      </SettingsSection>
      <SettingsSection>
        <label className="flex items-center justify-between gap-3">
          <span className="min-w-0">
            <span className="text-ink block text-sm leading-6">保持自动</span>
            <span className="text-ink-secondary block text-xs leading-5">
              战斗中打开自动后，接下来的战斗会接着自动。
            </span>
          </span>
          <Switch
            checked={keepCombatAuto}
            onCheckedChange={(checked) =>
              updateGameSettings({ keepCombatAuto: checked })
            }
            aria-label="保持自动"
          />
        </label>
      </SettingsSection>
      <SettingsSection className="dark:hidden">
        <PaperTextureChoices
          value={paperTexture}
          onChange={(texture) => updateGameSettings({ paperTexture: texture })}
        />
      </SettingsSection>
      <SettingsSection>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className={`flex flex-1 items-baseline justify-between gap-3 ${settingsLabelClass}`}
          >
            <span id="game-image-opacity-label">图片显示强度</span>
            <output className="text-crimson font-mono font-semibold">
              {Math.round(imageOpacity * 100)}%
            </output>
          </div>
          <Button
            variant="secondary"
            disabled={imageOpacity === 1}
            onClick={() => updateGameSettings({ imageOpacity: 1 })}
          >
            恢复默认
          </Button>
        </div>
        <ValueSlider
          labelledBy="game-image-opacity-label"
          min={0}
          max={100}
          step={5}
          value={Math.round(imageOpacity * 100)}
          formatValue={(value) => `${value}%`}
          className="mt-2 w-full"
          onValueChange={(value) =>
            updateGameSettings({ imageOpacity: value / 100 })
          }
        />
      </SettingsSection>
      <SettingsSection>
        <SettingsField
          label="地图显示"
          value={null}
          action={
            <OptionStrip
              label="地图显示方式"
              value={mapMode}
              onValueChange={(value) => updateGameSettings({ mapMode: value })}
              options={[
                { value: 'atlas', label: '画卷' },
                { value: 'text', label: '文字' },
              ]}
            />
          }
        />
      </SettingsSection>
      <SettingsSection>
        <SettingsField
          label="角色 ID"
          value={cultivatorId || '—'}
          mono
          action={
            cultivatorId ? (
              <Button variant="secondary" onClick={handleCopyCultivatorId}>
                复制
              </Button>
            ) : null
          }
        />
        <SettingsField
          label="角色创建时间"
          value={formatDateTime(cultivator?.createdAt)}
        />
      </SettingsSection>
      {copyMessage ? <SettingsMessage>{copyMessage}</SettingsMessage> : null}
      {platformCapabilities.apkVersionUrl && <ApkSettings />}
      {platformCapabilities.pwa && (
        <SettingsSection>
          <SettingsField
            label="应用安装"
            value={installValue}
            action={
              pwa.status === 'promptable' ? (
                <Button
                  variant="secondary"
                  onClick={() => void handleInstall()}
                >
                  安装到设备
                </Button>
              ) : pwa.status === 'manual' ? (
                <ButtonLink variant="secondary" href="/game/download">
                  查看方法
                </ButtonLink>
              ) : null
            }
          />
        </SettingsSection>
      )}
      {installMessage ? (
        <SettingsMessage>{installMessage}</SettingsMessage>
      ) : null}
    </div>
  );
}
