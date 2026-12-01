/*!
 * plan3d-card v0.1.0
 * A lively, cosy 3D floor plan card for Home Assistant.
 * Rooms are plain YAML data - no builder, no paid model packs.
 * MIT License.
 */

const VERSION = "0.1.0";
const THREE_VERSION = "0.161.0";
const CDN = "https://cdn.jsdelivr.net/npm/three@" + THREE_VERSION;

let threePromise = null;
function loadThree() {
  if (!threePromise) threePromise = import(CDN + "/+esm");
  return threePromise;
}

const DEFAULTS = {
  title: "",
  wall_height: 1.35,
  wall_thickness: 0.16,
  wall_color: "#f6f0e6",
  auto_doors: true,
  door_width: 0.9,
  show_labels: true,
  show_hint: true,
  aspect_ratio: "16 / 10",
  background: "linear-gradient(160deg, #fdf7ee 0%, #f3e8d8 55%, #e8dac4 100%)",
};

const FLOOR_COLORS = ["#e6cda9", "#dcc6a8", "#e9d5bc", "#d8c4ac", "#e3d0b6", "#cfbba1", "#e8d2b4", "#d6c2a4"];
const FLOOR_KINDS = ["wood", "tiles", "carpet", "stone"];

const CSS = `
:host {
  display: block;
  --ha-card-background: #fbf7f2;
  --ha-card-border-radius: 22px;
  --ha-card-border-width: 0;
}
ha-card {
  overflow: hidden;
  border: 1px solid rgba(122, 100, 74, 0.12);
  box-shadow: 0 16px 36px rgba(88, 68, 46, 0.12);
}
#stage {
  position: relative;
  width: 100%;
  min-height: 300px;
  aspect-ratio: 16 / 10;
  background: linear-gradient(160deg, #fdf7ee 0%, #f3e8d8 55%, #e8dac4 100%);
  overflow: hidden;
  touch-action: none;
  cursor: grab;
  user-select: none;
  -webkit-user-select: none;
}
#stage.dragging { cursor: grabbing; }
canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}
#title {
  position: absolute;
  top: 16px;
  left: 20px;
  font: 600 17px/1.2 -apple-system, "Segoe UI", Roboto, sans-serif;
  color: #584a3b;
  letter-spacing: 0.01em;
  pointer-events: none;
}
#hint {
  position: absolute;
  left: 16px;
  bottom: 12px;
  font: 500 11.5px/1 -apple-system, "Segoe UI", Roboto, sans-serif;
  color: #87765f;
  background: rgba(255, 252, 246, 0.78);
  border: 1px solid rgba(122, 100, 74, 0.10);
  padding: 7px 11px;
  border-radius: 999px;
  pointer-events: none;
  white-space: nowrap;
}
#reset {
  position: absolute;
  top: 12px;
  right: 12px;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid rgba(122, 100, 74, 0.14);
  background: rgba(255, 252, 246, 0.82);
  color: #6b5b49;
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
  padding: 0;
}
#reset:hover { background: #fffdf8; }
#toast {
  position: absolute;
  left: 50%;
  bottom: 18px;
  transform: translate(-50%, 10px);
  opacity: 0;
  transition: opacity 160ms ease, transform 160ms ease;
  font: 500 12.5px/1 -apple-system, "Segoe UI", Roboto, sans-serif;
  color: #4f4335;
  background: rgba(255, 252, 246, 0.95);
  border: 1px solid rgba(122, 100, 74, 0.16);
  padding: 9px 14px;
  border-radius: 999px;
  pointer-events: none;
  box-shadow: 0 6px 18px rgba(88, 68, 46, 0.14);
  white-space: nowrap;
}
#toast.show { opacity: 1; transform: translate(-50%, 0); }
#loading {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font: 500 13px/1 -apple-system, "Segoe UI", Roboto, sans-serif;
  color: #8a7a66;
}
`;

