import React, { useState, useMemo, useRef, useCallback } from 'react'
import { connect } from 'react-redux'
import * as THREE from 'three'
import { useTranslation } from 'react-i18next'
const remote = require('@electron/remote')

import { machineIdSync } from 'node-machine-id'
import pkg from '../../../../../../package.json'
import request from 'request'
import {
  updateObject,
  createPosePreset,
  getSceneObjects,
  getSelections,
  undoGroupStart,
  undoGroupEnd,
  deletePosePreset,
  updateCharacterIkSkeleton
} from '../../../../shared/reducers/shot-generator'

import defaultPosePresets from '../../../../shared/reducers/shot-generator-presets/poses.json'
import presetsStorage from '../../../../shared/store/presetsStorage'

import { comparePresetNames, comparePresetPriority } from '../../../utils/searchPresetsForTerms' 
import { NUM_COLS, ITEM_HEIGHT, CHARACTER_MODEL } from '../../../utils/InspectorElementsSettings'
import Modal from '../../Modal'
import { filepathFor } from '../../../utils/filepathFor'
import deepEqualSelector from './../../../../utils/deepEqualSelector'
import PosePresetInspectorItem from './PosePresetInspectorItem'
import SearchList from '../../SearchList/index.js'
import Grid from '../../Grid'
import Scrollable from '../../Scrollable';
import { useAsset } from '../../../hooks/use-assets-manager'
import FileInput from '../../FileInput'
import { parseBVH, mapBVHFrameToSkeleton } from '../../../utils/bvh-pose-importer'

const shortId = id => id.toString().substr(0, 7).toLowerCase()

