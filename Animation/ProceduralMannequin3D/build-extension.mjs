/**
 * Builds ProceduralMannequin3D.json from the runtime engine + declarations.
 *
 * Run: node ProceduralMannequin3D/build-extension.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const runtime = fs.readFileSync(path.join(here, 'ProceduralMannequin3D.runtime.js'), 'utf8');

const iconSvg = fs.readFileSync(path.join(here, 'icon.svg'), 'utf8');
const iconUrl = 'data:image/svg+xml;base64,' + Buffer.from(iconSvg, 'utf8').toString('base64');

const NS = 'gdjs.__proceduralMannequin3D';

/** Object + Behavior are always the first two parameters of a behavior function. */
const OB = [
  { name: 'Object', type: 'object', description: 'Object' },
  { name: 'Behavior', type: 'behavior', description: 'Behavior' },
];

const num = (name, description, value = '') => ({
  name, type: 'expression', description, ...(value ? { defaultValue: value } : {}),
});
const str = (name, description) => ({ name, type: 'string', description });
const bool = (name, description) => ({ name, type: 'yesorno', description });
const objParam = (name, description) => ({ name, type: 'object', description });

const selector = (name, description, choices) => ({
  name,
  type: 'stringWithSelector',
  description,
  supplementaryInformation: JSON.stringify(choices),
});

const SOCKET_NAMES = [
  'Head',
  'Thigh_L', 'Shin_L', 'Foot_L',
  'Thigh_R', 'Shin_R', 'Foot_R',
  'UpperArm_L', 'Forearm_L', 'Hand_L',
  'UpperArm_R', 'Forearm_R', 'Hand_R',
];

const SIDES = ['Left', 'Right'];

/** The preamble every JsCode block needs: `object`/`behavior` are NOT in scope. */
const PREAMBLE = `const __pmObjects = eventsFunctionContext.getObjects("Object");
const object = __pmObjects.length ? __pmObjects[0] : null;
if (!object) return;
const behavior = object.getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));
if (!behavior) return;
if (!${NS}) return;
const PM = ${NS};
const state = PM.getState(behavior);
`;

const ev = (inlineCode, { withRuntime = false } = {}) => [{
  type: 'BuiltinCommonInstructions::JsCode',
  inlineCode: (withRuntime ? runtime + '\n' : '') + inlineCode,
  parameterObjects: 'Object',
}];

const fn = (name, fullName, description, functionType, parameters, code, opts = {}) => ({
  name, fullName, description, functionType,
  ...(opts.group ? { group: opts.group } : {}),
  private: false,
  parameters: [...OB, ...parameters],
  events: ev(PREAMBLE + code, opts),
});

/* ------------------------------------------------------------------ lifecycle */

const lifecycle = [
  {
    name: 'onCreated', fullName: '', description: '', functionType: 'Action',
    private: true, parameters: [...OB],
    events: ev(`${runtime}
const __pmObjects = eventsFunctionContext.getObjects("Object");
const object = __pmObjects.length ? __pmObjects[0] : null;
if (!object) return;
const behavior = object.getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));
if (!behavior) return;
const PM = ${NS};
const state = PM.getState(behavior);

// Initialize behavior property defaults
if (behavior._getPelvisWidth) state.pelvisWidth = behavior._getPelvisWidth();
if (behavior._getShoulderWidth) state.shoulderWidth = behavior._getShoulderWidth();
if (behavior._getTorsoHeight) state.torsoHeight = behavior._getTorsoHeight();
if (behavior._getGroundZ) state.groundZ = behavior._getGroundZ();
if (behavior._getStepHeight) state.stepHeight = behavior._getStepHeight();
if (behavior._getStepFrequency) state.stepFrequency = behavior._getStepFrequency();
if (behavior._getArmSwingDrag) state.armSwingDrag = behavior._getArmSwingDrag();
`),
  },
  {
    name: 'doStepPreEvents', fullName: '', description: '', functionType: 'Action',
    private: true, parameters: [...OB],
    events: ev(`${runtime}
const __pmObjects = eventsFunctionContext.getObjects("Object");
const object = __pmObjects.length ? __pmObjects[0] : null;
if (!object) return;
const behavior = object.getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));
if (!behavior) return;
const PM = ${NS};
PM.step(object, behavior);
`),
  },
  {
    name: 'onDestroy', fullName: '', description: '', functionType: 'Action',
    private: true, parameters: [...OB],
    events: ev(`const __pmObjects = eventsFunctionContext.getObjects("Object");
const object = __pmObjects.length ? __pmObjects[0] : null;
if (!object) return;
const behavior = object.getBehavior(eventsFunctionContext.getBehaviorName("Behavior"));
if (!behavior) return;
if (!${NS}) return;
${NS}.dispose(behavior);
`),
  },
];

