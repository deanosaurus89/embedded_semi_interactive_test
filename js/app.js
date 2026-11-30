import * as THREE from "three";
import { TumbleControls } from "./tumble-controls.js";
import { pickGesture, tapSlop } from "./pointertap.js";
import { ViewCube } from "./viewcube.js";
import { keepLegacyFit, projectOutline } from "./polyline.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { createDataSource, normalizeMeasurements } from "./data-source.js";
import {
  add,
  scale,
  normalize,
  basisFromNormal,
  circleFromThreePoints,
  circleFromCenterAndEdge,
  rectangleFromThreePoints,
  sampleCircle,
  GEOMETRY_PALETTE,
} from "./geometry.js";
import { DEFAULT_TEMPLATE, normalizeTemplate, renderFlag } from "./label-template.js";
import { fitType, formatFit } from "./fit.js";
import { buildMesh, nearestFeaturePoint } from "./mesh-select.js";
import { startWizard } from "./wizard.js";
import { centerPoint, constrainToContour, distancePointToTriangle, footOnFeature, nearestFoot } from "./anchors.js";
import { viewDocument } from "./views.js";
import { controlLabel, humanText, isGuid } from "./labels.js";
import { bucketsFromPieces } from "./histogram.js";
import { lastParts, renderBubbleTimeline } from "./bubble-timeline.js";
import { brushFaces, surfaceAnchor } from "./brush.js";

const PAGE_VERSION = "1.6.1";
const HELPER_ORIGIN = "http://localhost:8765";

function helperOrigin() {
  const host = location.hostname;
  if (host === "localhost" || host === "127.0.0.1") return location.origin;
  return HELPER_ORIGIN;
}

const nativeFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  try {
    const raw = typeof input === "string" ? input : input.url;
    const url = new URL(raw, location.href);
    const same = url.origin === location.origin;
    if (same && url.pathname.includes("/api/") && helperOrigin() !== location.origin) {
      const next = new URL(HELPER_ORIGIN + url.pathname.slice(url.pathname.indexOf("/api/")) + url.search);
      return nativeFetch(next.href, init);
    }
  } catch {
    /* keep the original request */
  }
  return nativeFetch(input, init);
};

// Anchors and geometries are stored in the original OBJ coordinate system.
// The mesh is not moved, so a raycast hit can be saved as-is.
// data/layout.json is the published view. localStorage is a draft on this
// machine only and is written when the user finishes preparation.

const SETUP_KEY = "milkyway-setup-v2";
const LEGACY_KEY = "milkyway-merkmale-layout-v1";
const FILTER_KEY = "milkyway-merkmale-filter-v1";
const SVG_NS = "http://www.w3.org/2000/svg";

const TOOL_LABEL = {
  point: "Point",
  Surface: "Surface",
  Linie: "Line",
  Kreis: "Circle",
  Ebene: "Plane",
  Kugel: "Sphere",
  Zylinder: "Cylinder",
  Kegel: "Cone",
  Langloch: "Slot",
};

function toolLabel(tool) {
  return TOOL_LABEL[tool] || tool || "Feature";
}

const UI = {
  loading: "Loading the model …",
  modelError: "The model could not be loaded.",
  dataError: "The data could not be loaded.",
  webglError: "WebGL is not available in this browser.",
  emptyModel: "The model has no surfaces.",
  hint: "Orbit: left mouse button. Pan: middle or right mouse button. Zoom: wheel.",
  pickFirst: "Select a feature in the list or click its annotation.",
  pickMiss: "No hit on the surface.",
  anchorSet: "Anchor set. Confirm & next saves it.",
  geoMade: "Geometry created.",
  geoBad: "These points do not make a geometry.",
  finished: "Setup saved on this computer (local draft).",
  discarded: "Unsaved changes discarded.",
  exported: "Setup exported. Publish it as data/layout.json for everyone.",
  imported: "Setup imported (this computer only).",
  importInvalid: "The file is not a valid setup.",
  reset: "Local draft deleted. Published view loaded.",
  liveDown: "Live data is briefly unreachable. The last values stay.",
  assigned: "Feature assigned.",
};

const els = {
  partName: document.getElementById("part-name"),
  appVersion: document.getElementById("app-version"),
  demoNote: document.getElementById("demo-note"),
  wizard: document.getElementById("wizard"),
  changeSelection: document.getElementById("change-selection"),
  templateBadge: document.getElementById("template-badge"),
  viewBadge: document.getElementById("view-badge"),
  standBadge: document.getElementById("stand-badge"),
  dataBadge: document.getElementById("data-badge"),
  setupBadge: document.getElementById("setup-badge"),
  filterCount: document.getElementById("filter-count"),
  filterFrom: document.getElementById("filter-from"),
  filterTo: document.getElementById("filter-to"),
  filterQuick: document.querySelector(".filter-quick"),
  viewLock: document.getElementById("view-lock"),
  reconnect: document.getElementById("reconnect"),
  planeTools: document.getElementById("plane-tools"),
  planeKind: document.getElementById("plane-kind"),
  planeHint: document.getElementById("plane-hint"),
  planeClose: document.getElementById("plane-close"),
  prepare: document.getElementById("prepare"),
  finish: document.getElementById("finish"),
  discard: document.getElementById("discard"),
  exportBtn: document.getElementById("export"),
  importBtn: document.getElementById("import"),
  importFile: document.getElementById("import-file"),
  resetBtn: document.getElementById("reset"),
  editor: document.getElementById("editor"),
  stage: document.getElementById("stage"),
  view: document.getElementById("view"),
  leaders: document.getElementById("leaders"),
  flags: document.getElementById("flags"),
  hint: document.getElementById("hint"),
  toast: document.getElementById("toast"),
  loading: document.getElementById("loading"),
  loadingText: document.getElementById("loading-text"),
  tool: document.getElementById("tool"),
  charSelect: document.getElementById("char-select"),
  charList: document.getElementById("char-list"),
  geoPanel: document.getElementById("geo-panel"),
  geoColor: document.getElementById("geo-color"),
  geoWidth: document.getElementById("geo-width"),
  geoOpacity: document.getElementById("geo-opacity"),
  geoAttach: document.getElementById("geo-attach"),
  footMode: document.getElementById("foot-mode"),
  assignStep: document.getElementById("assign-step"),
  assignName: document.getElementById("assign-name"),
  modePoint: document.getElementById("mode-point"),
  modeGeometry: document.getElementById("mode-geometry"),
  geometryTypeWrap: document.getElementById("geometry-type-wrap"),
  assignNext: document.getElementById("assign-next"),
  assignDone: document.getElementById("assign-done"),
  assignConfirm: document.getElementById("assign-confirm"),
  confirmHint: document.getElementById("confirm-hint"),
  editorClose: document.getElementById("editor-close"),
  steps: document.getElementById("steps"),
  modeView: document.getElementById("mode-view"),
  timeline: document.getElementById("timeline"),
  timelineBars: document.getElementById("timeline-bars"),
  timelineTotal: document.getElementById("timeline-total"),
  bubbleMount: document.getElementById("bubble-timeline"),
  basisAll: document.getElementById("basis-all"),
  basisSel: document.getElementById("basis-sel"),
  timelineSelected: document.getElementById("timeline-selected"),
  loadRetry: document.getElementById("load-retry"),
  iframeCode: document.getElementById("iframe-code"),
  iframeDialog: document.getElementById("iframe-dialog"),
  iframeSnippet: document.getElementById("iframe-snippet"),
  iframeCopy: document.getElementById("iframe-copy"),
  iframeClose: document.getElementById("iframe-close"),
  timelineHide: document.getElementById("timeline-hide"),
  timelineShow: document.getElementById("timeline-show"),
  timelineCollapsed: document.getElementById("timeline-collapsed"),
  collapsedChip: document.getElementById("collapsed-chip"),
  rangeNote: document.getElementById("range-note"),
  stats: document.getElementById("stats"),
  statsTotal: document.getElementById("stats-total"),
  statsSpan: document.getElementById("stats-span"),
  hist: document.getElementById("hist"),
  histYears: document.getElementById("hist-years"),
  histSel: document.getElementById("hist-sel"),
  histAxis: document.getElementById("hist-axis"),
  datePop: document.getElementById("date-pop"),
  rangePop: document.getElementById("range-pop"),
  popFrom: document.getElementById("pop-from"),
  popTo: document.getElementById("pop-to"),
  popApply: document.getElementById("pop-apply"),
  assignBar: document.getElementById("assign-bar"),
  merkmalChips: document.getElementById("merkmal-chips"),
  assignSwatch: document.getElementById("assign-swatch"),
  pointSlots: document.getElementById("point-slots"),
  blkType: document.getElementById("blk-type"),
  blkPoints: document.getElementById("blk-points"),
  blkFoot: document.getElementById("blk-foot"),
  blkLabel: document.getElementById("blk-label"),
  colorPalette: document.getElementById("color-palette"),
  viewSave: document.getElementById("view-save"),
  viewOpen: document.getElementById("view-open"),
  viewDialog: document.getElementById("view-dialog"),
  viewName: document.getElementById("view-name"),
  viewSaveOk: document.getElementById("view-save-ok"),
  viewList: document.getElementById("view-list"),
  geoDelete: document.getElementById("geo-delete"),
  snap: document.getElementById("snap"),
  pickStatus: document.getElementById("pick-status"),
  fitPreview: document.getElementById("fit-preview"),
  fitSummary: document.getElementById("fit-summary"),
  fitOk: document.getElementById("fit-ok"),
  fitMore: document.getElementById("fit-more"),
  fitUndo: document.getElementById("fit-undo"),
  fitCancel: document.getElementById("fit-cancel"),
  templateForm: document.getElementById("template-form"),
  refreshSeconds: document.getElementById("refresh-seconds"),
};

const state = {
  data: null,
  dataMode: "example",
  published: null,
  saved: null,
  setup: null,
  usingDraft: false,
  edit: false,
  selectedId: null,
  selectedGeometryId: null,
  tool: "point",
  snap: true,
  picks: [],
  extraArmed: false,
  preview: null,
  draftPoints: [],
  filterCount: 20,
  selection: { kind: "last", count: 20, from: "", to: "" },
  geometryLocked: false,
  filterFrom: "",
  filterTo: "",
  prepareCollapsed: false,
  viewLocked: true,
  reconnect: false,
  layoutTemplateId: "",
  planeKind: "quad",
  polylineClosed: false,
  nearFirst: false,
  model: null,
  warnedLive: false,
  session: null,
  loadedModels: [],
  holdLayout: false,
  liveTimer: 0,
  liveInterval: 60,
  wizardStep: "search",
  histCollapsed: false,
  timelineBasis: "all",
  anchorMode: "geometry",
  selectMethod: "points",
  brushRadius: 8,
  triangles: [],
  triFoot: "centroid",
  dirty: false,
  timelineBody: null,
  histDrag: null,
};

const PICK_MIN = { Linie: 2, Kreis: 3, Ebene: 3, Surface: 3, Kugel: 4, Zylinder: 4, Kegel: 4, Langloch: 6 };
const PICK_EXTRA = new Set(["Ebene", "Kreis", "Kugel"]);
const PICK_HINT = {
  Linie: ["start", "end"],
  Kreis: ["on the circle", "on the circle", "on the circle"],
  Ebene: ["on the plane", "on the plane", "on the plane", "on the plane"],
  Zylinder: ["on the circle", "on the circle", "on the circle", "along the depth"],
  Kegel: ["on the circle", "on the circle", "on the circle", "along the depth"],
  Kugel: ["on the sphere", "on the sphere", "on the sphere", "on the sphere"],
  Langloch: ["first round end", "first round end", "first round end", "other round end", "other round end", "other round end"],
};
const numberTextures = new Map();
const geometryGroups = new Map();
let pickRoot;
let viewCube;
let hoverMarker;
let triangleMesh;
const scratch = new THREE.Vector3();
const pointerNdc = new THREE.Vector2();
let renderer;
let scene;
let camera;
let controls;
let raycaster;
let geometryRoot;
let toastTimer = 0;
let viewSavedThisOpen = false;
let loopOn = false;
let pointerDown = null;
let handleDrag = null;
let discardTimer = 0;
let resetTimer = 0;
let cameraIsSaved = false;
let source;
const chartTip = document.createElement("div");
chartTip.id = "chart-tip";
chartTip.hidden = true;

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

main().catch((error) => {
  console.error(error);
  if (document.body.dataset.ready !== "error") fail(UI.dataError);
});

async function main() {
  bindUi();
  restoreFilter();
  initViewer();
  syncChrome();

  const params = new URLSearchParams(location.search);
  const helper = await detectHelper();
  showVersions(helper?.version || "");
  if (helper) {
    await startAuthor(params);
    return;
  }
  if (els.demoNote) els.demoNote.hidden = false;

  const layoutUrl = new URL("../data/layout.json", import.meta.url);
  const exampleUrl = new URL("../data/example-measurements.json", import.meta.url);
  const liveUrl = new URL("../data/live-measurements.json", import.meta.url);
  const modelUrl = await chooseModelUrl();

  const layout = await fetch(layoutUrl)
    .then((response) => (response.ok ? response.json() : { placements: {} }))
    .catch(() => ({ placements: {} }));
  let model = null;
  state.modelFailed = false;
  try {
    model = await loadModel(modelUrl);
  } catch (error) {
    console.error(error);
    state.modelFailed = true;
    state.modelError = error?.message || UI.modelError;
    showLoadFailure(state.modelError);
    model = new THREE.Group();
    scene.add(model);
  }

  state.published = normalizeSetup(layout);
  const draft = readDraft();
  state.usingDraft = Boolean(draft);
  state.saved = clone(draft || state.published);
  state.setup = clone(state.saved);
  state.model = model;
  indexLoadedModel(model);
  if (params.has("probe")) window.__probe = probeApi();
  cameraIsSaved = Boolean(state.setup.camera);
  syncChrome();
  resizeRenderer();
  if (!state.modelFailed) {
    if (state.setup.camera) applyCamera(state.setup.camera);
    else frameModel(model, null);
  }
  rebuildGeometries();

  source = createDataSource({
    exampleUrl: exampleUrl.href,
    liveUrl: () => {
      const url = new URL(liveUrl.href);
      url.searchParams.set("top", state.filterCount === "all" ? "5000" : String(state.filterCount || 20));
      if (state.filterFrom) url.searchParams.set("from", state.filterFrom);
      if (state.filterTo) url.searchParams.set("to", state.filterTo);
      return url.href;
    },
    intervalSeconds: () => {
      const fromQuery = Number(params.get("refresh"));
      if (Number.isFinite(fromQuery) && fromQuery >= 5) return fromQuery;
      return state.setup?.refreshSeconds || state.data?.refreshSeconds || 60;
    },
    onData: acceptData,
    onStatus: (status) => {
      if (!status.ok && status.mode === "live" && !state.warnedLive) {
        state.warnedLive = true;
        toast(UI.liveDown);
      }
      if (status.ok) state.warnedLive = false;
    },
  });
  await source.start();

  watchStageSize();
  const observer = new ResizeObserver(() => {
    resizeRenderer();
    if (!cameraIsSaved && !state.userMovedCamera && state.model) frameModel(state.model, measureFlagBand());
    autoPlace();
    applyAllPositions();
    updateLeaders();
  });
  observer.observe(els.stage);
  if (state.modelFailed) showLoadFailure(state.modelError);
  else reveal();
  startLoop();

  if (params.has("debug")) {
    window.__merkmale = {
      state,
      currentSetup,
      projectToStage,
      acceptData,
    };
  }
}

function showVersions(helperVersion) {
  if (els.appVersion) {
    els.appVersion.textContent = helperVersion
      ? `Page ${PAGE_VERSION} / Helper ${helperVersion}`
      : `Page ${PAGE_VERSION}`;
  }
  const banner = document.getElementById("version-banner");
  if (!banner) return;
  if (helperVersion && helperVersion !== PAGE_VERSION) {
    banner.hidden = false;
    banner.textContent = `Local helper is outdated (${helperVersion}). Replace DL-Merkmal-Viewer.cmd and restart.`;
  } else {
    banner.hidden = true;
  }
}

async function detectHelper() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch("/api/version", { cache: "no-store", signal: controller.signal });
    if (!response.ok) return null;
    const body = await response.json();
    if (!body?.version) return null;
    return body;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function startAuthor(params) {
  document.body.dataset.mode = "author";
  if (els.partName) els.partName.textContent = "";
  state.model = new THREE.Group();
  state.model.name = "models";
  scene.add(state.model);
  if (params.has("probe")) window.__probe = probeApi();
  syncChrome();
  resizeRenderer();
  watchStageSize();
  reveal();
  startLoop();
  if (els.changeSelection) {
    els.changeSelection.hidden = false;
    els.changeSelection.addEventListener("click", () => {
      if (els.wizard) els.wizard.hidden = false;
    });
  }
  for (const button of [els.viewSave, els.viewOpen]) if (button) button.hidden = false;
  try {
    const settings = await fetch("/api/settings", { cache: "no-store" });
    if (settings.ok) {
      const body = await settings.json();
      if (Number(body.pollSeconds) >= 5) state.liveInterval = Number(body.pollSeconds);
    }
  } catch {
    /* interval stays at the default */
  }
  const fromQuery = Number(params.get("refresh") || params.get("poll"));
  if (Number.isFinite(fromQuery) && fromQuery >= 5) state.liveInterval = fromQuery;
  const viewName = params.get("view");
  if (viewName) {
    try {
      await loadNamedView(viewName);
      return;
    } catch (error) {
      toast(error.message || "View not loaded");
    }
  }
  startWizard({
    apply: applyAuthorSelection,
    previewModels: (models, onProgress) => loadHashedModels(models, false, onProgress),
    onStep: (name) => {
      state.wizardStep = name;
      renderSteps();
      syncModes();
    },
  });
}

async function applyAuthorSelection(selection) {
  els.loading.hidden = false;
  els.loading.classList.remove("is-error");
  if (els.loadRetry) els.loadRetry.hidden = true;
  const spinner = els.loading?.querySelector(".spinner");
  if (spinner) spinner.hidden = false;
  els.loadingText.textContent = "Loading models …";
  try {
    await loadHashedModels(selection.models, false);
  } catch (error) {
    showLoadFailure(error?.message || UI.modelError);
    throw error;
  }
  const partTemplate = selection.template?.id
    ? { id: selection.template.id, name: selection.template.name || "" }
    : { id: `piece:${selection.piece?.id || "teil"}`, name: selection.piece?.name || "" };
  const data = normalizeMeasurements({
    schemaVersion: 1,
    source: "live",
    refreshSeconds: Number(state.liveInterval) >= 5 ? Number(state.liveInterval) : 60,
    part: { id: selection.project.id, name: selection.project.name, template: partTemplate },
    pieces: [],
    features: [],
    characteristics: selection.controls.map(characteristicFromControl),
  });
  state.session = {
    projectId: selection.project?.id || "",
    projectName: selection.project?.name || "",
    templateId: selection.template?.id || null,
    templateName: selection.template?.name || "",
    pieceId: selection.template ? null : selection.piece?.id || null,
    pieceName: selection.template ? "" : selection.piece?.name || "",
  };
  state.loadedModels = selection.models.map((model) => ({ name: model.name, hash: model.hash, enabled: true }));
  acceptData(data, { mode: "live", initial: true, switched: true });
  assignPalette();
  document.body.classList.toggle("labels-small", Boolean(selection.smallLabels));
  if (selection.smallLabels && state.setup) {
    state.setup.labelTemplate.size = "S";
    if (state.saved) state.saved.labelTemplate.size = "S";
    renderFlags();
  }
  if (state.setup) state.saved = clone(state.setup);
  if (els.wizard) els.wizard.hidden = true;
  frameModel(state.model, null);
  cameraIsSaved = false;
  state.userMovedCamera = false;
  reveal();
  startLivePoll();
  beginEdit();
}

function characteristicFromControl(control) {
  const nominal = Number(control.nominal);
  const low = Number(control.tolerances?.low);
  const up = Number(control.tolerances?.up);
  const hasNominal = Number.isFinite(nominal);
  const lowN = Number.isFinite(low) ? low : 0;
  const upN = Number.isFinite(up) ? up : 0;
  const title = controlLabel(control);
  return {
    id: String(control.id),
    name: title,
    objectName: control.objectName || "",
    controlName: control.name || "",
    displayName: control.displayName || "",
    unit: "mm",
    nominal: hasNominal ? nominal : 0,
    usl: hasNominal ? nominal + upN : upN,
    lsl: hasNominal ? nominal + lowN : lowN,
    measurements: [],
  };
}

function clearModelGroup() {
  if (!state.model) return;
  while (state.model.children.length) {
    const child = state.model.children[0];
    child.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) obj.material.dispose();
    });
    state.model.remove(child);
  }
}

function acceptData(data, info) {
  state.data = data;
  state.dataMode = info.mode;
  const templateId = info.mode === "live" ? data.part?.template?.id || "" : "";
  const previousTemplate = state.layoutTemplateId;
  const templateChanged = info.mode === "live" && templateId !== state.layoutTemplateId;
  if (info.mode === "live" && (info.initial || info.switched || templateChanged)) {
    state.layoutTemplateId = templateId;
    const draft = readDraft();
    const base = emptySetup();
    base.labelTemplate = clone(state.published?.labelTemplate || base.labelTemplate);
    base.refreshSeconds = Number(state.liveInterval) >= 5
      ? Number(state.liveInterval)
      : (state.published?.refreshSeconds || base.refreshSeconds);
    base.camera = draft?.camera || null;
    const changedTemplate = Boolean(previousTemplate) && Boolean(templateId) && previousTemplate !== templateId;
    if (changedTemplate) {
      state.saved = clone(base);
      state.usingDraft = false;
      state.picks = [];
      state.preview = null;
      state.triangles = [];
      state.draftPoints = [];
      state.geometryLocked = false;
    } else {
      state.saved = clone(draft || base);
      state.usingDraft = Boolean(draft);
    }
    state.setup = clone(state.saved);
    adoptLivePlacements();
    cameraIsSaved = Boolean(state.setup.camera);
    document.body.dataset.ready = document.body.dataset.ready || "pending";
    renderFlags();
    if (!cameraIsSaved && state.model) frameModel(state.model, measureFlagBand());
    autoPlace();
    applyAllPositions();
    rebuildGeometries();
  } else if (info.initial) {
    ensurePlacementsForData();
    renderFlags();
    if (!cameraIsSaved && state.model) frameModel(state.model, measureFlagBand());
    autoPlace();
    applyAllPositions();
    rebuildGeometries();
    document.body.dataset.ready = document.body.dataset.ready || "pending";
  } else if (info.mode === "live") {
    adoptLivePlacements();
    refreshFlagContents();
  } else {
    refreshFlagContents();
  }
  syncChrome();
  syncEditor();
  updateLeaders();
  if (info.initial || info.switched) restoreHistPrefs();
  renderHistogram();
}

function adoptLivePlacements() {
  const ids = new Set((state.data?.characteristics || []).map((item) => item.id));
  const kept = {};
  for (const [key, placement] of Object.entries(state.setup?.placements || {})) {
    if (ids.has(key)) kept[key] = placement;
  }
  state.setup.placements = kept;
  state.setup.controlMap = {};
  for (const characteristic of state.data?.characteristics || []) {
    if (!state.setup.placements[characteristic.id]) {
      state.setup.placements[characteristic.id] = { flag: null, anchor: null };
    }
  }
}

