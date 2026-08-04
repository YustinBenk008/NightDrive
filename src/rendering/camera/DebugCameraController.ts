import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { KeyboardEventTypes } from '@babylonjs/core/Events/keyboardEvents';
import type { Scene } from '@babylonjs/core/scene';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';

export class DebugCameraController implements IDisposable {
  private readonly camera: UniversalCamera;

  constructor(scene: Scene) {
    const startPosition = new Vector3(0, 1.8, -5);
    this.camera = new UniversalCamera('debugCam', startPosition, scene);
    this.camera.speed = 8;
    this.camera.minZ = 0.1;
    this.camera.maxZ = 500;
    this.camera.fov = 1.2;
    this.camera.inputs.clear();

    scene.onKeyboardObservable.add((kbInfo) => {
      if (kbInfo.type === KeyboardEventTypes.KEYDOWN) {
        if (kbInfo.event.key === 'Shift') {
          this.camera.speed = 24;
        }
      } else if (kbInfo.type === KeyboardEventTypes.KEYUP) {
        if (kbInfo.event.key === 'Shift') {
          this.camera.speed = 8;
        }
      }
    });
  }

  activate(_canvas?: HTMLElement): void {
    this.camera.inputs.addMouse();
    this.camera.inputs.addKeyboard();
  }

  deactivate(): void {
    this.camera.inputs.clear();
  }

  getCamera(): UniversalCamera {
    return this.camera;
  }

  snap(position: Vector3): void {
    this.camera.position = position;
  }

  dispose(): void {
    this.camera.dispose();
  }
}