/* -------------------------------------------------------------------- actions */

const SOCKETS = 'Sockets';
const GAIT = 'Gait';

const actions = [
  fn('AttachLimb', 'Attach limb to socket',
    'Attach 3D limb _PARAM2_ to socket _PARAM3_ of _PARAM0_ (length: _PARAM4_, mass: _PARAM5_)',
    'Action',
    [
      objParam('LimbObject', '3D limb object to attach'),
      selector('SocketName', 'Target joint socket', SOCKET_NAMES),
      num('Length', 'Custom segment length (0 = auto-detect from depth)', '0'),
      num('Mass', 'Custom mass inertia (0 = auto-detect)', '0'),
    ],
    `const limbObjs = eventsFunctionContext.getObjects("LimbObject");
const limbObj = limbObjs.length ? limbObjs[0] : null;
if (limbObj) {
  const socketName = eventsFunctionContext.getArgument("SocketName");
  const len = eventsFunctionContext.getArgument("Length");
  const mass = eventsFunctionContext.getArgument("Mass");
  PM.attachLimb(state, limbObj, socketName, len, mass);
}
`, { group: SOCKETS }),

  fn('DetachLimb', 'Detach limb from socket',
    'Detach limb from socket _PARAM2_ of _PARAM0_',
    'Action',
    [
      selector('SocketName', 'Joint socket name', SOCKET_NAMES),
    ],
    `const socketName = eventsFunctionContext.getArgument("SocketName");
PM.detachLimb(state, socketName);
`, { group: SOCKETS }),

  fn('SetGroundZ', 'Set ground Z elevation',
    'Set ground floor Z elevation for _PARAM0_ to _PARAM2_',
    'Action',
    [num('GroundZ', 'Ground elevation in world units', '0')],
    `const gz = eventsFunctionContext.getArgument("GroundZ");
if (Number.isFinite(gz)) state.groundZ = gz;
`, { group: GAIT }),

  fn('SetStepHeight', 'Set swing foot clearance height',
    'Set swing foot clearance height of _PARAM0_ to _PARAM2_',
    'Action',
    [num('StepHeight', 'Peak clearance height in world units', '14')],
    `const h = eventsFunctionContext.getArgument("StepHeight");
if (Number.isFinite(h) && h >= 0) state.stepHeight = h;
`, { group: GAIT }),

  fn('SetStepFrequency', 'Set step cadence frequency',
    'Set step cadence multiplier of _PARAM0_ to _PARAM2_',
    'Action',
    [num('Frequency', 'Cadence multiplier', '1.0')],
    `const f = eventsFunctionContext.getArgument("Frequency");
if (Number.isFinite(f) && f > 0) state.stepFrequency = f;
`, { group: GAIT }),
];

/* ----------------------------------------------------------------- conditions */

const ret = (expr) => `eventsFunctionContext.returnValue = ${expr};\n`;

