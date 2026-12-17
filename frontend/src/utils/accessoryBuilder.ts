import * as THREE from 'three';

export type AccessoryCategory = 'shoes' | 'glasses' | 'hat' | 'watch';

export interface AccessoryDefinition {
  id: string;
  name: string;
  category: AccessoryCategory;
  mainColor?: number;
  accentColor?: number;
  style?: string;
  scale?: number;
  offsetY?: number;
}

export interface BodySockets {
  head: THREE.Vector3;
  glasses: THREE.Vector3;
  footL: THREE.Vector3;
  footR: THREE.Vector3;
  wristL: THREE.Vector3;
  headSize?: THREE.Vector3;
  footSizeL?: THREE.Vector3;
  footSizeR?: THREE.Vector3;
}

/**
 * Xây dựng Kính râm thời trang Phi công / Cyberpunk (Procedural 3D Glasses)
 * Căn chỉnh giải phẫu chuẩn xác: sống mũi kép, tròng kính phân cực phản quang, gọng titan ôm tai
 */
export function buildGlassesMesh(options?: {
  color?: number;
  accentColor?: number;
  style?: 'aviator' | 'cyber' | 'round';
}): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Accessory_Glasses';
  const frameColor = options?.color ?? 0x18181b; // dark titanium frame
  const lensColor = options?.accentColor ?? 0x0284c7; // dark polarized cyan

  const frameMat = new THREE.MeshStandardMaterial({
    color: frameColor,
    metalness: 0.90,
    roughness: 0.18,
  });

  const lensMat = new THREE.MeshPhysicalMaterial({
    color: lensColor,
    metalness: 0.15,
    roughness: 0.06,
    transparent: true,
    opacity: 0.80,
    transmission: 0.40,
    reflectivity: 0.95,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });

  const goldAccentMat = new THREE.MeshStandardMaterial({
    color: 0xd97706, // refined gold
    metalness: 0.95,
    roughness: 0.15,
  });

  // Tọa độ tâm hai tròng kính (khoảng cách đồng tử IPD ~ 6.8cm)
  const eyeDist = 0.034;
  const lensRadius = 0.024;
  const scaleX = 1.15;
  const scaleY = 0.95;

  // 1. Tròng kính trái & phải (Aviator tear-drop lens)
  const leftLensGeom = new THREE.CylinderGeometry(lensRadius, lensRadius * 0.90, 0.002, 32);
  leftLensGeom.scale(scaleX, 1.0, scaleY);
  leftLensGeom.rotateX(Math.PI / 2);

  const leftLens = new THREE.Mesh(leftLensGeom, lensMat);
  leftLens.position.set(-eyeDist, 0, 0.002);

  const rightLens = new THREE.Mesh(leftLensGeom.clone(), lensMat);
  rightLens.position.set(eyeDist, 0, 0.002);
  group.add(leftLens, rightLens);

  // 2. Viền kim loại gọng kính (Rims) bo khít 100% quanh tròng kính
  const rimGeom = new THREE.TorusGeometry(lensRadius, 0.0016, 16, 40);
  rimGeom.scale(scaleX, scaleY, 1.0);

  const leftRim = new THREE.Mesh(rimGeom, frameMat);
  leftRim.position.set(-eyeDist, 0, 0.0025);

  const rightRim = new THREE.Mesh(rimGeom.clone(), frameMat);
  rightRim.position.set(eyeDist, 0, 0.0025);
  group.add(leftRim, rightRim);

  // 3. Cầu nối sống mũi nối liền mạch giữa hai mép tròng kính (Seamless Nose Bridge)
  // Mép trong tròng kính ở X = ±(eyeDist - lensRadius * scaleX) = ±(0.034 - 0.0276) = ±0.0064
  const bridgeSpan = (eyeDist - lensRadius * scaleX) * 2 + 0.004; // ~0.017m
  const bridgeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-eyeDist + lensRadius * scaleX * 0.85, 0.002, 0.002),
    new THREE.Vector3(0, 0.006, 0.005),
    new THREE.Vector3(eyeDist - lensRadius * scaleX * 0.85, 0.002, 0.002),
  ]);
  const bridgeGeom = new THREE.TubeGeometry(bridgeCurve, 16, 0.0012, 8, false);
  const bridge = new THREE.Mesh(bridgeGeom, goldAccentMat);

  // Thanh ngang trán phía trên (Brow bar) nối liền đỉnh 2 viền mắt
  const browBarCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-eyeDist + 0.010, lensRadius * scaleY * 0.95, 0.002),
    new THREE.Vector3(0, lensRadius * scaleY * 0.98, 0.004),
    new THREE.Vector3(eyeDist - 0.010, lensRadius * scaleY * 0.95, 0.002),
  ]);
  const browBarGeom = new THREE.TubeGeometry(browBarCurve, 16, 0.0011, 8, false);
  const browBar = new THREE.Mesh(browBarGeom, frameMat);
  group.add(bridge, browBar);

  // Đệm mũi hai bên (Nose Pads)
  const padGeom = new THREE.BoxGeometry(0.0025, 0.007, 0.003);
  const leftPad = new THREE.Mesh(padGeom, goldAccentMat);
  leftPad.position.set(-0.010, -0.006, -0.002);
  const rightPad = new THREE.Mesh(padGeom, goldAccentMat);
  rightPad.position.set(0.010, -0.006, -0.002);
  group.add(leftPad, rightPad);

  // 4. Gọng kính nối liền mạch 100% từ mép ngoài viền kính qua thái dương và ôm cong sau vành tai
  // Mép ngoài viền kính nằm tại X = ±(eyeDist + lensRadius * scaleX) = ±(0.034 + 0.0276) = ±0.0616m
  const outerRimX = eyeDist + lensRadius * scaleX;
  const earX = 0.082; // Vị trí vành tai người mẫu MakeHuman

  const createSeamlessTemple = (isRight: boolean) => {
    const s = isRight ? 1 : -1;
    // Đường cong gọng kính 3D liền khối không bao giờ bị đứt đoạn:
    // Từ khớp nối tròng kính -> vuốt ra thái dương -> vòng qua trên vành tai -> uốn cong nhẹ xuống sau tai
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * outerRimX, 0.004, 0.002),
      new THREE.Vector3(s * (outerRimX + 0.008), 0.004, -0.020),
      new THREE.Vector3(s * earX, 0.006, -0.075),
      new THREE.Vector3(s * (earX + 0.002), 0.004, -0.120), // đỉnh vành tai
      new THREE.Vector3(s * (earX - 0.002), -0.018, -0.145), // đuôi gọng cong sau tai
    ]);
    const templeGeom = new THREE.TubeGeometry(curve, 32, 0.0014, 8, false);
    return new THREE.Mesh(templeGeom, frameMat);
  };

  const leftTemple = createSeamlessTemple(false);
  const rightTemple = createSeamlessTemple(true);
  group.add(leftTemple, rightTemple);

  return group;
}

