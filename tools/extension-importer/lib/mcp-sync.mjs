/**
 * Generates live GDevelop MCP synchronization bundles from any standalone GDevelop extension JSON:
 *  1. `structureScript` — an idempotent JavaScript script for GDevelop MCP's `run_script` tool
 *     that creates/updates the extension, behaviors, custom objects, variables, and functions.
 *  2. `eventCalls` — exact payloads for GDevelop MCP's `generate_events` tool (using EventScript
 *     `js """..."""` for new functions and compact `edits` hunks for updated JsCode functions).
 */

import { normalizeInlineCode } from './catalog.mjs';
import { diffExtensions } from './project-io.mjs';

const LIFECYCLE_BY_SCOPE = {
  extension: new Set([
    'onFirstSceneLoaded',
    'onSceneLoaded',
    'onScenePreEvents',
    'onScenePostEvents',
    'onScenePaused',
    'onSceneResumed',
    'onSceneUnloading',
  ]),
  custom_behavior: new Set([
    'onCreated',
    'onActivate',
    'onDeActivate',
    'doStepPreEvents',
    'doStepPostEvents',
    'onDestroy',
  ]),
  custom_object: new Set(['onCreated', 'doStepPostEvents', 'onDestroy', 'onHotReloading']),
};

const VALID_MCP_PARAM_TYPES = new Set([
  'objectList',
  'objectListOrEmptyIfJustDeclared',
  'behavior',
  'expression',
  'string',
  'stringWithSelector',
  'numberWithChoices',
  'keyboardKey',
  'mouseButton',
  'key',
  'mouse',
  'color',
  'layer',
  'sceneName',
  'yesorno',
  'trueorfalse',
  'objectPointName',
  'objectAnimationName',
  'layerEffectName',
  'layerEffectParameterName',
  'objectEffectName',
  'objectEffectParameterName',
  'leaderboardId',
  'identifier',
  'variable',
  'scenevar',
  'imageResource',
  'audioResource',
  'fontResource',
  'jsonResource',
  'videoResource',
  'tilemapResource',
  'tilesetResource',
  'bitmapFontResource',
  'model3DResource',
  'atlasResource',
  'spineResource',
]);

const VALID_MCP_PROP_TYPES = new Set([
  'Number',
  'String',
  'Boolean',
  'Choice',
  'NumberWithChoices',
  'Color',
  'MultilineString',
  'Resource',
  'Behavior',
  'KeyboardKey',
  'Layer',
  'ObjectAnimationName',
  'LeaderboardId',
]);

function normalizeTags(tags) {
  if (Array.isArray(tags)) return tags.join(', ');
  return typeof tags === 'string' ? tags : '';
}

function mapPropertyDescriptor(prop, warnings, ownerLabel) {
  const type = prop.type || 'Number';
  if (!VALID_MCP_PROP_TYPES.has(type)) {
    warnings.push(`${ownerLabel} property "${prop.name}": unsupported MCP property type "${type}" (mapped to String).`);
  }
  const out = {
    property_name: prop.name,
    type: VALID_MCP_PROP_TYPES.has(type) ? type : 'String',
  };
  if (prop.label !== undefined) out.label = String(prop.label);
  if (prop.description !== undefined) out.description = String(prop.description);
  if (prop.group !== undefined) out.group = String(prop.group);
  if (prop.value !== undefined) out.default_value = String(prop.value);
  if (prop.hidden) out.hidden = true;
  if (prop.advanced) out.advanced = true;
  if (prop.deprecated) out.deprecated = true;
  if (prop.measurementUnit && prop.measurementUnit.name) {
    out.measurement_unit = String(prop.measurementUnit.name);
  }
  if (prop.generateGetterAndSetter) out.generate_getter_and_setter = true;

  if (out.type === 'Choice' || out.type === 'NumberWithChoices') {
    const rawChoices = Array.isArray(prop.choices)
      ? prop.choices
      : Array.isArray(prop.extraInformation)
        ? prop.extraInformation
        : Array.isArray(prop.extraInfo)
          ? prop.extraInfo
          : [];
    out.choices = rawChoices.map((c) => {
      if (typeof c === 'string') return { value: c, label: c };
      return { value: String(c.value ?? ''), label: String(c.label ?? c.value ?? '') };
    });
  } else if (out.type === 'Behavior' || out.type === 'Resource') {
    const rawExtra = prop.extraInformation ?? prop.extraInfo;
    const ei = Array.isArray(rawExtra) ? rawExtra[0] : rawExtra;
    if (ei) out.extra_info = String(ei);
  }

  return out;
}

