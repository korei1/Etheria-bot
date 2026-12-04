import * as THREE from "three";
import type { PlayerAnimationController, PlayerAnimationState } from "./player-animation";

export interface PlayerCollisionResolver {
  /**
   * Returns the accepted world position after applying the displacement.
   * The implementation must use the active continent's real collision data.
   */
  resolveMovement(
    currentPosition: THREE.Vector3,
    desiredDisplacement: THREE.Vector3,
  ): THREE.Vector3;
}

export interface PlayerMovementOptions {
  walkSpeed: number;
  runSpeed: number;
  cameraTargetOffset: THREE.Vector3;
  /** Rotation offset for models whose forward axis is not +Z. */
  facingOffsetRadians?: number;
}

export interface PlayerMovementInput {
  forward: number;
  right: number;
  running: boolean;
}

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const MOVEMENT_KEYS = new Set([
  "KeyW", "KeyA", "KeyS", "KeyD", "KeyZ", "KeyQ",
  "ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight",
  "ShiftLeft", "ShiftRight",
]);

/**
 * Local third-person input controller.
 *
 * It deliberately requires a collision resolver: movement must not silently
 * pass through terrain while the real continent collision mesh is unavailable.
 * The server remains authoritative for discoveries, inventory and progression.
 */
export class PlayerMovementController {
  private readonly pressedKeys = new Set<string>();
  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly displacement = new THREE.Vector3();
  private readonly acceptedPosition = new THREE.Vector3();
  private readonly facingOffset: number;
  private carrying = false;
  private disposed = false;

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (this.isTextEntryTarget(event.target)) return;
    if (MOVEMENT_KEYS.has(event.code)) event.preventDefault();
    this.pressedKeys.add(event.code);
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    this.pressedKeys.delete(event.code);
  };

  private readonly onBlur = (): void => {
    this.pressedKeys.clear();
  };

  constructor(
    private readonly player: THREE.Object3D,
    private readonly camera: THREE.Camera,
    private readonly cameraTarget: THREE.Vector3,
    private readonly collision: PlayerCollisionResolver,
    private readonly options: PlayerMovementOptions,
    private readonly animations?: PlayerAnimationController,
    private readonly eventTarget: Document = document,
  ) {
    if (!(options.walkSpeed > 0) || !(options.runSpeed >= options.walkSpeed)) {
      throw new Error("Les vitesses de déplacement doivent être positives et cohérentes.");
    }
    this.facingOffset = options.facingOffsetRadians ?? 0;
    this.eventTarget.addEventListener("keydown", this.onKeyDown);
    this.eventTarget.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    this.updateCameraTarget();
  }

  setCarrying(carrying: boolean): void {
    this.carrying = carrying;
  }

  update(deltaSeconds: number): void {
    if (this.disposed) return;

    const delta = THREE.MathUtils.clamp(deltaSeconds, 0, 0.1);
    const input = this.readInput();
    if (delta === 0 || (input.forward === 0 && input.right === 0)) {
      this.animations?.setMovementState("idle");
      this.animations?.update(delta);
      this.updateCameraTarget();
      return;
    }

    this.camera.getWorldDirection(this.forward);
    this.forward.y = 0;
    if (this.forward.lengthSq() < 0.000001) {
      this.animations?.setMovementState("idle");
      this.animations?.update(delta);
      return;
    }
    this.forward.normalize();
    this.right.crossVectors(this.forward, WORLD_UP).normalize();

    this.direction
      .copy(this.forward)
      .multiplyScalar(input.forward)
      .addScaledVector(this.right, input.right)
      .normalize();

    const speed = input.running ? this.options.runSpeed : this.options.walkSpeed;
    this.displacement.copy(this.direction).multiplyScalar(speed * delta);
    this.acceptedPosition.copy(
      this.collision.resolveMovement(this.player.position, this.displacement),
    );
    this.player.position.copy(this.acceptedPosition);
    this.player.rotation.y = Math.atan2(this.direction.x, this.direction.z)
      + this.facingOffset;

    const state: PlayerAnimationState = input.running
      ? "run"
      : this.carrying
        ? "walk_carry"
        : "walk";
    this.animations?.setMovementState(state);
    this.animations?.update(delta);
    this.updateCameraTarget();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.pressedKeys.clear();
    this.eventTarget.removeEventListener("keydown", this.onKeyDown);
    this.eventTarget.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
  }

  private readInput(): PlayerMovementInput {
    const has = (code: string): boolean => this.pressedKeys.has(code);
    const forward = Number(has("KeyW") || has("KeyZ") || has("ArrowUp"))
      - Number(has("KeyS") || has("ArrowDown"));
    const right = Number(has("KeyD") || has("ArrowRight"))
      - Number(has("KeyA") || has("KeyQ") || has("ArrowLeft"));
    return {
      forward,
      right,
      running: has("ShiftLeft") || has("ShiftRight"),
    };
  }

  private updateCameraTarget(): void {
    this.cameraTarget.copy(this.player.position).add(this.options.cameraTargetOffset);
  }

  private isTextEntryTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return target.isContentEditable
      || target.tagName === "INPUT"
      || target.tagName === "TEXTAREA"
      || target.tagName === "SELECT";
  }
}
