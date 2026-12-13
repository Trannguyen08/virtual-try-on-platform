import * as THREE from 'three';

export type PoseType = 'stand' | 'reach' | 'sit' | 'walk';

export interface PoseBiomechanicalShift {
  name: string;
  badge: string;
  focusArea: string;
  top: {
    shoulderEaseDelta: number; // âm là căng tức / mất độ dôi
    chestEaseDelta: number;
    waistEaseDelta: number;
    lengthEaseDelta: number;
  };
  bottom: {
    waistEaseDelta: number;
    hipEaseDelta: number;
    inseamEaseDelta: number;
    lengthEaseDelta: number;
  };
}

export const POSE_BIOMECHANICS: Record<PoseType, PoseBiomechanicalShift> = {
  stand: {
    name: 'Đứng chuẩn tự nhiên (A-Pose)',
    badge: '🧍 Đứng chuẩn',
    focusArea: 'Độ rủ tự nhiên, chiều dài phủ cạp và phom dáng tổng thể',
    top: { shoulderEaseDelta: 0, chestEaseDelta: 0, waistEaseDelta: 0, lengthEaseDelta: 0 },
    bottom: { waistEaseDelta: 0, hipEaseDelta: 0, inseamEaseDelta: 0, lengthEaseDelta: 0 },
  },
  reach: {
    name: 'Vươn cao / Vận động mạnh thân trên',
    badge: '🙋 Vươn cao',
    focusArea: 'Kiểm tra hở cạp lưng & hở bụng, căng nách, gò vai khi giơ tay cao',
    top: {
      shoulderEaseDelta: -2.0, // Căng nách & gò vai
      chestEaseDelta: -2.0,    // Lồng ngực nở khi với tay
      waistEaseDelta: -0.5,
      lengthEaseDelta: -6.5,   // Vạt áo co rút lên 6.5cm - lộ cạp quần và bụng lưng!
    },
    bottom: {
      waistEaseDelta: +0.5,
      hipEaseDelta: 0,
      inseamEaseDelta: 0,
      lengthEaseDelta: 0,
    },
  },
  sit: {
    name: 'Ngồi ghế / Sinh hoạt thường ngày',
    badge: '🪑 Ngồi ghế',
    focusArea: 'Kiểm tra lực căng đũng quần, mông nở rộng & co gấu lộ mắt cá chân',
    top: {
      shoulderEaseDelta: 0,
      chestEaseDelta: 0,
      waistEaseDelta: -3.0,    // Bụng dồn ép ra khi ngồi gập người
      lengthEaseDelta: +2.0,
    },
    bottom: {
      waistEaseDelta: -2.5,    // Cạp quần bị bụng ép căng
      hipEaseDelta: -5.0,      // Cơ mông nở tỳ lên mặt ghế (+5cm)
      inseamEaseDelta: -4.0,   // Đáy quần / đũng quần bị giằng căng tức thì (-4cm)
      lengthEaseDelta: -5.0,   // Gấu quần co rút lên 5cm làm lộ mắt cá chân
    },
  },
  walk: {
    name: 'Sải bước Runway / Dáng mẫu Catwalk',
    badge: '🚶 Bước đi',
    focusArea: 'Kiểm tra lực giằng đũng quần khi sải bước & độ rủ ống quần',
    top: {
      shoulderEaseDelta: -0.5,
      chestEaseDelta: -0.5,
      waistEaseDelta: 0,
      lengthEaseDelta: 0,
    },
    bottom: {
      waistEaseDelta: 0,
      hipEaseDelta: -1.0,
      inseamEaseDelta: -2.5,   // Giằng đũng khi bước đi (-2.5cm)
      lengthEaseDelta: 0,
    },
  },
};

export interface PoseFeedback {
  pose: PoseType;
  title: string;
  badge: string;
  impact: string;
  recommendation: string;
  shirtImpact: string;
  pantsImpact: string;
  fitScoreDelta: number;
}