function bindUi() {
  els.filterCount.addEventListener("change", () => applyFilter({ count: els.filterCount.value }));
  els.filterFrom.addEventListener("change", () => applyFilter({ from: els.filterFrom.value }));
  els.filterTo.addEventListener("change", () => applyFilter({ to: els.filterTo.value }));
  els.filterQuick.addEventListener("click", (event) => {
    const count = event.target.closest("[data-count]")?.dataset.count;
    if (!count) return;
    applySelection({ kind: "last", count });
  });
  document.getElementById("parts-select")?.addEventListener("change", (event) => {
    const [kind, count] = String(event.target.value || "last:20").split(":");
    if (kind === "range") {
      const pop = document.getElementById("sel-pop");
      if (pop) pop.hidden = false;
      return;
    }
    applySelection({ kind, count: Number(count) || state.selection.count });
  });
  document.getElementById("sel-custom")?.addEventListener("click", () => {
    const pop = document.getElementById("sel-pop");
    if (!pop) return;
    pop.hidden = !pop.hidden;
    const from = document.getElementById("sel-from");
    const to = document.getElementById("sel-to");
    if (from) from.value = state.selection.from || "";
    if (to) to.value = state.selection.to || "";
  });
  document.getElementById("sel-apply")?.addEventListener("click", () => {
    const from = document.getElementById("sel-from")?.value || "";
    const to = document.getElementById("sel-to")?.value || "";
    if (!from || !to) {
      showLoadNote("Choose both a start and an end date.");
      return;
    }
    const pop = document.getElementById("sel-pop");
    if (pop) pop.hidden = true;
    applySelection({ kind: "range", from, to });
  });
  document.getElementById("timeline-toggle")?.addEventListener("click", () => setHistCollapsed(!state.histCollapsed));
  els.viewLock.addEventListener("click", () => {
    state.viewLocked = !state.viewLocked;
    syncViewLock();
  });
  els.reconnect.addEventListener("click", () => {
    if (!state.selectedId) {
      setStatus(UI.pickFirst);
      return;
    }
    state.reconnect = true;
    toast("Click the new leader foot, or click a geometry.");
  });
  els.prepare.addEventListener("click", () => beginEdit());
  if (els.modeView) els.modeView.addEventListener("click", () => showViewMode());
  if (els.steps) {
    els.steps.addEventListener("click", (event) => {
      const button = event.target.closest("[data-wizard-step]");
      if (!button || document.body.dataset.mode !== "author") return;
      const step = button.dataset.wizardStep;
      if (step === "edit") {
        beginEdit();
        return;
      }
      if (step === "view") {
        showViewMode();
        return;
      }
      document.dispatchEvent(new CustomEvent("wizard-go", { detail: step }));
    });
  }
  document.getElementById("type-seg")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-tool]");
    if (!button || !els.tool) return;
    state.anchorMode = "geometry";
    els.tool.value = button.dataset.tool;
    els.tool.dispatchEvent(new Event("change"));
  });
  document.getElementById("anchor-seg")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-anchor]");
    if (!button) return;
    setAnchorMode(button.dataset.anchor);
  });
  document.getElementById("tri-clear")?.addEventListener("click", () => clearTriangles());
  document.getElementById("tri-foot")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-tri]");
    if (!button) return;
    state.triFoot = button.dataset.tri === "edge" ? "edge" : "centroid";
    commitTriangles(false);
    syncDock();
  });
  document.getElementById("embed-open")?.addEventListener("click", () => openIframeCode(state.session?.name || ""));
  document.getElementById("save-view-main")?.addEventListener("click", () => saveCurrentView().catch((error) => toast(error.message)));
  document.getElementById("iframe-save")?.addEventListener("click", () => {
    els.iframeDialog?.close();
    openViewDialog();
  });
  document.getElementById("foot-seg")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-foot]");
    if (!button) return;
    setFootMode(button.dataset.foot);
    syncDock();
  });
  document.getElementById("size-seg")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-size]");
    if (!button || !state.setup) return;
    if (!state.selectedId) state.selectedId = Object.keys(state.setup.placements || {})[0] || null;
    if (!state.selectedId) return;
    const placement = state.setup.placements?.[state.selectedId];
    if (placement) placement.labelSize = button.dataset.size;
    if (state.setup.labelTemplate) state.setup.labelTemplate.size = button.dataset.size;
    markDirty();
    refreshFlagContents();
    syncDock();
  });
  document.getElementById("clear-features")?.addEventListener("click", () => {
    const dialog = document.getElementById("clear-dialog");
    if (dialog) dialog.hidden = false;
  });
  document.getElementById("clear-cancel")?.addEventListener("click", () => {
    const dialog = document.getElementById("clear-dialog");
    if (dialog) dialog.hidden = true;
  });
  document.getElementById("clear-dialog")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) event.currentTarget.hidden = true;
  });
  document.getElementById("clear-confirm")?.addEventListener("click", () => {
    const dialog = document.getElementById("clear-dialog");
    if (dialog) dialog.hidden = true;
    clearAllFeatures();
  });
  if (els.assignConfirm) els.assignConfirm.addEventListener("click", () => confirmMerkmal());
  if (els.timelineHide) els.timelineHide.addEventListener("click", () => setHistCollapsed(true));
  if (els.timelineShow) els.timelineShow.addEventListener("click", () => setHistCollapsed(false));
  if (els.rangePop) {
    els.rangePop.addEventListener("click", () => {
      if (!els.datePop) return;
      els.datePop.hidden = !els.datePop.hidden;
      if (els.popFrom) els.popFrom.value = state.filterFrom || "";
      if (els.popTo) els.popTo.value = state.filterTo || "";
    });
  }
  if (els.popApply) {
    els.popApply.addEventListener("click", () => {
      applyFilter({ from: els.popFrom?.value || "", to: els.popTo?.value || "", count: "all" });
      if (els.datePop) els.datePop.hidden = true;
    });
  }
  document.getElementById("basis-seg")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-basis]");
    if (!button) return;
    state.timelineBasis = button.dataset.basis === "sel" ? "sel" : "all";
    state.bubbleKeep = false;
    saveHistPrefs();
    renderHistogram();
  });
  if (els.iframeCode) els.iframeCode.addEventListener("click", () => openIframeCode(state.session?.name || ""));
  if (els.iframeCopy) els.iframeCopy.addEventListener("click", () => copyIframeSnippet());
  if (els.iframeClose) els.iframeClose.addEventListener("click", () => els.iframeDialog?.close());
  if (els.loadRetry) els.loadRetry.addEventListener("click", () => location.reload());
  document.getElementById("appearance-open")?.addEventListener("click", () => {
    const panel = document.getElementById("appearance");
    if (!panel) return;
    panel.open = !panel.open;
  });
  const split = document.getElementById("dock-split");
  const editor = document.getElementById("editor");
  const savedHeight = Number(localStorage.getItem("feature-viewer-panel"));
  if (editor && savedHeight >= 160) editor.style.setProperty("--panel-h", `${savedHeight}px`);
  document.getElementById("dock-collapse")?.addEventListener("click", () => {
    if (!editor) return;
    editor.dataset.collapsed = "1";
    state.prepareCollapsed = true;
    syncPanelChrome();
    resizeRenderer();
    toast("Prepare panel hidden. Show prepare brings it back.");
  });
  document.getElementById("dock-restore")?.addEventListener("click", () => {
    if (!editor) return;
    editor.dataset.collapsed = "";
    editor.hidden = false;
    state.prepareCollapsed = false;
    syncPanelChrome();
    resizeRenderer();
    toast("Prepare panel restored.");
  });
  split?.addEventListener("pointerdown", (event) => {
    if (!editor) return;
    const startY = event.clientY;
    const startH = editor.getBoundingClientRect().height;
    const move = (ev) => {
      const next = Math.min(window.innerHeight * 0.7, Math.max(0, startH + (startY - ev.clientY)));
      if (next < 80) {
        editor.dataset.collapsed = "1";
        state.prepareCollapsed = true;
      } else {
        editor.dataset.collapsed = "";
        state.prepareCollapsed = false;
        editor.style.height = `${next}px`;
        localStorage.setItem("feature-viewer-panel", String(Math.round(next)));
      }
      syncPanelChrome();
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      syncPanelChrome();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });
  els.finish.addEventListener("click", () => finishEdit());
  els.discard.addEventListener("click", () => discardEdit());
  els.exportBtn.addEventListener("click", exportSetup);
  els.importBtn.addEventListener("click", () => els.importFile.click());
  els.importFile.addEventListener("change", onImportFile);
  els.resetBtn.addEventListener("click", onResetClick);
  els.tool.addEventListener("change", () => {
    state.tool = els.tool.value;
    if (state.tool === "Surface") state.selectMethod = "brush";
    if (state.tool === "Ebene" && state.selectMethod !== "brush") state.selectMethod = "points";
    updateAssignHeader();
    state.draftPoints = [];
    resetPicks();
    updatePlaneUi();
    updatePickStatus();
    updateHint();
  });
  els.planeKind.addEventListener("change", () => {
    state.planeKind = els.planeKind.value === "polyline" ? "polyline" : "quad";
    state.polylineClosed = false;
    resetPicks();
    updatePlaneUi();
  });
  els.planeClose.addEventListener("click", closePolyline);
  window.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || !state.edit) return;
    const tag = event.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (confirmReady()) {
      event.preventDefault();
      confirmMerkmal();
      return;
    }
    if (state.tool !== "Ebene" || state.planeKind !== "polyline") return;
    if (state.picks.length < 3 || state.polylineClosed) return;
    event.preventDefault();
    closePolyline();
  });
  els.view.addEventListener("pointermove", (event) => {
    state.nearFirst = nearFirstPoint(event);
    if (state.tool === "Ebene" && state.planeKind === "polyline") updatePickMarkers();
    updateHover(event);
    placeBrushRing(event);
    if (state.brushPainting) paintAt(event, event.shiftKey || event.altKey || state.brushErase);
    if (state.triangleBrush) addTriangleAt(event, false);
  });
  els.view.addEventListener("dblclick", () => {
    if (state.tool === "Ebene" && state.planeKind === "polyline" && state.picks.length >= 3 && !state.polylineClosed) closePolyline();
  });
  els.snap.addEventListener("change", () => {
    state.snap = els.snap.checked;
  });
  document.getElementById("method-seg")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-method]");
    if (!button) return;
    state.selectMethod = button.dataset.method === "brush" ? "brush" : "points";
    syncDock();
  });
  document.getElementById("brush-radius")?.addEventListener("input", (event) => {
    state.brushRadius = Number(event.target.value) || 8;
    const label = document.getElementById("brush-mm");
    if (label) label.textContent = `${state.brushRadius} mm`;
  });
  document.getElementById("brush-undo")?.addEventListener("click", undoBrushStroke);
  document.getElementById("redefine-geometry")?.addEventListener("click", () => redefineGeometry());
  document.getElementById("finish-float")?.addEventListener("click", () => finishEdit());
  document.getElementById("editor")?.addEventListener("click", (event) => {
    const head = event.target.closest(".blk > h4");
    if (!head || event.target.closest("button")) return;
    head.parentElement.classList.toggle("is-collapsed");
  });
  document.getElementById("edit-points")?.addEventListener("click", () => {
    state.geometryLocked = !state.geometryLocked;
    state.editPoints = !state.geometryLocked;
    const button = document.getElementById("edit-points");
    if (button) button.textContent = state.geometryLocked ? "Edit points" : "Done";
  });
  document.getElementById("brush-clear")?.addEventListener("click", () => { clearTriangles(); paintBrushCount(); });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Backspace" && state.edit) {
      const tag = event.target?.tagName;
      if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
        event.preventDefault();
        undoPick();
      }
    }
    if (!state.edit || state.selectMethod !== "brush") return;
    if (event.key === "[") setBrushRadius(state.brushRadius - 1);
    if (event.key === "]") setBrushRadius(state.brushRadius + 1);
  });
  els.charSelect.addEventListener("change", () => {
    state.selectedId = els.charSelect.value || null;
    markSelection();
    updateAssignHeader();
    updateHint();
    updateLeaders();
  });
  if (els.modePoint) els.modePoint.addEventListener("click", () => setAssignMode("point"));
  if (els.modeGeometry) els.modeGeometry.addEventListener("click", () => setAssignMode("geometry"));
  if (els.assignNext) els.assignNext.addEventListener("click", () => selectNextMerkmal());
  if (els.assignDone) els.assignDone.addEventListener("click", () => finishEdit());
  if (els.editorClose) els.editorClose.addEventListener("click", () => finishEdit());
  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const back = document.getElementById("view-backdrop");
    if (back && !back.hidden) {
      event.preventDefault();
      closeViewDialog();
      return;
    }
    if (els.iframeDialog?.open) {
      els.iframeDialog.close();
      toast("Embed code closed.");
      return;
    }
    const appearance = document.getElementById("appearance");
    if (appearance?.open) {
      appearance.open = false;
      toast("Appearance closed.");
      return;
    }
    if (!state.edit) return;
    const tag = event.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    finishEdit();
    toast("Prepare closed.");
  });
  els.charList.addEventListener("click", (event) => {
    const row = event.target.closest("[data-char]");
    if (!row || !state.selectedId) return;
    state.setup.controlMap[state.selectedId] = row.dataset.char;
    refreshFlagContents();
    syncEditor();
    toast(UI.assigned);
  });
  els.geoColor.addEventListener("input", () => updateSelectedGeometry({ color: els.geoColor.value }));
  els.geoWidth.addEventListener("input", () => updateSelectedGeometry({ lineWidth: Number(els.geoWidth.value) }));
  els.geoOpacity.addEventListener("input", () => updateSelectedGeometry({ opacity: Number(els.geoOpacity.value) }));
  els.geoAttach.addEventListener("change", () => setFootMode(els.geoAttach.value));
  if (els.footMode) els.footMode.addEventListener("change", () => setFootMode(els.footMode.value));
  if (els.colorPalette) buildPalette();
  if (els.viewSave) els.viewSave.addEventListener("click", () => openViewDialog());
  if (els.viewOpen) els.viewOpen.addEventListener("click", () => openViewDialog());
  document.getElementById("view-close")?.addEventListener("click", () => closeViewDialog());
  document.getElementById("view-done")?.addEventListener("click", () => closeViewDialog());
  document.getElementById("view-backdrop")?.addEventListener("click", (event) => {
    if (event.target === event.currentTarget) closeViewDialog();
  });
  els.iframeDialog?.addEventListener("click", (event) => {
    if (event.target === els.iframeDialog) {
      els.iframeDialog.close();
      toast("Embed code closed.");
    }
  });
  document.getElementById("refresh-live")?.addEventListener("change", (event) => setRefreshSeconds(event.target.value));
  if (els.viewSaveOk) els.viewSaveOk.addEventListener("click", () => saveNamedView().catch((error) => toast(error.message)));
  els.geoDelete.addEventListener("click", deleteSelectedGeometry);
  els.fitOk.addEventListener("click", confirmPreview);
  els.fitMore.addEventListener("click", () => {
    if (!state.preview) return;
    state.extraArmed = true;
    updatePickStatus();
    toast("The next click adds another point.");
  });
  els.fitUndo.addEventListener("click", undoPick);
  els.fitCancel.addEventListener("click", resetPicks);
  els.flags.addEventListener("pointermove", onChartHover);
  els.flags.addEventListener("pointerleave", hideChartTip);
  document.body.append(chartTip);
  els.templateForm.addEventListener("change", readTemplateForm);
  els.templateForm.addEventListener("input", readTemplateForm);
  els.refreshSeconds.addEventListener("change", () => setRefreshSeconds(els.refreshSeconds.value));
  els.flags.addEventListener("pointerdown", onFlagPointerDown);
  els.leaders.addEventListener("pointerdown", onHandlePointerDown);
  els.view.addEventListener("pointerdown", onViewPointerDown);
  els.view.addEventListener("pointerup", onViewPointerUp);
  els.view.addEventListener("pointercancel", () => {
    pointerDown = null;
  });
  els.stage.addEventListener("contextmenu", (event) => event.preventDefault());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) startLoop();
  });
}

function restoreFilter() {
  try {
    const stored = localStorage.getItem(FILTER_KEY);
    if (!stored) return;
    if (stored === "10" || stored === "25" || stored === "50" || stored === "all") {
      applyFilter({ count: stored }, false);
      return;
    }
    const parsed = JSON.parse(stored);
    applyFilter({
      count: parsed.count ?? 25,
      from: parsed.from || "",
      to: parsed.to || "",
    }, false);
  } catch {
    /* ignore */
  }
}

function localIso(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function weekRange(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monday = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - monday);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return { from: localIso(start), to: localIso(end) };
}

function monthRange(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return { from: localIso(start), to: localIso(end) };
}

function selectionRolls(kind = state.selection?.kind) {
  return kind === "last" || kind === "week" || kind === "month";
}

function selectionFromParams(params) {
  if (!params) return null;
  const kind = params.get("sel");
  if (!kind) return null;
  return {
    kind,
    count: Number(params.get("n")) || 20,
    from: params.get("from") || "",
    to: params.get("to") || "",
  };
}

function applySelection(next, options = {}) {
  const kind = ["last", "week", "month", "range", "pick"].includes(next?.kind) ? next.kind : "last";
  const count = Math.min(200, Math.max(1, Number(next?.count) || 20));
  let from = next?.from || "";
  let to = next?.to || "";
  if (kind === "last") { from = ""; to = ""; }
  if (kind === "week") ({ from, to } = weekRange());
  if (kind === "month") ({ from, to } = monthRange());
  state.selection = { kind, count, from, to };
  state.filterCount = kind === "last" ? count : 200;
  state.filterFrom = from;
  state.filterTo = to;
  state.rangeFallback = false;
  syncSelectionUi();
  updateRangeNote();
  refreshFlagContents();
  if (options.persist !== false) {
    try {
      localStorage.setItem(FILTER_KEY, JSON.stringify(state.selection));
    } catch {
      /* ignore */
    }
    saveHistPrefs();
  }
  renderHistogram();
  if (options.fetch === false) return;
  if (state.holdLayout || state.dataMode === "live") {
    if (els.standBadge) {
      els.standBadge.hidden = false;
      els.standBadge.textContent = "Loading…";
    }
    restartLive();
  }
}

function syncSelectionUi() {
  const kind = state.selection?.kind || "last";
  const count = String(state.selection?.count || state.filterCount || 20);
  const select = document.getElementById("parts-select");
  if (select && document.activeElement !== select) {
    const value = kind === "last" ? `last:${count}` : kind;
    if ([...select.options].some((option) => option.value === value)) select.value = value;
  }
  for (const button of els.filterQuick?.querySelectorAll("[data-count]") || []) {
    button.classList.toggle("is-on", kind === "last" && button.dataset.count === count);
  }
  const toggle = document.getElementById("timeline-toggle");
  if (toggle) toggle.setAttribute("aria-pressed", String(!state.histCollapsed));
}

function applyFilter(patch, persist = true) {
  const from = patch.from != null ? patch.from : state.filterFrom;
  const to = patch.to != null ? patch.to : state.filterTo;
  if (from || to) {
    applySelection({ kind: patch.kind || "pick", from, to, count: state.selection.count }, { persist });
    return;
  }
  if (patch.count != null) applySelection({ kind: "last", count: patch.count === "all" ? 200 : patch.count }, { persist });
}

function syncViewLock() {
  if (controls) controls.enabled = !state.viewLocked;
  if (viewCube) viewCube.setVisible(!state.viewLocked);
  if (!els.viewLock) return;
  els.viewLock.classList.toggle("is-locked", state.viewLocked);
  els.viewLock.setAttribute("aria-pressed", String(state.viewLocked));
  els.viewLock.textContent = state.viewLocked ? "Unlock view" : "Lock view";
}

function initViewer() {
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: els.view,
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
  } catch (error) {
    console.error(error);
    fail(UI.webglError);
    throw error;
  }
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(35, 1, 0.1, 10000);
  camera.up.set(0, 0, 1);
  scene.add(camera);
  scene.add(new THREE.HemisphereLight(0xf7f8fb, 0x9aa3ad, 0.62));
  const key = new THREE.DirectionalLight(0xffffff, 1.25);
  key.position.set(0.35, 0.65, 1);
  camera.add(key);
  const fill = new THREE.DirectionalLight(0xd5e2f2, 0.45);
  fill.position.set(-0.9, 0.15, -0.35);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffffff, 0.28);
  rim.position.set(-0.2, 0.9, -0.6);
  scene.add(rim);
  geometryRoot = new THREE.Group();
  scene.add(geometryRoot);
  pickRoot = new THREE.Group();
  pickRoot.renderOrder = 20;
  scene.add(pickRoot);
  controls = new TumbleControls(camera, els.view);
  controls.addEventListener("start", () => {
    state.userMovedCamera = true;
  });
  viewCube = new ViewCube(els.stage, camera, controls, (snapped) => applySnap(snapped));
  hoverMarker = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(1, 0.14, 8, 28),
    new THREE.MeshBasicMaterial({ color: 0x1d4ed8, depthTest: false }),
  );
  const dot = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 12, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }),
  );
  hoverMarker.add(ring, dot);
  hoverMarker.visible = false;
  hoverMarker.renderOrder = 30;
  scene.add(hoverMarker);
  syncViewLock();
  raycaster = new THREE.Raycaster();
}

function modelTimeoutMs() {
  const fromQuery = Number(new URLSearchParams(location.search).get("modelTimeout"));
  if (Number.isFinite(fromQuery) && fromQuery >= 1) return fromQuery * 1000;
  return 45000;
}

async function loadModel(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), modelTimeoutMs());
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`Model not found (${response.status})`);
    const text = await readModelText(response, (info) => {
      if (!info.total) return;
      els.loadingText.textContent = `${UI.loading} ${Math.min(100, Math.round((info.got / info.total) * 100))} %`;
    }, "Modell");
    const group = new OBJLoader().parse(text);
    let meshes = 0;
    group.traverse((obj) => {
      if (!obj.isMesh) return;
      meshes += 1;
      obj.material = new THREE.MeshStandardMaterial({
        color: 0xb7bcc2,
        metalness: 0.06,
        roughness: 0.58,
        side: THREE.FrontSide,
      });
    });
    if (!meshes) throw new Error(UI.emptyModel);
    scene.add(group);
    return group;
  } catch (error) {
    if (error?.name === "AbortError") throw new Error("Timed out while loading the model.");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function showLoadFailure(message) {
  if (els.loading) {
    els.loading.hidden = false;
    els.loading.classList.add("is-error");
  }
  if (els.loadingText) els.loadingText.textContent = message;
  const spinner = els.loading?.querySelector(".spinner");
  if (spinner) spinner.hidden = true;
  if (els.loadRetry) els.loadRetry.hidden = false;
  syncChrome();
}

function resizeRenderer() {
  const box = els.view || els.stage;
  const width = box.clientWidth || els.stage.clientWidth;
  const height = box.clientHeight || els.stage.clientHeight;
  if (!width || !height || !renderer || !camera) return;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
}

function watchStageSize() {
  if (state.resizeWatch) return;
  state.resizeWatch = true;
  const observer = new ResizeObserver(() => resizeRenderer());
  observer.observe(els.stage);
  if (els.view) observer.observe(els.view);
}

function measureFlagBand() {
  let maxHeight = 0;
  for (const element of els.flags.querySelectorAll(".flag")) maxHeight = Math.max(maxHeight, element.offsetHeight);
  return maxHeight ? maxHeight + 12 : null;
}

function frameModel(object) {
  const sphere = new THREE.Box3().setFromObject(object).getBoundingSphere(new THREE.Sphere());
  const center = sphere.center.clone();
  const radius = Math.max(sphere.radius, 1e-3);
  const vfov = (camera.fov * Math.PI) / 180;
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * Math.max(camera.aspect, 0.2));
  const dist = (radius / Math.sin(Math.min(vfov, hfov) / 2)) * 0.9;
  const dir = new THREE.Vector3(1, -1.3, 1.1).normalize();
  camera.up.set(0, 0, 1);
  controls.target.copy(center);
  camera.position.copy(center).add(dir.multiplyScalar(dist));
  camera.near = dist / 100;
  camera.far = dist * 10;
  camera.updateProjectionMatrix();
  camera.lookAt(controls.target);
  controls.update();
}

function projectToStage(anchor, stageW = els.stage.clientWidth, stageH = els.stage.clientHeight) {
  if (!anchor || !camera) return null;
  scratch.set(anchor.x, anchor.y, anchor.z);
  scratch.applyMatrix4(camera.matrixWorldInverse);
  const behind = scratch.z >= -1e-4;
  const vx = scratch.x;
  const vy = scratch.y;
  if (behind) {
    const len = Math.hypot(vx, vy) || 1;
    const reach = Math.max(stageW, stageH);
    return { x: stageW / 2 + (vx / len) * reach, y: stageH / 2 - (vy / len) * reach, behind: true };
  }
  scratch.applyMatrix4(camera.projectionMatrix);
  return { x: (scratch.x * 0.5 + 0.5) * stageW, y: (-scratch.y * 0.5 + 0.5) * stageH, behind: false };
}

function applySnap(snapped) {
  if (state.viewLocked || !snapped) return;
  const dist = Math.max(camera.position.distanceTo(controls.target), 1e-3);
  camera.up.set(snapped.up[0], snapped.up[1], snapped.up[2]);
  camera.position.copy(controls.target).add(new THREE.Vector3(snapped.dir[0], snapped.dir[1], snapped.dir[2]).multiplyScalar(dist));
  camera.near = dist / 100;
  camera.far = dist * 10;
  camera.updateProjectionMatrix();
  camera.lookAt(controls.target);
  controls.update();
}

function reveal() {
  renderer.render(scene, camera);
  updateLeaders();
  requestAnimationFrame(() => {
    updateLeaders();
    els.loading.hidden = true;
    document.body.dataset.ready = "true";
  });
}

function startLoop() {
  if (loopOn || document.hidden || !renderer) return;
  loopOn = true;
  requestAnimationFrame(tick);
}

