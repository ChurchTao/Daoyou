import { z } from 'zod';
import { IdentityReshapeCandidateSchema } from '@daoyou/game-domain/identity-reshape';
import { IDENTITY_RESHAPE_QUESTIONS } from '@daoyou/game-content/identity-reshape';
import { validateIdentityReshapeAnswers } from './identity-reshape.js';

describe('identity reshape question bank', () => {
  it('validates answers against the selected questions', () => {
    const selected = IDENTITY_RESHAPE_QUESTIONS.slice(0, 3);
    const answers = selected.map((question) => ({
      questionId: question.id,
      optionId: question.options[0].id,
    }));
    expect(
      validateIdentityReshapeAnswers(
        selected.map((item) => item.id),
        answers,
        true,
      ),
    ).toBe(true);
    expect(
      validateIdentityReshapeAnswers(
        selected.map((item) => item.id),
        [...answers, answers[0]],
        true,
      ),
    ).toBe(false);
  });

  it('emits a provider-compatible JSON Schema name pattern', () => {
    const jsonSchema = JSON.stringify(
      z.toJSONSchema(IdentityReshapeCandidateSchema),
    );

    expect(jsonSchema).not.toContain('\\\\p{Script=Han}');
    expect(jsonSchema).toContain('\\\\u3400-\\\\u4dbf');
  });
});
