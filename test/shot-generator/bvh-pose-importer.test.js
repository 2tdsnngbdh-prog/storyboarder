require('@babel/register')

const assert = require('assert').strict
const THREE = require('three')
const {
  parseBVH,
  getFrameRotations,
  mapBVHFrameToSkeleton,
  normalizeBVHJointName
} = require('../../src/js/shot-generator/utils/bvh-pose-importer')

const fixture = `HIERARCHY
ROOT Hips {
 OFFSET 0 0 0
 CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation
 JOINT Spine {
  OFFSET 0 1 0
  CHANNELS 3 Zrotation Xrotation Yrotation
  End Site { OFFSET 0 1 0 }
 }
}
MOTION
Frames: 2
Frame Time: 0.0333333
0 0 0 10 20 30 1 2 3
0 0 0 40 50 60 4 5 6
`

describe('BVH pose importer parser', () => {
  it('reads hierarchy, channels, and frame data', () => {
    const parsed = parseBVH(fixture)
    assert.equal(parsed.frameCount, 2)
    assert.equal(parsed.joints.length, 2)
    assert.equal(parsed.frameTime, 0.0333333)
    assert.equal(parsed.joints[1].parent, 'Hips')
  })

  it('respects the rotation channel order', () => {
    const parsed = parseBVH(fixture)
    const rotations = getFrameRotations(parsed, 0)
    const expected = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(
        THREE.Math.degToRad(20),
        THREE.Math.degToRad(30),
        THREE.Math.degToRad(10),
        'ZXY'
      )
    )
    const actual = new THREE.Quaternion(
      rotations.Hips.x, rotations.Hips.y, rotations.Hips.z, rotations.Hips.w
    )
    assert.ok(Math.abs(expected.dot(actual)) > 0.999999)
  })

  it('maps matching joints and preserves the target rest rotation', () => {
    const parsed = parseBVH(fixture)
    const target = new THREE.Bone()
    target.name = 'mixamorig:Hips'
    target.rotation.set(0, THREE.Math.degToRad(15), 0)
    const mapped = mapBVHFrameToSkeleton(parsed, 0, [target])
    const targetPose = mapped['mixamorig:Hips']
    assert.ok(targetPose)
    const actual = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(targetPose.rotation.x, targetPose.rotation.y, targetPose.rotation.z, 'XYZ')
    )
    const expected = target.quaternion.clone().multiply(
      new THREE.Quaternion(
        getFrameRotations(parsed, 0).Hips.x,
        getFrameRotations(parsed, 0).Hips.y,
        getFrameRotations(parsed, 0).Hips.z,
        getFrameRotations(parsed, 0).Hips.w
      )
    )
    assert.ok(Math.abs(expected.dot(actual)) > 0.999999)
  })

  it('normalizes PoseDoll joint names against Mixamo-prefixed target names', () => {
    assert.equal(normalizeBVHJointName('Hips'), normalizeBVHJointName('mixamorig:Hips'))
    assert.equal(normalizeBVHJointName('LeftHandThumb1'), normalizeBVHJointName('mixamorigLeftHandThumb1'))
  })

  it('rejects invalid frame indices', () => {
    const parsed = parseBVH(fixture)
    assert.throws(() => getFrameRotations(parsed, 2), /out of range/)
  })
})
