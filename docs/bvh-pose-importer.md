# BVH Pose Importer — technical notes

## Scope of the first prototype
- Import a BVH file through Shot Generator's existing Electron file dialog.
- Parse the hierarchy, ordered channels, frame rate and frame values.
- Let the user choose a frame and convert rotations into Storyboarder's existing character skeleton state.
- Save the resulting pose using the existing local pose preset storage.
- No live playback, no animation timeline, no external rig or geometry import.

## Existing integration points verified in Storyboarder 3.0
- `PosePresetsInspector/index.js`: selected character, createPosePreset, updateObject, presetsStorage.
- `PosePresetInspectorItem.js`: selecting a preset applies `preset.state.skeleton` to the scene object.
- `Three/Character.js`: applies `sceneObject.skeleton[boneName].rotation` as Euler XYZ rotations.
- `presetsStorage.js`: persists custom poses in the userData presets directory.

## First real-world source inspected

The supplied `PoseDoll_20261117_145130.bvh` was parsed structurally without adding the user file to the repository:
- 52 named joints, including shoulder, hand, finger, leg and toe joints.
- 159 motion channels.
- One frame at approximately 30 FPS.
- Root channels: XYZ position plus ZXY rotation.
- Other joints: ZXY rotation channels.
- Joint names are unprefixed Mixamo-style names (for example `Hips`, `LeftArm`, `LeftHandThumb1`).

Root translation is intentionally ignored by the pose importer so that the character remains at its existing Shot Generator scene position. Root rotation is retained.

## Retargeting boundary
The MVP targets Mixamo-style BVH joint names against the built-in Shot Generator rig. The mapper strips a Mixamo namespace and matches names case-insensitively. It respects each BVH joint's declared rotation channel order, converts the result to a quaternion, then applies the rotation delta on top of the target bone's rest rotation.

This is not a universal retargeter. It assumes compatible local bone axes and joint semantics. Differences in coordinate conventions, rest-pose axes, or non-Mixamo skeleton structures will require a calibration UI and additional axis/basis correction.

Root translation channels are intentionally ignored so the selected character stays in its current Shot Generator scene position. Root rotation is retained.

## Data ownership and privacy
The importer saves pose presets locally through `presetsStorage.savePosePresets`. It must not reuse the existing pose-harvesting HTTP POST in the manual Add Pose handler; BVH imports should not transmit skeleton data to Storyboarder's pose service.

## Tests
Parser tests cover hierarchy, channel order, frame indexing and target rest-rotation preservation. Further tests should cover missing/extra joints, axis conversion and rest-pose calibration.