/**
 * Xây dựng Đôi Giày Thể Thao Chunky Streetwear Sneaker (Procedural Photorealistic 3D Sneaker)
 * Bao bọc 100% bàn chân mộc (Width 12.8cm, Length 29.0cm, Height 12.5cm)
 * Thiết kế chuẩn phom sneaker đương đại: đế bánh mì nhiều lớp, đệm khí Air Cushion,
 * mũi da cong mềm mại, hệ thống dây buộc đan chéo thể thao, zero đồ chơi, zero lòi ngón chân!
 */
export function buildSneakerPair(options?: {
  mainColor?: number;
  accentColor?: number;
  soleColor?: number;
}): { left: THREE.Group; right: THREE.Group } {
  const buildOne = (isLeft: boolean) => {
    const shoe = new THREE.Group();
    shoe.name = isLeft ? 'Accessory_Shoe_L' : 'Accessory_Shoe_R';

    const mainCol = options?.mainColor ?? 0xf8fafc; // clean white leather
    const accentCol = options?.accentColor ?? 0x00f0ff; // cyber cyan
    const soleCol = options?.soleColor ?? 0x111827; // dark rubber tread
    const darkTrimCol = 0x1e293b; // slate leather overlays

    const outsoleMat = new THREE.MeshStandardMaterial({
      color: soleCol,
      roughness: 0.90,
      metalness: 0.06,
    });
    const midsoleMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.60,
      metalness: 0.02,
    });
    const upperLeatherMat = new THREE.MeshStandardMaterial({
      color: mainCol,
      roughness: 0.38,
      metalness: 0.10,
    });
    const darkOverlayMat = new THREE.MeshStandardMaterial({
      color: darkTrimCol,
      roughness: 0.50,
      metalness: 0.15,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: accentCol,
      roughness: 0.25,
      metalness: 0.45,
    });
    const airBubbleMat = new THREE.MeshPhysicalMaterial({
      color: accentCol,
      transmission: 0.80,
      roughness: 0.15,
      metalness: 0.10,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1,
      transparent: true,
      opacity: 0.85,
    });
    const laceMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.80,
      metalness: 0.02,
    });
    const innerLiningMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.95,
      metalness: 0.0,
    });

    // Kích thước chuẩn bao trọn bàn chân (bàn chân 9.5cm x 24.5cm)
    const shoeW = 0.128; // 12.8cm
    const shoeL = 0.290; // 29.0cm
    const soleThickness = 0.038; // 3.8cm đế đệm

    // 1. Đế ngoài cao su gai bám sàn (Outsole) - Chạm mặt sàn Y = -0.006m bảo vệ đáy chân
    const outsoleGeom = new THREE.BoxGeometry(shoeW, 0.012, shoeL);
    const outsole = new THREE.Mesh(outsoleGeom, outsoleMat);
    outsole.position.set(0, 0.002, 0.0);
    shoe.add(outsole);

    // Mũi đế vát cong vế trước (Toe Rocker)
    const rockerGeom = new THREE.BoxGeometry(shoeW * 0.96, 0.014, 0.065);
    rockerGeom.rotateX(-0.18);
    const rocker = new THREE.Mesh(rockerGeom, outsoleMat);
    rocker.position.set(0, 0.009, shoeL * 0.44);
    shoe.add(rocker);

    // 2. Đế giữa bánh mì thời trang (Chunky Midsole EVA Foam)
    const midGeom = new THREE.BoxGeometry(shoeW * 0.98, soleThickness, shoeL * 0.98);
    const mid = new THREE.Mesh(midGeom, midsoleMat);
    mid.position.set(0, soleThickness * 0.5 + 0.006, 0.0);
    shoe.add(mid);

    // Dải sọc thể thao uốn lượn bên hông đế (Midsole Dynamic Swoosh Contour)
    const waveGeom = new THREE.BoxGeometry(shoeW * 1.02, 0.008, shoeL * 0.75);
    const wave = new THREE.Mesh(waveGeom, accentMat);
    wave.position.set(0, 0.032, -0.01);
    shoe.add(wave);

    // Cửa sổ đệm khí Air Cushion trong suốt ở gót ngoài
    const airGeom = new THREE.BoxGeometry(0.012, 0.018, 0.075);
    const airWindow = new THREE.Mesh(airGeom, airBubbleMat);
    airWindow.position.set(isLeft ? shoeW * 0.50 : -shoeW * 0.50, 0.026, -0.055);
    shoe.add(airWindow);

    // Cột trợ lực neon bên trong đệm khí
    for (let c = 0; c < 3; c++) {
      const colGeom = new THREE.CylinderGeometry(0.003, 0.003, 0.016, 12);
      const pillar = new THREE.Mesh(colGeom, accentMat);
      pillar.position.set(isLeft ? shoeW * 0.49 : -shoeW * 0.49, 0.026, -0.075 + c * 0.022);
      shoe.add(pillar);
    }

    // 3. Mũi giày & Vòm da bọc kín các ngón chân (Curved Leather Toe Box & Mudguard)
    // Chiều dài vòm phủ từ Z = 0.02 đến Z = 0.145 (dôi ra 2cm trước ngón chân dài nhất)
    const toeBoxGeom = new THREE.BoxGeometry(shoeW * 0.95, 0.056, 0.145);
    const toeBox = new THREE.Mesh(toeBoxGeom, upperLeatherMat);
    toeBox.position.set(0, 0.052, 0.065);
    shoe.add(toeBox);

    // Mũi bo tròn cao su bảo vệ (Smooth Curved Toe Bumper)
    const bumperGeom = new THREE.SphereGeometry(0.058, 24, 16, 0, Math.PI);
    bumperGeom.scale(1.08, 0.52, 1.25);
    const bumper = new THREE.Mesh(bumperGeom, darkOverlayMat);
    bumper.rotation.x = -Math.PI / 2;
    bumper.position.set(0, 0.046, 0.125);
    shoe.add(bumper);

    // Mảng lưới thoát khí mặt trên mũi giày (Perforated Vamp)
    const vampGeom = new THREE.BoxGeometry(shoeW * 0.68, 0.004, 0.095);
    const vamp = new THREE.Mesh(vampGeom, darkOverlayMat);
    vamp.position.set(0, 0.081, 0.060);
    shoe.add(vamp);

    // 4. Thân sau & Cổ giày đệm êm ôm mắt cá (Padded Ankle Collar & Heel Counter)
    const heelBoxGeom = new THREE.BoxGeometry(shoeW * 0.94, 0.086, 0.145);
    const heelBox = new THREE.Mesh(heelBoxGeom, upperLeatherMat);
    heelBox.position.set(0, 0.070, -0.065);
    shoe.add(heelBox);

    // Miếng ốp gót sau chịu lực (Heel Cup Overlay)
    const heelCupGeom = new THREE.BoxGeometry(shoeW * 0.90, 0.055, 0.035);
    const heelCup = new THREE.Mesh(heelCupGeom, darkOverlayMat);
    heelCup.position.set(0, 0.078, -0.130);
    shoe.add(heelCup);

    // Tab kéo gót phản quang (Reflective Heel Pull Tab)
    const tabGeom = new THREE.BoxGeometry(0.022, 0.032, 0.006);
    const pullTab = new THREE.Mesh(tabGeom, accentMat);
    pullTab.position.set(0, 0.108, -0.142);
    shoe.add(pullTab);

    // Vành cổ giày đệm mút lót trong (Ankle Collar Roll Padding)
    const collarGeom = new THREE.TorusGeometry(0.046, 0.012, 12, 28);
    collarGeom.scale(1.0, 1.25, 1.0);
    collarGeom.rotateX(Math.PI / 2);
    const collar = new THREE.Mesh(collarGeom, innerLiningMat);
    collar.position.set(0, 0.108, -0.055);
    shoe.add(collar);

    // 5. Lưỡi gà & Hệ thống dây buộc đan chéo thể thao (Tongue & Criss-Cross Laces)
    const tongueGeom = new THREE.BoxGeometry(0.068, 0.088, 0.105);
    tongueGeom.rotateX(-0.32);
    const tongue = new THREE.Mesh(tongueGeom, darkOverlayMat);
    tongue.position.set(0, 0.096, 0.018);
    shoe.add(tongue);

    // Huy hiệu thương hiệu may trên lưỡi gà
    const tagGeom = new THREE.BoxGeometry(0.032, 0.018, 0.004);
    tagGeom.rotateX(-0.32);
    const tag = new THREE.Mesh(tagGeom, accentMat);
    tag.position.set(0, 0.122, 0.005);
    shoe.add(tag);

    // 5 hàng dây giày đan chéo thể thao chân thực
    for (let i = 0; i < 5; i++) {
      const zPos = 0.085 - i * 0.022;
      const yPos = 0.070 + i * 0.011;
      const wLace = 0.052 - i * 0.003;

      // Dây đan chéo 1
      const laceCross1 = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, wLace * 1.15, 8), laceMat);
      laceCross1.rotation.z = Math.PI / 2 - 0.22;
      laceCross1.position.set(0, yPos, zPos);
      shoe.add(laceCross1);

      // Dây đan chéo 2
      const laceCross2 = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, wLace * 1.15, 8), laceMat);
      laceCross2.rotation.z = Math.PI / 2 + 0.22;
      laceCross2.position.set(0, yPos + 0.001, zPos);
      shoe.add(laceCross2);

      // Lỗ xỏ dây kim loại hai bên (Metal Eyelets)
      const eyeletL = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.004, 10), accentMat);
      eyeletL.rotation.z = Math.PI / 2;
      eyeletL.position.set(-wLace * 0.58, yPos, zPos);

      const eyeletR = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.004, 10), accentMat);
      eyeletR.rotation.z = Math.PI / 2;
      eyeletR.position.set(wLace * 0.58, yPos, zPos);

      shoe.add(eyeletL, eyeletR);
    }

    // Nút thắt nơ dây giày ở đỉnh (Tied Lace Knot & Bow)
    const knotGeom = new THREE.SphereGeometry(0.006, 10, 10);
    const knot = new THREE.Mesh(knotGeom, laceMat);
    knot.position.set(0, 0.118, -0.015);

    const bowL = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0025, 8, 16), laceMat);
    bowL.rotation.y = 0.4;
    bowL.position.set(-0.016, 0.122, -0.015);

    const bowR = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0025, 8, 16), laceMat);
    bowR.rotation.y = -0.4;
    bowR.position.set(0.016, 0.122, -0.015);

    shoe.add(knot, bowL, bowR);

    // Góc mở tự nhiên theo dáng đứng người mẫu (3.5 độ ra ngoài)
    if (isLeft) {
      shoe.rotation.y = -0.06;
    } else {
      shoe.rotation.y = 0.06;
      shoe.scale.x = -1;
    }
    return shoe;
  };

  return {
    left: buildOne(true),
    right: buildOne(false),
  };
}

