/**
 * Builds a clean, JSON-only ZIP pack of all ready-to-import GDevelop extensions
 * for non-coder users (no source scripts, tests, or developer tooling).
 *
 * Usage:
 *   node tools/build-release-pack.mjs [outputZipPath]
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const outZip = path.resolve(root, process.argv[2] || 'Twillion-GDevelop-Extensions-JSON-Pack.zip');

const EXTENSION_FILES = [
  // Animation (3)
  ['Animation/ExternalSkeletalAnimator3D/ExternalSkeletalAnimator3D.json', 'Animation/ExternalSkeletalAnimator3D.json'],
  ['Animation/FacePerformance3D/FacePerformance3D.json', 'Animation/FacePerformance3D.json'],
  ['Animation/ProceduralMannequin3D/ProceduralMannequin3D.json', 'Animation/ProceduralMannequin3D.json'],

  // Cameras (3)
  ['Cameras/CameraTweens3d/CameraTweens3D.json', 'Cameras/CameraTweens3D.json'],
  ['Cameras/InGameCamera3D/InGameCamera3D.json', 'Cameras/InGameCamera3D.json'],
  ['Cameras/Tween3D/Tween3D.json', 'Cameras/Tween3D.json'],

  // Effects (6)
  ['Effects/3d CRT PLUS/3DCRTplus.json', 'Effects/3DCRTplus.json'],
  ['Effects/CinematicPostFX3D/CinematicPostFX3D.json', 'Effects/CinematicPostFX3D.json'],
  ['Effects/ClusteredDetail/ClusteredDetail.json', 'Effects/ClusteredDetail.json'],
  ['Effects/GraphicBlack3D/GraphicBlack3D.json', 'Effects/GraphicBlack3D.json'],
  ['Effects/Outline3D/Outline3D.json', 'Effects/Outline3D.json'],
  ['Effects/WeatherFX2D/WeatherFX2D.json', 'Effects/WeatherFX2D.json'],

  // Lighting (1)
  ['Lighting/AdvancedLighting3D/AdvancedLighting3D.json', 'Lighting/AdvancedLighting3D.json'],

  // Materials — Core + Legacy (3)
  ['Materials/MaterialMaster/Material3DCore.json', 'Materials/Material3DCore.json'],
  ['Materials/AnimatedPBR3D/AnimatedPBR3D.json', 'Materials/Legacy/AnimatedPBR3D.json'],
  ['Materials/CelShader3D/CelShader3D.json', 'Materials/Legacy/CelShader3D.json'],

  // Materials — MaterialMaster 19 Add-ons
  ['Materials/MaterialMaster/sub_extensions/MaterialAnimated3D/MaterialAnimated3D.json', 'Materials/Material3D_Addons/MaterialAnimated3D.json'],
  ['Materials/MaterialMaster/sub_extensions/MaterialBRDF3D/MaterialBRDF3D.json', 'Materials/Material3D_Addons/MaterialBRDF3D.json'],
  ['Materials/MaterialMaster/sub_extensions/MaterialDecalDamage3D/MaterialDecalDamage3D.json', 'Materials/Material3D_Addons/MaterialDecalDamage3D.json'],
  ['Materials/MaterialMaster/sub_extensions/MaterialDissolve3D/MaterialDissolve3D.json', 'Materials/Material3D_Addons/MaterialDissolve3D.json'],
  ['Materials/MaterialMaster/sub_extensions/MaterialDistortion3D/MaterialDistortion3D.json', 'Materials/Material3D_Addons/MaterialDistortion3D.json'],
  ['Materials/MaterialMaster/sub_extensions/MaterialEmissivePulse3D/MaterialEmissivePulse3D.json', 'Materials/Material3D_Addons/MaterialEmissivePulse3D.json'],
  ['Materials/MaterialMaster/sub_extensions/MaterialHologram3D/MaterialHologram3D.json', 'Materials/Material3D_Addons/MaterialHologram3D.json'],
  ['Materials/MaterialMaster/sub_extensions/MaterialMatcap3D/MaterialMatcap3D.json', 'Materials/Material3D_Addons/MaterialMatcap3D.json'],
  ['Materials/MaterialMaster/sub_extensions/MaterialPatterns3D/MaterialPatterns3D.json', 'Materials/Material3D_Addons/MaterialPatterns3D.json'],
  ['Materials/MaterialMaster/sub_extensions/MaterialPhysical3D/MaterialPhysical3D.json', 'Materials/Material3D_Addons/MaterialPhysical3D.json'],
  ['Materials/MaterialMaster/sub_extensions/MaterialPosterize3D/MaterialPosterize3D.json', 'Materials/Material3D_Addons/MaterialPosterize3D.json'],
  ['Materials/MaterialMaster/sub_extensions/MaterialRetroPSX3D/MaterialRetroPSX3D.json', 'Materials/Material3D_Addons/MaterialRetroPSX3D.json'],
  ['Materials/MaterialMaster/sub_extensions/MaterialRimGlow3D/MaterialRimGlow3D.json', 'Materials/Material3D_Addons/MaterialRimGlow3D.json'],
  ['Materials/MaterialMaster/sub_extensions/MaterialSpecularAA3D/MaterialSpecularAA3D.json', 'Materials/Material3D_Addons/MaterialSpecularAA3D.json'],
  ['Materials/MaterialMaster/sub_extensions/MaterialSubsurface3D/MaterialSubsurface3D.json', 'Materials/Material3D_Addons/MaterialSubsurface3D.json'],
  ['Materials/MaterialMaster/sub_extensions/MaterialTextureMaps3D/MaterialTextureMaps3D.json', 'Materials/Material3D_Addons/MaterialTextureMaps3D.json'],
  ['Materials/MaterialMaster/sub_extensions/MaterialToonRamp3D/MaterialToonRamp3D.json', 'Materials/Material3D_Addons/MaterialToonRamp3D.json'],
  ['Materials/MaterialMaster/sub_extensions/MaterialTriplanar3D/MaterialTriplanar3D.json', 'Materials/Material3D_Addons/MaterialTriplanar3D.json'],
  ['Materials/MaterialMaster/sub_extensions/MaterialWetness3D/MaterialWetness3D.json', 'Materials/Material3D_Addons/MaterialWetness3D.json'],

  // Meshes (3)
  ['Meshes/AutoMeshLOD3D/AutoMeshLOD3D.json', 'Meshes/AutoMeshLOD3D.json'],
  ['Meshes/MeshDamage3D/MeshDamage3D.json', 'Meshes/MeshDamage3D.json'],
  ['Meshes/MeshDeformation/MeshDeformation.json', 'Meshes/MeshDeformation.json'],

  // Standalone Published (2)
  ['published/extensions/ExtrudedSprite3D.json', 'Standalone/ExtrudedSprite3D.json'],
  ['published/extensions/YAxisPhysicsCharacter3D.json', 'Standalone/YAxisPhysicsCharacter3D.json'],
];

const HOW_TO_INSTALL = `Twillion's GDevelop Extensions — How to Install
=============================================

1. Extract this ZIP anywhere on your computer.
2. Open your project in GDevelop 5.
3. Go to: Project Manager -> Extensions -> Create or search for new extensions -> Import an extension.
4. Pick any .json file from the folders here.
5. If updating an existing extension, confirm replacing it and restart Preview.

Notes for Materials:
- Start with Materials/Material3DCore.json, then import only the add-ons you want
  from Materials/Material3D_Addons/ and attach them as Behaviors to the same 3D object.
- Materials/Legacy/ contains older standalone material extensions kept for compatibility.

Docs & source: https://github.com/Twillion/GDevelop_Extensions
`;

const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-ext-pack-'));

try {
  for (const [srcRel, destRel] of EXTENSION_FILES) {
    const srcAbs = path.join(root, srcRel);
    if (!fs.existsSync(srcAbs)) {
      throw new Error(`Missing extension JSON: ${srcRel}`);
    }
    const raw = fs.readFileSync(srcAbs, 'utf8');
    JSON.parse(raw); // Validate JSON before packaging

    const destAbs = path.join(stageDir, destRel);
    fs.mkdirSync(path.dirname(destAbs), { recursive: true });
    fs.copyFileSync(srcAbs, destAbs);
  }

  fs.writeFileSync(path.join(stageDir, 'HOW-TO-INSTALL.txt'), HOW_TO_INSTALL, 'utf8');

  if (fs.existsSync(outZip)) {
    fs.unlinkSync(outZip);
  }

  if (process.platform === 'win32') {
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `Compress-Archive -Path '${path.join(stageDir, '*')}' -DestinationPath '${outZip}' -Force`,
      ],
      { stdio: 'inherit' }
    );
  } else {
    execFileSync('zip', ['-r', '-q', outZip, '.'], { cwd: stageDir, stdio: 'inherit' });
  }

  const sizeMB = (fs.statSync(outZip).size / (1024 * 1024)).toFixed(2);
  console.log(`Packaged ${EXTENSION_FILES.length} extension JSONs + HOW-TO-INSTALL.txt -> ${outZip} (${sizeMB} MB)`);
} finally {
  fs.rmSync(stageDir, { recursive: true, force: true });
}
