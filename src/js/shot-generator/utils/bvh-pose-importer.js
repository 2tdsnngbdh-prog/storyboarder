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
    const joint = { name, kind, parent: parent ? parent.name : null, offset: [0, 0, 0], channels: [] }
    joints.push(joint)
    while (i < tokens.length && tokens[i] !== '}') {
      const key = take()
      if (key === 'OFFSET') joint.offset = [number(), number(), number()]
      else if (key === 'CHANNELS') {
        const count = number()
        for (let c = 0; c < count; c++) joint.channels.push(take())
      } else if (key === 'JOINT') parseJoint(joint, 'JOINT')
      else if (key === 'End') {
        expect('Site')
        expect('{')
        expect('OFFSET')
        number(); number(); number()
        expect('}')
      } else throw new Error(`Unsupported BVH hierarchy token: ${key}`)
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
  if (!Number.isInteger(frameCount) || frameCount < 1 || !(frameTime > 0)) throw new Error('Invalid BVH motion header')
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
    const rotation = { x: 0, y: 0, z: 0 }
    joint.channels.forEach(channel => {
      const value = values[channelIndex++]
      if (channel === 'Xrotation') rotation.x = value
      else if (channel === 'Yrotation') rotation.y = value
      else if (channel === 'Zrotation') rotation.z = value
    })
    result[joint.name] = rotation
  })
  return result
}