function tick() {
  if (document.hidden) {
    loopOn = false;
    return;
  }
  requestAnimationFrame(tick);
  controls.update();
  layoutPickMarkers();
  renderer.render(scene, camera);
  if (viewCube && !state.viewLocked) viewCube.render(renderer);
  updateLeaders();
}

function emptySetup() {
  return {
    schemaVersion: 2,
    space: "obj",
    refreshSeconds: 60,
    camera: null,
    labelTemplate: { ...DEFAULT_TEMPLATE },
    geometries: [],
    controlMap: {},
    placements: {},
  };
}

function normalizeSetup(raw) {
  const setup = emptySetup();
  if (!raw || typeof raw !== "object") return setup;
  const refresh = Number(raw.refreshSeconds);
  if (Number.isFinite(refresh)) setup.refreshSeconds = Math.max(5, Math.min(3600, refresh));
  setup.labelTemplate = normalizeTemplate(raw.labelTemplate);
  setup.camera = normalizeCamera(raw.camera);
  setup.geometries = Array.isArray(raw.geometries) ? raw.geometries.map(normalizeGeometry).filter(Boolean) : [];
  setup.controlMap = {};
  if (raw.controlMap && typeof raw.controlMap === "object") {
    for (const [key, value] of Object.entries(raw.controlMap)) {
      if (typeof value === "string" && value) setup.controlMap[key] = value;
    }
  }
  const sourcePlacements = raw.placements && typeof raw.placements === "object" ? raw.placements : {};
  for (const [key, value] of Object.entries(sourcePlacements)) {
    const placement = normalizePlacement(value);
    if (placement) setup.placements[key] = placement;
  }
  return setup;
}

function normalizeCamera(cameraValue) {
  if (!cameraValue) return null;
  const position = asVec3(cameraValue.position);
  const target = asVec3(cameraValue.target);
  if (!position || !target) return null;
  const fov = Number(cameraValue.fov);
  const up = asVec3(cameraValue.up);
  return { position, target, up, fov: Number.isFinite(fov) ? fov : 35 };
}

function asVec3(value) {
  if (Array.isArray(value) && value.length >= 3 && value.every(isFiniteNumber)) {
    return { x: value[0], y: value[1], z: value[2] };
  }
  if (value && isFiniteNumber(value.x) && isFiniteNumber(value.y) && isFiniteNumber(value.z)) {
    return { x: value.x, y: value.y, z: value.z };
  }
  return null;
}

function normalizePlacement(value) {
  if (!value || typeof value !== "object") return null;
  const placement = {};
  if (value.flag && isFiniteNumber(value.flag.x) && isFiniteNumber(value.flag.y)) {
    placement.flag = {
      x: clamp(value.flag.x, -0.5, 1.5),
      y: clamp(value.flag.y, -0.5, 1.5),
      pinned: value.flag.pinned !== false,
    };
  }
  placement.anchor = normalizeAnchor(value.anchor);
  if (typeof value.color === "string" && value.color) placement.color = value.color;
  if (!placement.flag && !placement.anchor && !placement.color) return null;
  return placement;
}

function normalizeAnchor(anchor) {
  if (!anchor || typeof anchor !== "object") return null;
  if ((anchor.kind === "triangles" || anchor.kind === "brush") && Array.isArray(anchor.triangles)) {
    const triangles = anchor.triangles.map((triangle) => ({
      a: asVec3(triangle.a),
      b: asVec3(triangle.b),
      c: asVec3(triangle.c),
    })).filter((triangle) => triangle.a && triangle.b && triangle.c);
    if (!triangles.length) return null;
    return {
      kind: anchor.kind === "brush" ? "brush" : "triangles",
      mode: anchor.mode === "edge" ? "edge" : "centroid",
      point: asVec3(anchor.point),
      triangles,
    };
  }
  if ((anchor.kind === "geometry" || anchor.geometryId) && typeof (anchor.geometryId) === "string") {
    const mode = ["center", "contour", "nearest", "mesh"].includes(anchor.mode)
      ? anchor.mode
      : anchor.attach === "nearest" ? "nearest" : "center";
    return {
      kind: "geometry",
      geometryId: anchor.geometryId,
      mode,
      attach: mode === "nearest" ? "nearest" : "center",
      point: asVec3(anchor.point),
    };
  }
  const point = asVec3(anchor.point || anchor);
  if (!point) return null;
  return { kind: "point", mode: "mesh", point };
}

function normalizeGeometry(raw) {
  if (!raw || typeof raw !== "object" || typeof raw.id !== "string") return null;
  const points = Array.isArray(raw.points) ? raw.points.map(asVec3).filter(Boolean) : [];
  const geometry = {
    id: raw.id,
    type: ["rect", "circle", "plane", "line", "slot", "cylinder", "cone", "sphere"].includes(raw.type) ? raw.type : "circle",
    mode: raw.mode || (raw.type === "rect" ? "rect" : "3"),
    fitType: raw.fitType || "",
    summary: raw.summary || "",
    diameter: isFiniteNumber(raw.diameter) ? raw.diameter : null,
    length: isFiniteNumber(raw.length) ? raw.length : null,
    width: isFiniteNumber(raw.width) ? raw.width : null,
    halfAngle: isFiniteNumber(raw.halfAngle) ? raw.halfAngle : null,
    drawRadius: isFiniteNumber(raw.drawRadius) ? raw.drawRadius : null,
    direction: asVec3(raw.direction),
    apex: asVec3(raw.apex),
    color: typeof raw.color === "string" ? raw.color : GEOMETRY_PALETTE[0],
    lineWidth: clamp(Number(raw.lineWidth) || 2, 1, 8),
    opacity: clamp(Number(raw.opacity) || 0.85, 0.15, 1),
    attach: raw.attach === "nearest" ? "nearest" : "center",
    points,
    normal: asVec3(raw.normal),
    center: asVec3(raw.center),
    radius: isFiniteNumber(raw.radius) ? raw.radius : null,
    corners: Array.isArray(raw.corners) ? raw.corners.map(asVec3).filter(Boolean) : null,
    outline: Array.isArray(raw.outline) ? raw.outline.map(asVec3).filter(Boolean) : null,
    planeKind: raw.planeKind === "polyline" ? "polyline" : "quad",
    start: asVec3(raw.start),
    endRadius: isFiniteNumber(raw.endRadius) ? raw.endRadius : null,
  };
  if (keepLegacyFit(geometry)) return geometry;
  recomputeGeometry(geometry);
  if ((geometry.type === "circle" || geometry.mode === "fit") && !geometry.center) return null;
  if (geometry.type === "rect" && !geometry.corners) return null;
  return geometry;
}

function layoutStorageKey() {
  const templateId = state.dataMode === "live" ? state.data?.part?.template?.id : "";
  return templateId ? `${SETUP_KEY}:${templateId}` : SETUP_KEY;
}

function readDraft() {
  try {
    const modern = localStorage.getItem(layoutStorageKey());
    if (modern) return normalizeSetup(JSON.parse(modern));
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy) return normalizeSetup(JSON.parse(legacy));
  } catch {
    /* ignore broken storage */
  }
  return null;
}

function writeDraft(setup) {
  localStorage.setItem(layoutStorageKey(), JSON.stringify(serializeSetup(setup)));
}

function serializeSetup(setup) {
  return {
    schemaVersion: 2,
    space: "obj",
    description: "Published view when this file is data/layout.json. A local draft in the browser applies only on this computer.",
    refreshSeconds: setup.refreshSeconds,
    camera: setup.camera
      ? {
          position: roundVec(setup.camera.position),
          target: roundVec(setup.camera.target),
          up: setup.camera.up ? roundVec(setup.camera.up) : { x: 0, y: 0, z: 1 },
          fov: setup.camera.fov,
        }
      : null,
    labelTemplate: { ...setup.labelTemplate },
    controlMap: { ...setup.controlMap },
    geometries: setup.geometries.map(serializeGeometry),
    placements: Object.fromEntries(
      Object.entries(setup.placements).map(([key, placement]) => [key, serializePlacement(placement)]),
    ),
  };
}

function serializeGeometry(geometry) {
  return {
    id: geometry.id,
    type: geometry.type,
    mode: geometry.mode,
    color: geometry.color,
    lineWidth: geometry.lineWidth,
    opacity: geometry.opacity,
    attach: geometry.attach,
    points: (geometry.points || []).map(roundVec),
    normal: geometry.normal ? roundVec(geometry.normal) : null,
    center: geometry.center ? roundVec(geometry.center) : null,
    radius: geometry.radius == null ? null : round(geometry.radius, 4),
    diameter: geometry.diameter == null ? null : round(geometry.diameter, 4),
    length: geometry.length == null ? null : round(geometry.length, 4),
    width: geometry.width == null ? null : round(geometry.width, 4),
    halfAngle: geometry.halfAngle == null ? null : round(geometry.halfAngle, 5),
    fitType: geometry.fitType || "",
    summary: geometry.summary || "",
    drawRadius: geometry.drawRadius == null ? null : round(geometry.drawRadius, 3),
    direction: geometry.direction ? roundVec(geometry.direction) : null,
    apex: geometry.apex ? roundVec(geometry.apex) : null,
    corners: geometry.corners ? geometry.corners.map(roundVec) : null,
    outline: geometry.outline ? geometry.outline.map(roundVec) : null,
    planeKind: geometry.planeKind || "",
    start: geometry.start ? roundVec(geometry.start) : null,
    endRadius: geometry.endRadius == null ? null : round(geometry.endRadius, 4),
  };
}

function serializePlacement(placement) {
  const entry = {};
  if (placement.flag) {
    entry.flag = { x: round(placement.flag.x, 4), y: round(placement.flag.y, 4), pinned: Boolean(placement.flag.pinned) };
  }
  if (placement.color) entry.color = placement.color;
  if ((placement.anchor?.kind === "triangles" || placement.anchor?.kind === "brush") && placement.anchor.triangles?.length) {
    entry.anchor = {
      kind: placement.anchor.kind,
      mode: placement.anchor.mode === "edge" ? "edge" : "centroid",
      point: placement.anchor.point ? roundVec(placement.anchor.point) : null,
      triangles: placement.anchor.triangles.map((triangle) => ({
        a: roundVec(triangle.a),
        b: roundVec(triangle.b),
        c: roundVec(triangle.c),
      })),
    };
  } else if (placement.anchor?.kind === "geometry") {
    entry.anchor = {
      kind: "geometry",
      geometryId: placement.anchor.geometryId,
      mode: placement.anchor.mode || (placement.anchor.attach === "nearest" ? "nearest" : "center"),
      attach: placement.anchor.attach || "center",
      point: placement.anchor.point ? roundVec(placement.anchor.point) : null,
    };
  } else if (placement.anchor?.point) {
    entry.anchor = { kind: "point", mode: "mesh", point: roundVec(placement.anchor.point) };
  }
  return entry;
}

function currentSetup() {
  return serializeSetup(state.setup);
}

function captureCamera() {
  return {
    position: { x: camera.position.x, y: camera.position.y, z: camera.position.z },
    target: { x: controls.target.x, y: controls.target.y, z: controls.target.z },
    up: { x: camera.up.x, y: camera.up.y, z: camera.up.z },
    fov: camera.fov,
  };
}

function applyCamera(saved) {
  const position = asVec3(saved.position);
  const target = asVec3(saved.target);
  if (!position || !target) return;
  camera.position.set(position.x, position.y, position.z);
  controls.target.set(target.x, target.y, target.z);
  const up = asVec3(saved.up);
  if (up) camera.up.set(up.x, up.y, up.z);
  camera.fov = saved.fov || 35;
  const dist = camera.position.distanceTo(controls.target) || 1;
  camera.near = dist / 100;
  camera.far = dist * 10;
  camera.updateProjectionMatrix();
  controls.update();
  camera.updateMatrixWorld(true);
}

function beginEdit() {
  if (!state.setup && !state.saved) {
    toast("Choose a project first.");
    return;
  }
  state.edit = true;
  state.reviewDone = false;
  state.setup = clone(state.saved || state.setup);
  document.body.classList.add("is-editing");
  state.viewLocked = false;
  syncViewLock();
  els.editor.hidden = false;
  els.editor.dataset.collapsed = state.prepareCollapsed ? "1" : "";
  syncPanelChrome();
  if (els.wizard) els.wizard.hidden = true;
  const keys = Object.keys(state.setup?.placements || {});
  if (!state.selectedId || !keys.includes(state.selectedId)) state.selectedId = keys[0] || null;
  restoredFor = null;
  updatePickStatus();
  syncChrome();
  syncEditor();
  renderHistogram();
  resizeRenderer();
  updateHint();
  updateLeaders();
  markSelection();
}

function endPickModes() {
  state.edit = false;
  state.brushPainting = false;
  state.triangleBrush = false;
  state.reconnect = false;
  state.editPoints = false;
  pointerDown = null;
  document.body.classList.remove("is-editing", "is-picking", "is-brushing");
  const brush = document.getElementById("brush-ring");
  if (brush) brush.hidden = true;
  const snap = document.getElementById("snap-hover");
  if (snap) snap.hidden = true;
  if (hoverMarker) hoverMarker.visible = false;
  if (els.toast) {
    els.toast.hidden = true;
    els.toast.textContent = "";
  }
  clearTimeout(toastTimer);
  if (controls) controls.enabled = !state.viewLocked;
}

function showViewMode() {
  if (!state.data) {
    toast("Choose a reference and features first.");
    return;
  }
  if (state.edit) {
    try {
      writeDraft(state.setup);
      state.saved = clone(state.setup);
      state.usingDraft = true;
    } catch {
      /* the view still switches; Fertig reports a save error */
    }
    state.draftPoints = [];
    if (els.editor) els.editor.hidden = true;
    const splitBar = document.getElementById("dock-split");
    if (splitBar) splitBar.hidden = true;
    state.viewLocked = true;
    syncViewLock();
    resetPicks();
  }
  endPickModes();
  if (els.wizard) els.wizard.hidden = true;
  syncPanelChrome();
  syncChrome();
  updateHint();
  updateLeaders();
  renderHistogram();
  resizeRenderer();
}

function clearAllFeatures() {
  if (!state.setup) {
    toast("Nothing to clear yet.");
    return;
  }
  state.setup.geometries = [];
  for (const placement of Object.values(state.setup.placements || {})) {
    placement.anchor = null;
    placement.flag = null;
    placement.pendingFoot = null;
  }
  state.picks = [];
  state.preview = null;
  state.triangles = [];
  state.draftPoints = [];
  state.selectedGeometryId = null;
  state.geometryLocked = false;
  state.editPoints = false;
  state.brushPainting = false;
  resetPicks();
  rebuildGeometries();
  renderFlags();
  updateLeaders();
  syncEditor();
  markDirty();
  try {
    writeDraft(state.setup);
    state.saved = clone(state.setup);
  } catch {
    /* the screen is already clear; the next Finish reports a save error */
  }
  toast("All features cleared.");
}

function finishEdit() {
  state.setup.camera = captureCamera();
  cameraIsSaved = true;
  try {
    writeDraft(state.setup);
  } catch {
    toast("The draft could not be saved on this computer.");
    return;
  }
  state.saved = clone(state.setup);
  state.usingDraft = true;
  state.draftPoints = [];
  els.editor.hidden = true;
  state.viewLocked = true;
  syncViewLock();
  resetPicks();
  endPickModes();
  syncPanelChrome();
  syncChrome();
  updateHint();
  updateLeaders();
  renderHistogram();
  resizeRenderer();
  toast(UI.finished);
}

function discardEdit() {
  if (els.discard.dataset.armed !== "true") {
    els.discard.dataset.armed = "true";
    els.discard.textContent = "Sure?";
    clearTimeout(discardTimer);
    discardTimer = setTimeout(() => {
      els.discard.dataset.armed = "false";
      els.discard.textContent = "Discard";
    }, 3500);
    return;
  }
  clearTimeout(discardTimer);
  els.discard.dataset.armed = "false";
  els.discard.textContent = "Discard";
  state.setup = clone(state.saved);
  state.edit = false;
  state.draftPoints = [];
  state.selectedGeometryId = null;
  cameraIsSaved = Boolean(state.setup.camera);
  if (state.setup.camera) applyCamera(state.setup.camera);
  document.body.classList.remove("is-editing", "is-picking", "is-brushing");
  els.editor.hidden = true;
  state.viewLocked = true;
  state.reconnect = false;
  syncViewLock();
  resetPicks();
  rebuildGeometries();
  renderFlags();
  autoPlace();
  applyAllPositions();
  syncChrome();
  updateHint();
  toast(UI.discarded);
}

function onResetClick() {
  if (els.resetBtn.dataset.armed !== "true") {
    els.resetBtn.dataset.armed = "true";
    els.resetBtn.textContent = "Sure?";
    clearTimeout(resetTimer);
    resetTimer = setTimeout(() => {
      els.resetBtn.dataset.armed = "false";
      els.resetBtn.textContent = "Reset";
    }, 3500);
    return;
  }
  clearTimeout(resetTimer);
  els.resetBtn.dataset.armed = "false";
  els.resetBtn.textContent = "Reset";
  try {
    localStorage.removeItem(SETUP_KEY);
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    /* ignore */
  }
  state.usingDraft = false;
  state.saved = clone(state.published);
  state.setup = clone(state.saved);
  state.edit = false;
  state.draftPoints = [];
  state.selectedGeometryId = null;
  cameraIsSaved = Boolean(state.setup.camera);
  document.body.classList.remove("is-editing", "is-picking", "is-brushing");
  els.editor.hidden = true;
  state.viewLocked = true;
  state.reconnect = false;
  syncViewLock();
  resetPicks();
  if (state.setup.camera) applyCamera(state.setup.camera);
  else if (state.model) frameModel(state.model, measureFlagBand());
  rebuildGeometries();
  renderFlags();
  autoPlace();
  applyAllPositions();
  syncChrome();
  toast(UI.reset);
}

function exportSetup() {
  const payload = serializeSetup(state.edit ? state.setup : state.saved);
  if (state.edit) payload.camera = roundCamera(captureCamera());
  const blob = new Blob([JSON.stringify(payload, null, 2) + "\n"], { type: "application/json" });
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = "merkmale-einrichtung.json";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  toast(UI.exported);
}

function roundCamera(cameraValue) {
  return {
    position: roundVec(cameraValue.position),
    target: roundVec(cameraValue.target),
    fov: cameraValue.fov,
  };
}

async function onImportFile() {
  const file = els.importFile.files?.[0];
  els.importFile.value = "";
  if (!file) return;
  try {
    const parsed = normalizeSetup(JSON.parse(await file.text()));
    if (!Object.keys(parsed.placements).length && !parsed.geometries.length && !parsed.camera) {
      throw new Error("empty");
    }
    state.setup = parsed;
    state.saved = clone(parsed);
    state.usingDraft = true;
    cameraIsSaved = Boolean(parsed.camera);
    writeDraft(parsed);
    if (parsed.camera) applyCamera(parsed.camera);
    rebuildGeometries();
    renderFlags();
    autoPlace();
    applyAllPositions();
    syncChrome();
    syncEditor();
    source?.restart();
    toast(UI.imported);
  } catch (error) {
    console.error(error);
    toast(UI.importInvalid);
  }
}

function ensurePlacementsForData() {
  if (!state.data || Object.keys(state.setup.placements).length) return;
  for (const characteristic of state.data.characteristics) {
    if (state.setup.placements[characteristic.id]) continue;
    const point = asVec3(characteristic.defaultAnchor);
    state.setup.placements[characteristic.id] = {
      flag: null,
      anchor: point ? { kind: "point", mode: "mesh", point } : null,
    };
  }
}

function characteristicFor(key) {
  if (!state.data) return null;
  const mapped = state.setup.controlMap?.[key];
  const id = mapped || key;
  return state.data.characteristics.find((item) => item.id === id) || null;
}

function windowOf(measurements) {
  if (!measurements) return [];
  const from = state.filterFrom || "";
  const to = state.filterTo || "";
  const filtered = measurements.filter((sample) => {
    const day = String(sample.creationDateUser || sample.timestamp || "").slice(0, 10);
    if (!day) return !from && !to;
    if (from && day < from) return false;
    if (to && day > to) return false;
    return true;
  });
  if (state.filterCount === "all") return filtered;
  const count = Number(state.filterCount);
  if (!Number.isFinite(count) || count <= 0) return filtered;
  return filtered.slice(-count);
}

function renderFlags() {
  assignPalette();
  els.flags.replaceChildren();
  for (const key of Object.keys(state.setup.placements)) {
    els.flags.append(makeFlag(key));
  }
  markSelection();
}

function refreshFlagContents() {
  if (!state.setup) return;
  for (const key of Object.keys(state.setup.placements)) {
    let article = els.flags.querySelector(`[data-id="${CSS.escape(key)}"]`);
    if (!article) {
      article = makeFlag(key);
      els.flags.append(article);
    } else {
      fillFlag(article, key);
    }
  }
  markSelection();
  applyAllPositions();
}

function makeFlag(key) {
  const article = document.createElement("article");
  article.className = "flag";
  article.dataset.id = key;
  fillFlag(article, key);
  return article;
}

function fillFlag(article, key) {
  const characteristic = characteristicFor(key);
  const template = state.setup.labelTemplate;
  article.dataset.size = state.setup.placements?.[key]?.labelSize || template.size;
  if (!characteristic) {
    article.classList.remove("is-oot");
    article.dataset.n = "0";
    article.innerHTML = `<h2 class="flag-name">${escapeHtml(key)}</h2><p class="flag-meta">No values. Assign a feature in Prepare.</p>`;
    markAnchor(article, key);
    return;
  }
  const built = renderFlag(characteristic, windowOf(characteristic.measurements), template);
  article.classList.toggle("is-oot", built.outOfTolerance);
  article.dataset.n = String(built.count);
  article.dataset.oot = String(built.outCount);
  article.innerHTML = built.html;
  paintLabel(article, key);
  markAnchor(article, key);
}

function paintLabel(article, key) {
  const color = colorForKey(key);
  article.style.setProperty("--flag-color", color);
  article.classList.add("has-color");
  article.style.borderLeftColor = color;
  const warn = footWarning(key);
  article.classList.toggle("is-foot-warn", warn);
  let note = article.querySelector(".foot-warn");
  if (warn) {
    if (!note) {
      note = document.createElement("p");
      note.className = "foot-warn";
      article.append(note);
    }
    note.textContent = "The anchor is not on the geometry.";
  } else if (note) note.remove();
}

function colorForKey(key) {
  const placement = state.setup?.placements?.[key];
  if (placement?.color) return placement.color;
  const geometry = geometryForKey(key);
  if (geometry?.color) return geometry.color;
  const index = Math.max(0, Object.keys(state.setup?.placements || {}).indexOf(key));
  return GEOMETRY_PALETTE[index % GEOMETRY_PALETTE.length];
}

function footWarning(key) {
  const anchor = state.setup?.placements?.[key]?.anchor;
  const point = anchorWorld(key);
  if (!anchor || !point) return false;
  if (anchor.preview || anchor.kind === "brush" || anchor.kind === "triangles") return false;
  if (anchor.kind === "point" || anchor.mode === "mesh") return meshDistance(point) > 15;
  const geometry = geometryForKey(key);
  if (!geometry) return anchor.kind === "geometry" && !anchor.preview;
  return false;
}

function meshDistance(point) {
  let best = Infinity;
  state.model?.traverse((obj) => {
    const index = obj.userData?.meshIndex;
    if (!index?.faces || best < 0.05) return;
    for (const face of index.faces) {
      const a = vecOf(index.vertices[face.i0]);
      const b = vecOf(index.vertices[face.i1]);
      const c = vecOf(index.vertices[face.i2]);
      if (!a || !b || !c) continue;
      const distance = distancePointToTriangle(point, a, b, c);
      if (distance < best) best = distance;
      if (best < 0.05) break;
    }
  });
  return best;
}

function vecOf(value) {
  if (!value) return null;
  return { x: value[0], y: value[1], z: value[2] };
}

function markAnchor(article, key) {
  article.classList.toggle("is-unassigned", Boolean(state.edit) && !anchorWorld(key));
}

function autoPlace() {
  const stageW = els.stage.clientWidth;
  const stageH = els.stage.clientHeight;
  if (stageW < 40 || stageH < 40 || !state.setup) return;
  const pending = [];
  Object.keys(state.setup.placements).forEach((key, index) => {
    const placement = state.setup.placements[key];
    if (placement.flag?.pinned) return;
    const element = els.flags.querySelector(`[data-id="${CSS.escape(key)}"]`);
    if (!element) return;
    const world = anchorWorld(key);
    const projected = world ? projectToStage(world, stageW, stageH) : null;
    pending.push({
      key,
      width: element.offsetWidth || 200,
      height: element.offsetHeight || 140,
      px: projected ? projected.x : stageW * ((index + 0.5) / Math.max(1, Object.keys(state.setup.placements).length)),
      py: projected ? projected.y : stageH / 2,
    });
  });
  if (!pending.length) return;
  const mid = stageH / 2;
  let top = pending.filter((item) => item.py < mid).sort((a, b) => a.px - b.px);
  let bottom = pending.filter((item) => item.py >= mid).sort((a, b) => a.px - b.px);
  if (!top.length || !bottom.length) {
    const sorted = [...pending].sort((a, b) => a.px - b.px);
    const half = Math.ceil(sorted.length / 2);
    top = sorted.slice(0, half);
    bottom = sorted.slice(half);
  }
  placeRow(top, "top", stageW, stageH);
  placeRow(bottom, "bottom", stageW, stageH);
}

