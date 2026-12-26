import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { SHOT_COLORS, WAGON_ZONES, type ReplayShot } from './shot-data'

export type CameraPreset = 'side' | 'bowler' | 'overhead'

const FIELD_RADIUS = 38
const INNER_CIRCLE_RADIUS = 16.5
const PITCH_LENGTH = 12
const PITCH_WIDTH = 2.05
const STRIKER_Z = PITCH_LENGTH / 2 - 1.15
const _vec3 = new THREE.Vector3()
const _targetPos = new THREE.Vector3()
const _targetLook = new THREE.Vector3()

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; look: [number, number, number] }> = {
  side: { pos: [28, 12.5, 42], look: [0, 0.5, 0] },
  bowler: { pos: [0, 9.2, -31], look: [0, 0.8, 6] },
  overhead: { pos: [0, 62, 6], look: [0, 0, 0] },
}

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas')
    const gl = probe.getContext('webgl2')
    if (!gl) return true
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER
    const gpu = String(gl.getParameter(param))
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu)
  } catch {
    return true
  }
}

function createOutfieldTexture(): THREE.CanvasTexture {
  const size = 1024
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#2d6a3e'
  ctx.fillRect(0, 0, size, size)

  // Alternating mown grass stripes matching broadcast stadium turf.
  const stripeCount = 16
  const stripeW = size / stripeCount
  for (let i = 0; i < stripeCount; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? '#327644' : '#296339'
    ctx.fillRect(i * stripeW, 0, stripeW, size)
  }

  // Soft concentric radial shading for realistic depth.
  const grad = ctx.createRadialGradient(size / 2, size / 2, 40, size / 2, size / 2, size / 2)
  grad.addColorStop(0, 'rgba(92, 178, 102, 0.14)')
  grad.addColorStop(0.75, 'rgba(0, 0, 0, 0)')
  grad.addColorStop(1, 'rgba(10, 32, 16, 0.28)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)

  // Fine organic grain.
  for (let i = 0; i < 4500; i += 1) {
    const x = (i * 193) % size
    const y = (i * 97 + Math.floor(i / 5) * 31) % size
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.03)'
    ctx.fillRect(x, y, 2, 2)
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function createPitchTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 1024
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#e3d5ba'
  ctx.fillRect(0, 0, 256, 1024)

  // Subtle clay wear at both ends.
  for (let i = 0; i < 1200; i += 1) {
    const x = (i * 53) % 256
    const y = (i * 131) % 1024
    ctx.fillStyle = i % 3 === 0 ? 'rgba(166, 140, 104, 0.18)' : 'rgba(255, 250, 238, 0.14)'
    ctx.fillRect(x, y, 3, 5)
  }

  // Crisp white bowling & popping creases at both ends.
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 6
  const endTop = 85
  const endBot = 1024 - 85
  const popOffset = 88

  for (const endY of [endTop, endBot]) {
    const popY = endY === endTop ? endY + popOffset : endY - popOffset
    ctx.beginPath()
    ctx.moveTo(22, endY)
    ctx.lineTo(234, endY)
    ctx.stroke()

    ctx.beginPath()
    ctx.moveTo(6, popY)
    ctx.lineTo(250, popY)
    ctx.stroke()

    ctx.beginPath()
    ctx.moveTo(42, endY - 12)
    ctx.lineTo(42, popY + 12)
    ctx.moveTo(214, endY - 12)
    ctx.lineTo(214, popY + 12)
    ctx.stroke()
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function createPerimeterBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 2048
  canvas.height = 128
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#0f1612'
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  // Electric neon-green top & bottom LED accent strips matching app theme.
  ctx.fillStyle = '#00e676'
  ctx.fillRect(0, 0, canvas.width, 12)
  ctx.fillRect(0, canvas.height - 10, canvas.width, 10)

  ctx.font = '800 54px "Barlow Condensed", "Arial Narrow", sans-serif'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'

  const repeats = 8
  const step = canvas.width / repeats
  for (let i = 0; i < repeats; i += 1) {
    const cx = i * step + step / 2
    ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#00e676'
    ctx.fillText('KRIKBUZZ LIVE', cx, canvas.height / 2 + 2)
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.repeat.set(3, 1)
  return texture
}

function createCricketBallTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 128
  const ctx = canvas.getContext('2d')!

  ctx.fillStyle = '#c62828'
  ctx.fillRect(0, 0, 256, 128)
  ctx.fillStyle = '#f8fafc'
  ctx.fillRect(0, 60, 256, 8)
  ctx.strokeStyle = '#d4d4d8'
  ctx.lineWidth = 2
  ctx.setLineDash([6, 4])
  ctx.beginPath()
  ctx.moveTo(0, 56)
  ctx.lineTo(256, 56)
  ctx.moveTo(0, 72)
  ctx.lineTo(256, 72)
  ctx.stroke()

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/** Composite 3-part wooden stumps + bails seated flush on y = 0. */
function buildStumpSet(stumpMat: THREE.MeshStandardMaterial, bailMat: THREE.MeshStandardMaterial): THREE.Group {
  const group = new THREE.Group()
  const xs = [-0.26, 0, 0.26]
  const stumpHeight = 1.42
  const stumpGeo = new THREE.CylinderGeometry(0.055, 0.06, stumpHeight, 10)
  for (const x of xs) {
    const stump = new THREE.Mesh(stumpGeo, stumpMat)
    stump.position.set(x, stumpHeight / 2, 0)
    stump.castShadow = true
    group.add(stump)
  }
  const bailGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.24, 8)
  bailGeo.rotateZ(Math.PI / 2)
  for (const bx of [-0.13, 0.13]) {
    const bail = new THREE.Mesh(bailGeo, bailMat)
    bail.position.set(bx, stumpHeight + 0.025, 0)
    group.add(bail)
  }
  return group
}

/** Composite floodlight tower positioned outside the stadium perimeter. */
function buildFloodlightTower(poleMat: THREE.MeshStandardMaterial, lampMat: THREE.Material): THREE.Group {
  const group = new THREE.Group()
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.45, 22, 10), poleMat)
  pole.position.y = 11
  group.add(pole)

  const collar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 1.4), poleMat)
  collar.position.y = 21.8
  group.add(collar)

  const head = new THREE.Mesh(new THREE.BoxGeometry(4.8, 2.2, 0.55), poleMat)
  head.position.set(0, 23.1, 0.2)
  group.add(head)

  const bank = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.65), lampMat)
  bank.position.set(0, 23.1, 0.5)
  group.add(bank)

  return group
}

