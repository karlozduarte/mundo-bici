import * as THREE from 'three';
import { BikeColorId, BIKE_COLORS } from './types';

export interface BicycleRig {
  root: THREE.Group;
  leanPivot: THREE.Group;
  forkPivot: THREE.Group;
  frontWheel: THREE.Group;
  rearWheel: THREE.Group;
  crankPivot: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  torsoPivot: THREE.Group;
  tailLightMat: THREE.MeshStandardMaterial;
  headLightCone: THREE.Mesh;
  bellCap: THREE.Mesh;
  setFrameColor: (colorId: BikeColorId) => void;
  setHeadlightGlow: (amount: number) => void;
  triggerBellBounce: () => void;
  updateAnimation: (
    dt: number,
    speedMps: number,
    steerAngle: number,
    rollAngle: number,
    isPedaling: boolean,
    isBraking: boolean,
    isSprinting: boolean
  ) => void;
  dispose: () => void;
}

function makeTube(p1: THREE.Vector3, p2: THREE.Vector3, radius: number, mat: THREE.Material, track: (g: THREE.BufferGeometry) => THREE.BufferGeometry): THREE.Mesh {
  const curve = new THREE.LineCurve3(p1, p2);
  const geo = track(new THREE.TubeGeometry(curve, 2, radius, 10, false));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}