function placeRow(items, side, stageW, stageH) {
  if (!items.length) return;
  const margin = 8;
  const maxHeight = Math.max(...items.map((item) => item.height));
  const y = side === "top" ? margin : Math.max(margin, stageH - margin - maxHeight);
  const slot = (stageW - margin * 2) / items.length;
  items.forEach((item, index) => {
    const x = margin + slot * index + Math.max(0, (slot - item.width) / 2);
    state.setup.placements[item.key].flag = { x: x / stageW, y: y / stageH, pinned: false };
  });
}

function applyAllPositions() {
  const stageW = els.stage.clientWidth;
  const stageH = els.stage.clientHeight;
  if (!stageW || !stageH || !state.setup) return;
  for (const [key, placement] of Object.entries(state.setup.placements)) {
    const element = els.flags.querySelector(`[data-id="${CSS.escape(key)}"]`);
    if (!element || !placement.flag) continue;
    const maxX = Math.max(0, stageW - element.offsetWidth);
    const maxY = Math.max(0, stageH - 24);
    element.style.left = `${clamp(placement.flag.x * stageW, 0, maxX)}px`;
    element.style.top = `${clamp(placement.flag.y * stageH, 0, maxY)}px`;
  }
}

function anchorWorld(key) {
  const anchor = state.setup.placements[key]?.anchor;
  if (!anchor) return null;
  if (anchor.kind === "point" || anchor.mode === "mesh") return anchor.point || null;
  const geometry = geometryForAnchor(anchor);
  if (!geometry) return anchor.point || null;
  const mode = anchor.mode || "center";
  if (mode === "center") return centerPoint(geometry);
  if (mode === "contour") return constrainToContour(geometry, anchor.point) || centerPoint(geometry);
  if (mode === "nearest") {
    const element = els.flags.querySelector(`[data-id="${CSS.escape(key)}"]`);
    const stage = els.stage.getBoundingClientRect();
    const rect = element?.getBoundingClientRect();
    const label = rect ? { x: rect.left - stage.left + rect.width / 2, y: rect.top - stage.top + rect.height / 2 } : { x: stage.width / 2, y: stage.height / 2 };
    return nearestFoot(geometry, (point) => projectToStage(point), label) || centerPoint(geometry);
  }
  return anchor.point || centerPoint(geometry);
}

function geometryForAnchor(anchor) {
  if (!anchor?.geometryId) return null;
  if (state.preview?.id === anchor.geometryId) return state.preview;
  return state.setup.geometries.find((item) => item.id === anchor.geometryId) || null;
}

function geometryForKey(key) {
  return geometryForAnchor(state.setup.placements[key]?.anchor);
}

function nearestOnCircle(geometry, key) {
  const samples = sampleCircle(geometry.center, geometry.normal, geometry.radius, 64);
  const element = els.flags.querySelector(`[data-id="${CSS.escape(key)}"]`);
  if (!element) return geometry.center;
  const stageRect = els.stage.getBoundingClientRect();
  const rect = element.getBoundingClientRect();
  const target = { x: rect.left - stageRect.left + rect.width / 2, y: rect.top - stageRect.top + rect.height / 2 };
  let best = null;
  let bestDist = Infinity;
  for (const point of samples) {
    const projected = projectToStage(point);
    if (!projected) continue;
    const dist = (projected.x - target.x) ** 2 + (projected.y - target.y) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      best = point;
    }
  }
  return best;
}

function updateLeaders() {
  if (!camera || !state.setup) return;
  camera.updateMatrixWorld();
  const stageRect = els.stage.getBoundingClientRect();
  els.leaders.replaceChildren();
  for (const key of Object.keys(state.setup.placements)) {
    const world = anchorWorld(key);
    const element = els.flags.querySelector(`[data-id="${CSS.escape(key)}"]`);
    const projected = world ? projectToStage(world, stageRect.width, stageRect.height) : null;
    if (!projected || !element) continue;
    const rect = element.getBoundingClientRect();
    const flagRect = {
      left: rect.left - stageRect.left,
      top: rect.top - stageRect.top,
      width: rect.width,
      height: rect.height,
    };
    if (flagRect.width < 2) continue;
    const end = borderPoint(flagRect, projected);
    const group = document.createElementNS(SVG_NS, "g");
    group.dataset.key = key;
    const selected = state.edit && state.selectedId === key;
    if (selected) group.classList.add("is-selected");
    const line = document.createElementNS(SVG_NS, "line");
    line.setAttribute("x1", projected.x.toFixed(2));
    line.setAttribute("y1", projected.y.toFixed(2));
    line.setAttribute("x2", end.x.toFixed(2));
    line.setAttribute("y2", end.y.toFixed(2));
    const anchor = state.setup.placements[key].anchor;
    const color = colorForKey(key);
    line.setAttribute("stroke", color);
    group.append(line);
    if (state.edit && anchor) {
      const draggable = anchor.kind === "point" || anchor.mode === "contour" || anchor.mode === "mesh";
      const handle = makeHandle(projected.x, projected.y, { kind: "anchor", id: key, index: "0" }, color);
      if (!draggable) handle.classList.add("is-fixed");
      group.append(handle);
    }
    els.leaders.append(group);
  }
  if (!state.edit) return;
  for (const geometry of state.setup.geometries) {
    (geometry.points || []).forEach((point, index) => {
      const projected = projectToStage(point, stageRect.width, stageRect.height);
      if (!projected) return;
      els.leaders.append(makeHandle(projected.x, projected.y, { kind: "geopoint", id: geometry.id, index: String(index) }, geometry.color));
    });
  }
  for (const [index, draft] of state.draftPoints.entries()) {
    const projected = projectToStage(draft.point, stageRect.width, stageRect.height);
    if (!projected) continue;
    els.leaders.append(makeHandle(projected.x, projected.y, { kind: "draft", id: "draft", index: String(index) }, "#f0b429"));
  }
}

function makeHandle(x, y, data, color) {
  const dot = document.createElementNS(SVG_NS, "circle");
  dot.setAttribute("class", "handle");
  dot.setAttribute("cx", x.toFixed(2));
  dot.setAttribute("cy", y.toFixed(2));
  dot.setAttribute("r", "7");
  dot.setAttribute("fill", "#fff");
  dot.setAttribute("stroke", color);
  dot.dataset.kind = data.kind;
  dot.dataset.id = data.id;
  dot.dataset.index = data.index;
  return dot;
}

function borderPoint(rect, target) {
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const dx = target.x - cx;
  const dy = target.y - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const scaleX = dx !== 0 ? rect.width / 2 / Math.abs(dx) : Infinity;
  const scaleY = dy !== 0 ? rect.height / 2 / Math.abs(dy) : Infinity;
  const factor = Math.min(scaleX, scaleY);
  return { x: cx + dx * factor, y: cy + dy * factor };
}

function onFlagPointerDown(event) {
  if (!state.edit || event.button !== 0) return;
  const article = event.target.closest(".flag");
  if (!article) return;
  event.preventDefault();
  event.stopPropagation();
  state.selectedId = article.dataset.id;
  updateAssignHeader();
  state.selectedGeometryId = state.setup.placements[state.selectedId]?.anchor?.geometryId || null;
  markSelection();
  syncEditor();
  updateHint();
  const startRect = article.getBoundingClientRect();
  const offsetX = event.clientX - startRect.left;
  const offsetY = event.clientY - startRect.top;
  article.setPointerCapture(event.pointerId);
  let moved = false;
  const move = (ev) => {
    moved = true;
    const stageRect = els.stage.getBoundingClientRect();
    const x = clamp(ev.clientX - stageRect.left - offsetX, 0, Math.max(0, stageRect.width - article.offsetWidth));
    const y = clamp(ev.clientY - stageRect.top - offsetY, 0, Math.max(0, stageRect.height - 24));
    article.style.left = `${x}px`;
    article.style.top = `${y}px`;
    state.setup.placements[article.dataset.id].flag = { x: x / stageRect.width, y: y / stageRect.height, pinned: true };
  };
  const up = () => {
    article.removeEventListener("pointermove", move);
    article.removeEventListener("pointerup", up);
    article.removeEventListener("pointercancel", up);
    if (moved) markDirty();
  };
  article.addEventListener("pointermove", move);
  article.addEventListener("pointerup", up);
  article.addEventListener("pointercancel", up);
}

function onHandlePointerDown(event) {
  const handle = event.target.closest?.(".handle");
  if (!state.edit || !handle || event.button !== 0 || handle.dataset.kind === "draft") return;
  event.preventDefault();
  event.stopPropagation();
  controls.enabled = false;
  handleDrag = { kind: handle.dataset.kind, id: handle.dataset.id, index: Number(handle.dataset.index) };
  if (handleDrag.kind === "anchor") state.selectedId = handleDrag.id;
  if (handleDrag.kind === "geopoint") state.selectedGeometryId = handleDrag.id;
  markSelection();
  syncEditor();
  const move = (ev) => {
    const contourDrag = handleDrag.kind === "anchor" && state.setup.placements[handleDrag.id]?.anchor?.mode === "contour";
    const hit = contourDrag ? null : pickSurface(ev);
    if (!contourDrag && !hit) return;
    if (handleDrag.kind === "anchor") {
      const placement = state.setup.placements[handleDrag.id];
      if (!placement?.anchor) return;
      const geometry = geometryForAnchor(placement.anchor);
      if (placement.anchor.mode === "contour" && geometry) {
        const stage = els.stage.getBoundingClientRect();
        const cursor = { x: ev.clientX - stage.left, y: ev.clientY - stage.top };
        placement.anchor.point = nearestFoot(geometry, (point) => projectToStage(point), cursor) || constrainToContour(geometry, placement.anchor.point);
        placement.anchor.point = constrainToContour(geometry, placement.anchor.point);
      } else if (hit) {
        placement.anchor = geometry
          ? { kind: "geometry", geometryId: geometry.id, mode: "mesh", attach: "center", point: hit.point }
          : { kind: "point", mode: "mesh", point: hit.point };
      } else return;
    } else {
      const geometry = state.setup.geometries.find((item) => item.id === handleDrag.id);
      if (!geometry || !geometry.points[handleDrag.index]) return;
      geometry.points[handleDrag.index] = hit.point;
      if (geometry.mode === "center" && handleDrag.index === 0) geometry.normal = hit.normal;
      recomputeGeometry(geometry);
      rebuildGeometries();
    }
    updateLeaders();
  };
  const up = () => {
    controls.enabled = !state.viewLocked;
    if (handleDrag) markDirty();
    handleDrag = null;
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}

function brushActive() {
  return state.edit && state.anchorMode === "geometry" && state.selectMethod === "brush" && (state.tool === "Ebene" || state.tool === "Surface");
}

function setBrushRadius(value) {
  state.brushRadius = Math.min(40, Math.max(1, value));
  const input = document.getElementById("brush-radius");
  const label = document.getElementById("brush-mm");
  if (input) input.value = String(state.brushRadius);
  if (label) label.textContent = `${state.brushRadius} mm`;
}

function worldFaces(mesh) {
  const index = mesh.userData?.meshIndex;
  if (!index?.faces) return [];
  const out = [];
  mesh.updateMatrixWorld();
  for (const face of index.faces) {
    const a = new THREE.Vector3(...index.vertices[face.i0]).applyMatrix4(mesh.matrixWorld);
    const b = new THREE.Vector3(...index.vertices[face.i1]).applyMatrix4(mesh.matrixWorld);
    const c = new THREE.Vector3(...index.vertices[face.i2]).applyMatrix4(mesh.matrixWorld);
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    out.push({
      key: `${mesh.uuid}:${face.i0}-${face.i1}-${face.i2}`,
      ax: a.x, ay: a.y, az: a.z,
      bx: b.x, by: b.y, bz: b.z,
      cx: c.x, cy: c.y, cz: c.z,
      nx: normal.x, ny: normal.y, nz: normal.z,
    });
  }
  return out;
}

function paintAt(event, erase) {
  const hit = pickSurface(event);
  if (!hit?.mesh) return;
  const viewDir = hit.point ? [
    hit.point.x - camera.position.x,
    hit.point.y - camera.position.y,
    hit.point.z - camera.position.z,
  ] : null;
  const len = viewDir ? Math.hypot(...viewDir) || 1 : 1;
  if (viewDir) { viewDir[0] /= len; viewDir[1] /= len; viewDir[2] /= len; }
  const faces = brushFaces(worldFaces(hit.mesh), [hit.point.x, hit.point.y, hit.point.z], state.brushRadius, viewDir);
  const direct = triangleOf(hit);
  if (direct && !faces.some((face) => face.key === direct.key)) {
    faces.push({
      key: direct.key,
      ax: direct.a.x, ay: direct.a.y, az: direct.a.z,
      bx: direct.b.x, by: direct.b.y, bz: direct.b.z,
      cx: direct.c.x, cy: direct.c.y, cz: direct.c.z,
    });
  }
  if (!state.brushStroke) state.brushStroke = [];
  for (const face of faces) {
    const existing = state.triangles.findIndex((item) => item.key === face.key);
    if (erase && existing >= 0) {
      state.brushStroke.push(state.triangles[existing]);
      state.triangles.splice(existing, 1);
    } else if (!erase && existing < 0) {
      const triangle = { key: face.key, a: { x: face.ax, y: face.ay, z: face.az }, b: { x: face.bx, y: face.by, z: face.bz }, c: { x: face.cx, y: face.cy, z: face.cz } };
      state.triangles.push(triangle);
      state.brushStroke.push({ ...triangle, removed: false, added: true });
    }
  }
  commitBrushAnchor();
}

function commitBrushAnchor() {
  if (!state.selectedId) return;
  const placement = state.setup.placements[state.selectedId] || (state.setup.placements[state.selectedId] = {});
  const mode = currentFootMode() === "contour" ? "edge" : "centroid";
  const point = state.triangles.length
    ? (mode === "edge" ? triangleEdgePoint() : surfaceAnchor(state.triangles))
    : null;
  if (!point) {
    if (placement.anchor?.kind === "brush") placement.anchor = null;
  } else {
    placement.anchor = {
      kind: "brush",
      mode,
      point,
      triangles: state.triangles.map(({ a, b, c }) => ({ a, b, c })),
      preview: true,
    };
    if (!placement.flag) {
      autoPlace();
      applyAllPositions();
    }
  }
  drawTriangles();
  updateLeaders();
  paintBrushCount();
  syncDock();
}

function paintBrushCount() {
  const node = document.getElementById("brush-count");
  if (node) node.textContent = `${state.triangles.length.toLocaleString("en-US")} triangles`;
}

function undoBrushStroke() {
  const stroke = state.brushUndo?.pop();
  if (!stroke) return;
  for (const item of stroke) {
    if (item.added) state.triangles = state.triangles.filter((triangle) => triangle.key !== item.key);
    else state.triangles.push(item);
  }
  commitBrushAnchor();
}

function placeBrushRing(event) {
  const ring = document.getElementById("brush-ring");
  if (!ring) return;
  if (!brushActive()) { ring.hidden = true; return; }
  const hit = pickSurface(event);
  if (!hit) { ring.hidden = true; return; }
  const stage = els.stage.getBoundingClientRect();
  const center = projectToStage(hit.point);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  const edge = projectToStage({
    x: hit.point.x + right.x * state.brushRadius,
    y: hit.point.y + right.y * state.brushRadius,
    z: hit.point.z + right.z * state.brushRadius,
  });
  if (!center || !edge) { ring.hidden = true; return; }
  const px = Math.max(8, Math.hypot(edge.x - center.x, edge.y - center.y));
  ring.hidden = false;
  ring.style.width = `${px * 2}px`;
  ring.style.height = `${px * 2}px`;
  ring.style.left = `${stage.left + center.x}px`;
  ring.style.top = `${stage.top + center.y}px`;
}

function markerAt(event) {
  if (!pickRoot || !els.view) return null;
  const rect = els.view.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNdc, camera);
  const hits = raycaster.intersectObject(pickRoot, true);
  for (const hit of hits) {
    if (hit.object.userData.pickIndex != null) return hit.object.userData.pickIndex;
  }
  return null;
}

function onViewPointerDown(event) {
  if (event.button !== 0 || !state.edit) return;
  const marker = markerAt(event);
  if (marker != null && !brushActive()) {
    state.picks.splice(marker, 1);
    unlockGeometry();
    updatePickMarkers();
    updatePickStatus();
    if (state.picks.length >= minimumFor(state.tool)) runPickFit();
    else {
      clearPreviewGeometry();
      state.preview = null;
      rebuildGeometries();
    }
    return;
  }
  if (brushActive()) {
    if (state.geometryLocked && !state.editPoints) return;
    controls.enabled = false;
    state.brushPainting = true;
    state.brushErase = event.shiftKey || event.altKey;
    state.brushStroke = [];
    paintAt(event, state.brushErase);
    return;
  }
  if (state.edit && state.anchorMode === "triangles" && event.shiftKey) {
    state.triangleBrush = true;
    addTriangleAt(event, false);
  }
  pointerDown = {
    x: event.clientX,
    y: event.clientY,
    t: performance.now(),
    type: event.pointerType || "mouse",
    position: camera.position.clone(),
    up: camera.up.clone(),
    target: controls.target.clone(),
  };
}

function onViewPointerUp(event) {
  if (state.brushPainting) {
    state.brushPainting = false;
    controls.enabled = !state.viewLocked;
    if (state.brushStroke?.length) {
      state.brushUndo = state.brushUndo || [];
      state.brushUndo.push(state.brushStroke);
    }
    state.brushStroke = [];
    commitBrushAnchor();
    pointerDown = null;
    return;
  }
  if (!pointerDown || event.button !== 0) {
    pointerDown = null;
    return;
  }
  const moved = Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y);
  const dt = performance.now() - pointerDown.t;
  const slop = tapSlop(pointerDown.type);
  const saved = pointerDown;
  pointerDown = null;
  const brushed = state.triangleBrush;
  state.triangleBrush = false;
  if (!state.edit || brushed) return;
  const pick = pickGesture({
    pointerType: saved.type,
    moved,
    dt,
    multi: false,
    dragged: moved > slop,
    wide: true,
  }) === "pick";
  if (!pick) return;
  if (!state.viewLocked) {
    camera.position.copy(saved.position);
    camera.up.copy(saved.up);
    controls.target.copy(saved.target);
    camera.lookAt(controls.target);
    controls.update();
  }
  pickFromPointer(event);
}

function pickFromPointer(event) {
  if (!state.edit) return;
  const hit = pickSurface(event);
  const geometryId = geometryAt(event);
  if (!hit && !geometryId) {
    toast(UI.pickMiss);
    return;
  }
  onSurfaceClick(Object.assign(hit || { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 1, z: 0 }, faceIndex: 0 }, { geometryId }));
}

function geometryAt(event) {
  if (!geometryRoot) return null;
  const rect = els.view.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointerNdc, camera);
  const hits = raycaster.intersectObject(geometryRoot, true);
  let obj = hits[0]?.object;
  while (obj && !obj.userData.geometryId) obj = obj.parent;
  return obj?.userData.geometryId || null;
}

function minimumFor(tool) {
  return PICK_MIN[tool] || 0;
}

function updatePickStatus() {
  updatePlaneUi();
  if (state.anchorMode === "triangles") {
    const count = state.triangles.length;
    els.pickStatus.textContent = count
      ? `${count} triangle${count === 1 ? "" : "s"} selected`
      : "Click a triangle to toggle it. Shift-drag adds several.";
    syncDock();
    return;
  }
  const need = minimumFor(state.tool);
  if (!need) {
    els.pickStatus.textContent = placedMerkmal(state.selectedId) ? "Anchor set." : "Click the model to set the anchor.";
    syncDock();
    return;
  }
  const have = state.picks.length;
  if (state.tool === "Ebene" && state.planeKind === "polyline" && !state.polylineClosed) {
    els.pickStatus.textContent = have < 3
      ? `Plane: point ${have + 1} of 3`
      : "Click the first point to close the polyline";
    syncDock();
    return;
  }
  if (state.extraArmed) {
    els.pickStatus.textContent = `${toolLabel(state.tool)}: extra point, ${have} so far.`;
    syncDock();
    return;
  }
  if (have < need) {
    const hint = PICK_HINT[state.tool]?.[have];
    els.pickStatus.textContent = hint
      ? `${toolLabel(state.tool)}: point ${have + 1} of ${need} = ${hint}`
      : `${toolLabel(state.tool)}: point ${have + 1} of ${need}`;
    syncDock();
    return;
  }
  els.pickStatus.textContent = `${toolLabel(state.tool)}: point ${have} of ${need}`;
  syncDock();
}

function showPickControls() {
  if (els.fitPreview) els.fitPreview.hidden = false;
  els.fitOk.hidden = true;
  els.fitMore.hidden = !(state.preview && PICK_EXTRA.has(state.tool));
  if (!state.preview) els.fitSummary.textContent = els.pickStatus.textContent;
}

function unlockGeometry() {
  state.geometryLocked = false;
  state.editPoints = false;
  state.brushPainting = false;
  const button = document.getElementById("edit-points");
  if (button) button.hidden = true;
  if (controls) controls.enabled = !state.viewLocked;
}

function resetPicks() {
  unlockGeometry();
  state.picks = [];
  state.extraArmed = false;
  state.polylineClosed = false;
  state.nearFirst = false;
  clearPreviewGeometry();
  state.preview = null;
  updatePickMarkers();
  updatePickStatus();
  rebuildGeometries();
}

function clearPreviewGeometry() {
  const placement = state.setup?.placements?.[state.selectedId];
  if (!placement?.anchor?.preview) return;
  const previewId = placement.anchor.geometryId || state.preview?.id;
  const confirmed = Object.values(state.setup?.placements || {}).some((item) => item !== placement && item.anchor && !item.anchor.preview && item.anchor.geometryId === previewId);
  if (previewId && state.setup && !confirmed) {
    state.setup.geometries = state.setup.geometries.filter((item) => item.id !== previewId);
  }
  placement.anchor = null;
}

function undoPick() {
  if (state.picks.length) state.picks.pop();
  else if (state.triangles.length) state.triangles.pop();
  else return;
  unlockGeometry();
  state.extraArmed = false;
  updatePickMarkers();
  updatePickStatus();
  if (state.picks.length >= minimumFor(state.tool)) runPickFit();
  else {
    clearPreviewGeometry();
    state.preview = null;
    rebuildGeometries();
    showPickControls();
    drawTriangles();
  }
}

function redefineGeometry() {
  if (!state.selectedId || !state.setup) return;
  const placement = state.setup.placements[state.selectedId];
  const geometryId = placement?.anchor?.geometryId;
  if (geometryId) state.setup.geometries = state.setup.geometries.filter((item) => item.id !== geometryId);
  if (placement) placement.anchor = null;
  state.triangles = [];
  state.brushUndo = [];
  state.preview = null;
  unlockGeometry();
  resetPicks();
  rebuildGeometries();
  updateLeaders();
  syncDock();
  toast("Geometry cleared. Pick it again.");
}

function pixelsToWorld(pixels, point) {
  const dist = Math.max(camera.position.distanceTo(point), 0.001);
  const height = Math.max(els.view.clientHeight, 1);
  return (pixels / height) * dist * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
}

function layoutPickMarkers() {
  if (!pickRoot || !camera) return;
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  for (const child of pickRoot.children) {
    const origin = child.userData.pick || child.userData.pickDot;
    if (!origin) continue;
    const at = new THREE.Vector3(origin[0], origin[1], origin[2]);
    if (child.userData.pick) {
      const size = pixelsToWorld(child.userData.pixels || 16, at);
      child.scale.set(size, size, 1);
      child.position.copy(at).addScaledVector(right, size * 0.85);
    } else {
      child.scale.setScalar(pixelsToWorld(4, at));
      child.position.copy(at);
    }
  }
}

function numberTexture(n, color = "#1d4ed8") {
  const key = `${n}:${color}`;
  const cached = numberTextures.get(key);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 64px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(n), 64, 68);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  numberTextures.set(key, texture);
  return texture;
}

