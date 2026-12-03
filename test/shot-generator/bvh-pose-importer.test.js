import { strict as assert } from 'assert'
import { parseBVH, getFrameRotations } from '../../src/js/shot-generator/utils/bvh-pose-importer'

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
  })

  it('extracts rotations using the named BVH channels', () => {
    const parsed = parseBVH(fixture)
    assert.deepEqual(getFrameRotations(parsed, 0), {
      Hips: { x: 20, y: 30, z: 10 },
      Spine: { x: 2, y: 3, z: 1 }
    })
  })

  it('rejects invalid frame indices', () => {
    const parsed = parseBVH(fixture)
    assert.throws(() => getFrameRotations(parsed, 2), /out of range/)
  })
})