function shotPointAt(shot: ReplayShot, t: number, out: THREE.Vector3): THREE.Vector3 {
  const radius = Math.min(FIELD_RADIUS + 4, FIELD_RADIUS * shot.distance)
  const endX = Math.sin(shot.angle) * radius
  const endZ = STRIKER_Z - Math.cos(shot.angle) * radius
  const peak = shot.runs === 6 ? 12.5 * shot.loft : shot.runs === 4 ? 1.8 + 4.4 * shot.loft : 1.1 + 3.2 * shot.loft

  out.set(
    THREE.MathUtils.lerp(0, endX, t),
    0.45 + 4 * peak * t * (1 - t) * (t > 0.86 && shot.runs !== 6 ? Math.max(0.15, (1 - t) / 0.14) : 1),
    THREE.MathUtils.lerp(STRIKER_Z, endZ, t),
  )
  return out
}

function disposeObjectTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (mesh.geometry) mesh.geometry.dispose()
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const mat of mats) mat.dispose()
    }
  })
}

export interface StadiumSceneController {
  setShots: (shots: ReplayShot[], animateLatest: boolean) => void
  setZonesVisible: (visible: boolean) => void
  setCameraPreset: (preset: CameraPreset) => void
  setSpeed: (speed: number) => void
  replayLatest: () => void
  exportPng: () => string
  dispose: () => void
}