function updatePickMarkers() {
  if (!pickRoot) return;
  while (pickRoot.children.length) {
    const child = pickRoot.children[0];
    child.material.dispose();
    pickRoot.remove(child);
  }
  state.picks.forEach((pick, index) => {
    const closeHint = index === 0 && state.nearFirst && state.tool === "Ebene" && state.planeKind === "polyline" && state.picks.length >= 3 && !state.polylineClosed;
    const markerColor = closeHint ? "#128a3e" : (colorForKey(state.selectedId) || "#1d4ed8");
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: numberTexture(index + 1, markerColor),
      depthTest: false,
      depthWrite: false,
    }));
    sprite.position.set(pick.point[0], pick.point[1], pick.point[2]);
    sprite.userData.pick = pick.point;
    sprite.userData.pickIndex = index;
    sprite.userData.pixels = 16;
    sprite.renderOrder = 20;
    pickRoot.add(sprite);
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(1, 10, 8),
      new THREE.MeshBasicMaterial({ color: markerColor, depthTest: false }),
    );
    dot.position.set(pick.point[0], pick.point[1], pick.point[2]);
    dot.userData.pickDot = pick.point;
    dot.renderOrder = 21;
    pickRoot.add(dot);
  });
}

function nearestEdgePoint(verts, target) {
  let best = { point: verts[0].slice(), distance: Infinity };
  for (let index = 0; index < verts.length; index += 1) {
    const a = verts[index];
    const b = verts[(index + 1) % verts.length];
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const denom = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1;
    const t = Math.min(1, Math.max(0, ((target[0] - a[0]) * ab[0] + (target[1] - a[1]) * ab[1] + (target[2] - a[2]) * ab[2]) / denom));
    const point = [a[0] + ab[0] * t, a[1] + ab[1] * t, a[2] + ab[2] * t];
    const distance = Math.hypot(point[0] - target[0], point[1] - target[1], point[2] - target[2]);
    if (distance < best.distance) best = { point, distance };
  }
  return best;
}

function screenGap(from, to) {
  if (!from || !to || from.behind || to.behind) return Infinity;
  return Math.hypot(from.x - to.x, from.y - to.y);
}

function capturePick(hit) {
  const meshIndex = hit.mesh?.userData?.meshIndex || state.meshIndex;
  const face = meshIndex?.faces[hit.faceIndex];
  if (state.snap && face) {
    const ids = [face.i0, face.i1, face.i2];
    const verts = ids.map((id) => meshIndex.vertices[id]);
    const target = [hit.point.x, hit.point.y, hit.point.z];
    let best = 0;
    let bestDistance = Infinity;
    verts.forEach((point, index) => {
      const distance = Math.hypot(point[0] - target[0], point[1] - target[1], point[2] - target[2]);
      if (distance < bestDistance) {
        best = index;
        bestDistance = distance;
      }
    });
    const edge = nearestEdgePoint(verts, target);
    const hitScreen = projectToStage({ x: target[0], y: target[1], z: target[2] });
    const vertexScreen = projectToStage({ x: verts[best][0], y: verts[best][1], z: verts[best][2] });
    const edgeScreen = projectToStage({ x: edge.point[0], y: edge.point[1], z: edge.point[2] });
    const vertexPx = screenGap(hitScreen, vertexScreen);
    const edgePx = screenGap(hitScreen, edgeScreen);
    const feature = (state.tool === "Kreis" || state.tool === "Langloch") ? nearestFeaturePoint(meshIndex, target) : null;
    const featureScreen = feature ? projectToStage({ x: feature.point[0], y: feature.point[1], z: feature.point[2] }) : null;
    const featurePx = screenGap(hitScreen, featureScreen);
    if (feature && featurePx <= 14) {
      state.edgeSnap = { point: feature.point, edge: feature.edge };
      return {
        id: null,
        point: feature.point.slice(),
        normal: meshIndex.vertexNormals[ids[best]].slice(),
        edge: true,
        edgeSegment: feature.edge,
      };
    }
    state.edgeSnap = null;
    if (edgePx + 4 < vertexPx && edgePx <= 14) {
      return {
        id: null,
        point: edge.point,
        normal: meshIndex.vertexNormals[ids[best]].slice(),
      };
    }
    const id = ids[best];
    return {
      id,
      point: meshIndex.vertices[id].slice(),
      normal: meshIndex.vertexNormals[id].slice(),
    };
  }
  return {
    id: null,
    point: [hit.point.x, hit.point.y, hit.point.z],
    normal: [hit.normal.x, hit.normal.y, hit.normal.z],
  };
}

function runPickFit() {
  const points = state.picks.map((pick) => pick.point);
  const normals = state.picks.map((pick) => pick.normal);
  try {
    const fitTool = state.tool === "Surface" ? "Ebene" : state.tool;
    const fit = fitType(fitTool, points, normals, false);
    state.preview = geometryFromFit(fit, points);
    els.fitSummary.textContent = `${formatFit(fit)} · ${fit.n} points`;
    attachLiveGeometry();
  } catch (error) {
    state.preview = null;
    els.fitSummary.textContent = error.message || UI.geoBad;
  }
  showPickControls();
  updatePickStatus();
  rebuildGeometries();
  updateLeaders();
}

function currentFootMode() {
  const placement = state.setup?.placements?.[state.selectedId];
  return placement?.pendingFoot
    || document.querySelector("#foot-seg button.on")?.dataset.foot
    || placement?.anchor?.mode
    || "center";
}

function attachLiveGeometry() {
  if (!state.selectedId || !state.preview) return;
  const placement = state.setup.placements[state.selectedId] || (state.setup.placements[state.selectedId] = {});
  const mode = ["center", "contour", "nearest", "mesh"].includes(currentFootMode()) ? currentFootMode() : "center";
  const point = mode === "contour"
    ? constrainToContour(state.preview, placement.anchor?.point || centerPoint(state.preview))
    : centerPoint(state.preview);
  placement.anchor = {
    kind: "geometry",
    geometryId: state.preview.id,
    mode,
    attach: mode === "nearest" ? "nearest" : "center",
    point,
    preview: true,
  };
  if (!placement.flag) {
    autoPlace();
    applyAllPositions();
  }
}

function markDirty() {
  state.dirty = true;
  if (els.unsaved) els.unsaved.hidden = false;
}

function setAnchorMode(mode) {
  state.anchorMode = mode === "point" || mode === "triangles" ? mode : "geometry";
  if (state.anchorMode === "point") {
    if (els.tool.value !== "point") {
      els.tool.value = "point";
      els.tool.dispatchEvent(new Event("change"));
      return;
    }
    resetPicks();
    syncDock();
    return;
  }
  if (state.anchorMode === "triangles") {
    state.picks = [];
    state.preview = null;
    state.extraArmed = false;
    updatePickMarkers();
    updatePickStatus();
    return;
  }
  if (els.tool.value === "point") {
    els.tool.value = "Kreis";
    els.tool.dispatchEvent(new Event("change"));
    return;
  }
  resetPicks();
  syncDock();
}

function allowsTriangles() {
  const item = characteristicFor(state.selectedId) || {};
  const text = `${item.type || ""} ${item.controlName || ""} ${item.name || ""}`.toLowerCase();
  return /plane|surface|flat|profile|eben/.test(text) || state.tool === "Ebene";
}

function triangleOf(hit) {
  const mesh = hit.mesh;
  if (!mesh?.geometry?.attributes?.position || hit.faceIndex == null) return null;
  const position = mesh.geometry.attributes.position;
  const index = mesh.geometry.index;
  const ids = index
    ? [index.getX(hit.faceIndex * 3), index.getX(hit.faceIndex * 3 + 1), index.getX(hit.faceIndex * 3 + 2)]
    : [hit.faceIndex * 3, hit.faceIndex * 3 + 1, hit.faceIndex * 3 + 2];
  const vertex = (id) => {
    const point = new THREE.Vector3().fromBufferAttribute(position, id).applyMatrix4(mesh.matrixWorld);
    return { x: point.x, y: point.y, z: point.z };
  };
  return { key: `${mesh.uuid}:${ids.join("-")}`, a: vertex(ids[0]), b: vertex(ids[1]), c: vertex(ids[2]) };
}

function toggleTriangle(hit, exclusiveToggle) {
  const triangle = triangleOf(hit);
  if (!triangle || !state.selectedId) return;
  const existing = state.triangles.findIndex((item) => item.key === triangle.key);
  if (existing >= 0 && exclusiveToggle) state.triangles.splice(existing, 1);
  else if (existing < 0) state.triangles.push(triangle);
  commitTriangles(false);
  updatePickStatus();
}

function addTriangleAt(event, toggle) {
  const hit = pickSurface(event);
  if (!hit) return;
  toggleTriangle(hit, toggle);
}

function clearTriangles() {
  state.triangles = [];
  commitTriangles(false);
  syncDock();
}

function triangleCentroid(list = state.triangles) {
  if (!list.length) return null;
  let areaSum = 0;
  const sum = { x: 0, y: 0, z: 0 };
  for (const triangle of list) {
    const ab = [triangle.b.x - triangle.a.x, triangle.b.y - triangle.a.y, triangle.b.z - triangle.a.z];
    const ac = [triangle.c.x - triangle.a.x, triangle.c.y - triangle.a.y, triangle.c.z - triangle.a.z];
    const cross = [
      ab[1] * ac[2] - ab[2] * ac[1],
      ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0],
    ];
    const area = Math.hypot(...cross) / 2 || 1e-6;
    areaSum += area;
    sum.x += ((triangle.a.x + triangle.b.x + triangle.c.x) / 3) * area;
    sum.y += ((triangle.a.y + triangle.b.y + triangle.c.y) / 3) * area;
    sum.z += ((triangle.a.z + triangle.b.z + triangle.c.z) / 3) * area;
  }
  return { x: sum.x / areaSum, y: sum.y / areaSum, z: sum.z / areaSum };
}

function labelScreen(key) {
  const element = key ? els.flags.querySelector(`[data-id="${CSS.escape(key)}"]`) : null;
  const stage = els.stage.getBoundingClientRect();
  const rect = element?.getBoundingClientRect();
  if (rect && rect.width) return { x: rect.left - stage.left + rect.width / 2, y: rect.top - stage.top + rect.height / 2 };
  const flag = state.setup?.placements?.[key]?.flag;
  if (flag && stage.width) return { x: flag.x * stage.width, y: flag.y * stage.height };
  return { x: stage.width * 0.75, y: stage.height * 0.2 };
}

function triangleEdgePoint(list = state.triangles) {
  const center = triangleCentroid(list);
  if (!center) return null;
  const label = labelScreen(state.selectedId);
  let best = null;
  let bestDistance = Infinity;
  const edges = new Map();
  for (const triangle of list) {
    for (const [p, q] of [[triangle.a, triangle.b], [triangle.b, triangle.c], [triangle.c, triangle.a]]) {
      const key = [p, q].map((point) => `${point.x.toFixed(3)},${point.y.toFixed(3)},${point.z.toFixed(3)}`).sort().join("|");
      edges.set(key, edges.has(key) ? null : [p, q]);
    }
  }
  for (const edge of edges.values()) {
    if (!edge) continue;
    const [p, q] = edge;
    const sp = projectToStage(p);
    const sq = projectToStage(q);
    if (!sp || !sq || sp.behind || sq.behind) continue;
    const abx = sq.x - sp.x;
    const aby = sq.y - sp.y;
    const denom = abx * abx + aby * aby || 1;
    const t = Math.min(1, Math.max(0, ((label.x - sp.x) * abx + (label.y - sp.y) * aby) / denom));
    const distance = Math.hypot(sp.x + abx * t - label.x, sp.y + aby * t - label.y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = {
        x: p.x + (q.x - p.x) * t,
        y: p.y + (q.y - p.y) * t,
        z: p.z + (q.z - p.z) * t,
      };
    }
  }
  return best || center;
}

function commitTriangles(mark) {
  if (!state.selectedId) return;
  const placement = state.setup.placements[state.selectedId] || (state.setup.placements[state.selectedId] = {});
  if (!state.triangles.length) {
    if (placement.anchor?.kind === "triangles") placement.anchor = null;
    drawTriangles();
    return;
  }
  const point = state.selectMethod === "brush"
    ? (currentFootMode() === "contour" ? triangleEdgePoint() : surfaceAnchor(state.triangles))
    : (state.triFoot === "edge" ? triangleEdgePoint() : triangleCentroid());
  placement.anchor = {
    kind: state.selectMethod === "brush" ? "brush" : "triangles",
    mode: state.triFoot,
    point,
    triangles: state.triangles.map(({ a, b, c }) => ({ a, b, c })),
  };
  if (mark) markDirty();
  drawTriangles();
  updateLeaders();
}

function savedBrushSets() {
  const sets = [];
  for (const [key, placement] of Object.entries(state.setup?.placements || {})) {
    const anchor = placement?.anchor;
    if (!anchor || anchor.preview) continue;
    if (anchor.kind !== "brush" && anchor.kind !== "triangles") continue;
    if (!anchor.triangles?.length) continue;
    if (key === state.selectedId && state.triangles.length) continue;
    sets.push({ active: key === state.selectedId, triangles: anchor.triangles });
  }
  if (state.triangles.length) sets.push({ active: true, triangles: state.triangles });
  return sets;
}

function drawTriangles() {
  if (!scene) return;
  if (triangleMesh) {
    scene.remove(triangleMesh);
    triangleMesh.traverse((obj) => obj.geometry?.dispose());
    triangleMesh = null;
  }
  const sets = savedBrushSets();
  if (!sets.length) return;
  triangleMesh = new THREE.Group();
  for (const set of sets) addTriangleSet(triangleMesh, set.triangles, set.active);
  triangleMesh.renderOrder = 12;
  scene.add(triangleMesh);
}

function addTriangleSet(parent, triangles, active) {
  const positions = [];
  const edgeMap = new Map();
  for (const triangle of triangles) {
    for (const point of [triangle.a, triangle.b, triangle.c]) positions.push(point.x, point.y, point.z);
    for (const [p, q] of [[triangle.a, triangle.b], [triangle.b, triangle.c], [triangle.c, triangle.a]]) {
      const key = [p, q].map((point) => `${point.x.toFixed(3)},${point.y.toFixed(3)},${point.z.toFixed(3)}`).sort().join("|");
      edgeMap.set(key, edgeMap.has(key) ? null : [p, q]);
    }
  }
  const edges = [];
  for (const edge of edgeMap.values()) {
    if (!edge) continue;
    const [p, q] = edge;
    edges.push(p.x, p.y, p.z, q.x, q.y, q.z);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const fill = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    color: active ? 0x22d3ee : 0x64748b,
    transparent: true,
    opacity: active ? 0.45 : 0.22,
    side: THREE.DoubleSide,
    depthTest: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  }));
  const lines = new THREE.BufferGeometry();
  lines.setAttribute("position", new THREE.Float32BufferAttribute(edges, 3));
  const outline = new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: active ? 0x1d4ed8 : 0x94a3b8, depthTest: false }));
  parent.add(fill, outline);
}

function updateHover(event) {
  const ring = document.getElementById("snap-hover");
  const hide = () => {
    if (hoverMarker) hoverMarker.visible = false;
    if (ring) ring.hidden = true;
  };
  if (brushActive()) {
    hide();
    const brush = document.getElementById("brush-ring");
    if (brush) brush.hidden = false;
    return;
  }
  if (!state.edit || !state.snap) {
    hide();
    return;
  }
  const hit = pickSurface(event);
  if (!hit) {
    hide();
    return;
  }
  const picked = state.anchorMode === "triangles" ? null : capturePick(hit);
  const triangle = state.anchorMode === "triangles" ? triangleOf(hit) : null;
  const at = picked
    ? { x: picked.point[0], y: picked.point[1], z: picked.point[2] }
    : (triangle ? triangleCentroid([triangle]) : null);
  if (!at) {
    hide();
    return;
  }
  if (hoverMarker) {
    hoverMarker.position.set(at.x, at.y, at.z);
    hoverMarker.quaternion.copy(camera.quaternion);
    const dist = Math.max(camera.position.distanceTo(hoverMarker.position), 1);
    const world = (22 / Math.max(els.view.clientHeight, 1)) * dist * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    hoverMarker.scale.setScalar(Math.max(world, 0.15));
    hoverMarker.visible = true;
  }
  const screen = projectToStage(at);
  const stage = els.stage.getBoundingClientRect();
  if (ring && screen && !screen.behind) {
    ring.hidden = false;
    ring.style.left = `${stage.left + screen.x}px`;
    ring.style.top = `${stage.top + screen.y}px`;
  }
}

function lockGeometryInput() {
  state.geometryLocked = true;
  state.editPoints = false;
  const button = document.getElementById("edit-points");
  if (button) {
    button.hidden = false;
    button.textContent = "Edit points";
  }
}

function onSurfaceClick(hit) {
  if (!state.edit) return;
  if (state.geometryLocked && !state.editPoints && !state.reconnect) return;
  if (state.reconnect && state.selectedId) {
    const placement = state.setup.placements[state.selectedId] || (state.setup.placements[state.selectedId] = {});
    const geometryId = hit.geometryId;
    if (geometryId) {
      placement.anchor = { kind: "geometry", geometryId, mode: "center", attach: "center" };
    } else {
      const picked = capturePick(hit);
      placement.anchor = { kind: "point", mode: "mesh", point: { x: picked.point[0], y: picked.point[1], z: picked.point[2] } };
    }
    state.reconnect = false;
    refreshFlagContents();
    updateLeaders();
    toast(UI.anchorSet);
    return;
  }
  if (state.anchorMode === "triangles") {
    toggleTriangle(hit, true);
    return;
  }
  if (state.tool === "point") {
    if (!state.selectedId) {
      setStatus(UI.pickFirst);
      return;
    }
    const picked = capturePick(hit);
    const placement = state.setup.placements[state.selectedId] || (state.setup.placements[state.selectedId] = {});
    placement.anchor = { kind: "point", mode: "mesh", point: { x: picked.point[0], y: picked.point[1], z: picked.point[2] } };
    markDirty();
    toast(UI.anchorSet);
    updateLeaders();
    updatePickStatus();
    return;
  }
  if (!state.selectedId) {
    setStatus(UI.pickFirst);
    return;
  }
  if (!state.meshIndex) {
    toast("The mesh is not ready yet.");
    return;
  }
  const need = minimumFor(state.tool);
  if (!need) return;
  if (state.tool === "Ebene" && state.planeKind === "polyline" && !state.polylineClosed && state.picks.length >= 3 && (state.nearFirst || hit.faceIndex === state.picks[0].face)) {
    const pickedFirst = capturePick(hit);
    const same = pickedFirst.id != null && pickedFirst.id === state.picks[0].id;
    if (state.nearFirst || same) {
      closePolyline();
      return;
    }
  }
  if (state.preview && !state.extraArmed && !(state.tool === "Ebene" && state.planeKind === "polyline" && !state.polylineClosed)) {
    state.extraArmed = true;
  }
  const picked = capturePick(hit);
  if (picked.id != null && state.picks.some((item) => item.id === picked.id)) {
    toast("That vertex is already selected.");
    return;
  }
  state.picks.push(picked);
  state.extraArmed = false;
  updatePickMarkers();
  updatePickStatus();
  updatePlaneUi();
  const polylineOpen = state.tool === "Ebene" && state.planeKind === "polyline" && !state.polylineClosed;
  if (!polylineOpen && state.picks.length >= need) runPickFit();
  else {
    state.preview = null;
    rebuildGeometries();
    showPickControls();
  }
}

function updatePlaneUi() {
  const plane = state.tool === "Ebene";
  if (els.planeTools) els.planeTools.hidden = !plane;
  const open = plane && state.planeKind === "polyline" && state.picks.length >= 3 && !state.polylineClosed;
  if (els.planeHint) els.planeHint.hidden = !open;
  if (els.planeClose) els.planeClose.hidden = !open;
}

function nearFirstPoint(event) {
  if (state.tool !== "Ebene" || state.planeKind !== "polyline" || state.picks.length < 3 || !state.picks[0]) return false;
  const projected = projectToStage({ x: state.picks[0].point[0], y: state.picks[0].point[1], z: state.picks[0].point[2] });
  if (!projected || !event) return false;
  const rect = els.view.getBoundingClientRect();
  return Math.hypot(event.clientX - (rect.left + projected.x * (rect.width / Math.max(els.stage.clientWidth, 1))), event.clientY - (rect.top + projected.y * (rect.height / Math.max(els.stage.clientHeight, 1)))) < 14
    || Math.hypot(event.clientX - rect.left - projected.x, event.clientY - rect.top - projected.y) < 14;
}

function closePolyline() {
  if (state.picks.length < 3) return;
  state.polylineClosed = true;
  state.nearFirst = false;
  updatePlaneUi();
  runPickFit();
}

function confirmPreview() {
  if (!state.preview || !state.selectedId) return;
  const placement = state.setup.placements[state.selectedId] || (state.setup.placements[state.selectedId] = {});
  const previous = placement.anchor?.kind === "geometry"
    ? state.setup.geometries.find((item) => item.id === placement.anchor.geometryId)
    : null;
  if (previous && !previous.preview && previous.id !== state.preview.id && !window.confirm("Replace the existing geometry of this feature?")) return;
  if (previous) state.setup.geometries = state.setup.geometries.filter((item) => item.id !== previous.id);
  const mode = placement.anchor?.geometryId === state.preview.id ? (placement.anchor.mode || "center") : "center";
  delete state.preview.preview;
  if (!state.setup.geometries.some((item) => item.id === state.preview.id)) state.setup.geometries.push(state.preview);
  placement.anchor = {
    kind: "geometry",
    geometryId: state.preview.id,
    mode,
    attach: mode === "nearest" ? "nearest" : "center",
    point: mode === "contour" ? constrainToContour(state.preview, placement.anchor?.point) : centerPoint(state.preview),
  };
  state.selectedGeometryId = state.preview.id;
  state.preview = null;
  resetPicks();
  syncEditor();
  toast(UI.geoMade);
}

function geometryFromFit(fit, points = []) {
  const vec = (v) => (v ? { x: v[0], y: v[1], z: v[2] } : null);
  let drawRadius = fit.radius || fit.length || 20;
  if (fit.center && points.length) {
    let max = 0;
    for (const point of points) {
      const d = Math.hypot(point[0] - fit.center[0], point[1] - fit.center[1], point[2] - fit.center[2]);
      if (d > max) max = d;
    }
    if (max > drawRadius) drawRadius = max;
  }
  const typeMap = { Kreis: "circle", Ebene: "plane", Surface: "plane", Linie: "line", Langloch: "slot", Zylinder: "cylinder", Kegel: "cone", Kugel: "sphere" };
  return {
    id: `geo-${Date.now().toString(36)}`,
    type: typeMap[fit.type] || "circle",
    mode: "fit",
    fitType: fit.type,
    color: colorForKey(state.selectedId) || nextColor(),
    lineWidth: 2.5,
    opacity: 0.85,
    attach: "center",
    points: [],
    center: vec(fit.center),
    normal: vec(fit.normal),
    direction: vec(fit.direction),
    apex: vec(fit.apex),
    start: vec(fit.start),
    radius: fit.radius ?? null,
    endRadius: fit.endRadius ?? null,
    diameter: fit.diameter ?? null,
    length: fit.length ?? null,
    width: fit.width ?? null,
    halfAngle: fit.halfAngle ?? null,
    summary: formatFit(fit),
    form: fit.form,
    drawRadius,
    outline: fit.type === "Ebene" ? projectOutline(points, fit) : null,
    planeKind: state.planeKind,
  };
}

