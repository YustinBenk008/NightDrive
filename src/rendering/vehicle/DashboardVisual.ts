import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { CabinAnchorRegistry } from '@/rendering/vehicle/CabinAnchorPoints';
import type { CabinMaterialSet } from '@/rendering/vehicle/CabinMaterials';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';

/** Creates all placeholder cabin geometry (dashboard slab, console, etc.) under a root node. */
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

    // ── Dashboard slab ──
    const dashboardSlab = MeshBuilder.CreateBox(
      'cabin_dashboardSlab',
      { width: 1.4, height: 0.06, depth: 0.35 },
      scene,
    );
    const dashAnchor = anchors.get('steeringWheel');
    dashboardSlab.parent = root;
    dashboardSlab.position.set(
      dashAnchor.position.x,
      dashAnchor.position.y + 0.17,
      dashAnchor.position.z + 0.04,
    );
    dashboardSlab.material = materials.dashboard;
    this.children.push(dashboardSlab);

    // ── Center console ──
    const centerConsole = MeshBuilder.CreateBox(
      'cabin_centerConsole',
      { width: 0.22, height: 0.14, depth: 0.4 },
      scene,
    );
    const radioAnchor = anchors.get('radio');
    centerConsole.parent = root;
    centerConsole.position.set(
      radioAnchor.position.x,
      radioAnchor.position.y - 0.17,
      radioAnchor.position.z - 0.15,
    );
    centerConsole.material = materials.dashboard;
    this.children.push(centerConsole);

    // ── Radio face ──
    const radioFace = MeshBuilder.CreateBox(
      'cabin_radioFace',
      { width: 0.2, height: 0.1, depth: 0.02 },
      scene,
    );
    radioFace.parent = root;
    radioFace.position.set(
      radioAnchor.position.x,
      radioAnchor.position.y,
      radioAnchor.position.z + 0.02,
    );
    radioFace.material = materials.radio;
    this.children.push(radioFace);

    // ── Digital clock ──
    const clockAnchor = anchors.get('digitalClock');
    const digitalClock = MeshBuilder.CreateBox(
      'cabin_digitalClock',
      { width: 0.12, height: 0.04, depth: 0.015 },
      scene,
    );
    digitalClock.parent = root;
    digitalClock.position.set(
      clockAnchor.position.x,
      clockAnchor.position.y,
      clockAnchor.position.z + 0.02,
    );
    digitalClock.material = materials.amberInstrument;
    this.children.push(digitalClock);

    // ── Windshield frame (top bar) ──
    const windshieldTop = MeshBuilder.CreateBox(
      'cabin_windshieldTop',
      { width: 1.3, height: 0.04, depth: 0.03 },
      scene,
    );
    const mirrorAnchor = anchors.get('centerMirror');
    windshieldTop.parent = root;
    windshieldTop.position.set(
      mirrorAnchor.position.x,
      mirrorAnchor.position.y + 0.06,
      mirrorAnchor.position.z + 0.06,
    );
    windshieldTop.material = materials.metal;
    this.children.push(windshieldTop);

    // ── Windshield frame (bottom bar) ──
    const windshieldBottom = MeshBuilder.CreateBox(
      'cabin_windshieldBottom',
      { width: 1.3, height: 0.03, depth: 0.03 },
      scene,
    );
    windshieldBottom.parent = root;
    windshieldBottom.position.set(
      dashAnchor.position.x,
      dashAnchor.position.y + 0.2,
      dashAnchor.position.z + 0.18,
    );
    windshieldBottom.material = materials.metal;
    this.children.push(windshieldBottom);

    // ── A-pillars (left & right) ──
    const pillarL = MeshBuilder.CreateBox(
      'cabin_aPillarL',
      { width: 0.04, height: 0.32, depth: 0.03 },
      scene,
    );
    pillarL.parent = root;
    pillarL.position.set(-0.65, 1.0, 0.95);
    pillarL.material = materials.metal;
    this.children.push(pillarL);

    const pillarR = MeshBuilder.CreateBox(
      'cabin_aPillarR',
      { width: 0.04, height: 0.32, depth: 0.03 },
      scene,
    );
    pillarR.parent = root;
    pillarR.position.set(0.65, 1.0, 0.95);
    pillarR.material = materials.metal;
    this.children.push(pillarR);

    // ── Partial roof ──
    const roof = MeshBuilder.CreateBox(
      'cabin_roof',
      { width: 1.3, height: 0.025, depth: 1.2 },
      scene,
    );
    roof.parent = root;
    roof.position.set(0, 1.12, 0.3);
    roof.material = materials.dashboard;
    this.children.push(roof);

    // ── Visible hood (extending forward from dashboard) ──
    const hood = MeshBuilder.CreateBox(
      'cabin_hood',
      { width: 1.2, height: 0.04, depth: 1.0 },
      scene,
    );
    hood.parent = root;
    hood.position.set(0, 0.32, 1.5);
    hood.material = materials.hoodPaint;
    this.children.push(hood);

    // ── Driver seat ──
    const driverSeat = MeshBuilder.CreateBox(
      'cabin_driverSeat',
      { width: 0.42, height: 0.12, depth: 0.48 },
      scene,
    );
    const camAnchor = anchors.get('driverCamera');
    driverSeat.parent = root;
    driverSeat.position.set(
      camAnchor.position.x,
      camAnchor.position.y - 0.72,
      camAnchor.position.z - 0.08,
    );
    driverSeat.material = materials.upholstery;
    this.children.push(driverSeat);

    // ── Rear-view mirror placeholder ──
    const rearMirror = MeshBuilder.CreateBox(
      'cabin_rearMirror',
      { width: 0.16, height: 0.08, depth: 0.012 },
      scene,
    );
    rearMirror.parent = root;
    rearMirror.position.set(
      mirrorAnchor.position.x,
      mirrorAnchor.position.y,
      mirrorAnchor.position.z + 0.015,
    );
    rearMirror.material = materials.mirror;
    this.children.push(rearMirror);

    // ── Note / photo on dashboard ──
    const noteAnchor = anchors.get('note');
    const note = MeshBuilder.CreatePlane('cabin_note', { width: 0.08, height: 0.06 }, scene);
    note.parent = root;
    note.position.set(noteAnchor.position.x, noteAnchor.position.y, noteAnchor.position.z + 0.01);
    note.material = materials.paper;
    this.children.push(note);

    // ── Map on passenger side ──
    const mapAnchor = anchors.get('map');
    const map = MeshBuilder.CreatePlane('cabin_map', { width: 0.14, height: 0.1 }, scene);
    map.parent = root;
    map.position.set(mapAnchor.position.x, mapAnchor.position.y, mapAnchor.position.z + 0.01);
    map.material = materials.paper;
    this.children.push(map);

    // ── Dog figurine on dashboard ──
    const dogAnchor = anchors.get('dogFigurine');
    const dogBody = MeshBuilder.CreateBox(
      'cabin_dogBody',
      { width: 0.03, height: 0.025, depth: 0.05 },
      scene,
    );
    dogBody.parent = root;
    dogBody.position.set(dogAnchor.position.x, dogAnchor.position.y, dogAnchor.position.z);
    dogBody.material = materials.dashboard;
    this.children.push(dogBody);

    const dogHead = MeshBuilder.CreateSphere(
      'cabin_dogHead',
      { diameter: 0.025, segments: 6 },
      scene,
    );
    dogHead.parent = root;
    dogHead.position.set(
      dogAnchor.position.x,
      dogAnchor.position.y + 0.018,
      dogAnchor.position.z + 0.03,
    );
    dogHead.material = materials.dashboard;
    this.children.push(dogHead);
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