const conditions = [
  fn('IsLimbAttached', 'Is limb attached',
    'A limb is attached to socket _PARAM2_ of _PARAM0_',
    'Condition',
    [selector('SocketName', 'Joint socket name', SOCKET_NAMES)],
    ret(`state.sockets.has(eventsFunctionContext.getArgument("SocketName"))`),
    { group: SOCKETS }),

  fn('IsLimping', 'Is limping',
    '_PARAM0_ is limping with severity >= _PARAM2_',
    'Condition',
    [num('Threshold', 'Limp threshold (0.0 to 1.0)', '0.25')],
    ret(`state.limpSeverity >= eventsFunctionContext.getArgument("Threshold")`),
    { group: GAIT }),

  fn('IsFootPlanted', 'Is foot planted',
    'The _PARAM2_ foot of _PARAM0_ is planted on the ground',
    'Condition',
    [selector('Side', 'Foot side', SIDES)],
    `const side = eventsFunctionContext.getArgument("Side");
eventsFunctionContext.returnValue = side === "Left" ? state.leftFootPlanted : state.rightFootPlanted;
`, { group: GAIT }),

  fn('FootTouchdown', 'Foot just touched down',
    'The _PARAM2_ foot of _PARAM0_ touched down on the floor this frame',
    'Condition',
    [selector('Side', 'Foot side', SIDES)],
    `const side = eventsFunctionContext.getArgument("Side");
eventsFunctionContext.returnValue = side === "Left" ? state.leftJustTouchdown : state.rightJustTouchdown;
`, { group: GAIT }),
];

/* ---------------------------------------------------------------- expressions */

const expressions = [
  fn('LimpSeverity', 'Limp severity', 'Limp severity of the mannequin from 0 (none) to 1 (severe)',
    'Expression', [], ret(`state.limpSeverity`), { group: GAIT }),

  fn('PelvisRollAngle', 'Pelvis roll angle', 'Dynamic roll tilt angle of the pelvis in degrees',
    'Expression', [], ret(`state.pelvisRoll`), { group: GAIT }),

  fn('GaitPhase', 'Gait cycle phase', 'Current gait cycle phase from 0.0 to 1.0',
    'Expression', [], ret(`state.gaitPhase`), { group: GAIT }),

  fn('LimbLength', 'Limb length', 'Length of the limb attached to a socket',
    'Expression',
    [selector('SocketName', 'Socket name', SOCKET_NAMES)],
    ret(`PM.getLimbLength(state, eventsFunctionContext.getArgument("SocketName"))`),
    { group: SOCKETS }),

  fn('TotalLegLength', 'Total leg length', 'Total extended leg length (Thigh + Shin) for Left or Right',
    'Expression',
    [selector('Side', 'Leg side (L or R)', ['L', 'R'])],
    ret(`PM.getLegLength(state, eventsFunctionContext.getArgument("Side"))`),
    { group: SOCKETS }),
];

/* ------------------------------------------------------------------ behavior */

const prop = (name, type, label, description, value, extra = {}) => ({
  name, type, value, label, description, ...extra,
});

const behavior = {
  name: 'ProceduralMannequin3D',
  fullName: 'Procedural Mannequin 3D',
  description:
    'Drives procedural walking animations and modular joint IK directly from equipped 3D limb objects. ' +
    'Emergent limp physics: asymmetric leg lengths automatically produce pelvis drop, lateral roll tilt, and cadence variations.',
  objectType: '', // Open to any 3D object acting as Torso / Root
  propertyDescriptors: [
    prop('PelvisWidth', 'Number', 'Pelvis width', 'Distance between left and right hip sockets.', '32'),
    prop('ShoulderWidth', 'Number', 'Shoulder width', 'Distance between left and right shoulder sockets.', '44'),
    prop('TorsoHeight', 'Number', 'Torso height', 'Height of the torso from hips to neck.', '50'),
    prop('GroundZ', 'Number', 'Ground Z', 'Floor elevation in world units.', '0'),
    prop('StepHeight', 'Number', 'Step height', 'Peak vertical clearance of swing foot.', '14'),
    prop('StepFrequency', 'Number', 'Step frequency', 'Cadence multiplier for walking.', '1.0'),
    prop('ArmSwingDrag', 'Number', 'Arm swing drag', 'Mass-inertia damping for arm swing lag.', '0.5'),
  ],
  eventsFunctions: [...lifecycle, ...actions, ...conditions, ...expressions],
};