function probeApi() {
  return {
    get ready() {
      return Boolean(state.meshIndex && state.data);
    },
    leaders() {
      return els.leaders.querySelectorAll("line").length;
    },
    leaderWorld(key) {
      const point = anchorWorld(key);
      return point ? { x: point.x, y: point.y, z: point.z } : null;
    },
    previewCenter() {
      return state.preview?.center || null;
    },
    placementCount() {
      return Object.keys(state.setup?.placements || {}).length;
    },
    geometryCount() {
      return state.setup?.geometries?.length || 0;
    },
    anchored() {
      return Object.values(state.setup?.placements || {}).filter((item) => item?.anchor).length;
    },
    viewCamera() {
      const rig = camera;
      const aim = controls.target;
      return { fov: rig.fov, x: rig.position.x, y: rig.position.y, z: rig.position.z, tz: aim.z };
    },
    nudgeCamera() {
      const offset = camera.position.clone().sub(controls.target);
      offset.applyAxisAngle(new THREE.Vector3(0, 0, 1), 0.6);
      camera.position.copy(controls.target).add(offset);
      camera.lookAt(controls.target);
    },
    pickCount() { return state.picks.length; },
    triangleCount() { return state.triangles.length; },
    lockedGeom() { return state.geometryLocked; },
    featureEdges() { return state.meshIndex?.featureEdges?.length || 0; },
    savedBrushes() {
      return Object.values(state.setup?.placements || {}).filter((item) => item.anchor && !item.anchor.preview && (item.anchor.kind === "brush" || item.anchor.kind === "triangles") && item.anchor.triangles?.length).length;
    },
    setPanelHeight(px) {
      const editor = document.getElementById("editor");
      if (!editor) return;
      editor.hidden = false;
      if (px < 80) {
        editor.dataset.collapsed = "1";
        state.prepareCollapsed = true;
      } else {
        editor.dataset.collapsed = "";
        state.prepareCollapsed = false;
        editor.style.height = `${px}px`;
      }
      syncPanelChrome();
    },
    featureStillThere(id) {
      const anchor = state.setup?.placements?.[id]?.anchor;
      if (!anchor || anchor.preview) return false;
      if (anchor.kind === "brush" || anchor.kind === "triangles") return (anchor.triangles?.length || 0) > 0;
      if (anchor.kind === "point") return Boolean(anchor.point);
      return Boolean(anchor.geometryId) && state.setup.geometries.some((item) => item.id === anchor.geometryId);
    },
    locked() {
      return state.viewLocked;
    },
    demoCircle(key) {
      const color = "#2456b5";
      state.setup.geometries = state.setup.geometries.filter((item) => item.id !== "geo-demo");
      state.setup.geometries.push({
        id: "geo-demo",
        type: "circle",
        mode: "fit",
        color,
        lineWidth: 2.5,
        opacity: 0.9,
        attach: "center",
        center: { x: 280, y: 70, z: 78 },
        normal: { x: 0, y: 0, z: 1 },
        radius: 36,
      });
      const placement = state.setup.placements[key];
      placement.color = color;
      placement.anchor = { kind: "geometry", geometryId: "geo-demo", mode: "center", attach: "center", point: null };
      state.selectedId = key;
      state.edit = true;
      document.body.classList.add("is-editing");
      els.editor.hidden = false;
      rebuildGeometries();
      renderFlags();
      updateLeaders();
      syncEditor();
      return this.foot(key);
    },
    setMode(key, mode) {
      state.selectedId = key;
      state.edit = true;
      setFootMode(mode);
      return this.foot(key);
    },
    foot(key) {
      const point = anchorWorld(key);
      return point ? [point.x, point.y, point.z] : null;
    },
    style(key) {
      const article = document.querySelector(`.flag[data-id="${CSS.escape(key)}"]`);
      const line = els.leaders.querySelector(`g[data-key="${CSS.escape(key)}"] line`);
      return {
        color: article?.style.getPropertyValue("--flag-color") || "",
        stroke: line?.getAttribute("stroke") || "",
        warn: article?.querySelector(".foot-warn")?.textContent || "",
        frame: Boolean(article?.classList.contains("has-color")),
      };
    },
    loose(key) {
      state.setup.placements[key].anchor = { kind: "point", mode: "mesh", point: { x: 0, y: 0, z: 400 } };
      refreshFlagContents();
      updateLeaders();
      return this.style(key);
    },
    setColor(key, color) {
      state.selectedId = key;
      setLabelColor(color);
      return this.style(key);
    },
    camera() {
      return [camera.position.x, camera.position.y, camera.position.z];
    },
    shapes() {
      const kinds = [];
      geometryRoot?.traverse((obj) => {
        if (obj.userData?.kind) kinds.push(obj.userData.kind);
      });
      return kinds;
    },
    addSlot() {
      state.setup.geometries.push({
        id: "slot-demo",
        type: "slot",
        mode: "fit",
        color: "#d0121a",
        lineWidth: 2.5,
        opacity: 0.9,
        attach: "center",
        center: { x: 315, y: 90, z: 40 },
        normal: { x: 0, y: 1, z: 0 },
        direction: { x: 1, y: 0, z: 0 },
        radius: 18,
        length: 70,
        width: 36,
      });
      const key = "rundheit-lager";
      state.setup.placements[key].anchor = { kind: "geometry", geometryId: "slot-demo", attach: "center" };
      rebuildGeometries();
      refreshFlagContents();
      updateLeaders();
    },
    cubeHidden() {
      return Boolean(document.getElementById("navcube")?.hidden);
    },
    demoPlanes() {
      const legacy = normalizeGeometry({
        id: "old-plane",
        type: "plane",
        mode: "fit",
        center: { x: 180, y: 40, z: 30 },
        normal: { x: 0, y: 0, z: 1 },
        radius: 28,
        color: "#9aa3ad",
      });
      const points = [[250, 28, 78], [370, 22, 78], [418, 78, 78], [330, 138, 78], [248, 112, 78]];
      const fit = fitType("Ebene", points, [], false);
      const outline = projectOutline(points, fit);
      const fresh = normalizeGeometry({
        id: "poly-plane",
        type: "plane",
        mode: "fit",
        planeKind: "polyline",
        center: { x: fit.center[0], y: fit.center[1], z: fit.center[2] },
        normal: { x: fit.normal[0], y: fit.normal[1], z: fit.normal[2] },
        outline,
        color: "#d0121a",
        lineWidth: 3,
        opacity: 0.95,
      });
      state.setup.geometries = state.setup.geometries.filter((item) => item.id !== "old-plane" && item.id !== "poly-plane");
      if (legacy) state.setup.geometries.push(legacy);
      if (fresh) state.setup.geometries.push(fresh);
      rebuildGeometries();
      updateLeaders();
      const loop = fresh?.outline || [];
      const a = loop[0];
      const b = loop[loop.length - 1];
      return {
        legacyLoaded: Boolean(legacy && legacy.center && !legacy.outline?.length),
        closed: Boolean(a && b && a.x === b.x && a.y === b.y && a.z === b.z && loop.length === points.length + 1),
        kinds: this.shapes(),
      };
    },
    clearAnchor(key) {
      if (state.setup.placements[key]) state.setup.placements[key].anchor = null;
      refreshFlagContents();
      updateLeaders();
    },
    get preview() {
      return state.preview && {
        type: state.preview.fitType,
        diameter: state.preview.diameter,
        length: state.preview.length,
        form: state.preview.form,
        summary: state.preview.summary,
      };
    },
    summary() {
      return els.fitSummary.textContent;
    },
    get picks() {
      return state.picks.length;
    },
    status() {
      return els.pickStatus.textContent;
    },
    project(point) {
      const vector = new THREE.Vector3(point[0], point[1], point[2]);
      vector.project(camera);
      const rect = els.view.getBoundingClientRect();
      return {
        x: (vector.x * 0.5 + 0.5) * rect.width + rect.left,
        y: (-vector.y * 0.5 + 0.5) * rect.height + rect.top,
        behind: vector.z < -1 || vector.z > 1,
      };
    },
    hit(clientX, clientY) {
      return pickSurface({ clientX, clientY });
    },
    armReady() {
      const key = state.selectedId || Object.keys(state.setup.placements || {})[0];
      state.selectedId = key;
      state.edit = true;
      state.tool = "Ebene";
      state.planeKind = "quad";
      if (els.tool) els.tool.value = "Ebene";
      const color = colorForKey(key);
      state.picks = [0, 1, 2, 3].map((index) => ({ id: index, point: [index, 0, 0], normal: [0, 0, 1] }));
      state.preview = {
        id: "geo-armed",
        type: "plane",
        mode: "fit",
        fitType: "Ebene",
        color,
        lineWidth: 2.5,
        opacity: 0.9,
        attach: "center",
        center: { x: 0, y: 0, z: 0 },
        normal: { x: 0, y: 0, z: 1 },
        outline: [
          { x: -30, y: -16, z: 0 },
          { x: 30, y: -16, z: 0 },
          { x: 30, y: 16, z: 0 },
          { x: -30, y: 16, z: 0 },
          { x: -30, y: -16, z: 0 },
        ],
        planeKind: "quad",
        summary: "Ebene",
        form: 0,
      };
      document.body.classList.add("is-editing");
      els.editor.hidden = false;
      rebuildGeometries();
      updatePickStatus();
      return { enabled: els.assignConfirm ? !els.assignConfirm.disabled : false, color };
    },
    previewTimeline(body) {
      state.timelineBody = body;
      state.histCollapsed = false;
      state.edit = false;
      if (els.wizard) els.wizard.hidden = true;
      renderHistogram();
      return document.querySelectorAll("#bubble-timeline canvas").length;
    },
    markViewSaved(name) {
      state.session = { ...(state.session || {}), name };
      state.dirty = false;
      syncChrome();
      return document.querySelector("[data-wizard-step=view]")?.className || "";
    },
    view() {
      return {
        position: [camera.position.x, camera.position.y, camera.position.z],
        target: [controls.target.x, controls.target.y, controls.target.z],
      };
    },
    look(eye, target) {
      const damping = controls.enableDamping;
      controls.enableDamping = false;
      camera.position.set(eye[0], eye[1], eye[2]);
      controls.target.set(target[0], target[1], target[2]);
      camera.near = 0.5;
      camera.far = 8000;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      controls.update();
      controls.enableDamping = damping;
    },
    gridPlane(count = 4, origin = 0) {
      const rect = els.view.getBoundingClientRect();
      const mesh = state.meshIndex;
      const buckets = new Map();
      const shift = Number(origin) || 0;
      for (let y = rect.top + 24 + shift; y < rect.bottom - 16; y += 42) {
        for (let x = rect.left + 16 + shift; x < rect.right - 16; x += 42) {
          const hit = this.hit(x, y);
          const face = hit && mesh.faces[hit.faceIndex];
          if (!face) continue;
          let best = face.i0;
          let bestDistance = Infinity;
          for (const id of [face.i0, face.i1, face.i2]) {
            const point = mesh.vertices[id];
            const distance = Math.hypot(point[0] - hit.point.x, point[1] - hit.point.y, point[2] - hit.point.z);
            if (distance < bestDistance) {
              best = id;
              bestDistance = distance;
            }
          }
          const point = mesh.vertices[best];
          const screen = this.visible(point);
          if (!screen) continue;
          const normal = mesh.vertexNormals[best];
          const key = `${Math.round(normal[0] * 2)},${Math.round(normal[1] * 2)},${Math.round(normal[2] * 2)}`;
          const list = buckets.get(key) || [];
          if (list.some((item) => Math.hypot(item.point[0] - point[0], item.point[1] - point[1], item.point[2] - point[2]) < 3)) continue;
          list.push({ point, screen });
          buckets.set(key, list);
        }
      }
      const lists = [...buckets.values()].sort((a, b) => b.length - a.length);
      for (const list of lists) {
        if (list.length >= count) return list.slice(0, count).map((item) => item.screen);
      }
      return [];
    },
    visible(point) {
      const screen = this.project(point);
      if (screen.behind) return null;
      const top = document.elementFromPoint(screen.x, screen.y);
      if (!top || top.id !== "view") return null;
      const hit = this.hit(screen.x, screen.y);
      if (!hit) return null;
      const dx = hit.point.x - point[0];
      const dy = hit.point.y - point[1];
      const dz = hit.point.z - point[2];
      if (dx * dx + dy * dy + dz * dz > 0.16) return null;
      return { x: screen.x, y: screen.y };
    },
  };
}

function indexLoadedModel(group) {
  let found = null;
  group.traverse((obj) => {
    if (!obj.isMesh) return;
    const position = obj.geometry.attributes.position.array;
    const index = obj.geometry.index ? obj.geometry.index.array : null;
    const built = buildMesh(position, index);
    obj.userData.meshIndex = built;
    if (!found) found = built;
  });
  state.meshIndex = found;
}

async function chooseModelUrl() {
  const demo = new URL("../models/milkyway.obj", import.meta.url).href;
  const host = location.hostname;
  if (host !== "localhost" && host !== "127.0.0.1") return demo;
  try {
    const live = new URL("../models/live.obj", import.meta.url);
    const response = await fetch(live.href, { method: "HEAD", cache: "no-store" });
    if (response.ok) return live.href;
  } catch {
    /* example model */
  }
  return demo;
}

function geometryFromDraft() {
  const points = state.draftPoints.map((hit) => hit.point);
  const color = nextColor();
  const base = {
    id: `geo-${Date.now().toString(36)}-${state.setup.geometries.length}`,
    color,
    lineWidth: 2.5,
    opacity: 0.9,
    attach: "center",
    points,
  };
  if (state.tool === "circle3") {
    const circle = circleFromThreePoints(points[0], points[1], points[2]);
    if (!circle) return null;
    return { ...base, type: "circle", mode: "3", ...circle };
  }
  if (state.tool === "circle2") {
    const circle = circleFromCenterAndEdge(points[0], points[1], state.draftPoints[0].normal);
    if (!circle) return null;
    return { ...base, type: "circle", mode: "center", normal: circle.normal, ...circle };
  }
  const rect = rectangleFromThreePoints(points[0], points[1], points[2]);
  if (!rect) return null;
  return { ...base, type: "rect", mode: "rect", normal: rect.normal, corners: rect.corners };
}

function nextColor() {
  const used = new Set(state.setup.geometries.map((geometry) => geometry.color));
  return GEOMETRY_PALETTE.find((color) => !used.has(color)) || GEOMETRY_PALETTE[state.setup.geometries.length % GEOMETRY_PALETTE.length];
}

function recomputeGeometry(geometry) {
  if (geometry.type === "circle" && geometry.mode === "center" && geometry.points.length >= 2) {
    const circle = circleFromCenterAndEdge(geometry.points[0], geometry.points[1], geometry.normal || { x: 0, y: 1, z: 0 });
    if (!circle) return;
    geometry.center = circle.center;
    geometry.normal = circle.normal;
    geometry.radius = circle.radius;
    return;
  }
  if (geometry.type === "circle" && geometry.points.length >= 3) {
    const circle = circleFromThreePoints(geometry.points[0], geometry.points[1], geometry.points[2]);
    if (!circle) return;
    geometry.center = circle.center;
    geometry.normal = circle.normal;
    geometry.radius = circle.radius;
    return;
  }
  if (geometry.type === "rect" && geometry.points.length >= 3) {
    const rect = rectangleFromThreePoints(geometry.points[0], geometry.points[1], geometry.points[2]);
    if (!rect) return;
    geometry.corners = rect.corners;
    geometry.normal = rect.normal;
  }
}

function rebuildGeometries() {
  if (!geometryRoot) return;
  for (const group of geometryGroups.values()) geometryRoot.remove(group);
  geometryGroups.clear();
  const drawn = [...(state.setup?.geometries || [])];
  if (state.preview && !drawn.some((item) => item.id === state.preview.id)) drawn.push(state.preview);
  const activeGeometry = state.setup?.placements?.[state.selectedId]?.anchor?.geometryId || state.preview?.id;
  for (const source of drawn) {
    const geometry = source.id === activeGeometry ? source : { ...source, opacity: (source.opacity ?? 0.9) * 0.4 };
    const group = new THREE.Group();
    group.renderOrder = 2;
    group.userData.geometryId = geometry.id;
    group.userData.kind = geometry.type === "slot" ? "stadium" : geometry.type;
    group.traverse((obj) => {
      obj.userData.geometryId = geometry.id;
    });
    const lift = geometry.normal ? scale(normalize(geometry.normal) || geometry.normal, 0.4) : { x: 0, y: 0, z: 0 };
    if (geometry.type === "circle" && geometry.center && geometry.radius) {
      group.add(circleMesh(add(geometry.center, lift), geometry.normal, geometry.radius, geometry));
    }
    if ((geometry.type === "cylinder" || geometry.type === "cone") && geometry.center && geometry.radius && geometry.normal) {
      const axis = normalize(geometry.normal);
      const start = geometry.start
        ? add(geometry.start, lift)
        : add(add(geometry.center, lift), scale(axis, -((geometry.length || 0) / 2)));
      const end = add(start, scale(axis, geometry.length || 0));
      group.add(circleMesh(start, axis, geometry.radius, geometry));
      if (geometry.length) {
        group.add(circleMesh(end, axis, geometry.endRadius ?? geometry.radius, geometry));
        group.add(segmentMesh(start, end, axis, geometry));
      }
    }
    if (geometry.type === "slot" && geometry.center && geometry.radius && geometry.normal && geometry.direction) {
      group.add(stadiumMesh(add(geometry.center, lift), geometry.direction, geometry.normal, geometry.radius, geometry.length || geometry.radius * 2, geometry));
    }
    if (geometry.type === "sphere" && geometry.center && geometry.radius) {
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(geometry.radius, 32, 16),
        new THREE.MeshBasicMaterial({ color: geometry.color, transparent: true, opacity: geometry.opacity * 0.25, depthWrite: false }),
      );
      sphere.position.set(geometry.center.x, geometry.center.y, geometry.center.z);
      group.add(sphere);
    }
    if (geometry.type === "plane" && geometry.outline?.length >= 4) {
      group.add(loopMesh(geometry.outline, geometry));
    } else if (geometry.type === "plane" && geometry.center && geometry.normal) {
      const radius = Math.max(geometry.drawRadius || geometry.radius || 20, 4);
      group.add(circleMesh(add(geometry.center, lift), geometry.normal, radius, geometry));
    }
    if (geometry.type === "line" && geometry.center && geometry.direction && geometry.length) {
      const dir = normalize(geometry.direction);
      const start = add(geometry.center, scale(dir, -geometry.length / 2));
      const end = add(geometry.center, scale(dir, geometry.length / 2));
      group.add(segmentMesh(add(start, lift), add(end, lift), geometry.normal, geometry));
    }
    if (geometry.type === "rect" && geometry.corners?.length === 4) {
      group.add(rectMesh(geometry.corners.map((point) => add(point, lift)), geometry));
    }
    geometryRoot.add(group);
    geometryGroups.set(geometry.id, group);
  }
}