function mapFunctionType(fn) {
  const ft = fn.functionType || 'Action';
  const rawEt =
    fn.expressionType && typeof fn.expressionType === 'object'
      ? fn.expressionType.type || ''
      : fn.expressionType || '';
  if (ft === 'NumberExpression') {
    return { function_type: 'Expression', expression_type: 'number' };
  }
  if (ft === 'StringExpression') {
    return { function_type: 'StringExpression', expression_type: undefined };
  }
  if (ft === 'Expression' || ft === 'ExpressionAndCondition') {
    const et = rawEt === 'string' ? 'string' : 'number';
    return { function_type: ft, expression_type: et };
  }
  return { function_type: ft, expression_type: undefined };
}

function mapFunctionParameters(fn, scopeType, warnings, ownerLabel) {
  if (LIFECYCLE_BY_SCOPE[scopeType]?.has(fn.name)) return [];
  if (fn.functionType === 'ActionWithOperator') return [];

  const params = [];
  const rawParams = fn.parameters || [];

  for (let i = 0; i < rawParams.length; i++) {
    const p = rawParams[i];
    if (!p || !p.name) continue;
    if (p.codeOnly || p.type === 'eventsFunctionContext') continue;

    // Skip implicit Object / Behavior parameters on behavior and custom-object functions
    if (scopeType === 'custom_behavior') {
      if (i === 0 && (p.name === 'Object' || p.type === 'object' || p.type === 'objectList')) continue;
      if (i === 1 && (p.name === 'Behavior' || p.type === 'behavior')) continue;
    } else if (scopeType === 'custom_object') {
      if (i === 0 && (p.name === 'Object' || p.type === 'object' || p.type === 'objectList')) continue;
    }

    let type = p.type || 'string';
    if (type === 'number') type = 'expression';
    else if (type === 'object') type = 'objectList';
    else if (type === 'globalvar') {
      warnings.push(
        `${ownerLabel}.${fn.name} param "${p.name}": legacy type "globalvar" mapped to MCP type "variable".`
      );
      type = 'variable';
    } else if (!VALID_MCP_PARAM_TYPES.has(type)) {
      warnings.push(
        `${ownerLabel}.${fn.name} param "${p.name}": parameter type "${type}" is not directly supported by MCP (mapped to "string"; use direct JSON import for exact fidelity).`
      );
      type = 'string';
    }

    const mapped = { name: p.name, type };
    if (p.description) mapped.label = String(p.description);
    if (p.longDescription) mapped.long_description = String(p.longDescription);
    if (p.supplementaryInformation !== undefined && p.supplementaryInformation !== '') {
      mapped.extra_info = String(p.supplementaryInformation);
    }
    if (p.optional) mapped.optional = true;
    if (p.defaultValue !== undefined && p.defaultValue !== '') {
      mapped.default_value = String(p.defaultValue);
    }
    params.push(mapped);
  }

  return params;
}

function buildFunctionDescriptor(fn, scopeType, warnings, ownerLabel) {
  const isLifecycle = Boolean(LIFECYCLE_BY_SCOPE[scopeType]?.has(fn.name));
  const { function_type, expression_type } = mapFunctionType(fn);
  const parameters = mapFunctionParameters(fn, scopeType, warnings, ownerLabel);

  const desc = {
    function_name: fn.name,
    isLifecycle,
    function_type,
    expression_type,
    full_name: fn.fullName || '',
    description: fn.description || '',
    sentence: isLifecycle ? '' : fn.sentence || '',
    group: fn.group || '',
    getter_name: fn.getterName || '',
    is_private: Boolean(fn.private),
    is_async: Boolean(fn.async),
    is_deprecated: Boolean(fn.isDeprecated),
    deprecation_message: fn.deprecationMessage || '',
    help_url: fn.helpUrl || '',
    parameters,
  };
  return desc;
}

/**
 * Format one or more GDevelop JsCode events into EventScript `js """..."""` syntax.
 */
