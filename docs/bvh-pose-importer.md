# BVH Pose Importer — technical notes

## Scope of the first prototype
- Import a BVH file through Shot Generator's existing Electron file dialog.
- Parse the hierarchy, channel declaration, frame rate and frame values.
- Let the user choose a frame and convert rotations into Storyboarder's existing character skeleton state.
- Save the resulting pose using the existing local pose preset storage.
- No live playback, no animation timeline, no external rig or geometry import.

## Existing integration points verified in Storyboarder 3.0
- `PosePresetsInspector/index.js`: selected character, createPosePreset, updateObject, presetsStorage.
- `PosePresetInspectorItem.js`: selecting a preset applies `preset.state.skeleton` to the scene object.
- `Three/Character.js`: applies `sceneObject.skeleton[boneName].rotation` as Euler XYZ rotations.
- `presetsStorage.js`: persists custom poses in the userData presets directory.

## Critical retargeting constraint
The BVH file defines rotations relative to each BVH joint's local coordinate basis. The target model also has its own rest-pose basis. Copying Euler channel values directly is incorrect in general. The correct conversion must:
1. Build a THREE.Bone hierarchy from BVH offsets.
2. Evaluate BVH local transforms for the selected frame using the declared channel order.
3. Evaluate the BVH rest pose and target model rest pose.
4. Calculate delta quaternions in a consistent coordinate basis.
5. Apply deltas to target bones and store target Euler rotations in the exact convention used by Storyboarder.

The initial parser intentionally preserves each joint's channel order and raw frame values. It does not yet claim to perform retargeting. The next implementation step is the mapper and reference-pose calibration against the adult-female/adult-male built-in rigs.

## Data ownership and privacy
The first importer should save pose presets locally through `presetsStorage.savePosePresets`. Do not reuse the existing pose-harvesting HTTP POST in the current Add Pose handler; BVH imports should not transmit skeleton data to Storyboarder's pose service.

## Tests
A parser fixture verifies hierarchy parsing, channel order, frame count and per-frame rotation extraction. Further tests must cover arbitrary channel order, missing/extra joints, axis conversion and rest-pose calibration.
