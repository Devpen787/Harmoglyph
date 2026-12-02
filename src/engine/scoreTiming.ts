import type { MusicalComposition } from './composition.ts';

export interface ScoreTempoPoint {
  beat: number;
  bpm: number;
}

export const FULL_SCORE_BPM_MIN = 10;
export const FULL_SCORE_BPM_MAX = 400;
export const MAX_TEMPO_CHANGES = 2048;

type TempoScore = Pick<MusicalComposition, 'bpm' | 'format' | 'tempoMap'>;

export function scoreTempoErrors(score: TempoScore, endBeat?: number): string[] {
  const full = score.format === 'full-song';
  const min = full ? FULL_SCORE_BPM_MIN : 40;
  const max = full ? FULL_SCORE_BPM_MAX : 240;
  const validBpm = (bpm: number) => Number.isFinite(bpm) && bpm >= min && bpm <= max;
  const errors: string[] = [];
  if (!validBpm(score.bpm)) errors.push(`Tempo must be ${min}–${max} BPM.`);
  if (score.tempoMap === undefined) return errors;
  if (!Array.isArray(score.tempoMap) || score.tempoMap.length > MAX_TEMPO_CHANGES) {
    errors.push(`Tempo map must contain at most ${MAX_TEMPO_CHANGES} changes.`);
    return errors;
  }

  let previousBeat = -1;
  for (const point of score.tempoMap) {
    if (!point || !Number.isFinite(point.beat) || point.beat < 0 || point.beat <= previousBeat ||
        (endBeat !== undefined && point.beat > endBeat) || !validBpm(point.bpm) ||
        (point.beat === 0 && point.bpm !== score.bpm)) {
      errors.push('Tempo changes must be strictly ordered, inside the score, and valid; beat zero must match the initial tempo.');
      break;
    }
    previousBeat = point.beat;
  }
  return errors;
}

interface TempoSegment extends ScoreTempoPoint {
  seconds: number;
}

export interface CompositionTimebase {
  secondsAtBeat(beat: number): number;
  beatAtSeconds(seconds: number): number;
  beatAtAudioTime(fromBeat: number, originAudioSeconds: number, observedAudioSeconds: number, endBeat: number): number;
}

/** Cached piecewise-linear beat/time transform. Historical tempo markers never shift on seek. */
export function createCompositionTimebase(score: TempoScore): CompositionTimebase {
  const errors = scoreTempoErrors(score);
  if (errors.length) throw new RangeError(errors.join(' '));

  const segments: TempoSegment[] = [{ beat: 0, seconds: 0, bpm: score.bpm }];
  for (const change of score.tempoMap ?? []) {
    if (change.beat === 0) continue;
    const previous = segments[segments.length - 1];
    segments.push({ ...change, seconds: previous.seconds + (change.beat - previous.beat) * 60 / previous.bpm });
  }

  function atOrBefore(target: number, key: 'beat' | 'seconds'): TempoSegment {
    if (!Number.isFinite(target) || target < 0) throw new RangeError('Invalid score time.');
    let left = 0, right = segments.length;
    while (right - left > 1) {
      const mid = (left + right) >>> 1;
      if (segments[mid][key] <= target) left = mid;
      else right = mid;
    }
    return segments[left];
  }

  const secondsAtBeat = (beat: number) => {
    const segment = atOrBefore(beat, 'beat');
    return segment.seconds + (beat - segment.beat) * 60 / segment.bpm;
  };
  const beatAtSeconds = (seconds: number) => {
    const segment = atOrBefore(seconds, 'seconds');
    return segment.beat + (seconds - segment.seconds) * segment.bpm / 60;
  };
  return {
    secondsAtBeat,
    beatAtSeconds,
    beatAtAudioTime(fromBeat, origin, observed, endBeat) {
      if (![fromBeat, origin, observed, endBeat].every(Number.isFinite) || fromBeat < 0 || endBeat < fromBeat) {
        throw new RangeError('Invalid timeline timebase.');
      }
      if (observed <= origin) return fromBeat;
      const target = secondsAtBeat(fromBeat) + (observed - origin);
      if (target >= secondsAtBeat(endBeat)) return endBeat;
      return Math.max(fromBeat, Math.min(endBeat, beatAtSeconds(target)));
    },
  };
}
