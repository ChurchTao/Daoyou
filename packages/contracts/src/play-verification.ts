export type SealPuzzle = {
  kind: 'seal-pair.v1';
  image: string;
};

export type PlayChallenge = {
  id: string;
  round: number;
  expiresAt: number;
  puzzle: SealPuzzle;
};

export type PlayChallengeResponse =
  | { state: 'ready' }
  | { state: 'cooldown'; retryAt: number }
  | { state: 'challenge'; challenge: PlayChallenge; capRequired: boolean };

export type PlayAnswerResponse =
  | { state: 'passed'; gained: number }
  | { state: 'incorrect' | 'expired' }
  | { state: 'cooldown'; retryAt: number };