const extension = {
  author: 'Twillion',
  category: '3D',
  extensionNamespace: '',
  fullName: 'Procedural Mannequin 3D',
  name: 'ProceduralMannequin3D',
  version: '0.1.0',
  shortDescription: 'Procedural walking animation & modular 2-bone IK driven dynamically by equipped limb objects.',
  description: `Build customizable, modular mannequins out of discrete 3D objects with procedural kinematics.

Equip arbitrary objects into joint sockets (Thigh, Shin, Foot, Arm, Hand, Head). The gait engine computes stride reach, pelvis drop, roll tilt, and closed-form 2-bone analytical IK for knees and elbows with zero pre-baked animation clips.

Asymmetric leg lengths produce an emergent limp with real physical weight shifts, foot touchdowns trigger step sound effects, and heavier arm attachments lag with realistic pendulum momentum.`,
  helpPath: '',
  iconUrl: iconUrl,
  previewIconUrl: iconUrl,
  tags: ['3D', 'procedural', 'walking', 'animation', 'IK', 'mannequin', 'modular', 'limbs', 'gait', 'kinematics'],
  authorIds: [],
  dependencies: [],
  globalVariables: [],
  sceneVariables: [],
  eventsFunctions: [],
  eventsBasedBehaviors: [behavior],
  eventsBasedObjects: [],
};

/* ---------------------------------------------------------------- validation */

const isForbiddenCode = (code) =>
  code < 9 || code === 11 || code === 12 || (code >= 14 && code < 32);

const findControlChar = (text) => {
  for (let i = 0; i < text.length; i++) {
    if (isForbiddenCode(text.charCodeAt(i))) return i;
  }
  return -1;
};

const checkControlChars = (text, where) => {
  const at = findControlChar(text);
  if (at < 0) return;
  const upto = text.slice(0, at);
  const line = upto.split('\\n').length;
  const col = at - upto.lastIndexOf('\\n');
  const code = text.charCodeAt(at).toString(16).padStart(4, '0');
  console.error(
    `\\nControl character U+\${code} in \${where} at line \${line}, column \${col}.`
  );
  process.exit(1);
};

checkControlChars(runtime, 'ProceduralMannequin3D.runtime.js');

let blocks = 0;
const walkEvents = (fns, where) => {
  for (const f of fns) {
    for (const e of f.events) {
      blocks++;
      checkControlChars(e.inlineCode, `${where}.${f.name} inlineCode`);
      try {
        new Function('runtimeScene', 'eventsFunctionContext', e.inlineCode);
      } catch (err) {
        console.error(`\nSyntax error in ${where}.${f.name}:\n  ${err.message}\n`);
        process.exit(1);
      }
    }
  }
};
walkEvents(behavior.eventsFunctions, behavior.name);

const json = JSON.stringify(extension, null, 2);

const BAD_KEYS = [
  ['"properties"', 'behaviors serialize "propertyDescriptors", not "properties"'],
  ['"extraInfo"', 'properties use "extraInformation"; parameters use "supplementaryInformation"'],
  ['"type": "resource"', '"resource" is not a registered parameter type; use model3DResource'],
];
for (const [needle, why] of BAD_KEYS) {
  if (json.includes(needle)) {
    console.error(`\nSchema lint failed: found ${needle} — ${why}\n`);
    process.exit(1);
  }
}

const VALID_PARAM_TYPES = new Set([
  'object', 'behavior', 'objectList', 'expression', 'string', 'yesorno',
  'model3DResource', 'imageResource', 'stringWithSelector', 'color',
]);
for (const f of behavior.eventsFunctions) {
  for (const p of f.parameters) {
    if (!VALID_PARAM_TYPES.has(p.type)) {
      console.error(`\nUnknown parameter type "${p.type}" on ${f.name}.${p.name}\n`);
      process.exit(1);
    }
  }
}

const out = path.join(here, 'ProceduralMannequin3D.json');
fs.writeFileSync(out, json, 'utf8');

const counts = behavior.eventsFunctions.reduce((acc, f) => {
  const k = f.private ? 'lifecycle' : f.functionType;
  acc[k] = (acc[k] || 0) + 1;
  return acc;
}, {});
console.log(`Wrote ${path.basename(out)}  (${(json.length / 1024).toFixed(1)} KB)`);
console.log(`  ${blocks} JS blocks parsed clean`);
console.log(`  ${JSON.stringify(counts)}`);
