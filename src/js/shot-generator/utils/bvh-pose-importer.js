import * as THREE from 'three'

// Minimal BVH parser for Storyboarder 3 / Three.js 0.115.
// Parses hierarchy and per-frame channel values without evaluating a live animation.
export function parseBVH(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Empty BVH file')
  const tokens = text.match(/[{}]|[^\s{}]+/g) || []
  let i = 0

  const take = () => {
    if (i >= tokens.length) throw new Error('Unexpected end of BVH')
    return tokens[i++]
  }

  const expect = value => {
    const actual = take()
    if (actual !== value) throw new Error(`Expected "${value}", got "${actual}"`)
  }

  const number = () => {
    const n = Number(take())
    if (!Number.isFinite(n)) throw new Error('Invalid numeric value in BVH')
    return n
  }

  expect('HIERARCHY')
  const joints = []

  const parseJoint = (parent, kind) => {
    const name = take()
    expect('{')
    const joint = {
      name,
      kind,
      parent: parent ? parent.name : null,
      offset: [0, 0, 0],
      channels: []
    }
    joints.push(joint)

    while (i < tokens.length && tokens[i] !== '}') {
      const key = take()
      if (key === 'OFFSET') {
        joint.offset = [number(), number(), number()]
      } else if (key === 'CHANNELS') {
        const count = number()
        if (!Number.isInteger(count) || count < 0) throw new Error('Invalid BVH channel count')
        for (let c = 0; c < count; c++) joint.channels.push(take())
      } else if (key === 'JOINT') {
        parseJoint(joint, 'JOINT')
      } else if (key === 'End') {
        expect('Site')
        expect('{')
        expect('OFFSET')
        number(); number(); number()
        expect('}')
      } else {
        throw new Error(`Unsupported BVH hierarchy token: ${key}`)
      }
    }

    expect('}')
    return joint
  }

  expect('ROOT')
  parseJoint(null, 'ROOT')
  expect('MOTION')
  expect('Frames:')
  const frameCount = number()
  expect('Frame')
  expect('Time:')
  const frameTime = number()

  if (!Number.isInteger(frameCount) || frameCount < 1 || !(frameTime > 0)) {
    throw new Error('Invalid BVH motion header')
  }

  const channelCount = joints.reduce((sum, joint) => sum + joint.channels.length, 0)
  const frames = []
  for (let f = 0; f < frameCount; f++) {
    const values = []
    for (let c = 0; c < channelCount; c++) values.push(number())
    frames.push(values)
  }

  if (i !== tokens.length) throw new Error('Unexpected data after BVH motion')
  return { joints, frames, frameCount, frameTime }
}

export function getFrameRotations(parsed, frameIndex) {
  if (!parsed || !Number.isInteger(frameIndex) || frameIndex < 0 || frameIndex >= parsed.frameCount) {
    throw new Error('BVH frame index is out of range')
  }

  const values = parsed.frames[frameIndex]
  let channelIndex = 0
  const result = {}

  parsed.joints.forEach(joint => {
    const angles = { x: 0, y: 0, z: 0 }
    const rotationOrder = []

    joint.channels.forEach(channel => {
      const value = values[channelIndex++]
      if (/^[XYZ]rotation$/.test(channel)) {
        const axis = channel[0]
        if (rotationOrder.includes(axis)) {
          throw new Error(`Repeated rotation axis in BVH joint "${joint.name}"`)
        }
        rotationOrder.push(axis)
        angles[axis.toLowerCase()] = THREE.Math.degToRad(value)
      }
    })

    // Three.js requires a three-axis Euler order. Unused axes are appended with zero angles.
    const missingAxes = 'XYZ'.split('').filter(axis => !rotationOrder.includes(axis))
    const order = rotationOrder.concat(missingAxes).join('')
    const euler = new THREE.Euler(angles.x, angles.y, angles.z, order)
    const quaternion = new THREE.Quaternion().setFromEuler(euler)

    result[joint.name] = {
      x: quaternion.x,
      y: quaternion.y,
      z: quaternion.z,
      w: quaternion.w
    }
  })

  return result
}

export function normalizeBVHJointName(name) {
  return String(name)
    .replace(/^mixamorig[:_]?/i, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase()
}

// Applies a Mixamo-style BVH local rotation delta to a matching built-in rig bone.
// BVH rest-pose local rotations are identity; target rest rotations are preserved.
export function mapBVHFrameToSkeleton(parsed, frameIndex, targetBones) {
  const sourceRotations = getFrameRotations(parsed, frameIndex)
  const targetByName = new Map(
    (targetBones || []).map(bone => [normalizeBVHJointName(bone.name), bone])
  )
  const skeleton = {}

  parsed.joints.forEach(joint => {
    const targetBone = targetByName.get(normalizeBVHJointName(joint.name))
    const source = sourceRotations[joint.name]
    if (!targetBone || !source) return

    const sourceDelta = new THREE.Quaternion(source.x, source.y, source.z, source.w)
    const targetRest = targetBone.quaternion.clone()
    const targetPose = targetRest.multiply(sourceDelta)
    const euler = new THREE.Euler().setFromQuaternion(
      targetPose,
      targetBone.rotation.order || 'XYZ'
    )

    skeleton[targetBone.name] = {
      rotation: { x: euler.x, y: euler.y, z: euler.z }
    }
  })

  return skeleton
}