function buildJsEventScript(events, warnings, ctxLabel) {
  const chunks = [];
  for (let i = 0; i < (events || []).length; i++) {
    const ev = events[i];
    if (!ev || ev.type !== 'BuiltinCommonInstructions::JsCode') {
      warnings.push(
        `${ctxLabel}: contains non-JsCode event (${ev?.type || 'unknown'}). Use direct JSON import for exact event trees.`
      );
      return null;
    }
    const code = normalizeInlineCode(ev.inlineCode);
    const lines = code.split('\n');
    for (const line of lines) {
      if (line.trim() === '"""') {
        warnings.push(
          `${ctxLabel}: JsCode contains a standalone """ line which conflicts with EventScript js block delimiters.`
        );
        return null;
      }
    }
    const paramObj = ev.parameterObjects ? String(ev.parameterObjects).trim() : '';
    const header = paramObj ? `js(${paramObj}) """` : 'js """';
    const indented = lines.map((l) => (l.length > 0 ? `  ${l}` : '')).join('\n');
    chunks.push(`${header}\n${indented}\n"""`);
  }
  return chunks.join('\n');
}

/**
 * Compute a minimal unique contiguous `old_string` -> `new_string` replacement edit
 * between two multi-line JavaScript strings (for compact `generate_events` `edits` updates).
 */
export function computeMinimalJsEdit(oldCode, newCode) {
  const a = normalizeInlineCode(oldCode).split('\n');
  const b = normalizeInlineCode(newCode).split('\n');

  let prefix = 0;
  const minLen = Math.min(a.length, b.length);
  while (prefix < minLen && a[prefix] === b[prefix]) prefix++;

  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  if (prefix === a.length && prefix === b.length) return null;

  // Expand context lines until `old_string` occurs strictly once in `oldCode`
  const fullOld = a.join('\n');
  let ctx = 3;
  while (ctx <= Math.max(a.length, 32)) {
    const start = Math.max(0, prefix - ctx);
    const endA = Math.min(a.length, a.length - suffix + ctx);
    const endB = Math.min(b.length, b.length - suffix + ctx);
    const oldSlice = a.slice(start, endA).join('\n');
    const newSlice = b.slice(start, endB).join('\n');

    if (oldSlice.length > 0) {
      const first = fullOld.indexOf(oldSlice);
      const last = fullOld.lastIndexOf(oldSlice);
      if (first !== -1 && first === last) {
        return { old_string: oldSlice, new_string: newSlice };
      }
    }
    if (start === 0 && endA === a.length) {
      return { old_string: fullOld, new_string: b.join('\n') };
    }
    ctx *= 2;
  }

  return { old_string: fullOld, new_string: b.join('\n') };
}

function buildChunkedJsCalls(extName, scope, fnName, label, code, paramObj, maxChunkBytes = 14000) {
  const lines = code.split('\n');
  const chunks = [];
  let current = [];
  let currentBytes = 0;

  for (const line of lines) {
    const lineBytes = Buffer.byteLength(line, 'utf8') + 1;
    if (current.length > 0 && currentBytes + lineBytes > maxChunkBytes) {
      chunks.push(current.join('\n'));
      current = [line];
      currentBytes = lineBytes;
    } else {
      current.push(line);
      currentBytes += lineBytes;
    }
  }
  if (current.length > 0) chunks.push(current.join('\n'));

  const header = paramObj ? `js(${paramObj}) """` : 'js """';
  const markers = chunks.map((_, i) => `/*__EXT_SYNC_CHUNK_${i}__*/`);
  const placeholderScript = `${header}\n${markers.map((m) => `  ${m}`).join('\n')}\n"""`;

  const calls = [
    {
      mode: 'append_placeholder',
      label: `${label} (init ${chunks.length} chunks)`,
      tool: 'generate_events',
      arguments: {
        scope,
        function_name: fnName,
        extension_names_list: extName,
        objects_list: '',
        estimated_complexity: 10,
        event_batches: [
          {
            placement_relation: 'append_to_end',
            placement_rationale: `Initialize chunked JsCode placeholder for ${label}.`,
            event_script: placeholderScript,
          },
        ],
      },
    },
  ];

  for (let i = 0; i < chunks.length; i++) {
    calls.push({
      mode: 'fill_chunk',
      label: `${label} [chunk ${i + 1}/${chunks.length}]`,
      tool: 'generate_events',
      arguments: {
        scope,
        function_name: fnName,
        extension_names_list: extName,
        objects_list: '',
        estimated_complexity: 10,
        event_batches: [
          {
            placement_relation: 'replace_event_but_keep_existing_sub_events',
            placement_target_event_id: 'event-0',
            placement_rationale: `Fill JsCode chunk ${i + 1}/${chunks.length} for ${label}.`,
            edits: [{ old_string: markers[i], new_string: chunks[i] }],
          },
        ],
      },
    });
  }

  return calls;
}

