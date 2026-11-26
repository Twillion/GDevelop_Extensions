import { createHash } from 'node:crypto';

export function createLightObjects(iconUrl, runtime) {
const createCustom3DObject = ({
  name,
  fullName,
  defaultName,
  description,
  propertyDescriptors,
  propertiesFolderStructure,
  eventsFunctions,
}) => {
  const stableUuid = (kind) => {
    const hex = createHash('sha256').update(`${name}:${kind}`).digest('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  };
  return {
    name,
    fullName,
    defaultName,
    description,
    is3D: true,
    isAnimatable: false,
    isUsingLegacyInstancesRenderer: false,
    variants: [],
    areaMinX: -20,
    areaMaxX: 20,
    areaMinY: -20,
    areaMaxY: 20,
    areaMinZ: -20,
    areaMaxZ: 20,
    iconUrl: iconUrl,
    previewIconUrl: iconUrl,
    objects: [
      {
        name: 'LightGizmo3D',
        persistentUuid: stableUuid('placeholder'),
        type: 'Scene3D::Cube3DObject',
        assetStoreId: '',
        variables: [],
        effects: [],
        behaviors: [],
        content: {
          width: 80,
          height: 80,
          depth: 80,
          enableTextureTransparency: false,
          facesOrientation: 'Z',
          frontFaceResourceName: '',
          backFaceResourceName: '',
          backFaceUpThroughWhichAxisRotation: 'X',
          leftFaceResourceName: '',
          rightFaceResourceName: '',
          topFaceResourceName: '',
          bottomFaceResourceName: '',
          frontFaceVisible: true,
          backFaceVisible: true,
          leftFaceVisible: true,
          rightFaceVisible: true,
          topFaceVisible: true,
          bottomFaceVisible: true,
          frontFaceResourceRepeat: false,
          backFaceResourceRepeat: false,
          leftFaceResourceRepeat: false,
          rightFaceResourceRepeat: false,
          topFaceResourceRepeat: false,
          bottomFaceResourceRepeat: false,
          materialType: 'Basic',
          tint: '255;255;255',
          isCastingShadow: false,
          isReceivingShadow: false,
        },
      },
    ],
    objectsFolderStructure: {
      folderName: '__ROOT',
      children: [
        {
          objectName: 'LightGizmo3D',
        },
      ],
    },
    objectsGroups: [],
    layers: [
      {
        ambientLightColorB: 200,
        ambientLightColorG: 200,
        ambientLightColorR: 200,
        camera2DPlaneMaxDrawingDistance: 5000,
        camera3DFarPlaneDistance: 10000,
        camera3DFieldOfView: 45,
        camera3DNearPlaneDistance: 3,
        cameraType: '',
        followBaseLayerCamera: false,
        isLightingLayer: false,
        isLocked: false,
        name: '',
        renderingType: '',
        visibility: true,
        cameras: [
          {
            defaultSize: true,
            defaultViewport: true,
            height: 0,
            viewportBottom: 1,
            viewportLeft: 0,
            viewportRight: 1,
            viewportTop: 0,
            width: 0,
          },
        ],
        effects: [],
      },
    ],
    instances: [
      {
        angle: 0,
        customSize: true,
        depth: 40,
        height: 40,
        layer: '',
        locked: false,
        name: 'LightGizmo3D',
        persistentUuid: stableUuid('instance'),
        rotationX: 0,
        rotationY: 0,
        width: 40,
        x: -20,
        y: -20,
        z: -20,
        zOrder: 1,
        numberProperties: [],
        stringProperties: [],
        initialVariables: [],
      },
    ],
    editionSettings: [],
    propertyDescriptors,
    propertiesFolderStructure,
    eventsFunctions,
    eventsFunctionsFolderStructure: {
      folderName: '__ROOT',
      children: eventsFunctions.map((f) => ({ functionName: f.name })),
    },
  };
};

const prop = (name, type, label, value, description, options) => ({
  name, type, label, value, description,
  ...(options ? { extraInformation: options } : {}),
});
const common = [
  prop('Intensity', 'Number', 'Intensity', '20', 'Brightness using the existing AdvancedLighting3D scale.'),
  prop('ColorMode', 'Choice', 'Color mode', 'RGB', 'Use RGB or Kelvin color.', ['RGB', 'Kelvin']),
  prop('Colour', 'Color', 'Colour', '255;244;230', 'RGB light color.'),
  prop('TemperatureK', 'Number', 'Temperature (K)', '6500', 'Color temperature in Kelvin.'),
];
const local = [
  prop('Radius', 'Number', 'Radius (m)', '2', 'Light reach. One meter equals 100 GDevelop units.'),
  prop('CastShadows', 'Boolean', 'Cast shadows', 'false', 'Use the existing AdvancedLighting3D local shadow system.'),
  prop('ShadowTechnique', 'Choice', 'Shadow technique', 'Auto', 'Auto chooses an available shadow method within the scene budget.', ['Auto', 'ShadowMap', 'SDF', 'None']),
  prop('ShadowFilter', 'Choice', 'Shadow map filter', 'Auto', 'Inherit the scene filter, or override it. Point maps use PCF.', ['Auto', 'PCF', 'VSM']),
  prop('ShadowMapSize', 'Number', 'Shadow map size', '1024', 'Resolution for an allocated local shadow map.'),
  prop('ShadowMapBias', 'Number', 'Shadow map bias', '-0.0005', 'Depth comparison bias.'),
  prop('ShadowNormalBias', 'Number', 'Shadow normal bias', '0.02', 'Offset along the receiving surface normal.'),
  prop('ShadowBias', 'Number', 'SDF shadow bias', '0.02', 'SDF surface offset in voxel units.'),
  prop('ShadowMapStatic', 'Boolean', 'Static shadow map', 'false', 'Freeze an allocated shadow map. Leave off for moving lights or casters.'),
];
const parameter = (name, type, description, options) => ({
  name, type, description,
  ...(options ? { supplementaryInformation: JSON.stringify(options) } : {}),
});
const specs = [
  ['ClusteredPointLight3D', 'Point', '3D Clustered Point Light', [...common, ...local]],
  ['ClusteredSpotLight3D', 'Spot', '3D Clustered Spot Light', [...common, ...local,
    prop('SpotAngle', 'Number', 'Spot half-angle (degrees)', '45', 'Angle from the forward +Z axis to the outer cone edge.'),
    prop('Penumbra', 'Number', 'Penumbra', '0.2', 'Cone falloff from 0 (hard) to 1 (soft).'),
  ]],
  ['ClusteredDirectionalLight3D', 'Directional', '3D Sun Light', common.map(p =>
    p.name === 'Intensity' ? { ...p, value: '1', description: 'Native directional light intensity.' } : p)],
];
return specs.map(([name, kind, fullName, properties]) => {
  const fn = (fnName, functionType, code, parameters = [], description = '', extra = {}) => ({
    name: fnName, fullName: fnName.replace(/([a-z])([A-Z])/g, '$1 $2'),
    description, functionType,
    parameters: [{ name: 'Object', type: 'object', description: 'Light object',
      supplementaryInformation: `AdvancedLighting3D::${name}` }, ...parameters],
    events: [{ type: 'BuiltinCommonInstructions::JsCode', parameterObjects: 'Object',
      inlineCode: `const object = eventsFunctionContext.getObjects('Object')[0];\nif (!object) return;\n` + code }],
    ...extra,
  });
  const lifecycle = (fnName, code, install = false) => fn(fnName, 'Action',
    (install ? runtime + '\n' : '') + code, [], '', { private: true });
  const api = 'gdjs.__advancedLighting3D.lightObjects';
  const functions = [
    lifecycle('onCreated', `${api}.create(object, '${kind}');`, true),
    lifecycle('onHotReloading', `${api}.reload(object, '${kind}');`, true),
    lifecycle('doStepPreEvents', `${api}.step(object);`),
    lifecycle('onDestroy', `${api}.destroy(object);`),
  ];
  for (const p of properties) {
    const type = p.type === 'Boolean' ? 'yesorno' : p.type === 'Number' ? 'expression' :
      p.type === 'Color' ? 'color' : p.type === 'Choice' ? 'stringWithSelector' : 'string';
    functions.push(fn('Set' + p.name, 'Action',
      `${api}.set(object, '${p.name}', eventsFunctionContext.getArgument('Value'));`,
      [parameter('Value', type, p.label, p.extraInformation)], p.description,
      { sentence: `Set ${p.label.toLowerCase()} of _PARAM0_ to _PARAM1_`, group: 'Light properties' }));
    if (p.type === 'Number') functions.push(fn(p.name, 'Expression',
      `eventsFunctionContext.returnValue = ${api}.get(object, '${p.name}');`, [], p.description,
      { expressionType: { type: 'number' }, group: 'Light properties' }));
  }
  if (kind !== 'Directional') functions.push(fn('IsCastingShadows', 'Condition',
    `eventsFunctionContext.returnValue = ${api}.isCastingShadows(object);`, [],
    'True when this light has an allocated shadow map or an active SDF shadow path.',
    { sentence: '_PARAM0_ is casting shadows', group: 'Shadows' }));
  return createCustom3DObject({ name, fullName, defaultName: name.replace('3D', ''),
    description: kind === 'Directional'
      ? 'Controls the existing sun on its layer, or creates one if absent. Use AdvancedShadowManager3D for Sun shadows. Use one Sun object per layer.'
      : 'Ready-made clustered light with RGB/Kelvin color, editor gizmo, and AdvancedLighting3D shadows. No light behavior is required.',
    propertyDescriptors: properties,
    propertiesFolderStructure: { folderName: '__ROOT', children: properties.map(p => ({ propertyName: p.name })) },
    eventsFunctions: functions });
});
}
