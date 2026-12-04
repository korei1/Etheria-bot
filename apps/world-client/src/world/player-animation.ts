import * as THREE from "three";

export type PlayerAnimationState = "idle" | "walk" | "run" | "walk_carry";
export type PlayerSpecialAction =
  | "jump"
  | "push"
  | "sitting_idle"
  | "sitting_talking"
  | "spell_idle"
  | "spell_shoot"
  | "fatigued_or_injured_idle";

export type PlayerAnimationId = PlayerAnimationState | PlayerSpecialAction;

export type PlayerAnimationClips = Partial<
  Record<PlayerAnimationId, THREE.AnimationClip>
>;

/**
 * Plays clips on the supplied existing character hierarchy and skeleton.
 * Missing movement clips are never substituted by unrelated special actions.
 */
export class PlayerAnimationController {
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<PlayerAnimationId, THREE.AnimationAction>();
  private activeState: PlayerAnimationId | null = null;
  private activeAction: THREE.AnimationAction | null = null;

  constructor(
    private readonly characterRoot: THREE.Object3D,
    clips: PlayerAnimationClips,
    private readonly crossFadeSeconds = 0.16,
  ) {
    this.mixer = new THREE.AnimationMixer(characterRoot);

    const ids: PlayerAnimationId[] = [
      "idle",
      "walk",
      "run",
      "walk_carry",
      "jump",
      "push",
      "sitting_idle",
      "sitting_talking",
      "spell_idle",
      "spell_shoot",
      "fatigued_or_injured_idle",
    ];

    for (const id of ids) {
      const clip = clips[id];
      if (!clip) continue;

      const action = this.mixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.clampWhenFinished = false;

      if (id === "spell_shoot") {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }

      this.actions.set(id, action);
    }
  }

  setMovementState(state: PlayerAnimationState): boolean {
    return this.activate(state);
  }

  /** Special actions are explicit and are never selected by movement input. */
  playSpecialAction(state: PlayerSpecialAction): boolean {
    return this.activate(state);
  }

  stopSpecialAction(): void {
    if (this.activeState === null || ["idle", "walk", "run", "walk_carry"].includes(this.activeState)) {
      return;
    }
    this.activeAction?.fadeOut(this.crossFadeSeconds);
    this.activeAction = null;
    this.activeState = null;
  }

  update(deltaSeconds: number): void {
    this.mixer.update(Math.max(0, deltaSeconds));
  }

  getAvailableStates(): PlayerAnimationId[] {
    return [...this.actions.keys()];
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.characterRoot);
    this.actions.clear();
    this.activeAction = null;
    this.activeState = null;
  }

  private activate(state: PlayerAnimationId): boolean {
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
}