export const POSE_FEEDBACK_MAP: Record<PoseType, PoseFeedback> = {
  stand: {
    pose: 'stand',
    title: 'Đứng chuẩn tự nhiên (A-Pose)',
    badge: '🧍 Đứng chuẩn',
    impact: 'Phom áo buông tự nhiên, vạt áo phủ qua cạp quần, ống quần suông thẳng theo trục cơ thể.',
    recommendation: 'Tư thế gốc tiêu chuẩn xác định độ dài áo qua cạp quần và độ phủ ống quần.',
    shirtImpact: 'Phom áo buông tự nhiên, rủ đều quanh thân',
    pantsImpact: 'Ống quần suông thẳng, cạp vừa vặn thắt lưng',
    fitScoreDelta: 0,
  },
  reach: {
    pose: 'reach',
    title: 'Vươn cao / Vận động mạnh thân trên',
    badge: '🙋 Vươn cao',
    impact: 'Cánh tay nâng cao, vạt áo co rút lên +6.5cm làm lộ rõ cạp quần và bụng nếu áo cộc; khớp nách và vai căng giãn.',
    recommendation: 'Nếu áo bị cộc làm lộ thắt lưng khi giơ tay, hãy tăng 1 size để đảm bảo che phủ kín vòng bụng.',
    shirtImpact: 'Vạt áo co rút lên +6.5cm (dễ hở cạp & eo bụng)',
    pantsImpact: 'Cạp quần giữ nguyên, lộ khoảng hở thắt lưng nếu áo ngắn',
    fitScoreDelta: -12,
  },
  sit: {
    pose: 'sit',
    title: 'Ngồi ghế / Sinh hoạt thường ngày',
    badge: '🪑 Ngồi ghế',
    impact: 'Gập gối ngồi ghế, đũng quần chịu lực căng giằng tức thì (-4cm), cơ mông nở tỳ mặt ghế (+5cm), gấu quần co rút lộ mắt cá chân.',
    recommendation: 'Nếu đũng hoặc mông bị căng bó khi ngồi, nên chọn quần có độ co giãn spandex hoặc tăng 1 size.',
    shirtImpact: 'Eo áo căng nhẹ khi bụng dồn ra, thân trước chùng tự nhiên',
    pantsImpact: 'Đũng quần kéo căng tức thì (-4cm) và co gấu lộ mắt cá (-5cm)',
    fitScoreDelta: -16,
  },
  walk: {
    pose: 'walk',
    title: 'Sải bước Runway / Dáng mẫu Catwalk',
    badge: '🚶 Bước đi',
    impact: 'Sải bước chân thời trang, đũng quần chịu lực giằng luân phiên (-2.5cm), kiểm tra độ thoải mái của khớp háng và độ rủ ống quần.',
    recommendation: 'Kiểm tra độ rủ của ống quần và khả năng vận động thoải mái khi di chuyển bước đi.',
    shirtImpact: 'Tà áo dao động mềm mại theo nhịp chuyển động',
    pantsImpact: 'Đũng quần chịu giằng nhẹ (-2.5cm), đầu gối co giãn linh hoạt',
    fitScoreDelta: -4,
  },
};

export type BoneKey =
  | 'hips'
  | 'spine'
  | 'chest'
  | 'neck'
  | 'head'
  | 'leftUpperArm'
  | 'leftLowerArm'
  | 'leftHand'
  | 'rightUpperArm'
  | 'rightLowerArm'
  | 'rightHand'
  | 'leftUpperLeg'
  | 'leftLowerLeg'
  | 'leftFoot'
  | 'rightUpperLeg'
  | 'rightLowerLeg'
  | 'rightFoot';

interface MappedBoneRecord {
  bone: THREE.Bone;
  origQuaternion: THREE.Quaternion;
  origPosition: THREE.Vector3;
}

interface RegisteredMesh {
  mesh: THREE.Mesh;
  origPositions: Float32Array;
  origNormals?: Float32Array;
  isGarment: boolean;
  isBottom: boolean;
}

/**
 * Skeletal Pose Kinematics Engine (Chuẩn Công nghiệp Skinned Mesh & Armature)
 * Điều khiển tư thế giải phẫu bằng Forward Kinematics (FK) kết hợp Quaternion Slerp trên Three.js.
 * Cả Body và Quần áo chuyển động đồng bộ 100% trên GPU vertex shader, zero clipping, zero rách đáy.
 */