export function createBicycleRig(contactShadowTex: THREE.CanvasTexture): BicycleRig {
  const disposables: { dispose: () => void }[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposables.push(m);
    return m;
  };

  const root = new THREE.Group();
  const leanPivot = new THREE.Group();
  root.add(leanPivot);

  // Soft contact shadow directly underneath bike on road
  const shadowPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(1.55, 2.75)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.62,
      })
    )
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.048;
  root.add(shadowPlane);

  // Materials (varied roughness & metalness per threejs skill!)
  const defaultHex = BIKE_COLORS[0].hex;
  const frameMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: defaultHex,
      roughness: 0.28,
      metalness: 0.35,
      clearcoat: 0.92,
      clearcoatRoughness: 0.14,
    })
  );
  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdce1e6,
      metalness: 0.92,
      roughness: 0.18,
    })
  );
  const brassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdfb24c,
      metalness: 0.9,
      roughness: 0.22,
    })
  );
  const tireMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e2226, roughness: 0.88 }));
  const leatherMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x6b3f24, roughness: 0.68 }));
  const wickerMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xb88b58, roughness: 0.9 }));
  const tailLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd93832,
      emissive: 0xd93832,
      emissiveIntensity: 0.45,
      roughness: 0.25,
    })
  );
  const headLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xfff8dc,
      emissive: 0xffe49e,
      emissiveIntensity: 0.4,
      roughness: 0.15,
    })
  );

  // Rider materials
  const jacketMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x2f5f73, roughness: 0.82 }));
  const denimMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x2c3c4f, roughness: 0.9 }));
  const shoeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe6e4de, roughness: 0.65 }));
  const skinMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe5b895, roughness: 0.72 }));
  const helmetMat = trackMat(
    new THREE.MeshPhysicalMaterial({ color: 0xebe8df, roughness: 0.35, clearcoat: 0.5 })
  );
  const scarfMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xd67c44, roughness: 0.86 }));

  const wheelRadius = 0.36;

  // Wheel Factory (facing forward along -Z!)
  const createWheel = (): THREE.Group => {
    const wg = new THREE.Group();
    const tire = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(wheelRadius - 0.032, 0.034, 12, 28)), tireMat);
    tire.rotation.y = Math.PI / 2;
    tire.castShadow = true;
    wg.add(tire);

    const rim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(wheelRadius - 0.06, 0.014, 8, 28)), chromeMat);
    rim.rotation.y = Math.PI / 2;
    wg.add(rim);

    const hub = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.09, 10)), chromeMat);
    hub.rotation.z = Math.PI / 2;
    wg.add(hub);

    const spokeGeo = trackGeo(new THREE.CylinderGeometry(0.0045, 0.0045, wheelRadius * 1.72, 4));
    for (let i = 0; i < 6; i++) {
      const sp = new THREE.Mesh(spokeGeo, chromeMat);
      sp.rotation.x = (i / 6) * Math.PI;
      wg.add(sp);
    }
    return wg;
  };

  // Rear wheel at z = +0.58
  const rearWheel = createWheel();
  rearWheel.position.set(0, wheelRadius, 0.58);
  leanPivot.add(rearWheel);

  // Rear fender
  const fenderGeo = trackGeo(new THREE.TorusGeometry(wheelRadius + 0.025, 0.03, 8, 16, Math.PI * 0.85));
  const rearFender = new THREE.Mesh(fenderGeo, frameMat);
  rearFender.rotation.y = Math.PI / 2;
  rearFender.rotation.x = Math.PI * 0.08;
  rearFender.position.set(0, wheelRadius, 0.58);
  leanPivot.add(rearFender);

  // Rear rack & tail light
  const rackTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.18, 0.026, 0.42)), chromeMat);
  rackTop.position.set(0, wheelRadius * 2 + 0.08, 0.62);
  rackTop.castShadow = true;
  leanPivot.add(rackTop);
  const tailLight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.09, 0.055, 0.04)), tailLightMat);
  tailLight.position.set(0, wheelRadius * 2 + 0.08, 0.84);
  leanPivot.add(tailLight);

  // Diamond frame coordinates (forward is -Z)
  const bb = new THREE.Vector3(0, 0.34, 0.14); // bottom bracket
  const seatCluster = new THREE.Vector3(0, 0.84, 0.24);
  const headBottom = new THREE.Vector3(0, 0.72, -0.36);
  const headTop = new THREE.Vector3(0, 0.9, -0.32);
  const rearHubL = new THREE.Vector3(-0.06, wheelRadius, 0.58);
  const rearHubR = new THREE.Vector3(0.06, wheelRadius, 0.58);

  leanPivot.add(makeTube(bb, seatCluster, 0.022, frameMat, trackGeo));
  leanPivot.add(makeTube(bb, headBottom, 0.024, frameMat, trackGeo));
  leanPivot.add(makeTube(seatCluster, headTop, 0.02, frameMat, trackGeo));
  leanPivot.add(makeTube(headBottom, headTop, 0.025, frameMat, trackGeo));
  leanPivot.add(makeTube(bb, rearHubL, 0.014, frameMat, trackGeo));
  leanPivot.add(makeTube(bb, rearHubR, 0.014, frameMat, trackGeo));
  leanPivot.add(makeTube(seatCluster, rearHubL, 0.013, frameMat, trackGeo));
  leanPivot.add(makeTube(seatCluster, rearHubR, 0.013, frameMat, trackGeo));

  // Seatpost & classic leather saddle
  leanPivot.add(makeTube(seatCluster, new THREE.Vector3(0, 0.97, 0.26), 0.015, chromeMat, trackGeo));
  const saddle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.17, 0.055, 0.26)), leatherMat);
  saddle.position.set(0, 0.99, 0.27);
  saddle.castShadow = true;
  leanPivot.add(saddle);

  // Crankset & Pedals
  const crankPivot = new THREE.Group();
  crankPivot.position.copy(bb);
  leanPivot.add(crankPivot);
  const chainring = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.095, 0.095, 0.018, 16)), chromeMat);
  chainring.rotation.z = Math.PI / 2;
  chainring.position.x = 0.05;
  crankPivot.add(chainring);
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.018, 0.16, 0.026)), chromeMat);
    arm.position.set(side * 0.08, side * 0.075, 0);
    crankPivot.add(arm);
    const pedal = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.1, 0.022, 0.07)), tireMat);
    pedal.position.set(side * 0.135, side * 0.15, 0);
    crankPivot.add(pedal);
  }

  // Steerable Front Fork, Handlebar, Basket, Bell & Front Wheel
  const forkPivot = new THREE.Group();
  forkPivot.position.set(0, 0.86, -0.33);
  leanPivot.add(forkPivot);

  const forkBladeL = makeTube(
    new THREE.Vector3(-0.05, -0.1, -0.02),
    new THREE.Vector3(-0.055, -0.5, -0.22),
    0.016,
    frameMat,
    trackGeo
  );
  const forkBladeR = makeTube(
    new THREE.Vector3(0.05, -0.1, -0.02),
    new THREE.Vector3(0.055, -0.5, -0.22),
    0.016,
    frameMat,
    trackGeo
  );
  forkPivot.add(forkBladeL, forkBladeR);

  const frontWheel = createWheel();
  frontWheel.position.set(0, -0.5, -0.22);
  forkPivot.add(frontWheel);

  // Front fender
  const frontFender = new THREE.Mesh(fenderGeo, frameMat);
  frontFender.rotation.y = Math.PI / 2;
  frontFender.rotation.x = Math.PI * 0.18;
  frontFender.position.set(0, -0.5, -0.22);
  forkPivot.add(frontFender);

  // Stem & swept cruiser handlebars
  forkPivot.add(makeTube(new THREE.Vector3(0, 0.04, 0), new THREE.Vector3(0, 0.25, 0.02), 0.016, chromeMat, trackGeo));
  const barCenter = makeTube(new THREE.Vector3(-0.22, 0.26, 0.02), new THREE.Vector3(0.22, 0.26, 0.02), 0.014, chromeMat, trackGeo);
  const gripL = makeTube(new THREE.Vector3(-0.22, 0.26, 0.02), new THREE.Vector3(-0.32, 0.24, 0.14), 0.018, leatherMat, trackGeo);
  const gripR = makeTube(new THREE.Vector3(0.22, 0.26, 0.02), new THREE.Vector3(0.32, 0.24, 0.14), 0.018, leatherMat, trackGeo);
  forkPivot.add(barCenter, gripL, gripR);

  // Shiny brass bell on right handlebar
  const bellCap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.032, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55)), brassMat);
  bellCap.position.set(0.18, 0.285, 0.02);
  forkPivot.add(bellCap);

  // Woven front wicker basket with flowers
  const basketG = new THREE.Group();
  basketG.position.set(0, 0.08, -0.22);
  const basket = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.34, 0.24, 0.24)), wickerMat);
  basket.castShadow = true;
  basketG.add(basket);
  const bouquetColors = [0xe86c5a, 0xf2c84b, 0x4ca172];
  bouquetColors.forEach((col, i) => {
    const fl = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.055, 8, 6)),
      trackMat(new THREE.MeshStandardMaterial({ color: col, roughness: 0.72 }))
    );
    fl.position.set(-0.08 + i * 0.08, 0.14, 0.02);
    basketG.add(fl);
  });
  forkPivot.add(basketG);

  // Retro chrome headlight + subtle cone beam (brightens at sunset)
  const lampHousing = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.045, 0.038, 0.09, 12)), chromeMat);
  lampHousing.rotation.x = Math.PI / 2;
  lampHousing.position.set(0, -0.04, -0.35);
  forkPivot.add(lampHousing);
  const lampLens = new THREE.Mesh(trackGeo(new THREE.CircleGeometry(0.042, 12)), headLightMat);
  lampLens.position.set(0, -0.04, -0.396);
  lampLens.rotation.y = Math.PI;
  forkPivot.add(lampLens);

  const headLightCone = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(1.15, 5.2, 16, 1, true)),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xffeeb5,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    )
  );
  headLightCone.rotation.x = -Math.PI / 2 + 0.12;
  headLightCone.position.set(0, -0.34, -3.0);
  forkPivot.add(headLightCone);

  // Articulated Stylized Cyclist Rider
  const riderGroup = new THREE.Group();
  leanPivot.add(riderGroup);

  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 1.03, 0.27);
  riderGroup.add(torsoPivot);

  const hips = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.18, 0.2)), denimMat);
  hips.position.y = 0.05;
  torsoPivot.add(hips);

  const torso = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.34, 0.48, 0.22)), jacketMat);
  torso.position.set(0, 0.34, -0.08);
  torso.rotation.x = 0.36;
  torso.castShadow = true;
  torsoPivot.add(torso);

  // Warm scarf tail fluttering slightly in wind
  const scarfNeck = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.11, 0.036, 8, 16)), scarfMat);
  scarfNeck.rotation.x = Math.PI / 2 + 0.3;
  scarfNeck.position.set(0, 0.56, -0.17);
  torsoPivot.add(scarfNeck);
  const scarfTail = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 0.03, 0.28)), scarfMat);
  scarfTail.position.set(0.06, 0.56, -0.01);
  torsoPivot.add(scarfTail);

  // Head & cycling helmet
  const head = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.145, 14, 12)), skinMat);
  head.position.set(0, 0.72, -0.22);
  head.castShadow = true;
  torsoPivot.add(head);
  const helmet = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.16, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58)), helmetMat);
  helmet.position.set(0, 0.745, -0.22);
  helmet.castShadow = true;
  torsoPivot.add(helmet);
  const visor = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.2, 0.025, 0.09)), frameMat);
  visor.position.set(0, 0.745, -0.37);
  torsoPivot.add(visor);

  // Arms reaching forward to handlebars
  for (const side of [-1, 1]) {
    const arm = makeTube(
      new THREE.Vector3(side * 0.19, 0.52, -0.16),
      new THREE.Vector3(side * 0.26, 0.14, -0.52),
      0.048,
      jacketMat,
      trackGeo
    );
    torsoPivot.add(arm);
    const hand = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.045, 8, 8)), skinMat);
    hand.position.set(side * 0.26, 0.12, -0.53);
    torsoPivot.add(hand);
  }

  // Animated legs pumping with pedals
  const buildLeg = (side: -1 | 1) => {
    const legP = new THREE.Group();
    legP.position.set(side * 0.13, 1.0, 0.23);
    const thigh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.115, 0.36, 0.13)), denimMat);
    thigh.position.set(0, -0.16, -0.08);
    thigh.rotation.x = 0.45;
    thigh.castShadow = true;
    legP.add(thigh);
    const shin = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.095, 0.36, 0.1)), denimMat);
    shin.position.set(0, -0.44, -0.08);
    shin.rotation.x = -0.25;
    shin.castShadow = true;
    legP.add(shin);
    const shoe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.1, 0.08, 0.19)), shoeMat);
    shoe.position.set(0, -0.62, -0.05);
    legP.add(shoe);
    riderGroup.add(legP);
    return legP;
  };
  const leftLegPivot = buildLeg(-1);
  const rightLegPivot = buildLeg(1);

  let wheelAngle = 0;
  let crankAngle = 0;
  let bellBounce = 0;
  let elapsed = 0;

  return {
    root,
    leanPivot,
    forkPivot,
    frontWheel,
    rearWheel,
    crankPivot,
    leftLegPivot,
    rightLegPivot,
    torsoPivot,
    tailLightMat,
    headLightCone,
    bellCap,
    setFrameColor: (colorId: BikeColorId) => {
      const opt = BIKE_COLORS.find((c) => c.id === colorId);
      if (opt) frameMat.color.set(opt.hex);
    },
    setHeadlightGlow: (amount: number) => {
      headLightMat.emissiveIntensity = 0.35 + amount * 1.4;
      (headLightCone.material as THREE.MeshBasicMaterial).opacity = amount * 0.14;
    },
    triggerBellBounce: () => {
      bellBounce = 1.0;
    },
    updateAnimation: (dt, speedMps, steerAngle, rollAngle, isPedaling, isBraking, isSprinting) => {
      elapsed += dt;
      // Rotate wheels cleanly proportional to forward velocity
      const omega = speedMps / wheelRadius;
      wheelAngle -= omega * dt;
      frontWheel.rotation.x = wheelAngle;
      rearWheel.rotation.x = wheelAngle;

      // Steer front fork + subtle rider torso turn
      forkPivot.rotation.y = steerAngle;
      leanPivot.rotation.z = rollAngle;

      // Slight forward dive when braking
      const targetPitch = isBraking && speedMps > 0.5 ? -0.045 : isSprinting ? -0.025 : 0;
      leanPivot.rotation.x = THREE.MathUtils.damp(leanPivot.rotation.x, targetPitch, 9, dt);

      // Crankset pedals when pedaling or slowly moving
      if (isPedaling && speedMps > 0.2) {
        crankAngle -= omega * 0.65 * dt;
      }
      crankPivot.rotation.x = crankAngle;

      // Legs follow crank phase naturally
      const pump = isPedaling && speedMps > 0.2 ? 0.34 : 0.08;
      leftLegPivot.rotation.x = Math.sin(crankAngle) * pump;
      leftLegPivot.position.y = 1.0 + Math.cos(crankAngle) * 0.035;
      rightLegPivot.rotation.x = Math.sin(crankAngle + Math.PI) * pump;
      rightLegPivot.position.y = 1.0 + Math.cos(crankAngle + Math.PI) * 0.035;

      // Rider torso leans subtly into turns and sprint
      const targetTorsoLeanX = isSprinting ? 0.22 : isPedaling ? 0.08 : 0.02;
      torsoPivot.rotation.x = THREE.MathUtils.damp(torsoPivot.rotation.x, targetTorsoLeanX, 6, dt);

      // Scarf flutter increases with speed
      scarfTail.rotation.x = Math.sin(elapsed * (6 + Math.abs(speedMps) * 1.4)) * (0.08 + Math.min(0.28, Math.abs(speedMps) * 0.03));

      // Brake light flares red when braking
      tailLightMat.emissiveIntensity = isBraking ? 2.1 : 0.45;

      // Bell bounce decay
      if (bellBounce > 0) {
        bellBounce = Math.max(0, bellBounce - dt * 5);
        bellCap.position.y = 0.285 + Math.sin(bellBounce * Math.PI * 3) * 0.014 * bellBounce;
      }
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