function loopMesh(loop, geometry) {
  const group = new THREE.Group();
  if (loop.length < 4) return group;
  const positions = [];
  const indices = [];
  const thickness = Math.max(0.45, geometry.lineWidth * 0.55);
  const normal = geometry.normal || { x: 0, y: 0, z: 1 };
  for (let i = 0; i < loop.length - 1; i += 1) {
    const current = loop[i];
    const next = loop[i + 1];
    const edge = normalize({ x: next.x - current.x, y: next.y - current.y, z: next.z - current.z });
    if (!edge) continue;
    const outward = normalize(cross(normal, edge)) || { x: 1, y: 0, z: 0 };
    const quad = [
      add(current, scale(outward, -thickness / 2)),
      add(current, scale(outward, thickness / 2)),
      add(next, scale(outward, -thickness / 2)),
      add(next, scale(outward, thickness / 2)),
    ];
    const base = positions.length / 3;
    for (const point of quad) positions.push(point.x, point.y, point.z);
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  group.add(meshFrom(positions, indices, geometry.color, geometry.opacity, true));
  const fill = [loop[0].x, loop[0].y, loop[0].z];
  const fillIndex = [];
  for (let i = 1; i < loop.length - 1; i += 1) {
    fill.push(loop[i].x, loop[i].y, loop[i].z);
    fillIndex.push(0, i, i + 1);
  }
  if (fillIndex.length) group.add(meshFrom(fill, fillIndex, geometry.color, geometry.opacity * 0.22, false));
  group.userData.kind = "polyline";
  return group;
}

function stadiumMesh(center, direction, normal, radius, length, geometry) {
  const dir = normalize(direction);
  const n = normalize(normal);
  const side = dir && n ? normalize(cross(n, dir)) : null;
  const group = new THREE.Group();
  if (!dir || !side) return group;
  const span = Math.max(length - 2 * radius, 0);
  const c1 = add(center, scale(dir, -span / 2));
  const c2 = add(center, scale(dir, span / 2));
  const steps = 18;
  const loop = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = Math.PI / 2 + (Math.PI * i) / steps;
    loop.push(add(c1, add(scale(dir, Math.cos(angle) * radius), scale(side, Math.sin(angle) * radius))));
  }
  for (let i = 0; i <= steps; i += 1) {
    const angle = -Math.PI / 2 + (Math.PI * i) / steps;
    loop.push(add(c2, add(scale(dir, Math.cos(angle) * radius), scale(side, Math.sin(angle) * radius))));
  }
  const positions = [];
  const indices = [];
  const thickness = Math.max(0.45, geometry.lineWidth * 0.55);
  for (let i = 0; i < loop.length; i += 1) {
    const current = loop[i];
    const next = loop[(i + 1) % loop.length];
    const edge = normalize({ x: next.x - current.x, y: next.y - current.y, z: next.z - current.z });
    if (!edge) continue;
    const outward = normalize(cross(n, edge)) || side;
    const innerA = add(current, scale(outward, -thickness / 2));
    const outerA = add(current, scale(outward, thickness / 2));
    const innerB = add(next, scale(outward, -thickness / 2));
    const outerB = add(next, scale(outward, thickness / 2));
    const base = positions.length / 3;
    for (const point of [innerA, outerA, innerB, outerB]) positions.push(point.x, point.y, point.z);
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  group.add(meshFrom(positions, indices, geometry.color, geometry.opacity, true));
  const fill = [center.x, center.y, center.z];
  const fillIndex = [];
  loop.forEach((point, index) => {
    fill.push(point.x, point.y, point.z);
    if (index < loop.length - 1) fillIndex.push(0, index + 1, index + 2);
  });
  fillIndex.push(0, loop.length, 1);
  group.add(meshFrom(fill, fillIndex, geometry.color, geometry.opacity * 0.22, false));
  group.userData.kind = "stadium";
  return group;
}

function segmentMesh(start, end, normal, geometry) {
  const dir = normalize({ x: end.x - start.x, y: end.y - start.y, z: end.z - start.z });
  const group = new THREE.Group();
  if (!dir) return group;
  const n = normalize(normal) || { x: 0, y: 1, z: 0 };
  const side = normalize(cross(dir, n)) || { x: 1, y: 0, z: 0 };
  const offset = scale(side, Math.max(0.45, geometry.lineWidth * 0.45));
  const a = add(start, offset);
  const b = add(start, scale(offset, -1));
  const c = add(end, offset);
  const d = add(end, scale(offset, -1));
  group.add(meshFrom(
    [a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z],
    [0, 1, 2, 1, 3, 2],
    geometry.color,
    geometry.opacity,
    true,
  ));
  return group;
}

function circleMesh(center, normal, radius, geometry) {
  const basis = basisFromNormal(normal);
  const group = new THREE.Group();
  if (!basis) return group;
  const segments = 96;
  const thickness = Math.max(0.45, geometry.lineWidth * 0.55);
  const positions = [];
  const indices = [];
  for (let i = 0; i <= segments; i += 1) {
    const t = (i / segments) * Math.PI * 2;
    const dir = add(scale(basis.u, Math.cos(t)), scale(basis.v, Math.sin(t)));
    const inner = add(center, scale(dir, Math.max(0.05, radius - thickness / 2)));
    const outer = add(center, scale(dir, radius + thickness / 2));
    positions.push(inner.x, inner.y, inner.z, outer.x, outer.y, outer.z);
    if (i < segments) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  group.add(meshFrom(positions, indices, geometry.color, geometry.opacity, true));
  const fillPositions = [center.x, center.y, center.z];
  const fillIndices = [];
  for (let i = 0; i <= segments; i += 1) {
    const t = (i / segments) * Math.PI * 2;
    const dir = add(scale(basis.u, Math.cos(t)), scale(basis.v, Math.sin(t)));
    const point = add(center, scale(dir, radius));
    fillPositions.push(point.x, point.y, point.z);
    if (i < segments) fillIndices.push(0, i + 1, i + 2);
  }
  group.add(meshFrom(fillPositions, fillIndices, geometry.color, geometry.opacity * 0.22, false));
  return group;
}

function rectMesh(corners, geometry) {
  const group = new THREE.Group();
  const [a, b, c, d] = corners;
  const positions = [a, b, c, a, c, d].flatMap((point) => [point.x, point.y, point.z]);
  const indices = [0, 1, 2, 3, 4, 5];
  group.add(meshFrom(positions, indices, geometry.color, geometry.opacity * 0.28, false));
  const loop = [a, b, b, c, c, d, d, a];
  const linePositions = [];
  const lineIndices = [];
  const thickness = Math.max(0.35, geometry.lineWidth * 0.4);
  const normal = geometry.normal || { x: 0, y: 1, z: 0 };
  for (let i = 0; i < loop.length; i += 2) {
    const start = loop[i];
    const end = loop[i + 1];
    const dir = normalize({ x: end.x - start.x, y: end.y - start.y, z: end.z - start.z });
    if (!dir) continue;
    const side = scale(normalize(cross(dir, normal)) || { x: 1, y: 0, z: 0 }, thickness / 2);
    const base = linePositions.length / 3;
    for (const point of [add(start, side), add(start, scale(side, -1)), add(end, side), add(end, scale(side, -1))]) {
      linePositions.push(point.x, point.y, point.z);
    }
    lineIndices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  group.add(meshFrom(linePositions, lineIndices, geometry.color, geometry.opacity, true));
  return group;
}

function cross(a, b) {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function meshFrom(positions, indices, color, opacity, polygonOffset) {
  const buffer = new THREE.BufferGeometry();
  buffer.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  buffer.setIndex(indices);
  buffer.computeVertexNormals();
  const material = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: polygonOffset,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(buffer, material);
  mesh.renderOrder = 2;
  return mesh;
}

function buildPalette() {
  els.colorPalette.replaceChildren();
  for (const color of GEOMETRY_PALETTE) {
    const button = document.createElement("button");
    button.type = "button";
    button.style.background = color;
    button.title = color;
    button.addEventListener("click", () => setLabelColor(color));
    els.colorPalette.append(button);
  }
}

function setLabelColor(color) {
  const key = state.selectedId;
  const placement = state.setup?.placements?.[key];
  if (!placement) return;
  placement.color = color;
  const geometry = geometryForKey(key);
  if (geometry) {
    geometry.color = color;
    if (els.geoColor) els.geoColor.value = color;
    rebuildGeometries();
  }
  highlightPalette(color);
  refreshFlagContents();
  updateLeaders();
}

function highlightPalette(color) {
  if (!els.colorPalette) return;
  for (const button of els.colorPalette.querySelectorAll("button")) {
    button.classList.toggle("is-selected", button.title.toLowerCase() === String(color || "").toLowerCase());
  }
}

function assignPalette() {
  if (!state.setup?.placements) return;
  Object.keys(state.setup.placements).forEach((key, index) => {
    const placement = state.setup.placements[key];
    if (!placement.color) placement.color = GEOMETRY_PALETTE[index % GEOMETRY_PALETTE.length];
  });
}

function setFootMode(mode) {
  const key = state.selectedId;
  const placement = state.setup?.placements?.[key];
  if (!placement) return;
  placement.pendingFoot = mode;
  const geometry = geometryForKey(key) || (state.preview?.id ? state.preview : null);
  if (!geometry) {
    syncDock();
    return;
  }
  if (placement.anchor?.kind === "brush" || placement.anchor?.kind === "triangles") {
    placement.anchor.mode = mode === "contour" ? "edge" : "centroid";
    placement.anchor.point = mode === "contour" ? triangleEdgePoint() : surfaceAnchor(state.triangles);
  } else {
    const point = mode === "contour" ? constrainToContour(geometry, placement.anchor?.point || centerPoint(geometry)) : centerPoint(geometry);
    placement.anchor = { kind: "geometry", geometryId: geometry.id, mode, attach: mode === "nearest" ? "nearest" : "center", point, preview: Boolean(state.preview && geometry.id === state.preview.id) };
  }
  if (els.footMode) els.footMode.value = geometry ? mode : "mesh";
  if (els.geoAttach && geometry) els.geoAttach.value = mode;
  markDirty();
  refreshFlagContents();
  updateLeaders();
}

function liveSelectionUrl() {
  const url = new URL("/api/live", location.origin);
  if (state.session?.name) url.searchParams.set("view", state.session.name);
  else {
    if (state.session?.projectId) url.searchParams.set("project", state.session.projectId);
    if (state.session?.templateId) url.searchParams.set("template", state.session.templateId);
    if (state.session?.pieceId) url.searchParams.set("piece", state.session.pieceId);
    const ids = (state.data?.characteristics || []).map((item) => item.id).filter(Boolean);
    if (ids.length) url.searchParams.set("controls", ids.join(","));
  }
  url.searchParams.set("top", String(Math.min(200, Number(state.filterCount) || 20)));
  url.searchParams.set("sel", state.selection?.kind || "last");
  if (state.filterFrom) url.searchParams.set("from", state.filterFrom);
  if (state.filterTo) url.searchParams.set("to", state.filterTo);
  return url.href;
}

function updateStand(data, stale) {
  if (!els.standBadge) return;
  els.standBadge.hidden = false;
  const when = data?.fetchedAt ? new Date(data.fetchedAt) : null;
  const label = when && !Number.isNaN(when.getTime())
    ? when.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false })
    : "--:--";
  if (!selectionRolls()) {
    els.standBadge.textContent = stale ? "Paused (fixed selection, stale)" : "Paused (fixed selection)";
  } else {
    els.standBadge.textContent = stale ? `Updated ${label} (stale)` : `Updated ${label}`;
  }
  els.standBadge.classList.toggle("is-stale", Boolean(stale) || !selectionRolls());
}

function measuredCount(data) {
  return (data?.characteristics || []).reduce((sum, item) => sum + (item.measurements?.length || 0), 0);
}

function acceptLive(data) {
  state.rangeFallback = false;
  const previous = new Map((state.data?.characteristics || []).map((item) => [item.id, item]));
  for (const item of data.characteristics || []) {
    const prior = previous.get(item.id);
    if (!prior) continue;
    const incoming = humanText(item.name);
    const kept = humanText(prior.name);
    if (!incoming && kept) item.name = prior.name;
    if (!item.objectName && prior.objectName) item.objectName = prior.objectName;
    if (!item.controlName && prior.controlName) item.controlName = prior.controlName;
    if (item.nominal === 0 && item.usl === 0 && item.lsl === 0 && (prior.nominal || prior.usl || prior.lsl) && !item.measurements?.length) {
      item.nominal = prior.nominal;
      item.usl = prior.usl;
      item.lsl = prior.lsl;
    }
  }
  if ((state.filterFrom || state.filterTo) && measuredCount(data) === 0 && !data.loadNote) {
    data.loadNote = "No parts in this selection.";
  }
  state.data = data;
  state.dataMode = "live";
  refreshFlagContents();
  updateStand(data, Boolean(data.stale));
  if (data.loadNote) showLoadNote(data.loadNote);
  else if (data.stale) showLoadNote("Showing the last saved data. The latest load failed.");
  else showLoadNote("");
  syncChrome();
  updateLeaders();
}

function pollLiveNow() {
  return tickLive();
}

function showLoadNote(text) {
  let note = document.getElementById("load-note");
  if (!note) {
    note = document.createElement("p");
    note.id = "load-note";
    note.className = "version-banner";
    const banner = document.getElementById("version-banner");
    if (banner?.parentElement) banner.insertAdjacentElement("afterend", note);
    else document.getElementById("app")?.prepend(note);
  }
  const message = String(text || "").trim();
  note.hidden = !message;
  note.textContent = message;
}

async function tickLive() {
  try {
    const response = await fetch(liveSelectionUrl(), { cache: "no-store" });
    const text = await response.text();
    let raw = null;
    try {
      raw = text ? JSON.parse(text) : null;
    } catch {
      raw = null;
    }
    if (!response.ok) {
      const reason = raw?.error || (text && text.length < 180 ? text : "") || `HTTP ${response.status}`;
      showLoadNote(`Data did not load: ${reason}`);
      updateStand(state.data, true);
      return;
    }
    if (!raw || !Array.isArray(raw.characteristics)) {
      showLoadNote("Data did not load: the response was not a measurement list.");
      updateStand(state.data, true);
      return;
    }
    const data = normalizeMeasurements(raw);
    data.stale = Boolean(raw.stale);
    data.loadNote = raw.loadNote ? String(raw.loadNote) : "";
    acceptLive(data);
  } catch (error) {
    showLoadNote(`Data did not load: ${error?.message || "network error"}`);
    updateStand(state.data, true);
  }
}

function restartLive() {
  startLivePoll();
}

function refreshRollingWindow() {
  if (state.selection.kind === "week") Object.assign(state.selection, weekRange());
  if (state.selection.kind === "month") Object.assign(state.selection, monthRange());
  if (selectionRolls()) {
    state.filterFrom = state.selection.from || "";
    state.filterTo = state.selection.to || "";
  }
}

function startLivePoll() {
  state.holdLayout = true;
  window.clearInterval(state.liveTimer);
  state.liveTimer = 0;
  refreshRollingWindow();
  tickLive();
  loadTimeline();
  if (!selectionRolls()) return;
  const seconds = Math.max(5, Number(state.liveInterval) || Number(state.setup?.refreshSeconds) || 60);
  state.liveTimer = window.setInterval(() => {
    refreshRollingWindow();
    tickLive();
  }, seconds * 1000);
}

function updateRangeNote() {
  if (!els.rangeNote) return;
  const count = state.filterCount === "all" ? "all" : String(state.filterCount || 20);
  const dates = state.filterFrom || state.filterTo ? `, ${state.filterFrom || "…"} to ${state.filterTo || "…"}` : "";
  const text = `Last ${count} parts${dates}`;
  els.rangeNote.textContent = text;
  const headerRange = document.getElementById("header-range");
  if (headerRange) {
    headerRange.textContent = state.filterFrom || state.filterTo
      ? `${state.filterFrom || "…"} – ${state.filterTo || "…"}`
      : state.filterCount === "all" ? "All parts" : `Last ${count}`;
    headerRange.title = text;
  }
}

async function loadTimeline() {
  if (!els.timeline || !state.session?.projectId && !state.session?.name) return;
  const url = new URL("/api/timeline", location.origin);
  if (state.session.name) url.searchParams.set("view", state.session.name);
  else {
    url.searchParams.set("project", state.session.projectId);
    if (state.session.templateId) url.searchParams.set("template", state.session.templateId);
    if (state.session.pieceId) url.searchParams.set("piece", state.session.pieceId);
  }
  try {
    const response = await fetch(url.href, { cache: "no-store" });
    if (!response.ok) return;
    const body = await response.json();
    drawTimeline(body);
  } catch {
    /* timeline is optional */
  }
}

function drawTimeline(body) {
  state.timelineBody = body || { total: 0, buckets: [] };
  renderHistogram();
}

function histScope() {
  return state.session?.name || state.session?.templateId || state.session?.pieceId || state.data?.part?.id || "demo";
}

function saveHistPrefs() {
  try {
    localStorage.setItem(`milkyway-hist-v1:${histScope()}`, JSON.stringify({
      collapsed: Boolean(state.histCollapsed),
      basis: state.timelineBasis === "sel" ? "sel" : "all",
      count: state.filterCount,
      from: state.filterFrom,
      to: state.filterTo,
    }));
  } catch {
    /* ignore */
  }
}

function restoreHistPrefs() {
  try {
    const raw = localStorage.getItem(`milkyway-hist-v1:${histScope()}`);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    state.histCollapsed = Boolean(parsed.collapsed);
    state.timelineBasis = parsed.basis === "sel" ? "sel" : "all";
    applyFilter({
      count: parsed.count ?? 25,
      from: parsed.from || "",
      to: parsed.to || "",
    }, false);
  } catch {
    /* ignore */
  }
}

function setHistCollapsed(collapsed) {
  state.histCollapsed = collapsed;
  const toggle = document.getElementById("timeline-toggle");
  if (toggle) toggle.setAttribute("aria-pressed", String(!collapsed));
  saveHistPrefs();
  renderHistogram();
}

function timelineSource() {
  if (state.timelineBody) return state.timelineBody;
  if (state.data?.characteristics) return bucketsFromPieces(state.data.characteristics);
  return { total: 0, buckets: [] };
}

function viewingLayout() {
  return Boolean(state.data) && !state.edit && !(els.wizard && !els.wizard.hidden);
}

let bubbleApi = null;

function selectionSeries(series) {
  if (state.filterFrom && state.filterTo) {
    const from = state.filterFrom;
    const to = state.filterTo;
    return series.map((item) => ({
      ...item,
      days: (item.days || []).filter((day) => day.date >= from && day.date <= to),
    }));
  }
  if (state.filterCount === "all") return series;
  return lastParts(series, Number(state.filterCount) || 25);
}

function seriesTotal(series) {
  return series.reduce((sum, item) => sum + (item.days || []).reduce((inner, day) => inner + (Number(day.count) || 0), 0), 0);
}

function seriesBounds(series) {
  let from = "";
  let to = "";
  for (const item of series) {
    for (const day of item.days || []) {
      if (!from || day.date < from) from = day.date;
      if (!to || day.date > to) to = day.date;
    }
  }
  return { from, to };
}

function deDay(value) {
  return String(value || "").slice(0, 10);
}

function renderHistogram() {
  const sourceBody = timelineSource();
  const full = normalizeSeries(sourceBody);
  const selected = selectionSeries(full);
  const total = Number(sourceBody.total) || seriesTotal(full);
  const chosen = seriesTotal(selected);
  const bounds = seriesBounds(selected);
  const label = state.filterFrom && state.filterTo
    ? `Selection: ${state.filterFrom} – ${state.filterTo} · ${chosen} parts`
    : state.filterCount === "all"
      ? `Selection: all parts · ${chosen} parts`
      : `Selection: last ${state.filterCount || 20} parts${bounds.from ? ` · ${bounds.from} – ${bounds.to}` : ""} · ${chosen} parts`;
  if (els.rangeNote) els.rangeNote.textContent = label;
  if (els.collapsedChip) els.collapsedChip.textContent = label;
  const headerRange = document.getElementById("header-range");
  if (headerRange) {
    headerRange.textContent = state.filterFrom && state.filterTo
      ? `${state.filterFrom} – ${state.filterTo}`
      : state.filterCount === "all" ? "All parts" : `Last ${state.filterCount || 20}`;
    headerRange.title = label;
  }
  if (els.timelineTotal) els.timelineTotal.textContent = `(${total})`;
  if (els.timelineSelected) els.timelineSelected.textContent = `(${chosen})`;
  if (els.statsTotal) els.statsTotal.textContent = String(total);
  if (els.statsSpan && bounds.from) els.statsSpan.textContent = `${deDay(bounds.from)} – ${deDay(bounds.to)}`;
  if (els.basisAll) els.basisAll.classList.toggle("on", state.timelineBasis !== "sel");
  if (els.basisSel) els.basisSel.classList.toggle("on", state.timelineBasis === "sel");
  const show = viewingLayout();
  if (els.stats) els.stats.hidden = true;
  if (!show) {
    if (els.timeline) els.timeline.hidden = true;
    if (els.timelineCollapsed) els.timelineCollapsed.hidden = true;
    return;
  }
  if (els.timeline) els.timeline.hidden = state.histCollapsed;
  if (els.timelineCollapsed) els.timelineCollapsed.hidden = !state.histCollapsed;
  if (state.histCollapsed || !els.bubbleMount) return;
  const visible = state.timelineBasis === "sel" ? selected : full;
  const highlight = state.timelineBasis === "all" && bounds.from ? { from: bounds.from, to: bounds.to } : null;
  const range = state.timelineBasis === "sel" && state.filterFrom && state.filterTo ? { from: state.filterFrom, to: state.filterTo } : null;
  const options = {
    series: visible,
    range,
    highlight,
    height: visible.length > 1 ? 230 : 190,
    onApplyRange: (from, to) => applyFilter({ from, to, count: "all" }),
    onSelect: (from, to) => {
      applySelection({ kind: "pick", from, to });
      toast(from === to ? `Selected ${from}` : `Selected ${from} to ${to}`);
    },
  };
  if (!bubbleApi) bubbleApi = renderBubbleTimeline(els.bubbleMount, options);
  else bubbleApi.update({ ...options, keepView: Boolean(state.bubbleKeep) && state.timelineBasis !== "sel" });
  state.bubbleKeep = true;
  for (const button of els.filterQuick?.querySelectorAll("[data-count]") || []) {
    button.classList.toggle("is-on", !state.filterFrom && button.dataset.count === String(state.filterCount));
  }
}

function normalizeSeries(body) {
  const palette = ["#2f6fdf", "#e07b39", "#2aa198", "#7c3aed", "#db2777"];
  if (Array.isArray(body?.series) && body.series.length) {
    return body.series.map((item, index) => ({
      name: item.name || `Projekt ${index + 1}`,
      color: item.color || palette[index % palette.length],
      days: item.days || item.buckets || [],
    }));
  }
  const name = state.session?.projectName || state.data?.part?.name || "Projekt";
  return [{ name, color: palette[0], days: body?.buckets || [] }];
}

function saveNamedView() {
  const name = els.viewName?.value?.trim();
  const doc = viewDocument({
    name,
    projectId: state.session?.projectId || state.data?.part?.id || "",
    projectName: state.session?.projectName || state.data?.part?.name || "",
    templateId: state.session?.templateId || null,
    templateName: state.session?.templateName || state.data?.part?.template?.name || "",
    pieceId: state.session?.pieceId || null,
    models: state.loadedModels,
    labelSize: document.body.classList.contains("labels-small") ? "small" : "normal",
    controls: (state.data?.characteristics || []).map((item) => ({
      id: item.id,
      objectName: item.objectName,
      name: item.controlName || item.name,
      nominal: item.nominal,
      usl: item.usl,
      lsl: item.lsl,
      unit: item.unit,
      color: colorForKey(item.id),
      selected: true,
    })),
    placements: currentSetup().placements,
    geometries: currentSetup().geometries,
    camera: captureCamera(),
    pollSeconds: state.setup?.refreshSeconds || 60,
    selection: state.selection,
    timelineOpen: !state.histCollapsed,
    prepareOpen: !state.prepareCollapsed,
  });
  return fetch("/api/views", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(doc),
  }).then(async (response) => {
    if (!response.ok) throw new Error("View not saved");
    viewSavedThisOpen = true;
    state.session = { ...(state.session || {}), name: doc.name };
    state.dirty = false;
    const embed = document.getElementById("view-embed");
    if (embed) embed.value = embedSnippet(doc.name);
    const back = document.getElementById("view-backdrop");
    if (back) back.hidden = false;
    syncChrome();
    return refreshViewList();
  });
}

async function refreshViewList() {
  if (!els.viewList) return;
  const response = await fetch("/api/views", { cache: "no-store" });
  if (!response.ok) throw new Error("Views could not be loaded");
  const body = await response.json();
  els.viewList.replaceChildren();
  for (const item of body.items || []) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = item.name;
    button.addEventListener("click", () => loadNamedView(item.name).catch((error) => toast(error.message)));
    const code = document.createElement("button");
    code.type = "button";
    code.className = "iframe-for";
    code.textContent = "Embed code";
    code.addEventListener("click", (event) => {
      event.stopPropagation();
      openIframeCode(item.name);
    });
    const row = document.createElement("div");
    row.className = "view-row";
    row.append(button, code);
    const li = document.createElement("li");
    li.append(row);
    els.viewList.append(li);
  }
}

async function loadNamedView(name) {
  const response = await fetch(`/api/views/${encodeURIComponent(name)}`, { cache: "no-store" });
  if (!response.ok) throw new Error("View not found");
  const view = await response.json();
  state.session = {
    name: view.name,
    projectId: view.projectId || "",
    projectName: view.projectName || "",
    templateId: view.templateId || null,
    templateName: view.templateName || "",
    pieceId: view.pieceId || null,
    pieceName: view.pieceId ? (view.templateName || view.pieceId) : "",
  };
  state.loadedModels = view.models || [];
  try {
    await loadHashedModels(state.loadedModels, true);
  } catch (error) {
    showLoadFailure(error?.message || UI.modelError);
  }
  if (Number(view.pollSeconds) >= 5) state.liveInterval = Number(view.pollSeconds);
  const template = view.templateId ? { id: view.templateId, name: view.templateName || "" } : { id: `piece:${view.pieceId || "teil"}`, name: view.pieceId || "" };
  const data = normalizeMeasurements({
    schemaVersion: 1,
    source: "live",
    refreshSeconds: view.pollSeconds || 60,
    part: { id: view.projectId || "ansicht", name: view.projectName || view.name, template },
    pieces: [],
    features: [],
    characteristics: (view.controls || []).map((control) => ({
      id: String(control.id),
      name: controlLabel(control),
      objectName: control.objectName || "",
      controlName: control.name || "",
      unit: control.unit || "mm",
      nominal: Number(control.nominal) || 0,
      usl: Number(control.usl) || 0,
      lsl: Number(control.lsl) || 0,
      measurements: [],
    })),
  });
  acceptData(data, { mode: "live", initial: true, switched: true });
  state.setup.geometries = (view.geometries || []).map(normalizeGeometry).filter(Boolean);
  for (const [key, placement] of Object.entries(view.placements || {})) {
    const normalized = normalizePlacement(placement);
    if (normalized) state.setup.placements[key] = { ...(state.setup.placements[key] || {}), ...normalized };
  }
  for (const control of view.controls || []) {
    if (control.color && state.setup.placements[control.id]) state.setup.placements[control.id].color = control.color;
  }
  document.body.classList.toggle("labels-small", view.labelSize === "small");
  if (view.labelSize === "small" && state.setup) state.setup.labelTemplate.size = "S";
  if (view.camera) {
    state.setup.camera = normalizeCamera(view.camera);
    applyCamera(state.setup.camera);
    cameraIsSaved = true;
  } else if (state.model) frameModel(state.model, null);
  const urlSelection = selectionFromParams(new URLSearchParams(location.search));
  applySelection(urlSelection || view.selection || { kind: "last", count: 20 }, { fetch: false, persist: false });
  state.histCollapsed = view.timelineOpen === false;
  state.prepareCollapsed = view.prepareOpen === false;
  syncSelectionUi();
  state.viewLocked = true;
  state.edit = false;
  document.body.classList.remove("is-editing", "is-picking", "is-brushing");
  if (els.wizard) els.wizard.hidden = true;
  if (els.editor) els.editor.hidden = true;
  syncViewLock();
  rebuildGeometries();
  renderFlags();
  applyAllPositions();
  updateLeaders();
  syncChrome();
  reveal();
  startLivePoll();
}

let modelLoadGen = 0;

async function readModelText(response, onProgress, name) {
  const total = Number(response.headers.get("Content-Length")) || 0;
  if (!response.body) return response.text();
  const reader = response.body.getReader();
  const parts = [];
  let got = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    parts.push(chunk.value);
    got += chunk.value.byteLength;
    if (onProgress) onProgress({ name, got, total });
    if (total && got >= total) break;
  }
  const buf = new Uint8Array(got);
  let offset = 0;
  for (const part of parts) {
    buf.set(part, offset);
    offset += part.byteLength;
  }
  return new TextDecoder().decode(buf);
}

async function loadHashedModels(models, cachedOnly = false, onProgress) {
  const gen = ++modelLoadGen;
  if (!state.model) {
    state.model = new THREE.Group();
    scene.add(state.model);
  }
  const wanted = [];
  const seen = new Set();
  for (const model of models || []) {
    if (!model.hash || model.enabled === false || seen.has(model.hash)) continue;
    seen.add(model.hash);
    wanted.push(model);
  }
  const keep = new Set(wanted.map((model) => model.hash));
  for (const child of [...state.model.children]) {
    if (keep.has(child.userData.hash)) continue;
    child.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) obj.material.dispose();
    });
    state.model.remove(child);
  }
  const have = new Set([...state.model.children].map((child) => child.userData.hash));
  for (const model of wanted) {
    if (gen !== modelLoadGen) return;
    if (have.has(model.hash)) continue;
    const suffix = cachedOnly ? "?cached=1" : "";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), modelTimeoutMs());
    let response;
    try {
      response = await fetch(`/api/models/${encodeURIComponent(model.hash)}${suffix}`, { cache: "force-cache", signal: controller.signal });
    } catch (error) {
      const message = error?.name === "AbortError" ? "Timed out" : "Could not load";
      toast(`${model.name || model.hash}: ${message}.`);
      continue;
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) {
      toast(`${model.name || model.hash} could not be loaded.`);
      continue;
    }
    const text = await readModelText(response, onProgress, model.name || model.hash);
    if (gen !== modelLoadGen) return;
    const parsed = new OBJLoader().parse(text);
    parsed.name = model.name || model.hash;
    parsed.userData.hash = model.hash;
    parsed.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.material = new THREE.MeshStandardMaterial({ color: 0xb7bcc2, metalness: 0.06, roughness: 0.58, side: THREE.FrontSide });
    });
    state.model.add(parsed);
  }
  if (gen !== modelLoadGen) return;
  indexLoadedModel(state.model);
  document.body.dataset.loadedModel = [...state.model.children].map((child) => child.userData.hash).filter(Boolean).join(",");
  if (!cachedOnly && state.model.children.length) {
    frameModel(state.model, null);
    cameraIsSaved = false;
  }
}

function updateSelectedGeometry(patch) {
  const geometry = state.setup.geometries.find((item) => item.id === state.selectedGeometryId);
  if (!geometry) return;
  Object.assign(geometry, patch);
  const anchor = state.setup.placements[state.selectedId]?.anchor;
  if (anchor?.geometryId === geometry.id && patch.attach) anchor.attach = patch.attach;
  rebuildGeometries();
  updateLeaders();
}

