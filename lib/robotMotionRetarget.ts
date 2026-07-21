import {
  VRM,
  VRMHumanBoneName,
  type VRMHumanBoneName as VRMHumanBoneNameType,
} from "@pixiv/three-vrm";
import * as THREE from "three";
import { retargetClip } from "three/addons/utils/SkeletonUtils.js";
import type { AvatarActionId } from "@/lib/avatarPerformance";

type MotionSource = {
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
};

const ROBOT_TO_VRM_BONES: Array<[VRMHumanBoneNameType, string]> = [
  [VRMHumanBoneName.Hips, "Body"],
  [VRMHumanBoneName.Neck, "Neck"],
  [VRMHumanBoneName.Head, "Head"],
  [VRMHumanBoneName.LeftShoulder, "Shoulder.L"],
  [VRMHumanBoneName.LeftUpperArm, "UpperArm.L"],
  [VRMHumanBoneName.LeftLowerArm, "LowerArm.L"],
  [VRMHumanBoneName.LeftHand, "Hand.L"],
  [VRMHumanBoneName.RightShoulder, "Shoulder.R"],
  [VRMHumanBoneName.RightUpperArm, "UpperArm.R"],
  [VRMHumanBoneName.RightLowerArm, "LowerArm.R"],
  [VRMHumanBoneName.RightHand, "Hand.R"],
  [VRMHumanBoneName.LeftUpperLeg, "UpperLeg.L"],
  [VRMHumanBoneName.LeftLowerLeg, "LowerLeg.L"],
  [VRMHumanBoneName.LeftFoot, "Foot.L"],
  [VRMHumanBoneName.RightUpperLeg, "UpperLeg.R"],
  [VRMHumanBoneName.RightLowerLeg, "LowerLeg.R"],
  [VRMHumanBoneName.RightFoot, "Foot.R"],
  [VRMHumanBoneName.RightThumbMetacarpal, "Thumb.R"],
  [VRMHumanBoneName.RightThumbProximal, "Thumb2.R"],
  [VRMHumanBoneName.RightIndexProximal, "Index.R"],
  [VRMHumanBoneName.RightIndexIntermediate, "Index2.R"],
  [VRMHumanBoneName.RightMiddleProximal, "Middle1.R"],
  [VRMHumanBoneName.RightMiddleIntermediate, "Middle2.R"],
  [VRMHumanBoneName.RightRingProximal, "Ring1.R"],
  [VRMHumanBoneName.RightRingIntermediate, "Ring2.R"],
];

const ACTION_CLIP_NAMES: Partial<Record<AvatarActionId, string>> = {
  wave: "Wave",
  nod_yes: "Yes",
  shake_head_no: "No",
  jump: "Jump",
};

function findSkeleton(root: THREE.Object3D) {
  let skeleton: THREE.Skeleton | null = null;
  root.traverse((object) => {
    if (skeleton) return;
    const mesh = object as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh) skeleton = mesh.skeleton;
  });
  return skeleton;
}

export function retargetRobotMotions(
  source: MotionSource,
  avatar: VRM,
): Partial<Record<AvatarActionId, THREE.AnimationClip>> {
  const sourceSkeleton = findSkeleton(source.scene);
  if (!sourceSkeleton) return {};

  const targetBones: THREE.Bone[] = [];
  const names: Record<string, string> = {};
  for (const [vrmBoneName, robotBoneName] of ROBOT_TO_VRM_BONES) {
    const node = avatar.humanoid.getNormalizedBoneNode(vrmBoneName);
    if (!node) continue;
    targetBones.push(node as THREE.Bone);
    names[node.name] = robotBoneName;
  }
  if (targetBones.length === 0) return {};

  avatar.scene.updateMatrixWorld(true);
  source.scene.updateMatrixWorld(true);
  const targetRestPose = targetBones.map((bone) => ({
    bone,
    position: bone.position.clone(),
    quaternion: bone.quaternion.clone(),
  }));
  const targetSkeleton = new THREE.Skeleton(targetBones);
  const targetHelper = new THREE.SkeletonHelper(targetBones[0]);
  (targetHelper as THREE.SkeletonHelper & { skeleton: THREE.Skeleton }).skeleton =
    targetSkeleton;
  const result: Partial<Record<AvatarActionId, THREE.AnimationClip>> = {};

  for (const [actionId, clipName] of Object.entries(ACTION_CLIP_NAMES) as Array<
    [AvatarActionId, string]
  >) {
    const sourceClip = source.animations.find((clip) => clip.name === clipName);
    if (!sourceClip) continue;

    const rotationOnlySourceClip = new THREE.AnimationClip(
      sourceClip.name,
      sourceClip.duration,
      sourceClip.tracks.filter((track) => track.name.endsWith(".quaternion")),
    );
    const converted = retargetClip(
      targetHelper,
      sourceSkeleton,
      rotationOnlySourceClip,
      {
        names,
        hip: "Body",
        preserveBoneMatrix: false,
        preserveHipPosition: true,
        useFirstFramePosition: true,
        fps: 30,
      },
    );
    converted.name = `companion_${actionId}`;
    converted.tracks = converted.tracks
      .filter((track) => track.name.endsWith(".quaternion"))
      .map((track) => {
        const boneTrack = /^\.bones\[(.+)\]\.quaternion$/.exec(track.name);
        if (boneTrack) track.name = `${boneTrack[1]}.quaternion`;
        return track;
      });
    result[actionId] = converted;
  }

  for (const rest of targetRestPose) {
    rest.bone.position.copy(rest.position);
    rest.bone.quaternion.copy(rest.quaternion);
  }
  targetHelper.dispose();
  avatar.scene.updateMatrixWorld(true);
  return result;
}
