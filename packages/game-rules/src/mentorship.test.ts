import type { MentorshipGraduationFacts } from '@daoyou/game-domain/mentorship';
import { describe, expect, it } from 'vitest';
import {
  canBecomeApprentice,
  canMentor,
  mentorshipGraduationProgress,
} from './mentorship.js';

const facts: MentorshipGraduationFacts = {
  realm: '元婴',
  realmStage: '后期',
  manuals: [{ realm: '元婴', level: 6 }],
  sectMethodLevels: [60, 60, 60],
  bodyTrackLevels: [20, 20],
};

describe('mentorship', () => {
  it('enforces the exact admission realm boundaries', () => {
    expect(canMentor('元婴')).toBe(false);
    expect(canMentor('化神')).toBe(true);
    expect(canBecomeApprentice('金丹', null)).toBe(true);
    expect(canBecomeApprentice('元婴', null)).toBe(false);
    expect(canBecomeApprentice('unknown', null)).toBe(false);
  });
  it('keeps an ancient serialized binding permanent across a fresh low-level character', () => {
    expect(canBecomeApprentice('炼气', '1970-01-01T00:00:00.000Z')).toBe(false);
  });
  it('does not pool weaker manuals or training tracks into a graduation threshold', () => {
    const progress = mentorshipGraduationProgress({
      ...facts,
      manuals: [
        { realm: '元婴', level: 3 },
        { realm: '元婴', level: 3 },
      ],
      sectMethodLevels: [180, 59, 59, 59],
      bodyTrackLevels: [19, 19, 19, 19, 19],
    });
    expect(
      progress.milestones.find((milestone) => milestone.key === 'manual')
        ?.current,
    ).toBe(3);
    expect(
      progress.milestones.find((milestone) => milestone.key === 'sect_methods')
        ?.current,
    ).toBe(1);
    expect(
      progress.milestones.find((milestone) => milestone.key === 'body')
        ?.current,
    ).toBe(0);
    expect(progress.ready).toBe(false);
  });
});