function buildEventCallsForFunction(extName, scope, newFn, oldFn, warnings, maxChunkBytes = 14000) {
  const label =
    scope.type === 'extension'
      ? `${extName}.${newFn.name}`
      : `${extName}::${scope.custom_behavior_name || scope.custom_object_name}.${newFn.name}`;

  const newEvents = newFn.events || [];
  if (newEvents.length === 0) return [];

  const oldEvents = oldFn ? oldFn.events || [] : [];
  const oldIsSingleJs =
    oldEvents.length === 1 && oldEvents[0]?.type === 'BuiltinCommonInstructions::JsCode';
  const newIsSingleJs =
    newEvents.length === 1 && newEvents[0]?.type === 'BuiltinCommonInstructions::JsCode';

  // Fast path: updating an existing single JsCode event via direct text `edits`
  if (oldFn && oldIsSingleJs && newIsSingleJs) {
    const oldCode = normalizeInlineCode(oldEvents[0].inlineCode);
    const newCode = normalizeInlineCode(newEvents[0].inlineCode);
    if (oldCode.trimEnd() === newCode.trimEnd()) return [];
    const edit = computeMinimalJsEdit(oldCode, newCode);
    if (edit) {
      return [
        {
          mode: 'edit_js',
          label,
          tool: 'generate_events',
          arguments: {
            scope,
            function_name: newFn.name,
            extension_names_list: extName,
            objects_list: '',
            estimated_complexity: 10,
            event_batches: [
              {
                placement_relation: 'replace_event_but_keep_existing_sub_events',
                placement_target_event_id: 'event-0',
                placement_rationale: `Sync JsCode body of ${label} from standalone extension JSON.`,
                edits: [edit],
              },
            ],
          },
        },
      ];
    }
  }

  // Chunk large single-JsCode functions automatically for reliable MCP transport
  if ((!oldFn || oldEvents.length === 0) && newIsSingleJs) {
    const code = normalizeInlineCode(newEvents[0].inlineCode);
    if (Buffer.byteLength(code, 'utf8') > maxChunkBytes) {
      const paramObj = newEvents[0].parameterObjects ? String(newEvents[0].parameterObjects).trim() : '';
      return buildChunkedJsCalls(extName, scope, newFn.name, label, code, paramObj, maxChunkBytes);
    }
  }

  const script = buildJsEventScript(newEvents, warnings, label);
  if (!script) return [];

  // Fresh function (or previously empty): append_to_end
  if (!oldFn || oldEvents.length === 0) {
    return [
      {
        mode: 'append',
        label,
        tool: 'generate_events',
        arguments: {
          scope,
          function_name: newFn.name,
          extension_names_list: extName,
          objects_list: '',
          estimated_complexity: 15,
          event_batches: [
            {
              placement_relation: 'append_to_end',
              placement_rationale: `Populate JsCode events for ${label}.`,
              event_script: script,
            },
          ],
        },
      },
    ];
  }

  // Replacing existing events when event count changed
  return [
    {
      mode: 'replace',
      label,
      tool: 'generate_events',
      arguments: {
        scope,
        function_name: newFn.name,
        extension_names_list: extName,
        objects_list: '',
        estimated_complexity: 15,
        event_batches: [
          {
            placement_relation: 'replace_entire_event_and_sub_events',
            placement_target_event_id: 'event-0',
            placement_rationale: `Replace events of ${label} to match standalone extension JSON.`,
            event_script: script,
          },
        ],
      },
    },
  ];
}

/**
 * Generate a complete GDevelop MCP sync plan (`structureScript`, `eventCalls`, `summary`, `warnings`).
 * If `existingExt` is provided and `options.full` is not true, only changed/new functions
 * generate `eventCalls` (while `structureScript` always ensures idempotent structural parity).
 */
