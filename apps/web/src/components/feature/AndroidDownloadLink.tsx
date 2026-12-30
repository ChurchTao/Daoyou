import { ButtonLink } from '@app/components/design-system/button';
import { isEmbeddedBrowser, platformCapabilities } from '@app/lib/platform';

export function AndroidDownloadLink() {
  const href = platformCapabilities.androidDownloadUrl;
  if (!href) return null;
  if (isEmbeddedBrowser()) {
    return (
      <span className="text-ink-secondary text-sm">
        请在系统浏览器中打开此页，下载安卓客户端。
      </span>
    );
  }
  return (
    <ButtonLink variant="primary" href={href} download="daoyou.apk">
      下载安卓客户端
    </ButtonLink>
  );
}