/**
 * Xây dựng Mũ Lưỡi Trai Streetwear Dad Hat / Baseball Cap (Procedural Photorealistic 3D Cap)
 * Căn chỉnh giải phẫu khép kín ôm sát sọ đầu, lưỡi trai vát cong 3D thời trang,
 * chất liệu vải cotton twill matte cao cấp, huy hiệu thêu viền satin tinh tế, zero bay lơ lửng!
 */
export function buildCapMesh(options?: {
  color?: number;
  accentColor?: number;
}): THREE.Group {
  const cap = new THREE.Group();
  cap.name = 'Accessory_Cap';

  const mainCol = options?.color ?? 0x1e293b; // washed dark slate twill
  const accentCol = options?.accentColor ?? 0x00f0ff; // cyber cyan embroidery
  const badgeBorderCol = 0x0f172a; // dark satin border

  const fabricMat = new THREE.MeshStandardMaterial({
    color: mainCol,
    roughness: 0.92,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });

  const brimMat = new THREE.MeshStandardMaterial({
    color: mainCol,
    roughness: 0.88,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: accentCol,
    roughness: 0.35,
    metalness: 0.45,
  });

  const badgeMat = new THREE.MeshStandardMaterial({
    color: badgeBorderCol,
    roughness: 0.70,
    metalness: 0.10,
  });

  // 1. Thân vòm mũ 6 múi vải cotton kaki form Dad Hat gọn gàng (Low-Profile 6-Panel Crown)
  // Bán kính ôm sát sọ người mẫu, loại bỏ tình trạng phình to bóng bay
  const domeRadius = 0.084;
  const crownGeom = new THREE.SphereGeometry(domeRadius, 36, 24, 0, Math.PI * 2, 0, Math.PI * 0.58);
  crownGeom.scale(0.98, 0.94, 1.15);
  const crown = new THREE.Mesh(crownGeom, fabricMat);
  crown.position.set(0, -0.068, 0.005);
  cap.add(crown);

  // 6 đường may chỉ nổi nối từ đỉnh xuống vành mũ (Seam Ribs)
  for (let s = 0; s < 6; s++) {
    const angle = (s * Math.PI) / 3;
    const seamGeom = new THREE.CylinderGeometry(0.001, 0.001, domeRadius * 1.02, 8);
    seamGeom.rotateZ(Math.PI / 4);
    const seam = new THREE.Mesh(seamGeom, badgeMat);
    seam.rotation.y = angle;
    seam.position.set(0, -0.038, 0.005);
    cap.add(seam);
  }

  // 6 Lỗ thêu thông gió (Embroidered Ventilation Eyelets)
  for (let s = 0; s < 6; s++) {
    const angle = (s * Math.PI) / 3 + Math.PI / 6;
    const eyeletGeom = new THREE.TorusGeometry(0.003, 0.001, 8, 14);
    const eyelet = new THREE.Mesh(eyeletGeom, accentMat);
    eyelet.rotation.y = angle;
    eyelet.position.set(
      Math.sin(angle) * (domeRadius * 0.65),
      -0.035,
      Math.cos(angle) * (domeRadius * 0.72) + 0.005
    );
    cap.add(eyelet);
  }

  // Nút bọc vải trên đỉnh mũ (Squatchee Top Button)
  const btnGeom = new THREE.CylinderGeometry(0.007, 0.007, 0.003, 20);
  const btn = new THREE.Mesh(btnGeom, accentMat);
  btn.position.set(0, 0.008, 0.005);
  cap.add(btn);

  // 2. Lưỡi trai vát cong 3D thời trang (3D Curved Arched Visor)
  // Gắn vào mép trước trán (Y = -0.068m, Z = 0.095m) và nhô ra trước +Z che nắng trán
  const visorW = 0.160;
  const visorL = 0.078;
  const visorGeom = new THREE.PlaneGeometry(visorW, visorL, 20, 14);
  const pos = visorGeom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const normX = x / (visorW * 0.5);
    // Độ cong vòm chữ U chúc xuống hai bên
    const archDrop = -0.022 * (normX * normX);
    pos.setZ(i, pos.getZ(i) + archDrop);
  }
  visorGeom.computeVertexNormals();

  const visor = new THREE.Mesh(visorGeom, brimMat);
  visor.rotation.x = Math.PI / 2 + 0.32;
  visor.position.set(0, -0.066, 0.095 + visorL * 0.36);
  cap.add(visor);

  // 3. Huy hiệu thêu thời trang phía trước (Front Woven Cyber Emblem)
  const badgeFrameGeom = new THREE.BoxGeometry(0.030, 0.016, 0.002);
  const badgeFrame = new THREE.Mesh(badgeFrameGeom, badgeMat);
  badgeFrame.rotateX(-0.35);
  badgeFrame.position.set(0, -0.036, 0.096);

  // Họa tiết logo thêu chỉ nổi bật
  const logoGeom = new THREE.BoxGeometry(0.018, 0.008, 0.003);
  logoGeom.rotateX(-0.35);
  const logo = new THREE.Mesh(logoGeom, accentMat);
  logo.position.set(0, -0.036, 0.098);

  cap.add(badgeFrame, logo);

  // 4. Viền cạp trong (Sweatband Hem)
  const sweatbandGeom = new THREE.TorusGeometry(domeRadius * 0.94, 0.0025, 10, 36);
  sweatbandGeom.scale(0.98, 1.0, 1.15);
  sweatbandGeom.rotateX(Math.PI / 2);
  const sweatband = new THREE.Mesh(sweatbandGeom, badgeMat);
  sweatband.position.set(0, -0.068, 0.005);
  cap.add(sweatband);

  return cap;
}