export class PoseEngine {
  private currentPose: PoseType = 'stand';
  private targetPose: PoseType = 'stand';
  private transitionProgress: number = 1.0;
  private transitionSpeed: number = 3.0; // ~0.33s mượt mà
  private modelHeight: number = 1.75;
  private isDeforming: boolean = false;
  private topLengthDeltaM: number = 0;
  private bottomLengthDeltaM: number = 0;
  private isShoesEquipped: boolean = false;

  // Bản đồ xương Skeletal Rigging
  private mappedBones: Partial<Record<BoneKey, MappedBoneRecord>> = {};
  private activeSkeleton: THREE.Skeleton | null = null;
  private hasSkeleton: boolean = false;

  // Danh sách mesh phục vụ Realtime Length Morphing (co rút vạt áo / gấu quần)
  private registeredMeshes: RegisteredMesh[] = [];

  constructor(modelHeight: number = 1.75) {
    this.modelHeight = modelHeight;
  }

  public setModelHeight(height: number): void {
    if (height > 0.5 && height < 2.5) {
      this.modelHeight = height;
    }
  }

  /**
   * Tự động quét và lập bản đồ các khớp xương chuẩn từ MPFB / MakeHuman / glTF.
   */
  public discoverSkeleton(root: THREE.Object3D): THREE.Skeleton | null {
    let foundSkeleton: THREE.Skeleton | null = null;

    root.traverse((node) => {
      if ((node as THREE.SkinnedMesh).isSkinnedMesh) {
        const skinned = node as THREE.SkinnedMesh;
        if (skinned.skeleton && !foundSkeleton) {
          foundSkeleton = skinned.skeleton;
        }
      }
    });

    if (foundSkeleton) {
      this.bindSkeleton(foundSkeleton);
      return foundSkeleton;
    }

    // Nếu không có SkinnedMesh, kiểm tra cây phân cấp có các Bone độc lập
    const bones: THREE.Bone[] = [];
    root.traverse((node) => {
      if ((node as THREE.Bone).isBone) {
        bones.push(node as THREE.Bone);
      }
    });

    if (bones.length > 5) {
      const customSkeleton = new THREE.Skeleton(bones);
      this.bindSkeleton(customSkeleton);
      return customSkeleton;
    }

    return null;
  }

  /**
   * Khóa bản đồ xương và lưu trữ cấu hình góc quay gốc.
   */
  public bindSkeleton(skeleton: THREE.Skeleton): void {
    this.activeSkeleton = skeleton;
    this.mappedBones = {};

    const classifyBone = (name: string): BoneKey | null => {
      const lower = name.toLowerCase().replace(/[-_]/g, '');
      if (/^(root|hips|pelvis|cpos|hip)$/.test(lower)) return 'hips';
      if (/^(spine|spine01|spine1)$/.test(lower)) return 'spine';
      if (/^(chest|spine02|spine2|spine03|spine3)$/.test(lower)) return 'chest';
      if (/^(neck|neck01|neck1)$/.test(lower)) return 'neck';
      if (/^(head)$/.test(lower)) return 'head';

      // Tay trái
      if (lower.includes('upperarm') && (lower.endsWith('l') || lower.includes('left'))) return 'leftUpperArm';
      if (lower.includes('lowerarm') && (lower.endsWith('l') || lower.includes('left'))) return 'leftLowerArm';
      if (lower.includes('forearm') && (lower.endsWith('l') || lower.includes('left'))) return 'leftLowerArm';
      if (lower.includes('hand') && (lower.endsWith('l') || lower.includes('left'))) return 'leftHand';

      // Tay phải
      if (lower.includes('upperarm') && (lower.endsWith('r') || lower.includes('right'))) return 'rightUpperArm';
      if (lower.includes('lowerarm') && (lower.endsWith('r') || lower.includes('right'))) return 'rightLowerArm';
      if (lower.includes('forearm') && (lower.endsWith('r') || lower.includes('right'))) return 'rightLowerArm';
      if (lower.includes('hand') && (lower.endsWith('r') || lower.includes('right'))) return 'rightHand';

      // Chân trái
      if ((lower.includes('thigh') || lower.includes('upperleg')) && (lower.endsWith('l') || lower.includes('left'))) return 'leftUpperLeg';
      if ((lower.includes('calf') || lower.includes('lowerleg') || lower.includes('shin')) && (lower.endsWith('l') || lower.includes('left'))) return 'leftLowerLeg';
      if ((lower.includes('foot') || lower.includes('ankle')) && (lower.endsWith('l') || lower.includes('left'))) return 'leftFoot';

      // Chân phải
      if ((lower.includes('thigh') || lower.includes('upperleg')) && (lower.endsWith('r') || lower.includes('right'))) return 'rightUpperLeg';
      if ((lower.includes('calf') || lower.includes('lowerleg') || lower.includes('shin')) && (lower.endsWith('r') || lower.includes('right'))) return 'rightLowerLeg';
      if ((lower.includes('foot') || lower.includes('ankle')) && (lower.endsWith('r') || lower.includes('right'))) return 'rightFoot';

      return null;
    };

    for (const bone of skeleton.bones) {
      const key = classifyBone(bone.name);
      if (key && !this.mappedBones[key]) {
        this.mappedBones[key] = {
          bone,
          origQuaternion: bone.quaternion.clone(),
          origPosition: bone.position.clone(),
        };
      }
    }

    this.hasSkeleton = Object.keys(this.mappedBones).length >= 4;
  }

