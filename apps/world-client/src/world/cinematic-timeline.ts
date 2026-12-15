/**
 * Runtime réutilisable des séquences cinématiques d'Etheria.
 *
 * Le temps de la séquence est indépendant du rendu : le client peut donc
 * piloter caméra, animations, dialogues et sons depuis la même horloge.
 * Les événements sont déclenchés une seule fois, même si une frame saute
 * plusieurs repères temporels.
 */

export interface CinematicCue<TContext = void> {
  /** Identifiant stable, utile pour le débogage et les journaux. */
  id: string;
  /** Temps de déclenchement en secondes depuis le début de la séquence. */
  at: number;
  run: (context: TContext) => void;
}

export interface CinematicTimelineOptions<TContext = void> {
  duration: number;
  cues?: readonly CinematicCue<TContext>[];
  onComplete?: (context: TContext) => void;
  onSkip?: (context: TContext) => void;
}

export interface CinematicTimeline<TContext = void> {
  readonly duration: number;
  readonly elapsed: number;
  readonly completed: boolean;
  update: (deltaSeconds: number, context: TContext) => number;
  skip: (context: TContext) => void;
  reset: () => void;
}

export interface CinematicKeyframe<T> {
  at: number;
  value: T;
  /** Courbe appliquée entre cette image-clé et la suivante. */
  ease?: (progress: number) => number;
}

/**
 * Échantillonne une piste entre deux images-clés.
 * L'interpolation du type (Vector3, Color, nombre...) est fournie par l'appelant.
 */
export function sampleCinematicTrack<T>(
  time: number,
  keyframes: readonly CinematicKeyframe<T>[],
  interpolate: (from: T, to: T, progress: number) => T,
): T {
  if (keyframes.length === 0) {
    throw new Error("Une piste cinématique doit contenir au moins une image-clé.");
  }

  if (time <= keyframes[0].at) return keyframes[0].value;

  for (let index = 0; index < keyframes.length - 1; index += 1) {
    const from = keyframes[index];
    const to = keyframes[index + 1];

    if (time <= to.at) {
      const span = to.at - from.at;
      const rawProgress = span <= 0 ? 1 : (time - from.at) / span;
      const progress = from.ease
        ? from.ease(Math.min(1, Math.max(0, rawProgress)))
        : Math.min(1, Math.max(0, rawProgress));
      return interpolate(from.value, to.value, progress);
    }
  }

  return keyframes[keyframes.length - 1].value;
}

export function createCinematicTimeline<TContext = void>(
  options: CinematicTimelineOptions<TContext>,
): CinematicTimeline<TContext> {
  if (!Number.isFinite(options.duration) || options.duration <= 0) {
    throw new Error("La durée d'une cinématique doit être un nombre positif.");
  }

  const cues = [...(options.cues ?? [])].sort((a, b) => a.at - b.at);
  const cueIds = new Set<string>();
  for (const cue of cues) {
    if (!cue.id.trim() || cueIds.has(cue.id) || !Number.isFinite(cue.at) || cue.at < 0 || cue.at > options.duration) {
      throw new Error(`Repère temporel invalide ou identifiant dupliqué dans la cinématique : ${cue.id}`);
    }
    cueIds.add(cue.id);
  }

  let elapsed = 0;
  let completed = false;
  let started = false;
  const firedCues = new Set<string>();

  function complete(context: TContext): void {
    if (completed) return;
    elapsed = options.duration;
    completed = true;
    options.onComplete?.(context);
  }

  return {
    duration: options.duration,
    get elapsed() {
      return elapsed;
    },
    get completed() {
      return completed;
    },
    update(deltaSeconds, context) {
      if (completed) return elapsed;

      const safeDelta = Number.isFinite(deltaSeconds) ? Math.max(0, deltaSeconds) : 0;
      const previousTime = started ? elapsed : -Number.EPSILON;
      const nextTime = Math.min(options.duration, elapsed + safeDelta);
      started = true;

      for (const cue of cues) {
        if (!firedCues.has(cue.id) && cue.at > previousTime && cue.at <= nextTime) {
          firedCues.add(cue.id);
          cue.run(context);
        }
      }

      elapsed = nextTime;
      if (elapsed >= options.duration) complete(context);
      return elapsed;
    },
    skip(context) {
      if (completed) return;
      options.onSkip?.(context);
      complete(context);
    },
    reset() {
      elapsed = 0;
      completed = false;
      started = false;
      firedCues.clear();
    },
  };
}