function toNum(value, fallback) {
  const n = typeof value === "string" ? parseFloat(value) : value;
  return typeof n === "number" && isFinite(n) ? n : fallback;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

class Plan3DCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._cfg = null;
    this._rooms = [];
    this._hass = null;
    this._shadowBuilt = false;
    this._pressed = new Map();
    this._drag = null;
    this._pinch = null;
    this._raf = 0;
    this._seq = 0;
    this._camera = null;
    this._renderer = null;
    this._scene = null;
    this._root = null;
    this._three = null;
    this._roomMeshes = [];
    this._texCache = {};
    this._cam = { azimuth: 0.72, polar: 0.75, radius: 20 };
    this._radiusMin = 4;
    this._radiusMax = 90;
    this._toastTimer = 0;
  }

  static getStubConfig() {
    return {
      title: "Zuhause",
      rooms: [
        { name: "Wohnen", x: 0, z: 0, w: 4, d: 3.4, floor: "wood" },
        { name: "Kueche", x: 4, z: 0, w: 2.6, d: 3.4, floor: "tiles" },
        { name: "Bad", x: 4, z: 3.4, w: 2.6, d: 1.6, floor: "tiles" },
      ],
    };
  }

  setConfig(config) {
    if (!config) throw new Error("plan3d: keine Konfiguration vorhanden");
    const rawRooms = Array.isArray(config.rooms) ? config.rooms : [];
    if (!rawRooms.length) {
      throw new Error("plan3d: 'rooms' ist leer - mindestens ein Raum wird benoetigt");
    }

    this._cfg = Object.assign({}, DEFAULTS, config);
    this._rooms = rawRooms.map((raw, index) => {
      const entities = [];
      if (raw.entity) entities.push(raw.entity);
      if (Array.isArray(raw.entities)) raw.entities.forEach((id) => entities.push(id));
      return {
        name: raw.name || "Raum " + (index + 1),
        x: toNum(raw.x, 0),
        z: toNum(raw.z, 0),
        w: Math.max(0.6, toNum(raw.w, 3)),
        d: Math.max(0.6, toNum(raw.d, 3)),
        area: raw.area || null,
        entities: entities,
        color: raw.color || FLOOR_COLORS[index % FLOOR_COLORS.length],
        floor: FLOOR_KINDS.indexOf(raw.floor) >= 0 ? raw.floor : "wood",
        _lit: false,
        _glow: 0,
        _mesh: null,
        _mat: null,
        _lamp: null,
      };
    });

    this._teardown();
    this._ensureShell();
    this._init();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._scene) this._applyStates();
  }

  get hass() {
    return this._hass;
  }

  getCardSize() {
    return 8;
  }

  connectedCallback() {
    if (this._cfg && this._scene) {
      this._resize();
      this._loop();
    }
  }

  disconnectedCallback() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  /* ---------- DOM ---------- */

  _ensureShell() {
    if (this._shadowBuilt) {
      this._stage.style.aspectRatio = this._cfg.aspect_ratio;
      this._stage.style.background = this._cfg.background;
      this._titleEl.textContent = this._cfg.title || "";
      this._titleEl.style.display = this._cfg.title ? "block" : "none";
      this._hintEl.style.display = this._cfg.show_hint === false ? "none" : "block";
      return;
    }

    this.shadowRoot.innerHTML =
      "<style>" + CSS + "</style>" +
      '<ha-card>' +
      '  <div id="stage">' +
      '    <canvas></canvas>' +
      '    <div id="title"></div>' +
      '    <div id="hint">Tippen: Licht an/aus &middot; Ziehen: drehen &middot; Rad: zoomen</div>' +
      '    <button id="reset" title="Ansicht zuruecksetzen">&#8962;</button>' +
      '    <div id="toast"></div>' +
      '    <div id="loading">3D-Karte wird gebaut ...</div>' +
      '  </div>' +
      '</ha-card>';

    this._stage = this.shadowRoot.getElementById("stage");
    this._titleEl = this.shadowRoot.getElementById("title");
    this._hintEl = this.shadowRoot.getElementById("hint");
    this._toastEl = this.shadowRoot.getElementById("toast");
    this._loadingEl = this.shadowRoot.getElementById("loading");
    this._resetBtn = this.shadowRoot.getElementById("reset");

    this._stage.style.aspectRatio = this._cfg.aspect_ratio;
    this._stage.style.background = this._cfg.background;
    this._titleEl.textContent = this._cfg.title || "";
    this._titleEl.style.display = this._cfg.title ? "block" : "none";
    this._hintEl.style.display = this._cfg.show_hint === false ? "none" : "block";

    this._bindControls();
    this._shadowBuilt = true;
  }

  _bindControls() {
    const stage = this._stage;
    stage.addEventListener("pointerdown", (ev) => this._onDown(ev));
    stage.addEventListener("pointermove", (ev) => this._onMove(ev));
    stage.addEventListener("pointerup", (ev) => this._onUp(ev));
    stage.addEventListener("pointercancel", (ev) => this._onUp(ev));
    stage.addEventListener("pointerleave", (ev) => this._onUp(ev));
    stage.addEventListener("wheel", (ev) => this._onWheel(ev), { passive: false });
    stage.addEventListener("contextmenu", (ev) => ev.preventDefault());
    this._resetBtn.addEventListener("click", () => this._resetView());

    if (typeof ResizeObserver !== "undefined") {
      this._ro = new ResizeObserver(() => this._resize());
      this._ro.observe(stage);
    }
  }

  /* ---------- Aufbau ---------- */

  async _init() {
    const mine = ++this._seq;
    if (this._loadingEl) this._loadingEl.style.display = "flex";

    let THREE;
    try {
      THREE = await loadThree();
    } catch (err) {
      this._fail("three.js konnte nicht geladen werden (Internet/CDN?)");
      return;
    }
    if (mine !== this._seq || !this._stage) return;

    this._three = THREE;
    this._roomMeshes = [];

    const oldCanvas = this.shadowRoot.querySelector("canvas");
    const canvas = document.createElement("canvas");
    if (oldCanvas && oldCanvas.parentNode) oldCanvas.parentNode.replaceChild(canvas, oldCanvas);
    else this._stage.appendChild(canvas);

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
    } catch (err) {
      this._fail("WebGL ist in diesem Browser nicht verfuegbar");
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if ("outputColorSpace" in renderer) renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    this._renderer = renderer;

    const scene = new THREE.Scene();
    this._scene = scene;

    const bounds = this._bounds();
    const root = new THREE.Group();
    root.position.set(-(bounds.minX + bounds.maxX) / 2, 0, -(bounds.minZ + bounds.maxZ) / 2);
    scene.add(root);
    this._root = root;

    this._addLights(THREE, scene, bounds);
    this._addFloors(THREE, root);
    this._addWalls(THREE, root);
    this._addLabels(THREE, root);
    this._addModels(THREE, root);
    this._setupCamera(THREE, bounds);

    this._resize();
    this._applyStates();
    this._loop();

    setTimeout(() => {
      if (this._loadingEl) this._loadingEl.style.display = "none";
    }, 220);
  }

  _fail(message) {
    console.error("[plan3d] " + message);
    if (this._loadingEl) {
      this._loadingEl.style.display = "flex";
      this._loadingEl.textContent = message;
    }
  }

  _bounds() {
    let minX = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (const room of this._rooms) {
      minX = Math.min(minX, room.x);
      minZ = Math.min(minZ, room.z);
      maxX = Math.max(maxX, room.x + room.w);
      maxZ = Math.max(maxZ, room.z + room.d);
    }
    return { minX: minX, minZ: minZ, maxX: maxX, maxZ: maxZ, w: maxX - minX, d: maxZ - minZ };
  }

  _addLights(THREE, scene, bounds) {
    const span = Math.max(bounds.w, bounds.d, 6);
    const hemi = new THREE.HemisphereLight(0xfff4e0, 0xdcc9ae, 1.15);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff0d8, 2.2);
    sun.position.set(span * 0.55, span * 1.15, span * 0.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const size = span * 0.85 + 3;
    sun.shadow.camera.left = -size;
    sun.shadow.camera.right = size;
    sun.shadow.camera.top = size;
    sun.shadow.camera.bottom = -size;
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = span * 6 + 30;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    scene.add(sun);
    scene.add(sun.target);

    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(span * 6, span * 6),
      new THREE.ShadowMaterial({ color: 0x6b5540, opacity: 0.16 })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -0.14;
    shadowPlane.receiveShadow = true;
    scene.add(shadowPlane);
  }

  _addFloors(THREE, root) {
    for (const room of this._rooms) {
      const texture = this._floorTexture(THREE, room.floor, room.w, room.d);
      const material = new THREE.MeshStandardMaterial({
        color: room.color,
        map: texture,
        roughness: 0.92,
        metalness: 0.0,
      });
      material.emissive = new THREE.Color(0xffb26b);
      material.emissiveIntensity = 0;

      const mesh = new THREE.Mesh(new THREE.BoxGeometry(room.w, 0.12, room.d), material);
      mesh.position.set(room.x + room.w / 2, -0.06, room.z + room.d / 2);
      mesh.receiveShadow = true;
      mesh.userData.room = room;
      root.add(mesh);

      const lamp = new THREE.PointLight(0xffc27d, 0, Math.max(room.w, room.d) * 1.3, 2);
      lamp.position.set(room.x + room.w / 2, 0.9, room.z + room.d / 2);
      root.add(lamp);

      room._mesh = mesh;
      room._mat = material;
      room._lamp = lamp;
      this._roomMeshes.push(mesh);
    }
  }

  _floorTexture(THREE, kind, width, depth) {
    const cacheKey = kind;
    if (!this._texCache[cacheKey]) this._texCache[cacheKey] = this._makeTexture(THREE, kind);
    const tex = this._texCache[cacheKey].clone();
    tex.needsUpdate = true;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(Math.max(1, Math.round(width / 2)), Math.max(1, Math.round(depth / 2)));
    return tex;
  }

  _makeTexture(THREE, kind) {
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#cdc6bb";
    ctx.fillRect(0, 0, size, size);

    if (kind === "wood") {
      for (let y = 0; y < size; y += 32) {
        ctx.fillStyle = "rgba(255,255,255," + (y % 64 === 0 ? 0.05 : 0.02) + ")";
        ctx.fillRect(0, y, size, 30);
        ctx.strokeStyle = "rgba(92, 70, 48, 0.20)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(size, y + 0.5);
        ctx.stroke();
        ctx.strokeStyle = "rgba(92, 70, 48, 0.09)";
        for (let i = 0; i < 3; i++) {
          const gy = y + 8 + i * 8;
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.bezierCurveTo(64, gy + 2, 160, gy - 3, size, gy + 1);
          ctx.stroke();
        }
        const joint = (y / 32) % 2 === 0 ? 128 : 72;
        ctx.strokeStyle = "rgba(92, 70, 48, 0.16)";
        ctx.beginPath();
        ctx.moveTo(joint, y);
        ctx.lineTo(joint, y + 32);
        ctx.stroke();
      }
    } else if (kind === "tiles") {
      const step = 64;
      ctx.strokeStyle = "rgba(120, 106, 88, 0.22)";
      ctx.lineWidth = 2;
      for (let i = 0; i <= size; i += step) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, size);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, i);
        ctx.lineTo(size, i);
        ctx.stroke();
      }
      ctx.fillStyle = "rgba(255,255,255,0.16)";
      ctx.fillRect(6, 6, step - 12, step - 12);
    } else if (kind === "carpet") {
      for (let i = 0; i < 2600; i++) {
        const x = Math.random() * size;
        const y = Math.random() * size;
        ctx.fillStyle = Math.random() > 0.5 ? "rgba(255,255,255,0.10)" : "rgba(90,76,60,0.08)";
        ctx.fillRect(x, y, 2, 2);
      }
    } else {
      for (let i = 0; i < 46; i++) {
        const x = Math.random() * size;
        const y = Math.random() * size;
        const r = 14 + Math.random() * 34;
        ctx.fillStyle = Math.random() > 0.5 ? "rgba(255,255,255,0.07)" : "rgba(96,84,70,0.07)";
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    if ("colorSpace" in tex) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  _addWalls(THREE, root) {
    const height = Math.max(0.4, toNum(this._cfg.wall_height, DEFAULTS.wall_height));
    const thickness = Math.max(0.05, toNum(this._cfg.wall_thickness, DEFAULTS.wall_thickness));
    const doorWidth = Math.max(0.4, toNum(this._cfg.door_width, DEFAULTS.door_width));

    const segments = [];
    const counts = new Map();
    for (const room of this._rooms) {
      const x0 = room.x;
      const x1 = room.x + room.w;
      const z0 = room.z;
      const z1 = room.z + room.d;
      const sides = [
        ["x", z0, x0, x1],
        ["x", z1, x0, x1],
        ["z", x0, z0, z1],
        ["z", x1, z0, z1],
      ];
      for (const side of sides) {
        const axis = side[0];
        const at = side[1];
        const from = Math.min(side[2], side[3]);
        const to = Math.max(side[2], side[3]);
        const key = axis + "|" + at.toFixed(2) + "|" + from.toFixed(2) + "|" + to.toFixed(2);
        counts.set(key, (counts.get(key) || 0) + 1);
        segments.push({ axis: axis, at: at, from: from, to: to, key: key });
      }
    }

    const unique = [];
    const seen = new Set();
    for (const seg of segments) {
      if (seen.has(seg.key)) continue;
      seen.add(seg.key);
      unique.push(seg);
    }

    const openings = [];
    const manualDoors = Array.isArray(this._cfg.doors) ? this._cfg.doors : [];
    for (const door of manualDoors) {
      const axis = door.axis === "z" ? "z" : "x";
      const width = Math.max(0.4, toNum(door.width, doorWidth));
      openings.push({
        axis: axis,
        at: axis === "x" ? toNum(door.z, 0) : toNum(door.x, 0),
        center: axis === "x" ? toNum(door.x, 0) : toNum(door.z, 0),
        width: width,
      });
    }

    if (this._cfg.auto_doors !== false) {
      for (const seg of unique) {
        if ((counts.get(seg.key) || 0) < 2) continue;
        if (seg.to - seg.from < doorWidth * 1.6) continue;
        openings.push({
          axis: seg.axis,
          at: seg.at,
          center: (seg.from + seg.to) / 2,
          width: doorWidth,
        });
      }
    }

    const pieces = [];
    for (const seg of unique) {
      const cuts = [];
      for (const op of openings) {
        if (op.axis !== seg.axis) continue;
        if (Math.abs(op.at - seg.at) > 0.35) continue;
        const start = Math.max(seg.from, op.center - op.width / 2);
        const end = Math.min(seg.to, op.center + op.width / 2);
        if (end - start <= 0.05) continue;
        cuts.push([start, end]);
      }
      cuts.sort((a, b) => a[0] - b[0]);
      let cursor = seg.from;
      for (const cut of cuts) {
        if (cut[0] > cursor + 0.06) pieces.push({ axis: seg.axis, at: seg.at, from: cursor, to: cut[0] });
        cursor = Math.max(cursor, cut[1]);
      }
      if (seg.to > cursor + 0.06) pieces.push({ axis: seg.axis, at: seg.at, from: cursor, to: seg.to });
    }

    const material = new THREE.MeshStandardMaterial({
      color: this._cfg.wall_color,
      roughness: 0.95,
      metalness: 0.0,
    });

    for (const piece of pieces) {
      const length = piece.to - piece.from;
      const geo = new THREE.BoxGeometry(
        piece.axis === "x" ? length : thickness,
        height,
        piece.axis === "x" ? thickness : length
      );
      const mesh = new THREE.Mesh(geo, material);
      mesh.position.set(
        piece.axis === "x" ? (piece.from + piece.to) / 2 : piece.at,
        height / 2,
        piece.axis === "x" ? piece.at : (piece.from + piece.to) / 2
      );
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
    }
  }

  _addLabels(THREE, root) {
    if (this._cfg.show_labels === false) return;
    for (const room of this._rooms) {
      const sprite = this._labelSprite(THREE, room.name);
      if (!sprite) continue;
      sprite.position.set(room.x + room.w / 2, 0.62, room.z + room.d / 2);
      root.add(sprite);
    }
  }

  _labelSprite(THREE, text) {
    const canvas = document.createElement("canvas");
    const measure = canvas.getContext("2d");
    const font = '600 34px -apple-system, "Segoe UI", Roboto, sans-serif';
    measure.font = font;
    const textWidth = Math.ceil(measure.measureText(text).width);
    const padX = 22;
    canvas.width = textWidth + padX * 2;
    canvas.height = 60;
    const ctx = canvas.getContext("2d");
    const radius = 24;
    const x = 1;
    const y = 8;
    const w = canvas.width - 2;
    const h = 44;
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
    ctx.fillStyle = "rgba(255, 252, 246, 0.92)";
    ctx.fill();
    ctx.strokeStyle = "rgba(120, 100, 74, 0.18)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.font = font;
    ctx.fillStyle = "#4f4335";
    ctx.textBaseline = "middle";
    ctx.fillText(text, padX, y + h / 2 + 1);

    const tex = new THREE.CanvasTexture(canvas);
    if ("colorSpace" in tex) tex.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    const sprite = new THREE.Sprite(material);
    const unit = 0.011;
    sprite.scale.set(canvas.width * unit, canvas.height * unit, 1);
    return sprite;
  }

  async _addModels(THREE, root) {
    const objects = Array.isArray(this._cfg.objects) ? this._cfg.objects : [];
    const withModel = objects.filter((item) => item && item.model);
    if (!withModel.length) return;

    let GLTFLoader;
    try {
      const mod = await import(CDN + "/examples/jsm/loaders/GLTFLoader.js/+esm");
      GLTFLoader = mod.GLTFLoader;
    } catch (err) {
      console.warn("[plan3d] GLTFLoader nicht verfuegbar", err);
      return;
    }
    if (!GLTFLoader) return;

    const loader = new GLTFLoader();
    for (const item of withModel) {
      try {
        const gltf = await new Promise((resolve, reject) => {
          loader.load(item.model, resolve, undefined, reject);
        });
        const scene = gltf.scene || (gltf.scenes && gltf.scenes[0]);
        if (!scene) continue;
        scene.scale.setScalar(toNum(item.scale, 1));
        scene.position.set(toNum(item.x, 0), toNum(item.y, 0), toNum(item.z, 0));
        scene.rotation.y = (toNum(item.rotate, 0) * Math.PI) / 180;
        scene.traverse((node) => {
          if (node.isMesh) {
            node.castShadow = true;
            node.receiveShadow = true;
          }
        });
        root.add(scene);
      } catch (err) {
        console.warn("[plan3d] Modell konnte nicht geladen werden: " + item.model, err);
      }
    }
  }

  /* ---------- Kamera ---------- */

  _setupCamera(THREE, bounds) {
    const span = Math.max(bounds.w, bounds.d, 6);
    const config = this._cfg.camera || {};
    this._cam.azimuth = toNum(config.azimuth, 0.72);
    this._cam.polar = clamp(toNum(config.polar, 0.72), 0.2, 1.25);
    this._cam.radius = toNum(config.zoom, 1) > 0 ? (span * 1.45 + 2.5) / toNum(config.zoom, 1) : span * 1.45 + 2.5;
    this._radiusMin = span * 0.4;
    this._radiusMax = span * 4.5;
    this._defaultCam = { azimuth: this._cam.azimuth, polar: this._cam.polar, radius: this._cam.radius };
    this._target = new THREE.Vector3(0, 0.4, 0);
    this._camera = new THREE.PerspectiveCamera(38, 1, 0.1, 800);
    this._applyCamera();
  }

  _applyCamera() {
    if (!this._camera) return;
    const c = this._cam;
    const t = this._target;
    const horizontal = Math.sin(c.polar) * c.radius;
    this._camera.position.set(
      t.x + horizontal * Math.sin(c.azimuth),
      t.y + Math.cos(c.polar) * c.radius,
      t.z + horizontal * Math.cos(c.azimuth)
    );
    this._camera.lookAt(t);
  }

  _resetView() {
    if (!this._defaultCam) return;
    this._cam.azimuth = this._defaultCam.azimuth;
    this._cam.polar = this._defaultCam.polar;
    this._cam.radius = this._defaultCam.radius;
    this._applyCamera();
  }

  _resize() {
    if (!this._renderer || !this._camera || !this._stage) return;
    const width = this._stage.clientWidth;
    const height = this._stage.clientHeight;
    if (!width || !height) return;
    this._renderer.setSize(width, height, false);
    this._camera.aspect = width / height;
    this._camera.updateProjectionMatrix();
  }

  /* ---------- Eingabe ---------- */

  _onDown(ev) {
    if (!this._camera) return;
    this._pressed.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (this._pressed.size === 1) {
      this._drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, moved: 0 };
    } else if (this._pressed.size === 2) {
      this._drag = null;
      this._pinch = { distance: this._pinchDistance(), radius: this._cam.radius };
    }
  }

  _onMove(ev) {
    if (!this._camera || !this._pressed.has(ev.pointerId)) return;
    this._pressed.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

    if (this._pressed.size >= 2) {
      const distance = this._pinchDistance();
      if (this._pinch && this._pinch.distance > 0 && distance > 0) {
        this._cam.radius = clamp(
          this._pinch.radius * (this._pinch.distance / distance),
          this._radiusMin,
          this._radiusMax
        );
        this._applyCamera();
      }
      return;
    }

    if (!this._drag) return;
    const dx = ev.clientX - this._drag.x;
    const dy = ev.clientY - this._drag.y;
    this._drag.moved += Math.abs(dx) + Math.abs(dy);
    this._drag.x = ev.clientX;
    this._drag.y = ev.clientY;
    if (this._drag.moved < 3) return;
    this._stage.classList.add("dragging");
    this._cam.azimuth -= dx * 0.006;
    this._cam.polar = clamp(this._cam.polar - dy * 0.005, 0.2, 1.25);
    this._applyCamera();
  }

  _onUp(ev) {
    const wasHere = this._pressed.has(ev.pointerId);
    this._pressed.delete(ev.pointerId);
    if (this._pressed.size < 2) this._pinch = null;

    if (this._pressed.size === 0) {
      this._stage.classList.remove("dragging");
      const drag = this._drag;
      this._drag = null;
      if (wasHere && drag && drag.id === ev.pointerId && drag.moved < 5 && ev.type === "pointerup") {
        this._pick(ev);
      }
    }
  }

  _pinchDistance() {
    const points = [];
    this._pressed.forEach((point) => points.push(point));
    if (points.length < 2) return 0;
    const dx = points[0].x - points[1].x;
    const dy = points[0].y - points[1].y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  _onWheel(ev) {
    if (!this._camera) return;
    ev.preventDefault();
    const factor = ev.deltaY > 0 ? 1.1 : 0.91;
    this._cam.radius = clamp(this._cam.radius * factor, this._radiusMin, this._radiusMax);
    this._applyCamera();
  }

  _pick(ev) {
    if (!this._three || !this._camera || !this._roomMeshes.length) return;
    const THREE = this._three;
    if (!this._raycaster) this._raycaster = new THREE.Raycaster();
    const rect = this._stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const point = new THREE.Vector2(
      ((ev.clientX - rect.left) / rect.width) * 2 - 1,
      -(((ev.clientY - rect.top) / rect.height) * 2 - 1)
    );
    this._raycaster.setFromCamera(point, this._camera);
    const hits = this._raycaster.intersectObjects(this._roomMeshes, false);
    if (!hits.length) return;
    const room = hits[0].object.userData.room;
    if (room) this._toggleRoom(room);
  }

  _toggleRoom(room) {
    const on = !!room._lit;
    const service = on ? "turn_off" : "turn_on";
    const data = {};

    if (room.entities.length) {
      data.entity_id = room.entities.length === 1 ? room.entities[0] : room.entities.slice();
      if (this._hass && this._hass.callService) {
        this._hass.callService("homeassistant", service, data);
      }
    } else if (room.area) {
      data.area_id = room.area;
      if (this._hass && this._hass.callService) {
        this._hass.callService("light", service, data);
      }
    } else {
      this._toast(room.name + " - keine Entitaet verknuepft");
      return;
    }

    this._toast(room.name + " - Licht " + (on ? "aus" : "an"));
  }

  /* ---------- Zustaende ---------- */

  _applyStates() {
    const hass = this._hass;
    if (!hass || !hass.states) return;
    for (const room of this._rooms) room._lit = this._roomLit(room);
  }

  _roomLit(room) {
    const states = this._hass.states || {};
    let ids = room.entities;
    if (!ids.length && room.area) {
      if (!room._areaEntities) room._areaEntities = this._areaLights(room.area);
      ids = room._areaEntities;
    }
    for (const id of ids) {
      const state = states[id];
      if (state && state.state === "on") return true;
    }
    return false;
  }

  _areaLights(areaId) {
    const hass = this._hass;
    const entities = (hass && hass.entities) || {};
    const result = [];
    for (const entityId in entities) {
      if (entityId.indexOf("light.") !== 0) continue;
      const entry = entities[entityId];
      if (entry && entry.area_id === areaId) result.push(entityId);
    }
    return result;
  }

  _toast(text) {
    if (!this._toastEl) return;
    this._toastEl.textContent = text;
    this._toastEl.classList.add("show");
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this._toastEl.classList.remove("show");
    }, 1500);
  }

  /* ---------- Render-Loop ---------- */

  _loop() {
    if (this._raf) return;
    const tick = () => {
      this._raf = requestAnimationFrame(tick);
      if (!this._renderer || !this._scene || !this._camera) return;
      for (const room of this._rooms) {
        const target = room._lit ? 1 : 0;
        room._glow = room._glow + (target - room._glow) * 0.14;
        if (room._mat) room._mat.emissiveIntensity = room._glow * 0.5;
        if (room._lamp) room._lamp.intensity = room._glow * 9;
      }
      this._renderer.render(this._scene, this._camera);
    };
    this._raf = requestAnimationFrame(tick);
  }

  _teardown() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
    if (this._ro) {
      this._ro.disconnect();
      this._ro = null;
    }
    if (this._renderer) {
      try {
        this._renderer.dispose();
        if (this._renderer.forceContextLoss) this._renderer.forceContextLoss();
      } catch (err) {
        /* egal */
      }
      this._renderer = null;
    }
    this._scene = null;
    this._camera = null;
    this._root = null;
    this._roomMeshes = [];
    this._texCache = {};
    this._pressed.clear();
    this._drag = null;
    this._pinch = null;
  }
}

if (!customElements.get("plan3d")) customElements.define("plan3d", Plan3DCard);

window.customCards = window.customCards || [];
window.customCards.push({
  type: "plan3d",
  name: "plan3d",
  description: "Gemuetliche 3D-Hauskarte - Raeume per YAML, Tippen schaltet das Licht",
  preview: true,
});

console.info("%c plan3d-card " + VERSION + " ", "background:#c8a97e;color:#fff;border-radius:4px");