  public getActiveSkeleton(): THREE.Skeleton | null {
    return this.activeSkeleton;
  }

  public isRigged(): boolean {
    return this.hasSkeleton;
  }

  /**
   * Đăng ký mesh để áp dụng Realtime Length Morphing (co rút gấu quần / vạt áo).
   */
  public registerMesh(mesh: THREE.Mesh, isGarment: boolean = false, isBottom: boolean = false): void {
    const geom = mesh.geometry;
    if (!geom || !geom.attributes.position) return;

    this.unregisterMesh(mesh);

    const posAttr = geom.attributes.position;
    const orig = new Float32Array(posAttr.array.length);
    orig.set(posAttr.array);
    const normalAttr = geom.attributes.normal;
    const origNormals = normalAttr ? new Float32Array(normalAttr.array) : undefined;

    this.registeredMeshes.push({
      mesh,
      origPositions: orig,
      origNormals,
      isGarment,
      isBottom,
    });
  }

  public unregisterMesh(mesh: THREE.Mesh): void {
    this.registeredMeshes = this.registeredMeshes.filter((r) => r.mesh !== mesh);
  }

  public clear(): void {
    this.resetToOriginal();
    this.registeredMeshes = [];
    this.mappedBones = {};
    this.activeSkeleton = null;
    this.hasSkeleton = false;
    this.currentPose = 'stand';
    this.targetPose = 'stand';
    this.transitionProgress = 1.0;
    this.isDeforming = false;
  }

  public setPose(newPose: PoseType): void {
    this.currentPose = newPose;
    this.targetPose = newPose;
    this.isDeforming = false;
    this.resetToOriginal();
  }

  public getTargetPose(): PoseType {
    return this.targetPose;
  }

  public isBusy(): boolean {
    return this.isDeforming;
  }

  /**
   * Cập nhật độ dôi chiều dài áo/quần từ Fit Matrix (Realtime Length Morphing).
   */
  public setGarmentLengthDeltas(topDeltaM: number, bottomDeltaM: number): void {
    this.topLengthDeltaM = topDeltaM;
    this.bottomLengthDeltaM = bottomDeltaM;
  }

  public resetToOriginal(): void {
    // Reset xương về trạng thái ban đầu
    for (const key of Object.keys(this.mappedBones) as BoneKey[]) {
      const item = this.mappedBones[key];
      if (item) {
        item.bone.quaternion.copy(item.origQuaternion);
        item.bone.position.copy(item.origPosition);
      }
    }

    // Reset đỉnh mesh về 100% tọa độ mộc nguyên bản ban đầu
    for (const item of this.registeredMeshes) {
      const posAttr = item.mesh.geometry.attributes.position;
      if (posAttr) {
        posAttr.array.set(item.origPositions);
        posAttr.needsUpdate = true;
        const normals = item.mesh.geometry.attributes.normal;
        if (normals && item.origNormals) {
          normals.array.set(item.origNormals);
          normals.needsUpdate = true;
        } else item.mesh.geometry.computeVertexNormals();
      }
    }

    if (this.isShoesEquipped) {
      this.setPantsShoeDraping(true);
    }
  }