function deleteSelectedGeometry() {
  const id = state.selectedGeometryId;
  if (!id) return;
  state.setup.geometries = state.setup.geometries.filter((geometry) => geometry.id !== id);
  for (const placement of Object.values(state.setup.placements)) {
    if (placement.anchor?.geometryId === id) placement.anchor = null;
  }
  state.selectedGeometryId = null;
  rebuildGeometries();
  syncEditor();
  updateLeaders();
}

function pickSurface(event) {
  const rect = els.view.getBoundingClientRect();
  if (!rect.width || !rect.height || !state.model) return null;
  pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  camera.updateMatrixWorld();
  raycaster.setFromCamera(pointerNdc, camera);
  const hits = raycaster.intersectObject(state.model, true);
  if (!hits.length) return null;
  const hit = hits[0];
  let normal = { x: 0, y: 1, z: 0 };
  if (hit.face?.normal) {
    const world = hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize();
    normal = { x: world.x, y: world.y, z: world.z };
  }
  return {
    point: { x: hit.point.x, y: hit.point.y, z: hit.point.z },
    normal,
    faceIndex: hit.faceIndex ?? 0,
    mesh: hit.object,
  };
}

function syncChrome() {
  const live = state.dataMode === "live";
  const author = document.body.dataset.mode === "author" && !live;
  els.dataBadge.textContent = live ? "Live" : author ? "Helper" : "Sample data";
  els.dataBadge.classList.toggle("is-live", live);
  els.setupBadge.hidden = false;
  els.setupBadge.textContent = state.usingDraft ? "Local draft" : "Published view";
  els.setupBadge.classList.toggle("is-draft", state.usingDraft);
  els.setupBadge.classList.toggle("is-published", !state.usingDraft);
  els.setupBadge.title = state.usingDraft
    ? "This view is only in this browser. Export it and publish data/layout.json so everyone sees it."
    : "View from data/layout.json. Prepare and finish stores a draft on this computer only.";
  if (state.data?.part?.name) els.partName.textContent = state.data.part.name;
  const template = state.dataMode === "live" ? state.data?.part?.template : null;
  if (els.templateBadge) {
    const pieceOnly = state.session?.pieceId && !state.session?.templateId;
    const label = pieceOnly
      ? `Part: ${state.session.pieceName || template?.name || state.session.pieceId}`
      : template?.name ? `Template: ${template.name}` : "";
    els.templateBadge.hidden = !label;
    els.templateBadge.textContent = label;
    els.templateBadge.title = label;
  }
  if (els.viewBadge) {
    els.viewBadge.hidden = !state.session?.name;
    els.viewBadge.textContent = state.session?.name ? `View: ${state.session.name}` : "";
    els.viewBadge.title = els.viewBadge.textContent;
  }
  syncModes();
  renderSteps();
  syncRefreshInputs();
}

function syncModes() {
  const viewing = viewingLayout();
  if (els.prepare) {
    els.prepare.classList.toggle("on", !viewing);
    els.prepare.setAttribute("aria-pressed", String(!viewing));
    els.prepare.hidden = false;
  }
  if (els.modeView) {
    els.modeView.classList.toggle("on", viewing);
    els.modeView.setAttribute("aria-pressed", String(viewing));
  }
  if (els.finish) els.finish.hidden = !state.edit;
  if (els.discard) els.discard.hidden = !state.edit;
  const embed = document.getElementById("embed-open");
  if (embed) embed.hidden = Boolean(state.edit);
  const saveMain = document.getElementById("save-view-main");
  if (saveMain) saveMain.hidden = Boolean(state.edit) || !viewing;
  const unsaved = document.getElementById("unsaved");
  if (unsaved) unsaved.hidden = !state.dirty;
}

function renderSteps() {
  if (!els.steps) return;
  const labels = ["Project", "Template", "Reference", "Features", "Place", "View"];
  const keys = ["search", "choice", "models", "controls", "edit", "view"];
  const map = { search: 0, choice: 1, models: 2, controls: 3, edit: 4, view: 5 };
  let index = 5;
  if (state.edit) index = 4;
  else if (els.wizard && !els.wizard.hidden) index = map[state.wizardStep] ?? 0;
  else if (!state.data) index = 0;
  const viewDone = Boolean(state.session?.name) && !state.dirty;
  els.steps.innerHTML = labels.map((label, step) => {
    const done = step < index || (step === 5 && viewDone);
    const cls = `${step === index ? "on" : ""} ${done ? "done" : ""}`.trim();
    const mark = done ? "✓" : String(step + 1);
    return `<button type="button" class="${cls}" data-wizard-step="${keys[step]}"><b>${mark}</b>${label}</button>`;
  }).join("");
}

function placedMerkmal(key) {
  const anchor = state.setup?.placements?.[key]?.anchor;
  return Boolean(anchor && (anchor.point || anchor.geometryId || anchor.kind));
}

function confirmReady() {
  if (!state.edit || !state.selectedId) return false;
  if (state.anchorMode === "triangles" || (state.selectMethod === "brush" && (state.tool === "Ebene" || state.tool === "Surface"))) return state.triangles.length > 0;
  if (state.tool === "point") return placedMerkmal(state.selectedId);
  if (state.picks.length) {
    if (state.tool === "Ebene" && state.planeKind === "polyline") return state.polylineClosed && Boolean(state.preview);
    return Boolean(state.preview);
  }
  return placedMerkmal(state.selectedId);
}

function confirmMerkmal() {
  if (state.reviewDone) {
    showViewMode();
    return;
  }
  if (!confirmReady()) return;
  if (state.anchorMode === "triangles" || state.selectMethod === "brush") commitTriangles(true);
  const brushAnchor = state.setup?.placements?.[state.selectedId]?.anchor;
  if (brushAnchor?.kind === "brush") delete brushAnchor.preview;
  if (state.preview) confirmPreview();
  markDirty();
  const keys = Object.keys(state.setup?.placements || {});
  const start = Math.max(0, keys.indexOf(state.selectedId));
  let nextId = null;
  for (let step = 1; step <= keys.length; step += 1) {
    const id = keys[(start + step) % keys.length];
    if (!placedMerkmal(id)) {
      nextId = id;
      break;
    }
  }
  if (!nextId) {
    state.reviewDone = true;
    syncDock();
    return;
  }
  state.selectedId = nextId;
  state.geometryLocked = false;
  state.editPoints = false;
  if (els.charSelect) els.charSelect.value = nextId;
  resetPicks();
  syncEditor();
  updateLeaders();
}

function syncDock() {
  const keys = Object.keys(state.setup?.placements || {});
  const index = Math.max(0, keys.indexOf(state.selectedId));
  const ready = confirmReady();
  const triangleMode = state.anchorMode === "triangles";
  const need = triangleMode
    ? Math.max(1, state.triangles.length)
    : state.tool === "point"
      ? 1
      : (state.tool === "Ebene" && state.planeKind === "polyline" ? Math.max(3, state.picks.length || 3) : (PICK_MIN[state.tool] || 1));
  const have = triangleMode ? state.triangles.length : state.tool === "point" ? (placedMerkmal(state.selectedId) ? 1 : 0) : state.picks.length;
  const doneCount = keys.filter((key) => placedMerkmal(key)).length;
  if (els.assignBar) els.assignBar.style.width = keys.length ? `${(doneCount / keys.length) * 100}%` : "0";
  if (els.assignSwatch) els.assignSwatch.style.background = state.selectedId ? colorForKey(state.selectedId) : "transparent";
  if (els.pointSlots) {
    els.pointSlots.replaceChildren();
    for (let slot = 0; slot < Math.max(need, 1); slot += 1) {
      const node = document.createElement("span");
      node.className = slot < have ? "slot f" : "slot";
      node.textContent = String(slot + 1);
      els.pointSlots.append(node);
    }
  }
  if (els.merkmalChips) {
    els.merkmalChips.replaceChildren();
    keys.forEach((key, chipIndex) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `pill${key === state.selectedId ? " cur" : ""}${placedMerkmal(key) ? " done" : ""}`;
      const dot = document.createElement("span");
      dot.className = "dot";
      dot.style.background = colorForKey(key);
      const characteristic = characteristicFor(key);
      button.append(dot, document.createTextNode(`${placedMerkmal(key) ? "✓ " : ""}${characteristic ? controlLabel(characteristic) : key}`));
      button.addEventListener("click", () => {
        state.selectedId = key;
        if (els.charSelect) els.charSelect.value = key;
        resetPicks();
        state.geometryLocked = placedMerkmal(key);
        markSelection();
        syncEditor();
        updateLeaders();
      });
      els.merkmalChips.append(button);
      button.dataset.index = String(chipIndex);
    });
  }
  for (const button of document.querySelectorAll("#type-seg [data-tool]")) {
    button.classList.toggle("on", button.dataset.tool === state.tool);
  }
  const foot = state.setup?.placements?.[state.selectedId]?.pendingFoot
    || state.setup?.placements?.[state.selectedId]?.anchor?.mode
    || "center";
  for (const button of document.querySelectorAll("#foot-seg [data-foot]")) {
    button.classList.toggle("on", button.dataset.foot === foot);
  }
  const size = state.setup?.placements?.[state.selectedId]?.labelSize || state.setup?.labelTemplate?.size || "M";
  for (const button of document.querySelectorAll("#size-seg [data-size]")) {
    button.classList.toggle("on", button.dataset.size === size);
  }
  const typeOn = Boolean(state.tool);
  const pointsOn = typeOn && !ready;
  if (els.blkType) {
    els.blkType.classList.toggle("ok", typeOn && !pointsOn);
    els.blkType.classList.toggle("act", !typeOn || pointsOn);
  }
  if (els.blkPoints) {
    els.blkPoints.classList.toggle("dis", !typeOn);
    els.blkPoints.classList.toggle("act", pointsOn);
    els.blkPoints.classList.toggle("ok", ready);
  }
  if (els.blkFoot) els.blkFoot.classList.toggle("dis", !ready);
  if (els.blkLabel) els.blkLabel.classList.toggle("dis", !ready);
  if (els.blkFoot) {
    els.blkFoot.classList.toggle("ok", ready);
    els.blkFoot.classList.toggle("act", ready);
  }
  if (els.blkLabel) {
    els.blkLabel.classList.toggle("ok", ready);
    els.blkLabel.classList.toggle("act", ready);
  }
  if (ready && els.blkLabel && state.focusAnnotation !== state.selectedId) {
    state.focusAnnotation = state.selectedId;
    els.blkLabel.scrollIntoView({ inline: "center", block: "nearest" });
    setStatus("Geometry is ready. Set the annotation foot, then Confirm & next.");
  }
  if (!ready) state.focusAnnotation = "";
  const brushing = Boolean(state.edit) && !state.geometryLocked && state.selectMethod === "brush" && (state.tool === "Ebene" || state.tool === "Surface");
  const picking = Boolean(state.edit) && !state.geometryLocked && !brushing;
  document.body.classList.toggle("is-picking", picking);
  document.body.classList.toggle("is-brushing", brushing);
  const typeSeg = document.getElementById("type-seg");
  if (typeSeg) typeSeg.hidden = state.anchorMode !== "geometry";
  const triTools = document.getElementById("triangle-tools");
  if (triTools) triTools.hidden = state.anchorMode !== "triangles";
  const triButton = document.getElementById("anchor-triangles");
  if (triButton) triButton.hidden = true;
  const methodSeg = document.getElementById("method-seg");
  const brushTools = document.getElementById("brush-tools");
  const surfaceLike = state.anchorMode === "geometry" && (state.tool === "Ebene" || state.tool === "Surface");
  if (methodSeg) methodSeg.hidden = !surfaceLike;
  if (brushTools) brushTools.hidden = !(surfaceLike && state.selectMethod === "brush");
  for (const button of document.querySelectorAll("#method-seg [data-method]")) {
    button.classList.toggle("on", button.dataset.method === state.selectMethod);
  }
  for (const button of document.querySelectorAll("#anchor-seg [data-anchor]")) {
    button.classList.toggle("on", button.dataset.anchor === state.anchorMode);
  }
  for (const button of document.querySelectorAll("#tri-foot [data-tri]")) {
    button.classList.toggle("on", button.dataset.tri === state.triFoot);
  }
  if (els.assignConfirm) {
    els.assignConfirm.disabled = state.reviewDone ? false : !ready;
    els.assignConfirm.innerHTML = state.reviewDone
      ? `Finish<br><span class="sub">${doneCount} of ${keys.length} features anchored</span>`
      : `Confirm &amp; next<br><span class="sub">saves this feature</span>`;
  }
  if (els.confirmHint) {
    els.confirmHint.textContent = state.reviewDone
      ? `${doneCount} of ${keys.length} features anchored`
      : ready ? "or press Enter" : "set the anchor first";
  }
}

function syncEditor() {
  if (!state.edit || !state.data) return;
  const keys = Object.keys(state.setup.placements);
  const previous = state.selectedId;
  els.charSelect.replaceChildren();
  for (const key of keys) {
    const option = document.createElement("option");
    option.value = key;
    const characteristic = characteristicFor(key);
    option.textContent = characteristic ? controlLabel(characteristic) : key;
    els.charSelect.append(option);
  }
  if (previous && keys.includes(previous)) els.charSelect.value = previous;
  else state.selectedId = els.charSelect.value || null;
  els.charList.replaceChildren();
  for (const characteristic of state.data.characteristics) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.char = characteristic.id;
    const feature = state.data.features.find((item) => item.name === characteristic.objectName);
    button.textContent = feature?.type ? `${controlLabel(characteristic)} (${feature.type})` : controlLabel(characteristic);
    els.charList.append(button);
  }
  const geometry = state.setup.geometries.find((item) => item.id === state.selectedGeometryId);
  els.geoPanel.hidden = !geometry;
  if (geometry) {
    els.geoColor.value = geometry.color;
    els.geoWidth.value = String(geometry.lineWidth);
    els.geoOpacity.value = String(geometry.opacity);
    const mode = state.setup.placements[state.selectedId]?.anchor?.mode || geometry.attach || "center";
    els.geoAttach.value = mode;
    if (els.footMode) els.footMode.value = mode;
    highlightPalette(colorForKey(state.selectedId));
  } else if (els.footMode && state.selectedId) {
    els.footMode.value = state.setup.placements[state.selectedId]?.anchor?.mode || "mesh";
    highlightPalette(colorForKey(state.selectedId));
  }
  writeTemplateForm();
  restoreAnchorForSelection();
  updateAssignHeader();
}

let restoredFor = null;

function restoreAnchorForSelection() {
  if (restoredFor === state.selectedId) {
    drawTriangles();
    return;
  }
  restoredFor = state.selectedId;
  const anchor = state.setup?.placements?.[state.selectedId]?.anchor;
  if (anchor?.kind === "triangles" && anchor.triangles?.length) {
    state.anchorMode = "triangles";
    state.triFoot = anchor.mode === "edge" ? "edge" : "centroid";
    state.triangles = anchor.triangles.map((triangle, index) => ({
      key: `saved:${index}`,
      a: triangle.a,
      b: triangle.b,
      c: triangle.c,
    }));
  } else {
    state.triangles = [];
    if (anchor?.kind === "point") {
      state.anchorMode = "point";
      state.tool = "point";
      if (els.tool) els.tool.value = "point";
    } else {
      if (state.anchorMode !== "geometry") state.anchorMode = "geometry";
      if (state.tool === "point") {
        state.tool = "Kreis";
        if (els.tool) els.tool.value = "Kreis";
      }
    }
  }
  drawTriangles();
}

function setAssignMode(mode) {
  if (!els.tool) return;
  if (mode === "point") els.tool.value = "point";
  else if (els.tool.value === "point") els.tool.value = "Kreis";
  els.tool.dispatchEvent(new Event("change"));
  updateAssignHeader();
}

function selectNextMerkmal() {
  const keys = Object.keys(state.setup?.placements || {});
  if (!keys.length) return;
  const index = Math.max(0, keys.indexOf(state.selectedId));
  state.selectedId = keys[(index + 1) % keys.length];
  if (els.charSelect) els.charSelect.value = state.selectedId;
  markSelection();
  syncEditor();
  updateLeaders();
}

function writeTemplateForm() {
  const template = state.setup.labelTemplate;
  for (const input of els.templateForm.querySelectorAll("[data-key]")) {
    const key = input.dataset.key;
    if (input.type === "checkbox") input.checked = Boolean(template[key]);
    else if (document.activeElement !== input) input.value = String(template[key]);
  }
}

function readTemplateForm() {
  const template = { ...state.setup.labelTemplate };
  for (const input of els.templateForm.querySelectorAll("[data-key]")) {
    const key = input.dataset.key;
    if (input.type === "checkbox") template[key] = input.checked;
    else if (key === "decimals") template[key] = Number(input.value);
    else template[key] = input.value;
  }
  state.setup.labelTemplate = normalizeTemplate(template);
  refreshFlagContents();
  if (!cameraIsSaved) autoPlace();
  applyAllPositions();
}

function markSelection() {
  for (const article of els.flags.querySelectorAll(".flag")) {
    const selected = state.edit && article.dataset.id === state.selectedId;
    article.classList.toggle("is-selected", selected);
    article.classList.toggle("is-unassigned", Boolean(state.edit) && !anchorWorld(article.dataset.id));
  }
  if (els.reconnect) els.reconnect.hidden = !(state.edit && state.selectedId);
}

function updateHint() {
  els.hint.hidden = true;
}

function onChartHover(event) {
  const mark = event.target.closest?.(".pt, .bar");
  const article = event.target.closest?.(".flag");
  if (!mark || !article) {
    hideChartTip();
    return;
  }
  const characteristic = characteristicFor(article.dataset.id);
  const samples = characteristic ? windowOf(characteristic.measurements) : [];
  const sample = samples[Number(mark.dataset.i)];
  if (!characteristic || !sample) {
    hideChartTip();
    return;
  }
  chartTip.innerHTML = tooltipHtml(characteristic, sample);
  chartTip.hidden = false;
  const x = Math.min(event.clientX + 14, window.innerWidth - 300);
  const y = Math.min(event.clientY + 16, window.innerHeight - 180);
  chartTip.style.left = `${x}px`;
  chartTip.style.top = `${y}px`;
}

function hideChartTip() {
  chartTip.hidden = true;
}

function tooltipHtml(characteristic, sample) {
  const fmt = new Intl.NumberFormat("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  const when = formatStamp(sample.timestamp);
  const created = formatStamp(sample.creationDateUser);
  const deviation = sample.value - characteristic.nominal;
  const outside = sample.value > characteristic.usl || sample.value < characteristic.lsl;
  const props = Object.entries(sample.userProperties || {})
    .map(([key, value]) => `<div>${escapeHtml(key)}: ${escapeHtml(value)}</div>`)
    .join("");
  return [
    `<div><strong>${escapeHtml(sample.pieceName || sample.pieceId || "Part")}</strong></div>`,
    `<div>Value: ${fmt.format(sample.value)} ${escapeHtml(characteristic.unit)}</div>`,
    `<div>Deviation: ${deviation >= 0 ? "+" : ""}${fmt.format(deviation)} ${escapeHtml(characteristic.unit)}</div>`,
    `<div>${outside ? "out of tolerance" : "in tolerance"}</div>`,
    when ? `<div>Measured: ${escapeHtml(when)}</div>` : "",
    created ? `<div>Created: ${escapeHtml(created)}</div>` : "",
    props,
  ].join("");
}

function formatStamp(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return `${date.toISOString().slice(0, 10)} ${date.toISOString().slice(11, 16)} UTC`;
}

function setStatus(message) {
  if (els.pickStatus) els.pickStatus.textContent = message;
}

function updateAssignHeader() {
  const keys = Object.keys(state.setup?.placements || {});
  const index = Math.max(0, keys.indexOf(state.selectedId));
  const characteristic = state.selectedId ? characteristicFor(state.selectedId) : null;
  if (els.assignStep) els.assignStep.textContent = keys.length ? `Feature ${index + 1} of ${keys.length}` : "Feature";
  if (els.assignName) els.assignName.textContent = characteristic ? controlLabel(characteristic) : "";
  const pointMode = !els.tool || els.tool.value === "point";
  if (els.modePoint) els.modePoint.classList.toggle("is-on", pointMode);
  if (els.modeGeometry) els.modeGeometry.classList.toggle("is-on", !pointMode);
  syncDock();
}

function syncPanelChrome() {
  const editor = document.getElementById("editor");
  const restore = document.getElementById("dock-restore");
  const split = document.getElementById("dock-split");
  if (!editor) return;
  const short = !editor.hidden && editor.getBoundingClientRect().height > 0 && editor.getBoundingClientRect().height < 80;
  const userCollapsed = editor.dataset.collapsed === "1" || short;
  if (userCollapsed) editor.style.display = "none";
  else if (!editor.hidden) editor.style.display = "";
  const finishFloat = document.getElementById("finish-float");
  if (finishFloat) {
    finishFloat.hidden = !(state.edit && (editor.hidden || userCollapsed || getComputedStyle(editor).display === "none"));
    finishFloat.textContent = "Finish prepare";
  }
  if (restore) {
    restore.hidden = !(state.edit && userCollapsed);
    restore.textContent = "Show prepare";
  }
  if (split) split.hidden = editor.hidden || userCollapsed || !state.edit;
  const hide = document.getElementById("dock-collapse");
  if (hide) hide.textContent = userCollapsed ? "Panel hidden" : "Hide panel";
}

function setRefreshSeconds(value) {
  const seconds = Math.max(5, Math.min(3600, Number(value) || 60));
  state.liveInterval = seconds;
  if (state.setup) state.setup.refreshSeconds = seconds;
  syncRefreshInputs();
  if (state.dataMode === "live") startLivePoll();
  source?.restart();
}

function syncRefreshInputs() {
  const value = String(Math.max(5, Number(state.liveInterval) || Number(state.setup?.refreshSeconds) || 60));
  for (const input of [els.refreshSeconds, document.getElementById("refresh-live")]) {
    if (input && document.activeElement !== input) input.value = value;
  }
}

function embedSnippet(name) {
  const url = new URL(location.href);
  url.hash = "";
  const seconds = Math.max(5, Number(state.liveInterval) || Number(state.setup?.refreshSeconds) || 60);
  const selection = state.selection || { kind: "last", count: 20 };
  if (name) {
    url.search = "";
    url.searchParams.set("view", name);
  }
  url.searchParams.set("refresh", String(seconds));
  url.searchParams.set("sel", selection.kind || "last");
  if (selection.kind === "last") url.searchParams.set("n", String(selection.count || 20));
  if (selection.from) url.searchParams.set("from", selection.from);
  if (selection.to) url.searchParams.set("to", selection.to);
  if (state.histCollapsed) url.searchParams.set("timeline", "0");
  const src = url.href.replace(/"/g, "%22");
  return `<iframe src="${src}" width="100%" height="700" style="border:0" title="Feature Viewer"></iframe>`;
}

function openViewDialog() {
  viewSavedThisOpen = false;
  const back = document.getElementById("view-backdrop");
  if (back) back.hidden = false;
  if (els.viewName && state.session?.name && !els.viewName.value) els.viewName.value = state.session.name;
  const embed = document.getElementById("view-embed");
  if (embed) embed.value = state.session?.name ? embedSnippet(state.session.name) : "";
  refreshViewList().catch((error) => toast(error.message));
  els.viewName?.focus();
}

function closeViewDialog() {
  const back = document.getElementById("view-backdrop");
  if (back) back.hidden = true;
  if (viewSavedThisOpen) {
    viewSavedThisOpen = false;
    toast("View saved");
    return;
  }
  toast("Save closed");
}

function openIframeCode(name) {
  if (!els.iframeSnippet || !els.iframeDialog) return;
  const saved = name || state.session?.name || "";
  const note = document.getElementById("iframe-unsaved");
  const save = document.getElementById("iframe-save");
  if (!saved) {
    if (note) note.hidden = false;
    if (save) save.hidden = false;
    els.iframeSnippet.value = "";
  } else {
    if (note) note.hidden = true;
    if (save) save.hidden = true;
    els.iframeSnippet.value = embedSnippet(saved);
  }
  if (typeof els.iframeDialog.showModal === "function") els.iframeDialog.showModal();
  else els.iframeDialog.hidden = false;
}

async function saveCurrentView() {
  endPickModes();
  state.viewLocked = true;
  syncViewLock();
  if (els.editor) els.editor.hidden = true;
  syncPanelChrome();
  openViewDialog();
}

async function copyIframeSnippet() {
  const text = els.iframeSnippet?.value || "";
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    els.iframeSnippet?.focus();
    els.iframeSnippet?.select();
    document.execCommand("copy");
  }
  toast("iframe-Code kopiert");
}

function toast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 2800);
}

function fail(message) {
  showLoadFailure(message);
  document.body.dataset.ready = "error";
  document.body.dataset.error = message;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function roundVec(value) {
  return { x: round(value.x, 3), y: round(value.y, 3), z: round(value.z, 3) };
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