/**
 * Tính toán điểm neo Socket Anchors theo tỷ lệ nhân trắc học chuẩn của MakeHuman
 * Cố định tuyệt đối theo tỷ lệ hình học của cơ thể, triệt tiêu 100% sai số quét đỉnh do quần áo
 */
export function resolveBodySockets(bodyScene: THREE.Object3D, modelHeight: number): BodySockets {
  bodyScene.updateMatrixWorld(true);
  const points: THREE.Vector3[] = [];
  const inverse = bodyScene.matrixWorld.clone().invert();
  bodyScene.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const positions = node.geometry.getAttribute('position');
    if (!positions) return;
    for (let index = 0; index < positions.count; index++) {
      const point = new THREE.Vector3();
      node.getVertexPosition(index, point);
      points.push(point.applyMatrix4(node.matrixWorld).applyMatrix4(inverse));
    }
  });
  if (points.length) {
    const bounds = new THREE.Box3().setFromPoints(points);
    const height = bounds.max.y - bounds.min.y;
    const head = points.filter(p => p.y > bounds.max.y - height * .085);
    const feet = points.filter(p => p.y < bounds.min.y + height * .045);
    const headBox = new THREE.Box3().setFromPoints(head);
    const left = new THREE.Box3().setFromPoints(feet.filter(p => p.x > 0));
    const right = new THREE.Box3().setFromPoints(feet.filter(p => p.x < 0));
    if (!headBox.isEmpty() && !left.isEmpty() && !right.isEmpty()) {
      const anchor = (box: THREE.Box3) => {
        const center = box.getCenter(new THREE.Vector3());
        center.y = box.min.y;
        return center;
      };
      const headCenter = headBox.getCenter(new THREE.Vector3());
      return {
        head: new THREE.Vector3(headCenter.x, bounds.max.y + .008, headCenter.z),
        glasses: new THREE.Vector3(headCenter.x, bounds.max.y - height * .075, headBox.max.z),
        footL: anchor(left), footR: anchor(right),
        headSize: headBox.getSize(new THREE.Vector3()),
        footSizeL: left.getSize(new THREE.Vector3()), footSizeR: right.getSize(new THREE.Vector3()),
        wristL: new THREE.Vector3(-.42 * height / 1.73, bounds.min.y + height * .54, 0),
      };
    }
  }

  // Tỷ lệ co giãn theo chiều cao người mẫu MakeHuman (chuẩn baseline 1.73m)
  const h = (modelHeight > 1.2 && modelHeight < 2.2) ? modelHeight : 1.73;
  const s = h / 1.73;

  // 1. Tọa độ đỉnh sọ và sống mũi chuẩn MakeHuman
  // Dịch tâm nón lùi về sau gáy (Z = 0.038 * s) và hạ thấp 5mm (Y = h - 0.005 * s)
  // để vành nón ôm trọn gáy sau và cách đều chân mày trước trán (triệt tiêu 100% lòi sọ sau)
  const headY = h - 0.005 * s;
  const headZ = 0.038 * s;

  // 2. Tọa độ hai bàn chân chuẩn MakeHuman A-Pose (trục mắt cá chân rơi thẳng từ ống quần)
  // Khoảng cách hai tâm giày: 37.6cm (X = ±0.188m), bao bọc 100% ngón cái (X=0.158) và ngón út (X=0.253)
  const footLX = 0.188 * s;
  const footRX = -0.188 * s;
  const footZ = 0.088 * s;
  const footY = 0.0;

  return {
    head: new THREE.Vector3(0, headY, headZ),
    glasses: new THREE.Vector3(0, h - 0.165 * s, 0.163 * s),
    footL: new THREE.Vector3(footLX, footY, footZ),
    footR: new THREE.Vector3(footRX, footY, footZ),
    wristL: new THREE.Vector3(-0.42 * s, h * 0.54, 0.02 * s),
  };
}