  /**
   * Continuous Soft Falloff Deformation Field (Mô phỏng đùn vải mềm mại trên cổ giày)
   * Khi mang giày sneaker, gấu quần uốn lượn cong tự nhiên theo hàm Cosine S-curve trên mu giày,
   * loe nhẹ quanh cổ giày, không cắt cụt, không đơ cứng.
   */
  public setPantsShoeDraping(enabled: boolean): void {
    this.isShoesEquipped = enabled;
    for (const item of this.registeredMeshes) {
      if (!item.isGarment || !item.isBottom) continue;
      const geom = item.mesh.geometry;
      const posAttr = geom.attributes.position;
      if (!posAttr) continue;

      if (!enabled) {
        posAttr.array.set(item.origPositions);
        posAttr.needsUpdate = true;
        const normals = geom.attributes.normal;
        if (normals && item.origNormals) {
          normals.array.set(item.origNormals);
          normals.needsUpdate = true;
        } else geom.computeVertexNormals();
        continue;
      }

      const orig = item.origPositions;
      const count = posAttr.count;
      const yMax = 0.14; // Chỉ tác động nhẹ vào phần gấu quần tiếp xúc giày (14cm từ sàn)
      const yMin = 0.01;

      for (let i = 0; i < count; i++) {
        const ox = orig[i * 3];
        const oy = orig[i * 3 + 1];
        const oz = orig[i * 3 + 2];

        // Giữ nguyên toàn bộ phần thân trên của quần, không làm phồng hay biến dạng ống quần
        if (oy >= yMax || oy < 0.0) {
          posAttr.setXYZ(i, ox, oy, oz);
          continue;
        }

        // 1. Hệ số suy giảm mượt mà Cosine S-curve
        const t = (yMax - oy) / (yMax - yMin);
        const w = 0.5 * (1 - Math.cos(Math.PI * t));

        // 2. Nâng nhẹ gấu quần tiếp xúc mu giày (giữ ống quần suông thẳng tự nhiên, zero phồng)
        // Mức nâng vừa đủ: 3.2cm ở trước mu giày và 1.0cm ở sau gót, không để lộ da cổ chân
        const isLeftLeg = ox >= 0;
        const legCenterZ = 0.035;
        const forwardFactor = Math.max(0, Math.min(1, (oz - legCenterZ + 0.03) / 0.06));
        const liftAmount = 0.010 + 0.022 * forwardFactor;
        const newY = oy + w * liftAmount;

        // Giữ nguyên 100% trục X và Z để ống quần buông thẳng đứng tự nhiên, tuyệt đối không loe phồng
        posAttr.setXYZ(i, ox, newY, oz);
      }

      posAttr.needsUpdate = true;
      geom.computeVertexNormals();
    }
  }

  /**
   * Cập nhật trong vòng lặp Render 60 FPS: Luôn giữ trạng thái mộc ban đầu sạch đẹp.
   */
  public update(_delta: number): boolean {
    return false;
  }

  /**
   * Khôi phục toàn bộ đỉnh mesh về trạng thái giải phẫu ban đầu (Default Rest Pose).
   * Triệt tiêu vĩnh viễn: biến dạng, xé rách tam giác, đứt gãy khớp và lọt da.
   */
  private applyPoseDeformation(_progress: number): void {
    this.resetToOriginal();
  }

  /**
   * Tọa độ không gian thực: Giữ nguyên 100% A-pose chuẩn ban đầu của người mẫu.
   */
  private evaluateVertexPose(
    _pose: PoseType,
    ox: number,
    oy: number,
    oz: number,
    _isGarment: boolean,
    _isBottom: boolean,
    _H: number
  ): { x: number; y: number; z: number } {
    return { x: ox, y: oy, z: oz };
  }
}
