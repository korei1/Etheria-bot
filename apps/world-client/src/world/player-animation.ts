import * as THREE from "three";

export type PlayerAnimationState = "idle" | "walk" | "run" | "walk_carry";

export type PlayerAnimationClips = Partial<
  Record<PlayerAnimationState, THREE.AnimationClip>
>;

/**
 * Plays clips on the supplied existing character hierarchy and skeleton.
 * Clips are optional and are never substituted: a missing run/walk clip will
 * not accidentally trigger a different animation.
 */
export class PlayerAnimationController {
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<PlayerAnimationState, THREE.AnimationAction>();
  private activeState: PlayerAnimationState | null = null;
  private activeAction: THREE.AnimationAction | null = null;

  constructor(
    private readonly characterRoot: THREE.Object3D,
    clips: PlayerAnimationClips,
    private readonly crossFadeSeconds = 0.16,
  ) {
    this.mixer = new THREE.AnimationMixer(characterRoot);

    for (const state of ["idle", "walk", "run", "walk_carry"] as const) {
      const clip = clips[state];
      if (clip) this.actions.set(state, this.mixer.clipAction(clip));
    }
  }

  setMovementState(state: PlayerAnimationState): boolean {
    const nextAction = this.actions.get(state);
    if (!nextAction) {
      this.activeAction?.fadeOut(this.crossFadeSeconds);
      this.activeAction = null;
      this.activeState = null;
      return false;
    }
    if (this.activeState === state) return true;

    nextAction.reset().play();
    if (this.activeAction) {
      nextAction.crossFadeFrom(this.activeAction, this.crossFadeSeconds, true);
    } else {
      nextAction.fadeIn(this.crossFadeSeconds);
    }

    this.activeAction = nextAction;
    this.activeState = state;
    return true;
  }

  update(deltaSeconds: number): void {
    this.mixer.update(Math.max(0, deltaSeconds));
  }

  getAvailableStates(): PlayerAnimationState[] {
    return [...this.actions.keys()];
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.characterRoot);
    this.actions.clear();
    this.activeAction = null;
    this.activeState = null;
  }
}