const getAttachmentM = deepEqualSelector([(state) => state.attachments], (attachments) => { 
    let filepath = filepathFor(CHARACTER_MODEL)
    return !attachments[filepath] ? undefined : attachments[filepath].status
})
const PosePresetsEditor = connect(
  state => ({
    attachmentStatus: getAttachmentM(state),
    posePresets: state.presets.poses,
    id: getSelections(state)[0],
    characterPath: filepathFor(CHARACTER_MODEL),
    selectedCharacterModelPath: (() => {
      const selected = getSceneObjects(state)[getSelections(state)[0]]
      if (!selected || selected.type !== 'character') return null
      // The first importer targets built-in Shot Generator characters.
      if (typeof selected.model !== 'string' || /[\\/]|\.glb$/i.test(selected.model)) return null
      return filepathFor({ id: selected.model, type: 'character' })
    })()
  }),
  {
    updateObject,
    createPosePreset,
    undoGroupStart,
    undoGroupEnd,
    updateCharacterIkSkeleton,
    deletePosePreset,
    withState: (fn) => (dispatch, getState) => fn(dispatch, getState())
  }
)(
React.memo(({
  id,

  posePresets,
  characterPath,
  selectedCharacterModelPath,
  updateObject,
  createPosePreset,
  undoGroupStart,
  undoGroupEnd,
  updateCharacterIkSkeleton,
  deletePosePreset,
  withState
}) => {
  const { t } = useTranslation()
  const thumbnailRenderer = useRef()

  const sortedAttachament = useRef([])
  const {asset: attachment} = useAsset(characterPath)
  const {asset: selectedCharacterAsset} = useAsset(selectedCharacterModelPath)
  
  const [results, setResult] = useState([])
  const [bvhSource, setBvhSource] = useState(null)
  const [bvhFrame, setBvhFrame] = useState(0)
  const [bvhError, setBvhError] = useState('')
  const [isModalShown, showModal] = useState(false)
  const newPresetName = useRef('')
  const newGeneratedId = useRef()

  const presets = useMemo(() => {
    if(!posePresets) return
    let sortedPoses = Object.values(posePresets).sort(comparePresetNames).sort(comparePresetPriority)
    sortedAttachament.current = sortedPoses.map((preset, index) => {
      return {
        value: preset.name + "|" + preset.keywords,
        id: index
      }
    })
    setResult(sortedPoses)
    return sortedPoses
  }, [posePresets])


  const importBVHFile = async ({ file }) => {
    setBvhError('')
    if (!file) return
    try {
      const fs = require('fs')
      const parsed = parseBVH(fs.readFileSync(file, 'utf8'))
      setBvhSource({ file, name: file.split(/[\\/]/).pop(), parsed })
      setBvhFrame(0)
    } catch (error) {
      setBvhSource(null)
      setBvhError(error.message || 'Could not read BVH file')
    }
  }

  const saveBVHFrameAsPose = () => {
    if (!bvhSource || !id) return
    try {
      if (!selectedCharacterAsset || !selectedCharacterAsset.scene) {
        throw new Error('The selected built-in character rig is still loading or is unsupported')
      }

      // Match the exact SkinnedMesh selection used by Three/Character.js,
      // otherwise thumbnails or secondary meshes may supply a different rig.
      let targetMeshes = selectedCharacterAsset.scene.children.filter(child => child.isSkinnedMesh)
      if (targetMeshes.length === 0 && selectedCharacterAsset.scene.children.length &&
          selectedCharacterAsset.scene.children[0].children) {
        selectedCharacterAsset.scene.traverse(object => {
          if (object.isSkinnedMesh) targetMeshes.push(object)
        })
      }
      const targetMeshIndex = targetMeshes.length === 1 ? 0 : 1
      const targetMesh = targetMeshes[targetMeshIndex]
      const targetBones = targetMesh && targetMesh.skeleton ? targetMesh.skeleton.bones : []
      if (!targetBones.length) throw new Error('Could not find the character skeleton used by Shot Generator')

      const currentCharacter = withState((dispatch, state) => getSceneObjects(state)[id])
      const currentSkeleton = currentCharacter && currentCharacter.skeleton
      if (!currentSkeleton) throw new Error('Select a character before importing a pose')

      const mappedSkeleton = mapBVHFrameToSkeleton(bvhSource.parsed, bvhFrame, targetBones)
      const matchedNames = Object.keys(mappedSkeleton)
      if (matchedNames.length < Math.min(3, bvhSource.parsed.joints.length)) {
        throw new Error('Too few matching joints found. This prototype currently expects Mixamo-style bone names.')
      }

      // A BVH frame defines a complete pose: mapped bones get the imported
      // rotation, while unmatched target bones fall back to their rig rest pose.
      const skeleton = {}
      matchedNames.forEach(name => {
        skeleton[name] = {
          ...(currentSkeleton[name] || {}),
          ...mappedSkeleton[name]
        }
      })

      const name = bvhSource.name.replace(/\.bvh$/i, '') + ' - F' + (bvhFrame + 1)
      const preset = {
        id: THREE.Math.generateUUID(),
        name,
        keywords: name + ' BVH imported',
        state: { skeleton },
        priority: 0
      }

      createPosePreset(preset)
      undoGroupStart()
      updateObject(id, { posePresetId: preset.id, skeleton })
      undoGroupEnd()

      // Persist locally only. Do not call Storyboarder's remote pose-harvesting API.
      withState((dispatch, state) => {
        const denylist = Object.keys(defaultPosePresets)
        const filteredPoses = Object.values(state.presets.poses)
          .filter(pose => !denylist.includes(pose.id))
          .reduce((all, pose) => ({ ...all, [pose.id]: pose }), {})
        filteredPoses[preset.id] = preset
        presetsStorage.savePosePresets({ poses: filteredPoses })
      })
      setBvhError('')
    } catch (error) {
      setBvhError(error.message || 'Could not save pose')
    }
  }

  const getPosePresetId = () => {
    let posePresetId
    withState((dispatch, state) => {
      posePresetId = getSceneObjects(state)[id].posePresetId
    })
    return posePresetId
  }

  const saveFilteredPresets = useCallback(filteredPreset => {
    let objects = []
    for(let i = 0; i < filteredPreset.length; i++) {
      objects.push(presets[filteredPreset[i].id])
    }
    setResult(objects)
  }, [presets])

  const onCreatePosePreset = event => {
    event.preventDefault()
    newGeneratedId.current = "Pose "+shortId(THREE.Math.generateUUID())
    newPresetName.current = newGeneratedId.current
    showModal(true)
  }

  const addNewPosePreset = (name) => {
    if (name != null && name != '' && name != ' ') {
      withState((dispatch, state) => {
        // get the latest skeleton data
        let sceneObject = getSceneObjects(state)[id]
        let skeleton = sceneObject.skeleton
        let model = sceneObject.model

        // create a preset out of it
        let newPreset = {
          id: THREE.Math.generateUUID(),
          name,
          keywords: name, // TODO keyword editing
          state: {
            skeleton: skeleton || {}
          },
          priority: 0
        }

        // add it to state
        createPosePreset(newPreset)

        // save to server
        // for pose harvesting (maybe abstract this later?)
        request.post('https://storyboarders.com/api/create_pose', {
          form: {
            name: name,
            json: JSON.stringify(skeleton),
            model_type: model,
            storyboarder_version: pkg.version,
            machine_id: machineIdSync()
          }
        })

        undoGroupStart()
        // select the preset in the list
        updateObject(id, { posePresetId: newPreset.id })
        undoGroupEnd()
        // get updated state (with newly created pose preset)
        withState((dispatch, state) => {
          // ... and save it to the presets file
          let denylist = Object.keys(defaultPosePresets)
          let filteredPoses = Object.values(state.presets.poses)
            .filter(pose => denylist.includes(pose.id) === false)
            .reduce(
              (coll, pose) => {
                coll[pose.id] = pose
                return coll
              },
              {}
            )
          presetsStorage.savePosePresets({ poses: filteredPoses })
        })
      })
    }
  }
  const limbsSide = (limbName) => {
    let currentSide, oppositeSide
    if(limbName.includes("Left")) {
      currentSide = "Left"
      oppositeSide = "Right"
    } else {
      currentSide = "Right"
      oppositeSide = "Left"
    }
    return {currentSide, oppositeSide}
  }


  const mirrorSkeleton = () => {
    let sceneObject
    withState((dispatch, state) => {
      sceneObject = getSceneObjects(state)[id]
    })
    let oppositeSkeleton = []
    let originalSkeleton = sceneObject.skeleton
    let keys = Object.keys(originalSkeleton)
    for (let i = 0; i < keys.length; i++) {
      let key = keys[i]
      let boneName = key
      let boneRot = originalSkeleton[key].rotation
      let position = originalSkeleton[key].position
      let mirroredQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(boneRot.x, boneRot.y, boneRot.z))
      mirroredQuat.x *= -1
      mirroredQuat.w *= -1
      if(key.includes("Left") || key.includes("Right")) {
        let {currentSide, oppositeSide} = limbsSide(boneName)
        boneName = boneName.replace(currentSide, oppositeSide)
      }
      let euler = new THREE.Euler().setFromQuaternion(mirroredQuat)
      oppositeSkeleton.push({
        id: originalSkeleton[boneName].id,
        name: boneName, 
        rotation : { x: euler.x, y: euler.y, z: euler.z },
        position: { x: position.x, y: position.y, z: position.z }
      })
    }
    updateCharacterIkSkeleton({id:sceneObject.id, skeleton: oppositeSkeleton})
  }

  const onRemoval = (data) => {
    const choice = remote.dialog.showMessageBoxSync({
      type: 'question',
      buttons: [t('shot-generator.inspector.common.yes'), t('shot-generator.inspector.common.no')],
      message: t('shot-generator.inspector.common.are-you-sure'),
      defaultId: 1
    })

    if (choice !== 0) return

    //let sceneObjects 
    withState((dispatch, state) => {
      //sceneObjects = Object.values(getSceneObjects(state)).filter(object => object.emotion === data.filename)
/*       for(let i = 0; i < sceneObjects.length; i++) {
        updateObject(sceneObjects[i].id, { posePresetId: null }) 
      } */
      // ... and save it to the presets file
      let denylist = Object.keys(defaultPosePresets)
      denylist.push(data.id)
      let filteredPoses = Object.values(state.presets.poses)
        .filter(pose => denylist.includes(pose.id) === false)
        .reduce(
          (coll, pose) => {
            coll[pose.id] = pose
            return coll
          },
          {}
        )
      presetsStorage.savePosePresets({ poses: filteredPoses })
    })
    deletePosePreset(data.id)
  }

  return (
    <React.Fragment>
    <Modal visible={ isModalShown } onClose={() => showModal(false)}>
      <div style={{ margin:"5px 5px 5px 5px" }}>
      {t("shot-generator.inspector.common.select-preset-name")} 
      </div>
      <div className="column" style={{ flex: 1 }}> 
        <input 
          className="modalInput"
          type="text" 
          placeholder={ newGeneratedId.current }
          onChange={ (value) => newPresetName.current = value.currentTarget.value }/>
      </div>
      <div className="skeleton-selector__div">
        <button
          className="skeleton-selector__button"
          onClick={() => {
            showModal(false)
            addNewPosePreset(newPresetName.current)
          }}>
             {t("shot-generator.inspector.common.add-preset")}
        </button>
      </div>
   </Modal>
   <div className="thumbnail-search column">
      <div className="row" style={{ padding: "6px 0" } }> 
        <SearchList label={t("shot-generator.inspector.pose-preset.search-pose")} list={ sortedAttachament.current } onSearch={ saveFilteredPresets }/>
        <div className="column" style={{ marginLeft: 5 }}> 
          <a className="button_add" href="#"
            style={{ width: 30, height: 34 }}
            onPointerDown={ onCreatePosePreset }
          >+</a>
        </div>
      </div> 
      <div className="column" style={{ padding: '6px 0' }}>
        <FileInput
          label="Import BVH pose source"
          value={bvhSource ? bvhSource.name : 'Choose .bvh file'}
          onChange={importBVHFile}
          filters={[{ name: 'BVH Motion', extensions: ['bvh'] }]}
        />
        {bvhSource && <div className="column" style={{ padding: '5px 0' }}>
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
            <small>Frame {bvhFrame + 1} / {bvhSource.parsed.frameCount}</small>
            <small>{(1 / bvhSource.parsed.frameTime).toFixed(2)} FPS</small>
          </div>
          <input
            type="range"
            min="0"
            max={bvhSource.parsed.frameCount - 1}
            value={bvhFrame}
            onChange={event => setBvhFrame(Number(event.target.value))}
          />
          <button className="skeleton-selector__button" onClick={saveBVHFrameAsPose}>
            Save frame as pose
          </button>
        </div>}
        {bvhError && <small style={{ color: '#d66' }}>{bvhError}</small>}
      </div>
      <div className="mirror_button__wrapper">
        <div className="mirror_button" onPointerDown={ mirrorSkeleton }>{t('shot-generator.inspector.pose-preset.mirror-pose')}</div>
      </div>
      <Scrollable>
       <Grid
          itemData={{
            presets: results,

            id: id,
            posePresetId: getPosePresetId(),

            attachment,
            updateObject,

            thumbnailRenderer,
            undoGroupStart,
            undoGroupEnd,
            onRemoval
          }}
          Component={PosePresetInspectorItem}
          elements={results}
          numCols={NUM_COLS}
          itemHeight={ITEM_HEIGHT}
       />
      </Scrollable>
    </div> 
    </React.Fragment>
  )
}))

export default PosePresetsEditor