export function generateMcpSyncPlan(incomingExt, existingExt = null, options = {}) {
  const full = Boolean(options.full) || !existingExt;
  const prune = Boolean(options.prune);
  const warnings = [];
  const extName = incomingExt.name;

  const diff = existingExt ? diffExtensions(existingExt, incomingExt) : null;

  const spec = {
    name: extName,
    full_name: incomingExt.fullName || extName,
    short_description: normalizeInlineCode(incomingExt.shortDescription || ''),
    description: normalizeInlineCode(incomingExt.description || ''),
    category: incomingExt.category || '',
    tags: normalizeTags(incomingExt.tags),
    author: incomingExt.author || '',
    version: incomingExt.version || '1.0.0',
    helpPath: incomingExt.helpPath || '',
    iconUrl: incomingExt.iconUrl || '',
    previewIconUrl: incomingExt.previewIconUrl || '',
    dimension: incomingExt.dimension || '',
    dependencies: (incomingExt.dependencies || []).map((d) => ({
      dependency_name: d.name,
      type: d.dependencyType || 'npm',
      export_name: d.exportName || d.name,
      version: d.version || '',
      extra_settings: d.extraSettingValues || undefined,
    })),
    globalVariables: (incomingExt.globalVariables || []).map((v) => ({
      variable_name_or_path: v.name,
      variable_type: v.type || 'string',
      value: v.value !== undefined ? String(v.value) : '',
    })),
    sceneVariables: (incomingExt.sceneVariables || []).map((v) => ({
      variable_name_or_path: v.name,
      variable_type: v.type || 'string',
      value: v.value !== undefined ? String(v.value) : '',
    })),
    freeFunctions: (incomingExt.eventsFunctions || []).map((fn) =>
      buildFunctionDescriptor(fn, 'extension', warnings, extName)
    ),
    behaviors: (incomingExt.eventsBasedBehaviors || []).map((beh) => ({
      name: beh.name,
      full_name: beh.fullName || beh.name,
      description: beh.description || '',
      object_type: beh.objectType || '',
      is_private: Boolean(beh.private),
      properties: (beh.propertyDescriptors || []).map((p) =>
        mapPropertyDescriptor(p, warnings, `${extName}::${beh.name}`)
      ),
      sharedProperties: (beh.sharedPropertyDescriptors || []).map((p) =>
        mapPropertyDescriptor(p, warnings, `${extName}::${beh.name} (shared)`)
      ),
      functions: (beh.eventsFunctions || []).map((fn) =>
        buildFunctionDescriptor(fn, 'custom_behavior', warnings, `${extName}::${beh.name}`)
      ),
    })),
    customObjects: (incomingExt.eventsBasedObjects || []).map((obj) => ({
      name: obj.name,
      full_name: obj.fullName || obj.name,
      description: obj.description || '',
      default_name: obj.defaultName || obj.name,
      is_3d: Boolean(obj.is3D),
      is_animatable: Boolean(obj.isAnimatable),
      is_text_container: Boolean(obj.isTextContainer),
      is_inner_area_following_parent_size: Boolean(obj.isInnerAreaFollowingParentSize),
      is_private: Boolean(obj.private),
      area: {
        minX: Number(obj.areaMinX ?? 0),
        minY: Number(obj.areaMinY ?? 0),
        minZ: Number(obj.areaMinZ ?? 0),
        maxX: Number(obj.areaMaxX ?? 64),
        maxY: Number(obj.areaMaxY ?? 64),
        maxZ: Number(obj.areaMaxZ ?? 64),
      },
      properties: (obj.propertyDescriptors || []).map((p) =>
        mapPropertyDescriptor(p, warnings, `${extName}::${obj.name}`)
      ),
      childObjects: (obj.objects || []).map((co) => ({
        name: co.name,
        type: co.type,
        rawJson: co,
      })),
      childInstances: obj.instances || [],
      functions: (obj.eventsFunctions || []).map((fn) =>
        buildFunctionDescriptor(fn, 'custom_object', warnings, `${extName}::${obj.name}`)
      ),
    })),
    prune,
  };

  // Build generate_events calls (diff-only when existingExt is provided and !full)
  const eventCalls = [];
  const oldFreeMap = new Map(((existingExt && existingExt.eventsFunctions) || []).map((f) => [f.name, f]));
  for (const fn of incomingExt.eventsFunctions || []) {
    const oldFn = full ? null : oldFreeMap.get(fn.name) || null;
    eventCalls.push(
      ...buildEventCallsForFunction(
        extName,
        { type: 'extension', extension_name: extName },
        fn,
        oldFn,
        warnings
      )
    );
  }

  const oldBehMap = new Map(
    ((existingExt && existingExt.eventsBasedBehaviors) || []).map((b) => [b.name, b])
  );
  for (const beh of incomingExt.eventsBasedBehaviors || []) {
    const oldBeh = full ? null : oldBehMap.get(beh.name) || null;
    const oldBehFnMap = new Map(((oldBeh && oldBeh.eventsFunctions) || []).map((f) => [f.name, f]));
    for (const fn of beh.eventsFunctions || []) {
      const oldFn = full ? null : oldBehFnMap.get(fn.name) || null;
      eventCalls.push(
        ...buildEventCallsForFunction(
          extName,
          { type: 'custom_behavior', extension_name: extName, custom_behavior_name: beh.name },
          fn,
          oldFn,
          warnings
        )
      );
    }
  }

  const oldObjMap = new Map(
    ((existingExt && existingExt.eventsBasedObjects) || []).map((o) => [o.name, o])
  );
  for (const obj of incomingExt.eventsBasedObjects || []) {
    const oldObj = full ? null : oldObjMap.get(obj.name) || null;
    const oldObjFnMap = new Map(((oldObj && oldObj.eventsFunctions) || []).map((f) => [f.name, f]));
    for (const fn of obj.eventsFunctions || []) {
      const oldFn = full ? null : oldObjFnMap.get(fn.name) || null;
      eventCalls.push(
        ...buildEventCallsForFunction(
          extName,
          { type: 'custom_object', extension_name: extName, custom_object_name: obj.name },
          fn,
          oldFn,
          warnings
        )
      );
    }
  }

  const structureScript = buildStructureRunScript(spec);

  return {
    extensionName: extName,
    version: spec.version,
    mode: full ? 'full' : 'incremental',
    identical: Boolean(diff && diff.identical),
    diff,
    structureScript,
    eventCalls,
    warnings,
    summary: {
      extensionName: extName,
      version: spec.version,
      mode: full ? 'full' : 'incremental',
      freeFunctions: spec.freeFunctions.length,
      behaviors: spec.behaviors.length,
      customObjects: spec.customObjects.length,
      eventCallsCount: eventCalls.length,
      warningsCount: warnings.length,
    },
  };
}