export function createCricketStadiumScene(container: HTMLElement): StadiumSceneController {
  const isSoftwareGl = detectSoftwareGl()
  const width = Math.max(240, container.clientWidth || 360)
  const height = Math.max(220, container.clientHeight || 300)

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0xf3f8f4)
  scene.fog = new THREE.Fog(0xf3f8f4, 88, 175)

  const camera = new THREE.PerspectiveCamera(42, width / height, 0.2, 260)
  camera.position.set(...CAMERA_PRESETS.side.pos)

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  })
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2))
  renderer.setSize(width, height)
  renderer.shadowMap.enabled = !isSoftwareGl
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  container.appendChild(renderer.domElement)

  const pmrem = new THREE.PMREMGenerator(renderer)
  const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environment = envTexture
  pmrem.dispose()

  const maxAniso = renderer.capabilities.getMaxAnisotropy()

  // Warm key sun + cool sky/turf hemisphere fill + rim backlight.
  const hemiLight = new THREE.HemisphereLight(0xf5fbff, 0x2a5436, 0.92)
  hemiLight.position.set(0, 60, 0)
  scene.add(hemiLight)

  const sunLight = new THREE.DirectionalLight(0xfff5e4, 1.55)
  sunLight.position.set(36, 52, 28)
  sunLight.castShadow = !isSoftwareGl
  sunLight.shadow.mapSize.set(1024, 1024)
  sunLight.shadow.camera.left = -48
  sunLight.shadow.camera.right = 48
  sunLight.shadow.camera.top = 48
  sunLight.shadow.camera.bottom = -48
  sunLight.shadow.camera.near = 5
  sunLight.shadow.camera.far = 140
  sunLight.shadow.bias = -0.0005
  sunLight.shadow.normalBias = 0.02
  scene.add(sunLight)

  const rimLight = new THREE.DirectionalLight(0xd9f2e4, 0.45)
  rimLight.position.set(-34, 24, -36)
  scene.add(rimLight)

  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = !isSoftwareGl
  controls.dampingFactor = 0.07
  controls.enablePan = false
  controls.minDistance = 16
  controls.maxDistance = 88
  controls.maxPolarAngle = Math.PI / 2 - 0.08
  controls.target.set(...CAMERA_PRESETS.side.look)

  // Outer grass apron extending to fog so field never floats in void.
  const outerApron = new THREE.Mesh(
    new THREE.CircleGeometry(140, 64),
    new THREE.MeshStandardMaterial({ color: 0x215230, roughness: 0.95, metalness: 0 }),
  )
  outerApron.rotation.x = -Math.PI / 2
  outerApron.position.y = -0.08
  outerApron.receiveShadow = true
  scene.add(outerApron)

  // Procedural mown outfield oval.
  const outfieldTex = createOutfieldTexture()
  outfieldTex.anisotropy = maxAniso
  const outfield = new THREE.Mesh(
    new THREE.CircleGeometry(FIELD_RADIUS + 2.2, 72),
    new THREE.MeshStandardMaterial({ map: outfieldTex, roughness: 0.88, metalness: 0 }),
  )
  outfield.rotation.x = -Math.PI / 2
  outfield.receiveShadow = true
  scene.add(outfield)

  // 22-yard cricket pitch with creases.
  const pitchTex = createPitchTexture()
  pitchTex.anisotropy = maxAniso
  const pitchMat = new THREE.MeshStandardMaterial({
    map: pitchTex,
    roughness: 0.92,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  })
  const pitch = new THREE.Mesh(new THREE.PlaneGeometry(PITCH_WIDTH, PITCH_LENGTH), pitchMat)
  pitch.rotation.x = -Math.PI / 2
  pitch.position.y = 0.03
  pitch.receiveShadow = true
  scene.add(pitch)

  // White boundary rope & 30-yard inner circle.
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0 })
  const boundaryRing = new THREE.Mesh(new THREE.RingGeometry(FIELD_RADIUS - 0.55, FIELD_RADIUS + 0.55, 96), lineMat)
  boundaryRing.rotation.x = -Math.PI / 2
  boundaryRing.position.y = 0.04
  scene.add(boundaryRing)

  const innerRing = new THREE.Mesh(
    new THREE.RingGeometry(INNER_CIRCLE_RADIUS - 0.14, INNER_CIRCLE_RADIUS + 0.14, 72),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72 }),
  )
  innerRing.rotation.x = -Math.PI / 2
  innerRing.position.y = 0.04
  scene.add(innerRing)

  // Cross sight-lines (faint, matching broadcast reference).
  const sightMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.28 })
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 4
    const pts = [
      new THREE.Vector3(Math.sin(a) * -FIELD_RADIUS, 0.05, Math.cos(a) * -FIELD_RADIUS),
      new THREE.Vector3(Math.sin(a) * FIELD_RADIUS, 0.05, Math.cos(a) * FIELD_RADIUS),
    ]
    scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), sightMat))
  }

  // Stadium LED advertising ribbon ("KRIKBUZZ LIVE") + lower warm stand apron.
  const bannerTex = createPerimeterBannerTexture()
  bannerTex.anisotropy = maxAniso
  const bannerMat = new THREE.MeshStandardMaterial({
    map: bannerTex,
    roughness: 0.38,
    metalness: 0.15,
    side: THREE.BackSide,
  })
  const adWall = new THREE.Mesh(new THREE.CylinderGeometry(FIELD_RADIUS + 2.8, FIELD_RADIUS + 2.8, 2.25, 84, 1, true), bannerMat)
  adWall.position.y = 1.12
  scene.add(adWall)

  const standWall = new THREE.Mesh(
    new THREE.CylinderGeometry(FIELD_RADIUS + 6.5, FIELD_RADIUS + 3.2, 6.2, 72, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xd3cab8, roughness: 0.88, metalness: 0.04, side: THREE.BackSide }),
  )
  standWall.position.y = 5.2
  scene.add(standWall)

  // Composite wooden stumps at both ends.
  const stumpMat = new THREE.MeshStandardMaterial({ color: 0x1a201c, roughness: 0.45, metalness: 0.2 })
  const bailMat = new THREE.MeshStandardMaterial({ color: 0x00e676, roughness: 0.35, metalness: 0.15 })
  const strikerStumps = buildStumpSet(stumpMat, bailMat)
  strikerStumps.position.set(0, 0, PITCH_LENGTH / 2 - 0.82)
  scene.add(strikerStumps)

  const bowlerStumps = buildStumpSet(stumpMat, bailMat)
  bowlerStumps.position.set(0, 0, -(PITCH_LENGTH / 2 - 0.82))
  scene.add(bowlerStumps)

  // Floodlight towers outside perimeter.
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.4, metalness: 0.72 })
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc })
  for (let i = 0; i < 4; i += 1) {
    const angle = (i * Math.PI) / 2 + Math.PI / 4
    const tower = buildFloodlightTower(poleMat, lampMat)
    tower.position.set(Math.sin(angle) * (FIELD_RADIUS + 7.5), 0, Math.cos(angle) * (FIELD_RADIUS + 7.5))
    tower.lookAt(0, 20, 0)
    scene.add(tower)
  }

  // Optional wagon-wheel zones overlay group.
  const zonesGroup = new THREE.Group()
  zonesGroup.visible = false
  const zonePalette = [0x00e676, 0x38bdf8, 0xfbbf24, 0xf97316, 0xa855f7, 0xec4899, 0x14b8a6, 0x22c55e]
  WAGON_ZONES.forEach((zone, index) => {
    const geo = new THREE.RingGeometry(2.2, FIELD_RADIUS - 0.8, 12, 1, zone.startAngle - Math.PI / 2, zone.endAngle - zone.startAngle)
    const mat = new THREE.MeshBasicMaterial({
      color: zonePalette[index % zonePalette.length],
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const wedge = new THREE.Mesh(geo, mat)
    wedge.rotation.x = -Math.PI / 2
    wedge.position.y = 0.06
    zonesGroup.add(wedge)
  })
  scene.add(zonesGroup)

  // Dynamic shot arcs container.
  const shotsGroup = new THREE.Group()
  scene.add(shotsGroup)

  // Animated cricket ball for live replay.
  const ballTex = createCricketBallTexture()
  const ballMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.42, 18, 14),
    new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.3, metalness: 0.08 }),
  )
  ballMesh.visible = false
  ballMesh.castShadow = !isSoftwareGl
  scene.add(ballMesh)

  let activeShots: ReplayShot[] = []
  let activeBallShot: ReplayShot | null = null
  let ballProgress = 1
  let speedMultiplier = 1
  let cameraTransitioning = false
  _targetPos.set(...CAMERA_PRESETS.side.pos)
  _targetLook.set(...CAMERA_PRESETS.side.look)

  let frameId = 0
  let disposed = false
  let renderBusy = false
  let renderDirty = false
  let lastTimestamp = performance.now()

  const cancelTransition = () => {
    cameraTransitioning = false
  }
  controls.addEventListener('start', cancelTransition)
  controls.addEventListener('change', () => {
    requestRender()
  })

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext
    if (typeof gl.fenceSync !== 'function') {
      frameId = window.setTimeout(cb, 80)
      return
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    gl.flush()
    const poll = () => {
      if (disposed) {
        if (sync) gl.deleteSync(sync)
        return
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS)
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 6)
      } else {
        if (sync) gl.deleteSync(sync)
        frameId = window.setTimeout(cb, 80)
      }
    }
    frameId = window.setTimeout(poll, 6)
  }

  function stepFrame(now: number): boolean {
    const delta = Math.min(0.06, Math.max(0.001, (now - lastTimestamp) / 1000))
    lastTimestamp = now
    let keepAnimating = false

    if (cameraTransitioning) {
      camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetPos.x, 5.2, delta)
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetPos.y, 5.2, delta)
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetPos.z, 5.2, delta)
      controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLook.x, 5.2, delta)
      controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLook.y, 5.2, delta)
      controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLook.z, 5.2, delta)
      if (camera.position.distanceTo(_targetPos) < 0.08 && controls.target.distanceTo(_targetLook) < 0.05) {
        camera.position.copy(_targetPos)
        controls.target.copy(_targetLook)
        cameraTransitioning = false
      } else {
        keepAnimating = true
      }
    }

    if (activeBallShot && ballProgress < 1) {
      ballProgress = Math.min(1, ballProgress + delta * 0.72 * speedMultiplier)
      shotPointAt(activeBallShot, ballProgress, _vec3)
      ballMesh.position.copy(_vec3)
      ballMesh.rotation.x += delta * 12 * speedMultiplier
      ballMesh.rotation.z += delta * 8 * speedMultiplier
      ballMesh.visible = true
      keepAnimating = ballProgress < 1
    }

    controls.update()
    return keepAnimating
  }

  function requestRender() {
    if (disposed) return
    if (renderBusy) {
      renderDirty = true
      return
    }
    renderBusy = true
    frameId = requestAnimationFrame((now) => {
      if (disposed) return
      renderDirty = false
      const more = stepFrame(now)
      renderer.render(scene, camera)
      const done = () => {
        renderBusy = false
        if (more || renderDirty) requestRender()
      }
      if (isSoftwareGl) afterDraw(done)
      else done()
    })
  }

  function rebuildShots(shots: ReplayShot[], animateLatest: boolean) {
    disposeObjectTree(shotsGroup)
    shotsGroup.clear()
    activeShots = shots

    const markerGeo = new THREE.SphereGeometry(0.36, 12, 10)
    shots.forEach((shot, index) => {
      const isLatest = index === shots.length - 1
      const points: THREE.Vector3[] = []
      const segments = 26
      for (let s = 0; s <= segments; s += 1) {
        const pt = new THREE.Vector3()
        shotPointAt(shot, s / segments, pt)
        points.push(pt)
      }
      const curve = new THREE.CatmullRomCurve3(points)
      const radius = isLatest ? 0.2 : shot.runs === 6 ? 0.14 : 0.1
      const tubeGeo = new THREE.TubeGeometry(curve, 24, radius, 6, false)
      const colorHex = SHOT_COLORS[shot.runs].fill
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: isLatest ? 1 : shot.runs >= 4 ? 0.85 : 0.62,
      })
      shotsGroup.add(new THREE.Mesh(tubeGeo, mat))

      const endPoint = points[points.length - 1]
      const markerMat = new THREE.MeshBasicMaterial({ color: colorHex })
      const marker = new THREE.Mesh(markerGeo, markerMat)
      marker.position.copy(endPoint)
      marker.scale.setScalar(isLatest ? 1.25 : 0.9)
      shotsGroup.add(marker)
    })

    if (shots.length > 0 && animateLatest) {
      activeBallShot = shots[shots.length - 1]
      ballProgress = 0
      lastTimestamp = performance.now()
    } else if (shots.length > 0) {
      activeBallShot = shots[shots.length - 1]
      ballProgress = 1
      shotPointAt(activeBallShot, 1, _vec3)
      ballMesh.position.copy(_vec3)
      ballMesh.visible = true
    } else {
      activeBallShot = null
      ballMesh.visible = false
    }

    requestRender()
  }

  const resizeObserver = new ResizeObserver(() => {
    if (disposed) return
    const nextW = Math.max(240, container.clientWidth)
    const nextH = Math.max(220, container.clientHeight)
    camera.aspect = nextW / nextH
    camera.updateProjectionMatrix()
    renderer.setSize(nextW, nextH)
    requestRender()
  })
  resizeObserver.observe(container)

  if (!isSoftwareGl) renderer.compile(scene, camera)
  requestRender()

  return {
    setShots: (shots, animateLatest) => {
      rebuildShots(shots, animateLatest)
    },
    setZonesVisible: (visible) => {
      zonesGroup.visible = visible
      requestRender()
    },
    setCameraPreset: (preset) => {
      _targetPos.set(...CAMERA_PRESETS[preset].pos)
      _targetLook.set(...CAMERA_PRESETS[preset].look)
      if (isSoftwareGl) {
        camera.position.copy(_targetPos)
        controls.target.copy(_targetLook)
        cameraTransitioning = false
      } else {
        cameraTransitioning = true
        lastTimestamp = performance.now()
      }
      requestRender()
    },
    setSpeed: (speed) => {
      speedMultiplier = speed
    },
    replayLatest: () => {
      if (activeShots.length === 0) return
      activeBallShot = activeShots[activeShots.length - 1]
      ballProgress = 0
      lastTimestamp = performance.now()
      requestRender()
    },
    exportPng: () => {
      renderer.render(scene, camera)
      return renderer.domElement.toDataURL('image/png')
    },
    dispose: () => {
      disposed = true
      cancelAnimationFrame(frameId)
      clearTimeout(frameId)
      resizeObserver.disconnect()
      controls.dispose()
      disposeObjectTree(scene)
      envTexture.dispose()
      outfieldTex.dispose()
      pitchTex.dispose()
      bannerTex.dispose()
      ballTex.dispose()
      renderer.dispose()
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement)
      }
    },
  }
}
