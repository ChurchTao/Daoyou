import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

type SponsorTier = {
  id: string;
  name: string;
  order: number;
};

type Sponsor = {
  id: string;
  name: string;
  kind: 'person' | 'organization';
  tier: string;
  since: string;
  endedAt: string | null;
  blessing: string;
  url: string | null;
  avatar: string | null;
};

type SponsorData = {
  version: 1;
  updatedAt: string;
  tiers: SponsorTier[];
  sponsors: Sponsor[];
  anonymous: {
    activeCount: number;
  };
};

const repositoryRoot = resolve(import.meta.dirname, '..');
const dataPath = resolve(repositoryRoot, 'docs/sponsors.json');
const outputPath = resolve(repositoryRoot, 'SPONSORS.md');
const checkOnly = process.argv.includes('--check');

function fail(message: string): never {
  throw new Error(`赞助人数据无效：${message}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(
  record: Record<string, unknown>,
  key: string,
  field = key,
): string {
  const value = record[key];
  if (typeof value !== 'string' || value.trim() === '') {
    fail(`${field} 必须是非空字符串`);
  }
  return value;
}

function requireNullableString(
  record: Record<string, unknown>,
  key: string,
  field = key,
): string | null {
  const value = record[key];
  if (value !== null && typeof value !== 'string') {
    fail(`${field} 必须是字符串或 null`);
  }
  return value;
}

function validateUrl(value: string | null, field: string): void {
  if (value === null) return;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    fail(`${field} 不是有效 URL`);
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    fail(`${field} 只能使用 http 或 https`);
  }
}

function validateMonth(value: string, field: string): void {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
    fail(`${field} 必须使用 YYYY-MM 格式`);
  }
}

function parseSponsorData(value: unknown): SponsorData {
  if (!isRecord(value)) fail('根节点必须是对象');
  if (value.version !== 1) fail('version 必须是 1');

  const updatedAt = requireString(value, 'updatedAt');
  if (!/^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(updatedAt)) {
    fail('updatedAt 必须使用 YYYY-MM-DD 格式');
  }

  if (!Array.isArray(value.tiers)) fail('tiers 必须是数组');
  const tierIds = new Set<string>();
  const tierOrders = new Set<number>();
  const tiers = value.tiers.map((item, index): SponsorTier => {
    if (!isRecord(item)) fail(`tiers[${index}] 必须是对象`);
    const id = requireString(item, 'id', `tiers[${index}].id`);
    const name = requireString(item, 'name', `tiers[${index}].name`);
    const order = item.order;
    if (!Number.isInteger(order)) fail(`tiers[${index}].order 必须是整数`);
    if (tierIds.has(id)) fail(`tier id 重复：${id}`);
    if (tierOrders.has(order as number)) fail(`tier order 重复：${order}`);
    tierIds.add(id);
    tierOrders.add(order as number);
    return { id, name, order: order as number };
  });

  if (!Array.isArray(value.sponsors)) fail('sponsors 必须是数组');
  const sponsorIds = new Set<string>();
  const sponsors = value.sponsors.map((item, index): Sponsor => {
    if (!isRecord(item)) fail(`sponsors[${index}] 必须是对象`);
    const id = requireString(item, 'id', `sponsors[${index}].id`);
    const name = requireString(item, 'name', `sponsors[${index}].name`);
    const kind = item.kind;
    const tier = requireString(item, 'tier', `sponsors[${index}].tier`);
    const since = requireString(item, 'since', `sponsors[${index}].since`);
    const endedAt = requireNullableString(
      item,
      'endedAt',
      `sponsors[${index}].endedAt`,
    );
    const blessing = requireString(
      item,
      'blessing',
      `sponsors[${index}].blessing`,
    );
    const url = requireNullableString(item, 'url', `sponsors[${index}].url`);
    const avatar = requireNullableString(
      item,
      'avatar',
      `sponsors[${index}].avatar`,
    );

    if (kind !== 'person' && kind !== 'organization') {
      fail(`sponsors[${index}].kind 必须是 person 或 organization`);
    }
    if (sponsorIds.has(id)) fail(`sponsor id 重复：${id}`);
    if (!tierIds.has(tier)) fail(`sponsors[${index}].tier 不存在：${tier}`);
    validateMonth(since, `sponsors[${index}].since`);
    if (endedAt !== null) {
      validateMonth(endedAt, `sponsors[${index}].endedAt`);
      if (endedAt < since) fail(`sponsors[${index}].endedAt 不能早于 since`);
    }
    validateUrl(url, `sponsors[${index}].url`);
    validateUrl(avatar, `sponsors[${index}].avatar`);
    sponsorIds.add(id);
    return { id, name, kind, tier, since, endedAt, blessing, url, avatar };
  });

  if (!isRecord(value.anonymous)) fail('anonymous 必须是对象');
  const activeCount = value.anonymous.activeCount;
  if (!Number.isInteger(activeCount) || (activeCount as number) < 0) {
    fail('anonymous.activeCount 必须是非负整数');
  }

  return {
    version: 1,
    updatedAt,
    tiers,
    sponsors,
    anonymous: { activeCount: activeCount as number },
  };
}

function escapeMarkdown(value: string): string {
  return value.replace(/([\\`*_{}[\]()<>#+.!|-])/g, '\\$1');
}

function sponsorLabel(sponsor: Sponsor): string {
  const name = escapeMarkdown(sponsor.name);
  return sponsor.url ? `[${name}](${sponsor.url})` : name;
}

function escapeHtmlAttribute(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function sponsorAvatar(sponsor: Sponsor): string {
  if (!sponsor.avatar) return '—';

  const src = escapeHtmlAttribute(sponsor.avatar);
  const alt = escapeHtmlAttribute(`${sponsor.name}的头像`);
  return `<img src="${src}" alt="${alt}" width="48" height="48" />`;
}

function sponsorPeriod(sponsor: Sponsor): string {
  return sponsor.endedAt
    ? `${sponsor.since} 至 ${sponsor.endedAt}`
    : `自 ${sponsor.since}`;
}

function renderSponsorGroups(
  sponsors: Sponsor[],
  tiers: SponsorTier[],
): string[] {
  if (sponsors.length === 0) return ['目前暂无公开记录。'];

  const lines: string[] = [];
  const orderedTiers = [...tiers].sort(
    (left, right) => left.order - right.order,
  );
  for (const tier of orderedTiers) {
    const members = sponsors
      .filter((sponsor) => sponsor.tier === tier.id)
      .sort((left, right) =>
        left.since === right.since
          ? left.id.localeCompare(right.id)
          : left.since.localeCompare(right.since),
      );
    if (members.length === 0) continue;

    lines.push(
      `### ${escapeMarkdown(tier.name)}`,
      '',
      '| 头像 | 赞助人 | 贺词 | 支持时间 |',
      '| :-: | --- | --- | --- |',
    );
    for (const sponsor of members) {
      lines.push(
        `| ${sponsorAvatar(sponsor)} | ${sponsorLabel(sponsor)} | ${escapeMarkdown(sponsor.blessing)} | ${sponsorPeriod(sponsor)} |`,
      );
    }
    lines.push('');
  }

  lines.pop();
  return lines;
}

function renderSponsors(data: SponsorData): string {
  const lines = [
    '# 赞助名单',
    '',
    '![赞助名单](sponsorkit/sponsors.svg)',
    '',
    '## 历史赞助名单',
    '',
    ...renderSponsorGroups(data.sponsors, data.tiers),
  ];

  if (data.anonymous.activeCount > 0) {
    lines.push('', `匿名道友：${data.anonymous.activeCount} 位`);
  }

  return lines.join('\n') + '\n';
}

const rawData = JSON.parse(await readFile(dataPath, 'utf8'));
const rendered = renderSponsors(parseSponsorData(rawData));

if (checkOnly) {
  const current = await readFile(outputPath, 'utf8');
  if (current !== rendered) {
    fail(
      'SPONSORS.md 与 docs/sponsors.json 不同步，请运行 pnpm run sponsors:render',
    );
  }
  console.log('赞助人数据和 SPONSORS.md 已同步。');
} else {
  await writeFile(outputPath, rendered, 'utf8');
  console.log('已更新 SPONSORS.md。');
}