/**
 * Emit a self-contained, idempotent GDevelop MCP `run_script` body that synchronizes
 * the extension's full structure (metadata, dependencies, variables, behaviors,
 * custom objects, and all function declarations & parameters).
 */
function buildStructureRunScript(spec) {
  const serializedSpec = JSON.stringify(spec);
  return `// Auto-generated by extension-importer (GDevelop MCP run_script payload)
// Extension: ${spec.name} v${spec.version}
const SPEC = ${serializedSpec};

const log = [];
let extExisted = false;
let currentExt = null;

const extNamesRes = await read_game_project_json({ path: 'extensions[*].extensionName' });
const installedNames = Array.isArray(extNamesRes && extNamesRes.result) ? extNamesRes.result : [];
if (installedNames.includes(SPEC.name)) {
  extExisted = true;
  currentExt = await inspect_extension({ extension_name: SPEC.name });
  log.push('Found existing extension: ' + SPEC.name);
} else {
  const created = await create_extension({
    extension_name: SPEC.name,
    full_name: SPEC.full_name,
    short_description: SPEC.short_description,
    description: SPEC.description,
    category: SPEC.category,
    tags: SPEC.tags,
    author: SPEC.author,
  });
  log.push('Created extension: ' + created.extensionName);
}

// 1. Sync extension properties & dependencies
const propUpdates = [
  { property_name: 'fullName', new_value: SPEC.full_name },
  { property_name: 'shortDescription', new_value: SPEC.short_description },
  { property_name: 'description', new_value: SPEC.description },
  { property_name: 'category', new_value: SPEC.category },
  { property_name: 'tags', new_value: SPEC.tags },
  { property_name: 'version', new_value: SPEC.version },
  { property_name: 'author', new_value: SPEC.author },
];
if (SPEC.helpPath) propUpdates.push({ property_name: 'helpPath', new_value: SPEC.helpPath });
if (SPEC.iconUrl) propUpdates.push({ property_name: 'iconUrl', new_value: SPEC.iconUrl });
if (SPEC.previewIconUrl) propUpdates.push({ property_name: 'previewIconUrl', new_value: SPEC.previewIconUrl });
if (SPEC.dimension) propUpdates.push({ property_name: 'dimension', new_value: SPEC.dimension });

await change_extension_properties({
  extension_name: SPEC.name,
  changed_properties: propUpdates,
  ...(SPEC.dependencies.length > 0 ? { changed_dependencies: SPEC.dependencies } : {}),
});

// 2. Sync extension variables
if (SPEC.globalVariables.length > 0) {
  await add_or_edit_variable({
    scope: { type: 'extension', extension_name: SPEC.name },
    variable_scope: 'global',
    variables: SPEC.globalVariables,
  });
}
if (SPEC.sceneVariables.length > 0) {
  await add_or_edit_variable({
    scope: { type: 'extension', extension_name: SPEC.name },
    variable_scope: 'scene',
    variables: SPEC.sceneVariables,
  });
}

async function syncFunctions(scope, desiredFns, existingFnNames) {
  const existingSet = new Set(existingFnNames || []);
  const desiredSet = new Set(desiredFns.map((f) => f.function_name));

  for (const fn of desiredFns) {
    if (!existingSet.has(fn.function_name)) {
      const createArgs = {
        scope,
        function_name: fn.function_name,
        function_type: fn.function_type,
      };
      if (fn.expression_type) createArgs.expression_type = fn.expression_type;
      if (fn.full_name) createArgs.full_name = fn.full_name;
      if (fn.description) createArgs.description = fn.description;
      if (fn.sentence) createArgs.sentence = fn.sentence;
      if (fn.group) createArgs.group = fn.group;
      if (fn.getter_name) createArgs.getter_name = fn.getter_name;
      if (fn.is_private) createArgs.is_private = true;
      if (fn.is_async) createArgs.is_async = true;
      if (fn.parameters.length > 0) createArgs.parameters = fn.parameters;
      const res = await create_custom_function(createArgs);
      if (!res.success) throw new Error('create_custom_function(' + fn.function_name + ') failed: ' + res.message);
      log.push('Created function: ' + fn.function_name);
    } else {
      const settings = [
        { setting_name: 'fullName', new_value: fn.full_name },
        { setting_name: 'description', new_value: fn.description },
        { setting_name: 'group', new_value: fn.group },
        { setting_name: 'isPrivate', new_value: String(fn.is_private) },
        { setting_name: 'isAsync', new_value: String(fn.is_async) },
      ];
      if (!fn.isLifecycle) {
        settings.push({ setting_name: 'sentence', new_value: fn.sentence });
        settings.push({ setting_name: 'functionType', new_value: fn.function_type });
        if (fn.expression_type) {
          settings.push({ setting_name: 'expressionType', new_value: fn.expression_type });
        }
        if (fn.getter_name) {
          settings.push({ setting_name: 'getterName', new_value: fn.getter_name });
        }
      }
      if (fn.is_deprecated) {
        settings.push({ setting_name: 'isDeprecated', new_value: 'true' });
        if (fn.deprecation_message) {
          settings.push({ setting_name: 'deprecationMessage', new_value: fn.deprecation_message });
        }
      }

      const inspectFnArgs = {
        extension_name: SPEC.name,
        function_name: fn.function_name,
        ...(scope.custom_behavior_name ? { custom_behavior_name: scope.custom_behavior_name } : {}),
        ...(scope.custom_object_name ? { custom_object_name: scope.custom_object_name } : {}),
      };
      const existingFnDetail = await inspect_extension(inspectFnArgs);
      const existingParams = ((existingFnDetail && existingFnDetail.parameters) || [])
        .filter((p) => !p.isImplicit)
        .map((p) => p.name);
      const desiredParamNames = new Set(fn.parameters.map((p) => p.name));

      const changedParams = fn.parameters.map((p, idx) => ({
        parameter_name: p.name,
        type: p.type,
        ...(p.label !== undefined ? { label: p.label } : {}),
        ...(p.long_description !== undefined ? { long_description: p.long_description } : {}),
        ...(p.extra_info !== undefined ? { extra_info: p.extra_info } : {}),
        optional: Boolean(p.optional),
        default_value: p.default_value || '',
        new_index: idx,
      }));
      for (const oldParam of existingParams) {
        if (!desiredParamNames.has(oldParam)) {
          changedParams.push({ parameter_name: oldParam, delete_this_parameter: true });
        }
      }

      await change_custom_function({
        scope,
        function_name: fn.function_name,
        changed_settings: settings,
        ...(!fn.isLifecycle && fn.function_type !== 'ActionWithOperator' && changedParams.length > 0
          ? { changed_parameters: changedParams }
          : {}),
      });
    }
  }

  if (SPEC.prune) {
    for (const oldName of existingSet) {
      if (!desiredSet.has(oldName)) {
        await change_custom_function({
          scope,
          function_name: oldName,
          delete_this_function: true,
        });
        log.push('Pruned function: ' + oldName);
      }
    }
  }
}

// 3. Sync free functions
const existingFreeFns = ((currentExt && currentExt.freeFunctions) || []).map((f) => f.functionName);
await syncFunctions({ type: 'extension', extension_name: SPEC.name }, SPEC.freeFunctions, existingFreeFns);

// 4. Sync custom behaviors
const existingBehaviors = new Set(
  ((currentExt && currentExt.customBehaviors) || []).map((b) => b.behaviorName)
);
for (const beh of SPEC.behaviors) {
  let existingBehFns = [];
  if (!existingBehaviors.has(beh.name)) {
    const res = await create_custom_behavior({
      extension_name: SPEC.name,
      custom_behavior_name: beh.name,
      full_name: beh.full_name,
      description: beh.description,
      object_type: beh.object_type,
      is_private: beh.is_private,
    });
    if (!res.success) throw new Error('create_custom_behavior(' + beh.name + ') failed: ' + res.message);
    log.push('Created behavior: ' + beh.name);
  } else {
    const bInfo = await inspect_extension({ extension_name: SPEC.name, custom_behavior_name: beh.name });
    existingBehFns = ((bInfo && bInfo.functions) || []).map((f) => f.functionName);
  }

  await change_custom_behavior({
    extension_name: SPEC.name,
    custom_behavior_name: beh.name,
    changed_settings: [
      { setting_name: 'fullName', new_value: beh.full_name },
      { setting_name: 'description', new_value: beh.description },
      { setting_name: 'objectType', new_value: beh.object_type },
      { setting_name: 'isPrivate', new_value: String(beh.is_private) },
    ],
    ...(beh.properties.length > 0 ? { changed_properties: beh.properties } : {}),
    ...(beh.sharedProperties.length > 0 ? { changed_shared_properties: beh.sharedProperties } : {}),
  });

  await syncFunctions(
    { type: 'custom_behavior', extension_name: SPEC.name, custom_behavior_name: beh.name },
    beh.functions,
    existingBehFns
  );
}

// 5. Sync custom objects
const existingObjects = new Set(
  ((currentExt && currentExt.customObjects) || []).map((o) => o.objectName)
);
for (const obj of SPEC.customObjects) {
  let existingObjFns = [];
  if (!existingObjects.has(obj.name)) {
    const res = await create_custom_object({
      extension_name: SPEC.name,
      custom_object_name: obj.name,
      full_name: obj.full_name,
      description: obj.description,
      default_name: obj.default_name,
      is_3d: obj.is_3d,
      is_animatable: obj.is_animatable,
      is_text_container: obj.is_text_container,
      is_inner_area_following_parent_size: obj.is_inner_area_following_parent_size,
      is_private: obj.is_private,
      area: obj.area,
    });
    if (!res.success) throw new Error('create_custom_object(' + obj.name + ') failed: ' + res.message);
    log.push('Created custom object: ' + obj.name);
  } else {
    const oInfo = await inspect_extension({ extension_name: SPEC.name, custom_object_name: obj.name });
    existingObjFns = ((oInfo && oInfo.functions) || []).map((f) => f.functionName);
  }

  await change_custom_object({
    extension_name: SPEC.name,
    custom_object_name: obj.name,
    changed_settings: [
      { setting_name: 'fullName', new_value: obj.full_name },
      { setting_name: 'description', new_value: obj.description },
      { setting_name: 'defaultName', new_value: obj.default_name },
      { setting_name: 'isRenderedIn3D', new_value: String(obj.is_3d) },
      { setting_name: 'isAnimatable', new_value: String(obj.is_animatable) },
      { setting_name: 'isTextContainer', new_value: String(obj.is_text_container) },
      { setting_name: 'isInnerAreaFollowingParentSize', new_value: String(obj.is_inner_area_following_parent_size) },
      { setting_name: 'isPrivate', new_value: String(obj.is_private) },
      { setting_name: 'areaMinX', new_value: String(obj.area.minX) },
      { setting_name: 'areaMinY', new_value: String(obj.area.minY) },
      { setting_name: 'areaMinZ', new_value: String(obj.area.minZ) },
      { setting_name: 'areaMaxX', new_value: String(obj.area.maxX) },
      { setting_name: 'areaMaxY', new_value: String(obj.area.maxY) },
      { setting_name: 'areaMaxZ', new_value: String(obj.area.maxZ) },
    ],
    ...(obj.properties.length > 0 ? { changed_properties: obj.properties } : {}),
  });

  // Sync default-variant child objects
  const variantScope = {
    type: 'custom_object_variant',
    extension_name: SPEC.name,
    custom_object_name: obj.name,
    variant_name: '',
  };
  for (const child of obj.childObjects) {
    await create_or_replace_object({
      scope: variantScope,
      object_type: child.type,
      object_name: child.name,
    });
    await change_object_properties_effects({
      scope: variantScope,
      object_name: child.name,
      raw_json: JSON.stringify(child.rawJson),
    });
  }

  await syncFunctions(
    { type: 'custom_object', extension_name: SPEC.name, custom_object_name: obj.name },
    obj.functions,
    existingObjFns
  );
}

return {
  extensionName: SPEC.name,
  version: SPEC.version,
  existed: extExisted,
  actions: log,
};
`;
}
