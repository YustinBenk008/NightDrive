import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { CabinAnchorRegistry } from '@/rendering/vehicle/CabinAnchorPoints';
import type { CabinMaterialSet } from '@/rendering/vehicle/CabinMaterials';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';

/**
 * Late-1980s interior cabin shell: sculpted boxy charcoal dashboard with raised
 * instrument binnacle hood, louvered air vents, slanted A-pillars, curved roof
 * header, resting windshield wipers, top-right rearview mirror on a stem, and
 * subtle maroon hood edge visible ahead of the wipers.
 */
export class DashboardVisual implements IDisposable {
  private readonly _root: TransformNode;
  private readonly children: TransformNode[] = [];

  constructor(
    scene: Scene,
    root: TransformNode,
    materials: Readonly<CabinMaterialSet>,
    anchors: CabinAnchorRegistry,
  ) {
    this._root = root;

    const wheelAnchor = anchors.get('steeringWheel');
    const speedAnchor = anchors.get('speedometer');
    const tachAnchor = anchors.get('tachometer');
    const radioAnchor = anchors.get('radio');
    const clockAnchor = anchors.get('digitalClock');
    const mirrorAnchor = anchors.get('centerMirror');
    const camAnchor = anchors.get('driverCamera');

    const clusterCenterX = (speedAnchor.position.x + tachAnchor.position.x) * 0.5;
    const clusterY = speedAnchor.position.y;
    const clusterZ = speedAnchor.position.z;
    const trimMat = materials.trim;

    const register = <T extends TransformNode>(node: T): T => {
      node.parent = root;
      if ('isPickable' in node) {
        (node as unknown as { isPickable: boolean }).isPickable = false;
      }
      this.children.push(node);
      return node;
    };

    // ── Lower main dashboard body (positioned cleanly BELOW the gauges!) ──
    const dashboardSlab = register(
      MeshBuilder.CreateBox(
        'cabin_dashboardSlab',
        { width: 1.54, height: 0.24, depth: 0.34 },
        scene,
      ),
    );
    dashboardSlab.position.set(0, 0.44, clusterZ + 0.08);
    dashboardSlab.material = materials.dashboard;

    const passengerFascia = register(
      MeshBuilder.CreateBox(
        'cabin_passengerFascia',
        { width: 0.84, height: 0.24, depth: 0.16 },
        scene,
      ),
    );
    passengerFascia.position.set(0.35, 0.61, clusterZ + 0.04);
    passengerFascia.material = materials.dashboard;

    // ── Upper dashboard top deck (passenger side + left wing, leaving cluster bay open) ──
    const dashDeckRight = register(
      MeshBuilder.CreateBox(
        'cabin_dashDeckRight',
        { width: 0.88, height: 0.04, depth: 0.36 },
        scene,
      ),
    );
    dashDeckRight.position.set(0.32, 0.72, clusterZ + 0.1);
    dashDeckRight.material = materials.dashboard;

    const dashDeckLeft = register(
      MeshBuilder.CreateBox(
        'cabin_dashDeckLeft',
        { width: 0.26, height: 0.04, depth: 0.36 },
        scene,
      ),
    );
    dashDeckLeft.position.set(-0.62, 0.72, clusterZ + 0.1);
    dashDeckLeft.material = materials.dashboard;

    // ── Late-1980s rectangular instrument binnacle hood framing the dual dials ──
    const binnacleTop = register(
      MeshBuilder.CreateBox('cabin_binnacleTop', { width: 0.4, height: 0.026, depth: 0.2 }, scene),
    );
    binnacleTop.position.set(clusterCenterX, clusterY + 0.095, clusterZ + 0.02);
    binnacleTop.material = materials.dashboard;

    for (const side of [-1, 1]) {
      const binnacleWall = register(
        MeshBuilder.CreateBox(
          `cabin_binnacleSide_${side < 0 ? 'L' : 'R'}`,
          { width: 0.028, height: 0.19, depth: 0.19 },
          scene,
        ),
      );
      binnacleWall.position.set(clusterCenterX + side * 0.188, clusterY + 0.01, clusterZ + 0.02);
      binnacleWall.material = materials.dashboard;
    }

    // ── Rectangular 1980s louvered air vents flanking the binnacle (Panel 1) ──
    for (const vx of [clusterCenterX - 0.28, clusterCenterX + 0.28]) {
      const ventFrame = register(
        MeshBuilder.CreateBox(
          `cabin_vent_${vx < 0 ? 'L' : 'R'}`,
          { width: 0.11, height: 0.072, depth: 0.018 },
          scene,
        ),
      );
      ventFrame.position.set(vx, clusterY - 0.01, clusterZ - 0.02);
      ventFrame.material = trimMat;

      for (let s = -1; s <= 1; s++) {
        const slat = register(
          MeshBuilder.CreateBox(
            `cabin_ventSlat_${vx < 0 ? 'L' : 'R'}_${s}`,
            { width: 0.096, height: 0.005, depth: 0.022 },
            scene,
          ),
        );
        slat.position.set(vx, clusterY - 0.01 + s * 0.018, clusterZ - 0.024);
        slat.material = materials.metal;
      }
    }

    // ── Center console & 1980s cassette radio + clock ──
    const centerConsole = register(
      MeshBuilder.CreateBox(
        'cabin_centerConsole',
        { width: 0.26, height: 0.26, depth: 0.36 },
        scene,
      ),
    );
    centerConsole.position.set(
      radioAnchor.position.x,
      radioAnchor.position.y - 0.06,
      radioAnchor.position.z - 0.04,
    );
    centerConsole.material = materials.dashboard;

    const radioFace = register(
      MeshBuilder.CreateBox('cabin_radioFace', { width: 0.2, height: 0.085, depth: 0.016 }, scene),
    );
    radioFace.position.set(
      radioAnchor.position.x,
      radioAnchor.position.y,
      radioAnchor.position.z - 0.01,
    );
    radioFace.material = materials.radio;

    const digitalClock = register(
      MeshBuilder.CreateBox(
        'cabin_digitalClock',
        { width: 0.07, height: 0.024, depth: 0.012 },
        scene,
      ),
    );
    digitalClock.position.set(
      clockAnchor.position.x,
      clockAnchor.position.y,
      clockAnchor.position.z - 0.012,
    );
    digitalClock.material = materials.amberInstrument;

    // ── Windshield frame: top header + lower cowl + slanted A-pillars ──
    const windshieldTop = register(
      MeshBuilder.CreateBox(
        'cabin_windshieldTop',
        { width: 1.48, height: 0.055, depth: 0.08 },
        scene,
      ),
    );
    windshieldTop.position.set(0, 1.12, 0.88);
    windshieldTop.material = trimMat;

    const windshieldBottom = register(
      MeshBuilder.CreateBox(
        'cabin_windshieldBottom',
        { width: 1.54, height: 0.036, depth: 0.08 },
        scene,
      ),
    );
    windshieldBottom.position.set(0, 0.725, clusterZ + 0.24);
    windshieldBottom.material = trimMat;

    // Contoured slanted A-pillars connecting dashboard edges up to roof corners
    const pillarL = register(
      MeshBuilder.CreateBox('cabin_aPillarL', { width: 0.062, height: 0.54, depth: 0.055 }, scene),
    );
    pillarL.position.set(-0.74, 0.93, 1.03);
    pillarL.rotation.set(-0.56, 0, -0.14);
    pillarL.material = trimMat;

    const pillarR = register(
      MeshBuilder.CreateBox('cabin_aPillarR', { width: 0.062, height: 0.54, depth: 0.055 }, scene),
    );
    pillarR.position.set(0.74, 0.93, 1.03);
    pillarR.rotation.set(-0.56, 0, 0.14);
    pillarR.material = trimMat;

    // Left door upper window frame & windowsill (frames the left edge of Panel 1)
    const doorSillL = register(
      MeshBuilder.CreateBox('cabin_doorSillL', { width: 0.08, height: 0.14, depth: 1.1 }, scene),
    );
    doorSillL.position.set(-0.77, 0.62, 0.65);
    doorSillL.material = trimMat;

    const roofRailL = register(
      MeshBuilder.CreateBox('cabin_roofRailL', { width: 0.05, height: 0.045, depth: 1.1 }, scene),
    );
    roofRailL.position.set(-0.72, 1.12, 0.42);
    roofRailL.material = trimMat;

    // ── Articulated windshield wipers resting at bottom of glass (iconic Panel 1 detail) ──
    const wiperDriver = register(
      MeshBuilder.CreateBox(
        'cabin_wiperDriver',
        { width: 0.46, height: 0.012, depth: 0.014 },
        scene,
      ),
    );
    wiperDriver.position.set(-0.24, 0.752, clusterZ + 0.25);
    wiperDriver.rotation.set(0, 0, 0.06);
    wiperDriver.material = trimMat;

    const wiperDriverArm = register(
      MeshBuilder.CreateBox(
        'cabin_wiperDriverArm',
        { width: 0.24, height: 0.008, depth: 0.01 },
        scene,
      ),
    );
    wiperDriverArm.position.set(-0.08, 0.742, clusterZ + 0.26);
    wiperDriverArm.rotation.set(0, 0, -0.09);
    wiperDriverArm.material = trimMat;

    const wiperPass = register(
      MeshBuilder.CreateBox(
        'cabin_wiperPassenger',
        { width: 0.44, height: 0.012, depth: 0.014 },
        scene,
      ),
    );
    wiperPass.position.set(0.24, 0.748, clusterZ + 0.25);
    wiperPass.rotation.set(0, 0, -0.04);
    wiperPass.material = trimMat;

    // ── Partial roof headliner ──
    const roof = register(
      MeshBuilder.CreateBox('cabin_roof', { width: 1.46, height: 0.03, depth: 1.25 }, scene),
    );
    roof.position.set(0, 1.14, 0.28);
    roof.material = trimMat;

    // ── Subtle dark burgundy-charcoal hood extending ahead of the wipers ──
    const hood = register(
      MeshBuilder.CreateBox('cabin_hood', { width: 1.44, height: 0.05, depth: 1.1 }, scene),
    );
    hood.position.set(0, 0.67, 1.72);
    hood.rotation.x = 0.04;
    hood.material = materials.hoodPaint;

    // ── Driver seat ──
    const driverSeat = register(
      MeshBuilder.CreateBox('cabin_driverSeat', { width: 0.44, height: 0.12, depth: 0.48 }, scene),
    );
    driverSeat.position.set(
      camAnchor.position.x,
      camAnchor.position.y - 0.72,
      camAnchor.position.z - 0.08,
    );
    driverSeat.material = materials.upholstery;

    // ── Rear-view mirror with dark bezel housing & roof mounting stem (top-right) ──
    const mirrorHousing = register(
      MeshBuilder.CreateBox(
        'cabin_rearMirrorHousing',
        { width: 0.22, height: 0.068, depth: 0.02 },
        scene,
      ),
    );
    mirrorHousing.position.set(
      mirrorAnchor.position.x,
      mirrorAnchor.position.y,
      mirrorAnchor.position.z + 0.008,
    );
    mirrorHousing.material = trimMat;

    const mirrorStem = register(
      MeshBuilder.CreateCylinder(
        'cabin_rearMirrorStem',
        { diameter: 0.012, height: 0.08, tessellation: 6 },
        scene,
      ),
    );
    mirrorStem.position.set(
      mirrorAnchor.position.x,
      mirrorAnchor.position.y + 0.06,
      mirrorAnchor.position.z + 0.012,
    );
    mirrorStem.material = trimMat;

    const rearMirror = register(
      MeshBuilder.CreateBox('cabin_rearMirror', { width: 0.2, height: 0.054, depth: 0.008 }, scene),
    );
    rearMirror.position.set(
      mirrorAnchor.position.x,
      mirrorAnchor.position.y,
      mirrorAnchor.position.z - 0.002,
    );
    rearMirror.material = materials.mirror;

    // ── Cabin storytelling props (anchored cleanly on passenger dash) ──
    const noteAnchor = anchors.get('note');
    const note = register(
      MeshBuilder.CreatePlane('cabin_note', { width: 0.07, height: 0.05 }, scene),
    );
    note.position.set(noteAnchor.position.x, noteAnchor.position.y, noteAnchor.position.z);
    note.material = materials.paper;

    const mapAnchor = anchors.get('map');
    const map = register(MeshBuilder.CreatePlane('cabin_map', { width: 0.14, height: 0.1 }, scene));
    map.position.set(mapAnchor.position.x, mapAnchor.position.y, mapAnchor.position.z);
    map.material = materials.paper;

    const dogAnchor = anchors.get('dogFigurine');
    const dogBody = register(
      MeshBuilder.CreateBox('cabin_dogBody', { width: 0.03, height: 0.025, depth: 0.05 }, scene),
    );
    dogBody.position.set(dogAnchor.position.x, dogAnchor.position.y, dogAnchor.position.z);
    dogBody.material = materials.dashboard;

    const dogHead = register(
      MeshBuilder.CreateSphere('cabin_dogHead', { diameter: 0.025, segments: 6 }, scene),
    );
    dogHead.position.set(
      dogAnchor.position.x,
      dogAnchor.position.y + 0.018,
      dogAnchor.position.z + 0.03,
    );
    dogHead.material = materials.dashboard;

    // Reference wheelAnchor to satisfy strict unused-variable linting if needed
    void wheelAnchor;
  }

  /** The root TransformNode under which all dashboard meshes are parented. */
  get root(): TransformNode {
    return this._root;
  }

  dispose(): void {
    for (const child of this.children) {
      child.dispose(false, true);
    }
    this.children.length = 0;
  }
}
