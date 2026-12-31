import { apkUrl, initializePlatform } from './lib/platform';

const status = document.querySelector('p')!;
const bar = document.querySelector('progress')!;
const hint = document.querySelector('small')!;
const retry = document.querySelector('button')!;

const download = document.querySelector('a')!;
download.href = apkUrl;

function failed(message: string) {
  status.textContent = message;
  bar.hidden = hint.hidden = true;
  retry.hidden = false;
}

async function start(manual: boolean) {
  download.hidden = retry.hidden = true;
  bar.hidden = hint.hidden = false;
  bar.value = 0;
  status.textContent = '正在检查游戏资源…';
  try {
    const { installAndroidGame } = await import('./lib/androidUpdates');
    const result = await installAndroidGame(manual, (percent) => {
      if (percent === 0) {
        bar.removeAttribute('value');
        status.textContent = '正在准备游戏资源…';
        return;
      }
      bar.value = percent;
      status.textContent =
        percent < 100 ? `正在下载游戏资源 · ${percent}%` : '正在进入万界…';
    });
    if (result === 'incompatible') {
      failed('客户端版本过低，请下载最新版后继续游戏。');
      download.hidden = false;
    } else if (result === 'rolledBack') {
      failed('上次启动未成功，请重试或稍后再试。');
    }
  } catch (error) {
    console.warn('Android game installation failed', error);
    failed(
      navigator.onLine
        ? '未能加载游戏资源，请检查网络和可用空间后重试。'
        : '网络未连接，请联网后重试。',
    );
  }
}

void initializePlatform();
retry.onclick = () => void start(true);
void start(false);
