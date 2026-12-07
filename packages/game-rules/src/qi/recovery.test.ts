import {
  QI_MAX,
  QI_NATURAL_RESTORE_INTERVAL_MS,
} from '@daoyou/game-content/qi/config';
import { projectNaturalQiState } from './recovery.js';

const BASE_MS = Date.parse('2026-07-30T00:00:00.000Z');

describe('projectNaturalQiState', () => {
  it('保留未满资源的六分钟周期余量并给出精确恢复时间', () => {
    const nowMs = BASE_MS + QI_NATURAL_RESTORE_INTERVAL_MS + 2 * 60_000;
    const projection = projectNaturalQiState({
      qi: 100,
      qiLastRefreshedAt: new Date(BASE_MS),
      now: new Date(nowMs),
    });

    expect(projection.current).toBe(101);
    expect(projection.baselineAt.getTime()).toBe(
      BASE_MS + QI_NATURAL_RESTORE_INTERVAL_MS,
    );
    expect(projection.recovery.nextRestoreAt?.getTime()).toBe(
      BASE_MS + 2 * QI_NATURAL_RESTORE_INTERVAL_MS,
    );
    expect(projection.recovery.nextRestoreInMs).toBe(4 * 60_000);
    expect(projection.recovery.fullRestoreAt?.getTime()).toBe(
      BASE_MS + 140 * QI_NATURAL_RESTORE_INTERVAL_MS,
    );
  });

  it('从溢出状态消费到自然上限以下后重新开始计时', () => {
    const overflow = projectNaturalQiState({
      qi: QI_MAX + 25,
      qiLastRefreshedAt: new Date(BASE_MS),
      now: new Date(BASE_MS + 2 * QI_NATURAL_RESTORE_INTERVAL_MS),
    });
    const consumed = projectNaturalQiState({
      qi: QI_MAX - 10,
      qiLastRefreshedAt: overflow.baselineAt,
      now: overflow.baselineAt,
    });

    expect(consumed.current).toBe(QI_MAX - 10);
    expect(consumed.recovery.status).toBe('recovering');
    expect(consumed.recovery.nextRestoreAt?.getTime()).toBe(
      overflow.baselineAt.getTime() + QI_NATURAL_RESTORE_INTERVAL_MS,
    );
  });

  it('非法计时基线不赠送恢复量', () => {
    for (const { value } of [
      { name: '缺失时间', value: null },
      { name: '无效时间', value: 'not-a-date' },
      {
        name: '未来时间',
        value: new Date(BASE_MS + QI_NATURAL_RESTORE_INTERVAL_MS),
      },
    ]) {
      const projection = projectNaturalQiState({
        qi: 100,
        qiLastRefreshedAt: value,
        now: new Date(BASE_MS),
      });

      expect(projection.current).toBe(100);
      expect(projection.restored).toBe(0);
      expect(projection.baselineAt.getTime()).toBe(BASE_MS);
      expect(projection.timestampValid).toBe(false);
      expect(projection.shouldPersist).toBe(true);
      expect(projection.recovery.status).toBe('unknown');
    }
  });

  it('使用投影后的值和基线连续投影不会重复恢复', () => {
    const firstNowMs =
      BASE_MS + 2 * QI_NATURAL_RESTORE_INTERVAL_MS + 2 * 60_000;
    const first = projectNaturalQiState({
      qi: 100,
      qiLastRefreshedAt: new Date(BASE_MS),
      now: new Date(firstNowMs),
    });
    const second = projectNaturalQiState({
      qi: first.current,
      qiLastRefreshedAt: first.baselineAt,
      now: new Date(firstNowMs + 3 * 60_000),
    });

    expect(first.current).toBe(102);
    expect(second.current).toBe(102);
    expect(second.restored).toBe(0);
    expect(second.baselineAt.getTime()).toBe(first.baselineAt.getTime());
  });
});
