// Phase 0 test scenes, per docs/RENDERER-MODERNIZATION-PLAN.md section 0.2.
// Runs in the browser. Node drives it through harness.mjs.
//
// Scenes 2 and 4 are built. Scenes 1 and 3 are NOT — they gate Phase 8 (Radiance Cascades), which
// is on hold, and a stub that rendered something plausible would be worse than an honest absence
// because a gate would appear to have been evaluated.

(function () {
  var state = { renderer: null, scene: null, camera: null, size: 0, timer: null, config: null,
                composer: null, postFx: null, postFxPass: null, frame: 0 };

  /* ===================================================== The composer render path (Phase 7) ====
   *
   * GDevelop does not render a 3D layer straight to the canvas. It builds
   *
   *     EffectComposer(renderer) -> RenderPass -> [SMAAPass] -> OutputPass
   *
   * and CinematicPostFX3D inserts itself into that chain. Phase 7 asks whether multisampling the
   * composer's ping-pong targets is worth it, so the measurement has to happen in that chain: MSAA
   * on a render target and MSAA on the default framebuffer are different mechanisms, and the
   * canvas one is not available to a layer that is being post-processed at all.
   *
   * The canvas path is kept as the default so every number recorded before Phase 7 still comes out
   * of the same code. Composer-path configurations are compared against a composer-path reference,
   * never against a canvas-path one — OutputPass's tone mapping and colour conversion are a
   * systematic difference, and differencing across it would be measuring the chain, not the AA.
   */

  /**
   * Set the sample count on both ping-pong targets.
   *
   * The dispose-then-assign order is the load-bearing part and it mirrors
   * CinematicPostFX3D.ensureComposerDepth: three only runs setupRenderTarget when
   * __webglFramebuffer is undefined, so assigning `samples` to a target whose framebuffer already
   * exists is silently a no-op. Disposing first is what makes the assignment take effect.
   *
   * Both targets, because RenderPass has needsSwap=false and the passes after it swap: rt1 and rt2
   * alternate as the scene buffer from frame to frame, so multisampling one of them would sample
   * every other frame.
   */
  function applyComposerSamples(composer, samples) {
    var targets = [composer.renderTarget1, composer.renderTarget2];
    for (var i = 0; i < targets.length; i++) {
      var rt = targets[i];
      if (!rt || (rt.samples | 0) === samples) continue;
      rt.dispose();
      rt.samples = samples;
      // A multisampled depth attachment resolves through blitFramebuffer, which is only defined
      // when the read and draw depth formats match. See CinematicPostFX3D for the full note.
      if (samples > 0) rt.stencilBuffer = false;
    }
  }

  /**
   * Insert CinematicPostFX3D's own pass into the chain, the way GDevelop does.
   *
   * GDevelop calls layerRenderer.addPostProcessingPass(pass), which splices it in before SMAA and
   * OutputPass. That ordering is reproduced here rather than approximated, because GTAO and SSR
   * read the scene buffer's DEPTH TEXTURE and both the depth attachment and the position in the
   * chain decide what they see.
   *
   * The pass is the shipped CinematicPostFXPass driven through a stub layer renderer. Two of its
   * guards need satisfying and neither is a behaviour change: `activeBehavior` must be truthy for
   * the pass to do anything (in a game it is the behavior instance that switched the effect on),
   * and `_layerRenderer` supplies the camera and group. Everything measured — the GTAO slice
   * search, the SSR raymarch, the compositing — is the extension's own code.
   */
  function attachPostFx(renderer, composer, built, settings) {
    if (typeof gdjs === 'undefined' || !gdjs.__cinematicPostFX3D) {
      throw new Error('CinematicPostFX3D runtime is not loaded in the bench page');
    }
    var api = gdjs.__cinematicPostFX3D;
    var pipeline = new api.PostProcessorPipeline(renderer);
    // The spike knobs live on the pipeline, not in settings: nothing in the extension's properties
    // sets them and they are deliberately not user-facing. Routed by name so a typo lands in
    // settings and is visibly ignored, rather than being silently written onto the pipeline.
    var PIPELINE_KNOBS = { gtaoNoiseMode: true, msaaSamples: true, gtaoBlurPasses: true };
    var keys = Object.keys(settings);
    for (var k = 0; k < keys.length; k++) {
      var key = keys[k];
      if (PIPELINE_KNOBS[key]) pipeline[key] = settings[key];
      else pipeline.settings[key] = settings[key];
    }
    // Truthy marker only; the pass refuses to run without one.
    pipeline.activeBehavior = { __bench: true };

    var pass = new api.CinematicPostFXPass(pipeline);
    pass._layerRenderer = {
      getThreeEffectComposer: function () { return composer; },
      getThreeCamera: function () { return built.camera; },
      getThreeGroup: function () { return built.scene; },
    };
    // GTAO, SSR, DOF and motion blur all read depth; without this they silently read 0.0.
    pipeline.ensureComposerDepth(composer);
    return { pipeline: pipeline, pass: pass };
  }

  /**
   * What the driver ACTUALLY allocated, read off the bound framebuffer.
   *
   * `renderTarget.samples` reports what was requested. Plan §7 is explicit that this distinction is
   * the whole point: a configuration that quietly fell back to single-sampling would produce a
   * "MSAA does not help" result that is really "MSAA was never on".
   *
   * BOTH targets are inspected, and the answer is the count on whichever one the chain actually
   * rendered into. RenderPass writes to readBuffer, not writeBuffer, so after a single frame it is
   * renderTarget2 that has a framebuffer and renderTarget1 may have none at all — probing only
   * renderTarget1 reports 0 for a perfectly multisampled chain. (That is not hypothetical: this
   * function did exactly that, and the runner's own sample-count gate is what caught it.)
   */
  function allocatedSamples(renderer, composer) {
    var gl = renderer.getContext();
    var targets = [composer.renderTarget1, composer.renderTarget2];
    var best = 0;
    for (var i = 0; i < targets.length; i++) {
      var props = targets[i] ? renderer.properties.get(targets[i]) : null;
      var fbo = props && props.__webglMultisampledFramebuffer;
      if (!fbo) continue;
      renderer.state.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      var n = gl.getParameter(gl.SAMPLES);
      if (n > best) best = n;
    }
    renderer.state.bindFramebuffer(gl.FRAMEBUFFER, null);
    renderer.setRenderTarget(null);
    return best;
  }

  /**
   * A high-frequency normal map WITH MIPMAPS, which is the whole point.
   *
   * An earlier attempt used NEAREST-filtered noise with mipmaps off. That is not a surface: every
   * texel's normal is independent, so dot(dndu,dndu) is enormous everywhere and the T&K kernel
   * pins to its kappa clamp at every filter width, which makes it impossible to distinguish a good
   * filter from a bad one. Mipmapped detail is the realistic case: minification averages most
   * variance away, and what survives to the pixel is exactly what the technique can act on.
   */
  function makeNormalMap(THREE, size) {
    var data = new Uint8Array(size * size * 4);
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        var i = (y * size + x) * 4;
        // Layered coherent detail rather than noise: a surface with structure at several scales.
        var nx = Math.sin(x * 0.30) * 0.45 + Math.sin((x + y) * 0.11) * 0.30 + Math.sin(x * 0.03) * 0.20;
        var ny = Math.cos(y * 0.30) * 0.45 + Math.cos((x - y) * 0.11) * 0.30 + Math.cos(y * 0.03) * 0.20;
        data[i] = 128 + Math.round(Math.max(-1, Math.min(1, nx)) * 127);
        data[i + 1] = 128 + Math.round(Math.max(-1, Math.min(1, ny)) * 127);
        data[i + 2] = 255;
        data[i + 3] = 255;
      }
    }
    var tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }

  /** Scene 2 — rough-metal sphere array, orbiting camera. The specular aliasing reference. */
  function buildSphereArray(THREE, options) {
    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0x101014);

    var key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(4, 6, 5);
    scene.add(key);
    var fill = new THREE.DirectionalLight(0x88aaff, 0.5);
    fill.position.set(-5, -2, 3);
    scene.add(fill);
    scene.add(new THREE.AmbientLight(0xffffff, 0.12));

    var normalMap = makeNormalMap(THREE, 512);
    var geometry = new THREE.SphereGeometry(0.42, 48, 48);
    var materials = [];

    // A 4x4 grid sweeping roughness. Low roughness is where specular aliasing is worst, so the
    // sweep has to reach down to near-mirror or the scene never exercises the failure case.
    for (var gy = 0; gy < 4; gy++) {
      for (var gx = 0; gx < 4; gx++) {
        var roughness = 0.04 + (gx + gy * 4) * (0.46 / 15);
        var mat = new THREE.MeshStandardMaterial({
          color: 0xc8ccd4, metalness: 1.0, roughness: roughness,
          normalMap: normalMap,
        });
        mat.normalScale = new THREE.Vector2(0.85, 0.85);
        materials.push(mat);
        var mesh = new THREE.Mesh(geometry, mat);
        mesh.position.set((gx - 1.5) * 1.05, (gy - 1.5) * 1.05, 0);
        scene.add(mesh);
      }
    }

    if (options.specularAA && gdjs.__m3dSpecularAA) {
      for (var i = 0; i < materials.length; i++) {
        gdjs.__m3dSpecularAA.applyToMaterial(materials[i], {
          enabled: true,
          sigma2: options.sigma2 !== undefined ? options.sigma2 : 0.15,
          kappa: options.kappa !== undefined ? options.kappa : 0.18,
          geometricFloor: !!options.geometricFloor,
        });
      }
    }

    var camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    return { scene: scene, camera: camera, materials: materials };
  }

  /* ======================================================= Scene 4 — alpha-tested foliage ====
   *
   * Plan §0.2: "the material-aliasing case Tardif identified as forcing him temporal. Included so
   * the plan does not pretend that problem is solved."
   *
   * WHY THIS SCENE IS SHAPED THE WAY IT IS. It has to contain two kinds of edge that behave
   * DIFFERENTLY under multisampling, or Phase 7 cannot tell them apart:
   *
   *   - GEOMETRIC edges (the fence slats). MSAA resolves these: coverage is computed per sample.
   *   - ALPHA-TESTED edges (the leaves). MSAA does NOT resolve these on its own. The fragment
   *     shader runs once per pixel and either discards or does not, so every sample in the pixel
   *     gets the same answer. Only alpha-to-coverage changes that.
   *
   * A scene with only one kind would make MSAA look like a total win or a total loss, and both
   * readings would be wrong. Keeping both means the measurement can say "fixes silhouettes, does
   * nothing for cutouts", which is the actual answer Phase 7 needs to record.
   *
   * MIPMAPS ARE ON, deliberately. Minified alpha-tested foliage thins and dissolves as the mip
   * chain averages coverage into the alpha channel, and that dissolve is a large part of what makes
   * foliage shimmer in motion. Turning mipmaps off would remove the artefact being measured.
   */

  /** Procedural leaf atlas: hard alpha edges, many small leaves rather than a few large ones. */
  function makeLeafAtlas(THREE, size) {
    var data = new Uint8Array(size * size * 4);
    var seed = 20260914;
    var rand = function () { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

    // A handful of ellipses per tile. Edge length per pixel is what aliases, so many small leaves
    // are a harsher and more realistic test than one big one.
    var leaves = [];
    for (var l = 0; l < 26; l++) {
      leaves.push({
        cx: rand() * size, cy: rand() * size,
        rx: size * (0.04 + rand() * 0.07), ry: size * (0.02 + rand() * 0.04),
        rot: rand() * Math.PI, shade: 0.55 + rand() * 0.45,
      });
    }

    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        var i = (y * size + x) * 4;
        var inside = 0, shade = 1;
        for (var k = 0; k < leaves.length; k++) {
          var L = leaves[k];
          // Wrap in both axes so the atlas tiles without a seam of bare alpha.
          var dx = x - L.cx, dy = y - L.cy;
          if (dx > size / 2) dx -= size; if (dx < -size / 2) dx += size;
          if (dy > size / 2) dy -= size; if (dy < -size / 2) dy += size;
          var c = Math.cos(L.rot), sn = Math.sin(L.rot);
          var u = (dx * c + dy * sn) / L.rx, v = (-dx * sn + dy * c) / L.ry;
          if (u * u + v * v <= 1.0) { inside = 1; shade = L.shade; break; }
        }
        // A central vein: a thin hole through each leaf, which adds sub-pixel alpha detail.
        data[i] = Math.round(40 * shade);
        data[i + 1] = Math.round(150 * shade);
        data[i + 2] = Math.round(55 * shade);
        data[i + 3] = inside ? 255 : 0;
      }
    }
    var tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }

  function buildFoliage(THREE, options) {
    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0x8fb6d9);

    var sun = new THREE.DirectionalLight(0xfff3e0, 2.6);
    sun.position.set(5, 9, 4);
    scene.add(sun);
    scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x2e2a20, 0.55));

    var ground = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.MeshStandardMaterial({ color: 0x4a5d34, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.01;
    scene.add(ground);

    var leafTexture = makeLeafAtlas(THREE, 256);
    var materials = [];

    // ALPHA TEST, not blending: no sorting, no order dependence, a hard binary edge per pixel.
    // That hard edge is exactly the thing that aliases and the thing MSAA alone cannot fix.
    var leafMaterial = new THREE.MeshStandardMaterial({
      map: leafTexture, alphaMap: leafTexture,
      alphaTest: options.alphaTest !== undefined ? options.alphaTest : 0.5,
      transparent: false, side: THREE.DoubleSide, roughness: 0.85, metalness: 0.0,
    });
    materials.push(leafMaterial);

    var seed = 4242;
    var rand = function () { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

    // Crossed quads, the standard foliage card. Three per bush at 60 degrees so there is always a
    // near-edge-on card somewhere in view - the worst case for alpha-test stability.
    // noFoliage builds the same scene WITHOUT the leaf cards: ground, slats and lighting only.
    // It is the control that attributes the scene's aliasing to the alpha-tested foliage rather
    // than to the geometry, which is the property that makes this scene worth having.
    var quad = new THREE.PlaneGeometry(1, 1);
    for (var b = 0; b < (options.noFoliage ? 0 : 90); b++) {
      var bx = (rand() - 0.5) * 34;
      var bz = -2 - rand() * 34;
      var scale = 0.7 + rand() * 1.5;
      for (var c2 = 0; c2 < 3; c2++) {
        var card = new THREE.Mesh(quad, leafMaterial);
        card.position.set(bx, scale * 0.5, bz);
        card.rotation.y = (c2 / 3) * Math.PI + rand() * 0.3;
        card.scale.set(scale, scale, scale);
        scene.add(card);
      }
    }

    // Thin geometric slats. These are the control: MSAA SHOULD fix these, and if a measurement
    // shows no improvement on them either, the multisampling is not working at all rather than
    // merely failing on cutouts.
    var slatGeometry = new THREE.BoxGeometry(0.06, 1.3, 0.06);
    var slatMaterial = new THREE.MeshStandardMaterial({ color: 0x9a8c72, roughness: 0.7 });
    materials.push(slatMaterial);
    for (var f = 0; f < 60; f++) {
      var slat = new THREE.Mesh(slatGeometry, slatMaterial);
      slat.position.set(-16 + f * 0.55, 0.65, -6.5);
      scene.add(slat);
    }

    if (options.specularAA && gdjs.__m3dSpecularAA) {
      for (var m = 0; m < materials.length; m++) {
        gdjs.__m3dSpecularAA.applyToMaterial(materials[m], {
          enabled: true,
          sigma2: options.sigma2 !== undefined ? options.sigma2 : 0.02,
          kappa: options.kappa !== undefined ? options.kappa : 0.18,
          geometricFloor: !!options.geometricFloor,
        });
      }
    }

    var camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
    return { scene: scene, camera: camera, materials: materials };
  }

  /* ================================================================ Scene 1 — Cornell-ish box ==
   *
   * Plan §0.2: "flat-shaded, strong coloured bounce. GI reference." §0.3 differences a path-traced
   * reference against it and reports RMSE in a marked floor/wall region. §8 gates Radiance Cascades
   * on that comparison, and §11 says that if the offline reference cannot be matched on light units
   * — the legacy-lights PI factor included — the RMSE gates are not usable at all.
   *
   * SO THE SCENE'S REAL JOB IS TO BE MATCHABLE, not to be pretty. Every choice below is made for
   * parity with an offline renderer, and benchSceneSpec() reports the whole configuration in
   * machine-readable form so the offline side can be built from it rather than from a description.
   *
   *   - CLASSIC DIMENSIONS, 555 units. The original Cornell box is 555 mm; taking those numbers as
   *     GDevelop world units puts the scene at engine scale AND lets published reference data be
   *     compared against directly.
   *   - LAMBERTIAN MATERIALS: roughness 1, metalness 0, no maps. A path tracer can reproduce that
   *     exactly. Anything glossy would need the two renderers to agree on a BRDF as well as on
   *     light units, which doubles the number of ways the comparison can be wrong.
   *   - A POINT LIGHT, not an area light, and this is a deliberate loss of realism. Three's
   *     RectAreaLight needs RectAreaLightUniformsLib's LTC tables, which GDevelop's ThreeAddons
   *     bundle does not export, so it would render incorrectly here — and matching an area light's
   *     units across two renderers is exactly the hazard §11 warns about. A point light's
   *     intensity has one unambiguous meaning. The emitter quad is still drawn so the light has a
   *     visible source, but it carries no radiance of its own.
   *   - useLegacyLights = TRUE, because GDevelop sets it true unconditionally
   *     (runtimegame-pixi-renderer.js) while a bare three r160 renderer defaults it to FALSE. That
   *     flag is worth a factor of PI in light intensity. This scene matches the engine rather than
   *     the library, and says so in its spec.
   */
  function buildCornellBox(THREE, options) {
    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000000);

    var S = 555;
    var half = S / 2;
    var materials = [];
    var spec = { surfaces: [], lights: [] };

    // Lambertian throughout. Albedos are the classic Cornell values.
    function surface(name, colour) {
      var m = new THREE.MeshStandardMaterial({
        color: new THREE.Color(colour[0], colour[1], colour[2]),
        roughness: 1.0, metalness: 0.0, side: THREE.DoubleSide,
      });
      materials.push(m);
      spec.surfaces.push({ name: name, albedo: colour, roughness: 1.0, metalness: 0.0, model: 'lambertian' });
      return m;
    }

    var white = surface('white', [0.73, 0.73, 0.73]);
    var red = surface('red', [0.65, 0.05, 0.05]);
    var green = surface('green', [0.12, 0.45, 0.15]);

    var plane = new THREE.PlaneGeometry(S, S);
    var add = function (material, px, py, pz, rx, ry) {
      var mesh = new THREE.Mesh(plane, material);
      mesh.position.set(px, py, pz);
      mesh.rotation.set(rx || 0, ry || 0, 0);
      scene.add(mesh);
      return mesh;
    };
    add(white, 0, 0, 0, -Math.PI / 2);                  // floor
    add(white, 0, S, 0, Math.PI / 2);                   // ceiling
    add(white, 0, half, -half);                         // back wall
    add(red, -half, half, 0, 0, Math.PI / 2);           // left wall
    add(green, half, half, 0, 0, -Math.PI / 2);         // right wall
    // No front wall: the classic box is open toward the camera, which is what makes it renderable
    // at all. Every camera ray still lands on geometry, which benchRaycastCoverage checks.

    // The two classic blocks, at the classic angles.
    var tall = new THREE.Mesh(new THREE.BoxGeometry(165, 330, 165), white);
    tall.position.set(-85, 165, -75);
    tall.rotation.y = 0.29;
    scene.add(tall);
    var shortBox = new THREE.Mesh(new THREE.BoxGeometry(165, 165, 165), white);
    shortBox.position.set(95, 82.5, 85);
    shortBox.rotation.y = -0.31;
    scene.add(shortBox);

    var LIGHT_Y = S - 12;
    // Chosen so nothing but the emitter quad clips: at this value the back wall reads 201/255 and
    // the ceiling 107/255. A clipped surface cannot show a difference, and the whole point of this
    // scene is to be differenced against a path-traced reference.
    var LIGHT_INTENSITY = options.lightIntensity !== undefined ? options.lightIntensity : 1.5;
    /* THE CUTOFF DISTANCE IS NOT OPTIONAL HERE, AND FINDING OUT WHY IS THE MOST USEFUL THING THIS
     * SCENE HAS DONE SO FAR.
     *
     * Under useLegacyLights — which GDevelop sets unconditionally — three's distance attenuation is
     *
     *     if (cutoffDistance > 0.0 && decayExponent > 0.0)
     *         return pow(saturate(-lightDistance / cutoffDistance + 1.0), decayExponent);
     *     return 1.0;
     *
     * With distance left at 0 a point light has NO FALLOFF AT ALL: every surface in the room is lit
     * as if it were at the light. That is how this scene first rendered — a flat white box that did
     * not respond to a tenfold change in intensity, because both values were far above 1.
     *
     * With a cutoff set, the falloff is a windowed polynomial, NOT inverse-square. §11 warns that
     * Phase 8's RMSE gates are unusable if the offline reference cannot be matched on light units,
     * and names the legacy PI factor. This is worse than a PI factor: it is a different function.
     * A path tracer using physical inverse-square would not be off by a constant, it would be off
     * by a shape, and no exposure adjustment could reconcile the two. benchSceneSpec reports the
     * formula verbatim so the offline side implements this rather than assuming.
     *
     * The cutoff is set past the room's far corner (the light to the far bottom corner is about 670
     * units) so no corner is clipped to black by the window itself.
     */
    var LIGHT_CUTOFF = options.lightCutoff !== undefined ? options.lightCutoff : 1400;
    var LIGHT_DECAY = 2;
    if (!options.noLight) {
      var bulb = new THREE.MeshBasicMaterial({ color: 0xffffff });
      materials.push(bulb);
      var quad = new THREE.Mesh(new THREE.PlaneGeometry(130, 105), bulb);
      quad.position.set(0, S - 2, 0);
      quad.rotation.x = Math.PI / 2;
      scene.add(quad);

      var lamp = new THREE.PointLight(0xffffff, LIGHT_INTENSITY, LIGHT_CUTOFF, LIGHT_DECAY);
      lamp.position.set(0, LIGHT_Y, 0);
      scene.add(lamp);
      spec.lights.push({
        type: 'PointLight', position: [0, LIGHT_Y, 0], colour: [1, 1, 1],
        intensity: LIGHT_INTENSITY, distance: LIGHT_CUTOFF, decay: LIGHT_DECAY,
        attenuation: 'pow(clamp(1.0 - distance / ' + LIGHT_CUTOFF + ', 0.0, 1.0), ' + LIGHT_DECAY + ')',
        attenuationNote:
          'This is three r160 getDistanceAttenuation() under LEGACY_LIGHTS, which is the branch ' +
          'GDevelop compiles. It is NOT inverse-square. An offline reference that assumes ' +
          '1/d^2 will differ by a SHAPE, not by a constant, and no exposure match can reconcile ' +
          'the two. With distance left at 0 the same branch returns 1.0 and there is no falloff ' +
          'at all.',
      });
    }

    // NO ambient light, deliberately. Ambient would fake exactly the effect Phase 8 exists to
    // compute, and a scene that already looks bounced cannot show whether bounce was computed.
    spec.ambient = null;

    var camera = new THREE.PerspectiveCamera(39.3, 1, 1, 3000);
    return {
      scene: scene, camera: camera, materials: materials,
      // Where §0.3's "marked floor/wall region" is, in world space, so the region is a property of
      // the scene rather than a rectangle someone drew on one screenshot.
      marker: new THREE.Vector3(0, 1, 0),
      spec: spec,
      legacyLights: true,
    };
  }

  /**
   * Scene 1's path: the classic Cornell viewpoint, looking straight in, with only a slight drift.
   * §0.3 scores this scene on a STATIC RMSE against a path-traced reference, so a large camera
   * motion would serve nothing; the drift exists only so the moving-camera metrics have something
   * to measure if a later phase wants them.
   */
  function placeCornellCamera(camera, index, total) {
    var t = total > 1 ? index / (total - 1) : 0;
    camera.position.set(-20 + t * 40, 273, 800 - t * 60);
    camera.lookAt(0, 273, 0);
    camera.updateMatrixWorld(true);
  }

  /* ============================================ Scene 3 — interior with a small bright emitter ==
   *
   * Plan §0.2: "Interior with a small bright emitter — RC ringing stress case." §5 also measures
   * blue-noise sampling here, against the GTAO slice search and the SSR ray march.
   *
   * WHY THIS ONE IS AT GDEVELOP PIXEL SCALE AND SCENES 2 AND 4 ARE NOT. This is the scene where
   * CinematicPostFX3D's own passes run, and every world-space default in that extension is in
   * GDevelop world units: gtaoRadius 50, ssrMaxDistance 400, manualFocusDistance 700. A unit-scale
   * room would put the entire room inside one GTAO radius and beyond no SSR ray at all, so the
   * scene would report "sampling makes no difference" for a reason that has nothing to do with
   * sampling. A default GDevelop 3D layer sits the camera about 724 units back; this room is built
   * to match that, so the extension's shipped defaults land in their intended range.
   *
   * WHAT EACH PIECE IS FOR. Nothing here is decoration:
   *   - the room SHELL is a single box drawn from the inside, so the camera is enclosed and there
   *     is no sky. Its twelve concave edges are where horizon-search AO has the most to do, and
   *     enclosure is what makes the emitter a RINGING case rather than a point in a void.
   *   - the PILLARS and the slab make contact junctions with the floor: short-range occlusion at
   *     the scale gtaoRadius actually covers.
   *   - the FLOOR is deliberately smooth. CinematicPostFX3D scores a fully rough dielectric as
   *     zero reflectivity, which is GDevelop's default material, so a default floor would give the
   *     SSR raymarch nothing to march for and Phase 5's SSR column would measure an empty pass.
   *   - the EMITTER is small and very bright, with a point light at the same place. Small and
   *     bright is the stress case: it produces the steep radial falloff §0.3's ringing metric
   *     samples outward from, and the high dynamic range that makes under-sampling visible.
   */
  function buildEmitterInterior(THREE, options) {
    var scene = new THREE.Scene();
    scene.background = new THREE.Color(0x05060a);

    var ROOM_X = 900, ROOM_Y = 520, ROOM_Z = 760;
    var materials = [];

    // Drawn from the inside: BackSide, so the camera sits within a closed box.
    var shellMaterial = new THREE.MeshStandardMaterial({
      color: 0x8d8f96, roughness: 0.92, metalness: 0.0, side: THREE.BackSide,
    });
    materials.push(shellMaterial);
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(ROOM_X, ROOM_Y, ROOM_Z), shellMaterial));

    // A POLISHED METAL floor, and the metalness is not decoration. CinematicPostFX3D scores a
    // surface for SSR as smooth^2 * (0.25 + 0.75 * metalness): a smooth DIELECTRIC floor at
    // roughness 0.16 scores only 0.18, which measured out at RMSE 0.21 against no SSR at all —
    // an effect too weak for Phase 5 to compare two sampling schemes inside. At metalness 0.85 the
    // same smoothness scores 0.69 and the raymarch has real work. A polished lobby floor is also a
    // fair interior to ask for, and its reflection of the emitter adds a second radial feature.
    var floorMaterial = new THREE.MeshStandardMaterial({
      color: 0x7d838d, roughness: 0.12, metalness: 0.85,
    });
    materials.push(floorMaterial);
    var floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_X, ROOM_Z), floorMaterial);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -ROOM_Y / 2 + 0.5;
    scene.add(floor);

    var propMaterial = new THREE.MeshStandardMaterial({
      color: 0xb0a89a, roughness: 0.68, metalness: 0.0,
    });
    materials.push(propMaterial);

    // Pillars standing ON the floor, so each one makes a contact junction rather than floating.
    var pillar = new THREE.BoxGeometry(58, 300, 58);
    var spots = [[-250, -170], [-110, 150], [210, -120], [300, 190]];
    for (var p = 0; p < spots.length; p++) {
      var post = new THREE.Mesh(pillar, propMaterial);
      post.position.set(spots[p][0], -ROOM_Y / 2 + 150, spots[p][1]);
      scene.add(post);
    }

    // A low slab close to the emitter: the short-range occlusion gtaoRadius is actually sized for.
    var slab = new THREE.Mesh(new THREE.BoxGeometry(240, 46, 150), propMaterial);
    slab.position.set(40, -ROOM_Y / 2 + 23, -40);
    scene.add(slab);

    /* --- the emitter --- */
    var EMITTER = new THREE.Vector3(-20, -40, -90);
    if (!options.noEmitter) {
      var bulbMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
      materials.push(bulbMaterial);
      var bulb = new THREE.Mesh(new THREE.SphereGeometry(14, 24, 24), bulbMaterial);
      bulb.position.copy(EMITTER);
      scene.add(bulb);

      // decay 2 is physical inverse-square. At room scale that is a steep falloff, which is the
      // point: a gentle one would not stress a radiance cascade or show up under-sampling.
      var lamp = new THREE.PointLight(0xffd9a8, options.emitterIntensity !== undefined
        ? options.emitterIntensity : 9.0e5, ROOM_X * 1.6, 2);
      lamp.position.copy(EMITTER);
      scene.add(lamp);
    }

    // Just enough ambient that the far corners are dark rather than pure black. Pure black corners
    // would clip, and a clipped region cannot show a difference between two sampling schemes.
    scene.add(new THREE.AmbientLight(0x2a3242, 0.35));

    var camera = new THREE.PerspectiveCamera(55, 1, 1, 2500);
    return { scene: scene, camera: camera, materials: materials, emitter: EMITTER.clone() };
  }

  /**
   * Scene 3's moving path: a slow arc INSIDE the room, always looking at the emitter.
   *
   * Confined deliberately — the camera must never leave the shell, or the frame gains a sky and the
   * scene stops being the interior case it exists to be. benchRaycastCoverage checks that rather
   * than trusting it.
   */
  function placeEmitterCamera(camera, index, total) {
    var t = total > 1 ? index / (total - 1) : 0;
    var angle = -0.5 + t * 0.85;
    camera.position.set(Math.sin(angle) * 250, 30 + Math.sin(t * 1.7) * 25, 250 - t * 60);
    camera.lookAt(-20, -40, -90);
    camera.updateMatrixWorld(true);
  }

  /**
   * Scene 4's path: a slow dolly forward with a slight yaw.
   *
   * Motion is what turns aliasing into shimmer, and a dolly is harsher than an orbit here because
   * it changes the SCREEN SIZE of every leaf continuously, walking each one down its mip chain.
   */
  function placeFoliageCamera(camera, index, total) {
    var t = total > 1 ? index / (total - 1) : 0;
    camera.position.set(Math.sin(t * 0.9) * 1.6, 1.15 + Math.sin(t * 2.1) * 0.08, 6.5 - t * 7.5);
    camera.lookAt(Math.sin(t * 0.9) * 1.2, 0.95, -12);
    camera.updateMatrixWorld(true);
  }

  /**
   * The scripted camera path. Deterministic in the frame index, so the 1x run and the 4x reference
   * run see EXACTLY the same camera — if they did not, every error metric would be measuring
   * camera mismatch rather than rendering quality.
   */
  function placeCamera(camera, index, total) {
    var t = total > 1 ? index / (total - 1) : 0;
    var angle = -0.55 + t * 1.10;              // a slow orbit, not a full revolution
    var radius = 7.5;
    camera.position.set(Math.sin(angle) * radius, Math.cos(angle * 0.7) * 1.6, Math.cos(angle) * radius);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
  }

  // Name -> builder + camera path. Each scene owns its own path: an orbit suits the sphere array,
  // a dolly suits foliage, and sharing one would measure the wrong motion for one of them.
  var SCENES = {
    'sphere-array': { build: buildSphereArray, placeCamera: placeCamera },
    'foliage': { build: buildFoliage, placeCamera: placeFoliageCamera },
    'emitter-interior': { build: buildEmitterInterior, placeCamera: placeEmitterCamera },
    'cornell': { build: buildCornellBox, placeCamera: placeCornellCamera },
  };

  window.benchBuild = function (sceneName, size, options) {
    options = options || {};
    var recipe = SCENES[sceneName];
    if (!recipe) {
      throw new Error('scene "' + sceneName + '" is not built. Available: ' +
        Object.keys(SCENES).join(', ') + '. Plan scenes 1 (cornell) and 3 (emitter) gate Phase 8 ' +
        'and are deliberately absent rather than stubbed.');
    }
    var canvas = document.getElementById('c');
    canvas.width = size; canvas.height = size;
    // A multisampled ping-pong pair is four renderbuffers plus two textures; a sweep that builds a
    // dozen configurations would exhaust SwiftShader's memory if they were left behind.
    if (state.postFx) {
      try { state.postFx.dispose(); } catch (e) {}
      state.postFx = null;
      state.postFxPass = null;
    }
    if (state.composer) {
      if (state.composer.renderTarget1) state.composer.renderTarget1.dispose();
      if (state.composer.renderTarget2) state.composer.renderTarget2.dispose();
      for (var pi = 0; pi < state.composer.passes.length; pi++) {
        var pass = state.composer.passes[pi];
        if (pass && typeof pass.dispose === 'function') { try { pass.dispose(); } catch (e) {} }
      }
      state.composer = null;
    }
    if (state.renderer) state.renderer.dispose();

    var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: false, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(size, size, false);
    renderer.toneMapping = THREE.NoToneMapping;
    // three r160 defaults useLegacyLights to FALSE; GDevelop sets it TRUE unconditionally in
    // runtimegame-pixi-renderer.js. The difference is a factor of PI in every light's contribution.
    // Opted into per scene rather than switched on globally: scenes 2, 3 and 4 have numbers on
    // record taken with the library default, and silently changing it would invalidate them
    // without changing anything they measure. Scene 1 needs engine parity because §8 compares it
    // against an offline renderer in matching units.
    renderer.useLegacyLights = false;

    var built = recipe.build(THREE, options);
    if (built.legacyLights !== undefined) renderer.useLegacyLights = !!built.legacyLights;
    built.camera.aspect = 1;
    built.camera.updateProjectionMatrix();

    state.renderer = renderer;
    state.scene = built.scene;
    state.camera = built.camera;
    state.size = size;
    // A scene may declare a world-space point of interest. Scene 3 declares its emitter, because
    // §0.3's ringing metric is sampled radially OUTWARD FROM THE EMITTER and a runner cannot know
    // where that landed on screen without projecting it through the same camera that drew the frame.
    state.marker = built.emitter || built.marker || null;
    // The reference-parity manifest §8 needs. Held on state so benchSceneSpec can report it after
    // the camera has been placed, since the camera is half of what has to be matched.
    state.spec = built.spec || null;
    state.legacyLights = renderer.useLegacyLights === true;
    state.config = options;
    // Plan §5 scores every variant in BOTH camera states, and §0.3 keeps the stationary number
    // separate: with no camera motion there is no legitimate change, so any frame-to-frame change
    // is error and the RAW delta is the right metric. Freezing the path at its midpoint rather
    // than at frame 0 avoids the start of the arc, which is not representative of it.
    state.place = options.stationary
      ? function (camera, index, total) { recipe.placeCamera(camera, 1, 2); }
      : recipe.placeCamera;

    // Timer queries, per section 0.4. Availability is REPORTED, never assumed: the CPU fallback
    // cannot certify a GPU budget and must not be presented as if it could.
    var gl = renderer.getContext();
    var ext = null;
    try { ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); } catch (e) { ext = null; }
    state.timer = ext;

    // The composer chain, when asked for. Built before compile() so the warm render below sees it.
    state.composer = null;
    state.postFx = null;
    state.postFxPass = null;
    state.frame = 0;
    var allocated = 0;
    if (options.path === 'composer') {
      var composer = new THREE_ADDONS.EffectComposer(renderer);
      applyComposerSamples(composer, options.samples | 0);
      composer.addPass(new THREE_ADDONS.RenderPass(built.scene, built.camera));
      // Before SMAA and OutputPass, which is where GDevelop splices it in.
      if (options.postfx) {
        var attached = attachPostFx(renderer, composer, built, options.postfx);
        state.postFx = attached.pipeline;
        state.postFxPass = attached.pass;
        composer.addPass(attached.pass);
      }
      if (options.smaa) composer.addPass(new THREE_ADDONS.SMAAPass(size, size));
      // OutputPass carries tone mapping and the output colour conversion that direct-to-canvas
      // rendering applies for free. Without it every composer-path frame comes out dark and the
      // comparison against a canvas-path reference measures the colour pipeline instead of the AA.
      composer.addPass(new THREE_ADDONS.OutputPass());
      state.composer = composer;
      // One warm render, because the framebuffer does not exist until something binds it and the
      // allocated sample count cannot be read before then.
      state.place(built.camera, 0, 2);
      composer.render(0.016);
      allocated = allocatedSamples(renderer, composer);
    }

    // Confirm the injector actually reached the generated source rather than trusting that it did.
    var injected = false;
    if (options.specularAA && built.materials.length) {
      var probe = { uniforms: {}, vertexShader: '', fragmentShader: '#include <common>' +
        String.fromCharCode(10) + THREE.ShaderChunk.lights_physical_fragment, defines: {} };
      try {
        built.materials[0].onBeforeCompile(probe, renderer);
        injected = probe.fragmentShader.indexOf('m3dSpecAAFilter( material.roughness') >= 0;
      } catch (e) { injected = false; }
    }

    renderer.compile(built.scene, built.camera);
    return {
      size: size,
      timerQueryAvailable: !!ext,
      specularAAInjected: injected,
      // Reported so a runner can refuse to believe a GTAO or SSR number from a pass that never
      // attached a depth texture — every depth read would be 0.0 and the pass would look like a
      // no-op rather than a failure.
      postFx: !!state.postFx,
      postFxDepthAttached: !!(state.postFx && state.postFx.depthAttached),
      // What the GTAO pass will ACTUALLY use, after the fallback that turns a missing blue-noise
      // tile back into the interleaved-gradient hash. Requesting mode 2 and measuring mode 0 is
      // precisely the failure this reports rather than hides.
      gtaoNoiseMode: state.postFx ? (state.postFx.gtaoNoiseMode | 0) : 0,
      gtaoNoiseActive: state.postFx && state.postFx.gtaoMaterial
        ? state.postFx.gtaoMaterial.uniforms.uNoiseMode.value : 0,
      materials: built.materials.length,
      webgl2: renderer.capabilities.isWebGL2 === true,
      path: options.path === 'composer' ? 'composer' : 'canvas',
      requestedSamples: options.samples | 0,
      // From gl.getParameter(gl.SAMPLES) on the bound framebuffer, not from renderTarget.samples.
      allocatedSamples: allocated,
      smaa: !!options.smaa,
      maxSamples: renderer.getContext().getParameter(renderer.getContext().MAX_SAMPLES),
    };
  };

  window.benchFrame = function (index, total) {
    state.place(state.camera, index, total);
    if (state.composer) state.composer.render(0.016);
    else state.renderer.render(state.scene, state.camera);
    var gl = state.renderer.getContext();
    var S = state.size;
    var px = new Uint8Array(S * S * 4);
    gl.readPixels(0, 0, S, S, gl.RGBA, gl.UNSIGNED_BYTE, px);
    // One byte of luminance per pixel keeps a reference-resolution sequence transferable.
    var lum = new Uint8Array(S * S);
    for (var i = 0, p = 0; i < px.length; i += 4, p++) {
      lum[p] = Math.round((px[i] + px[i + 1] + px[i + 2]) / 3);
    }
    var bin = '';
    var CHUNK = 0x8000;
    for (var o = 0; o < lum.length; o += CHUNK) {
      bin += String.fromCharCode.apply(null, lum.subarray(o, o + CHUNK));
    }
    return btoa(bin);
  };

  /**
   * Fraction of camera rays that hit something, on a grid across the frustum.
   *
   * This is how "it is an interior" is PROVED rather than assumed. The tempting check — look for
   * background-coloured pixels — cannot tell an open doorway from a corner that happens to be as
   * dark as the background, and scene 3's far corners are deliberately nearly that dark. Rays hit
   * geometry or they do not, and that is not a matter of shading.
   */
  /**
   * A full-colour frame, 3 bytes per pixel.
   *
   * benchFrame returns LUMINANCE, which is right for every metric in §0.3 that measures aliasing
   * or shimmer and keeps a reference-resolution sequence transferable. Scene 1 is the exception:
   * "strong coloured bounce" is a statement about CHROMA, and a luminance buffer cannot tell a red
   * wall from a grey one of the same brightness — which is precisely the signal Phase 8 has to show.
   */
  window.benchFrameRGB = function (index, total) {
    state.place(state.camera, index, total);
    if (state.composer) state.composer.render(0.016);
    else state.renderer.render(state.scene, state.camera);
    var gl = state.renderer.getContext();
    var S = state.size;
    var px = new Uint8Array(S * S * 4);
    gl.readPixels(0, 0, S, S, gl.RGBA, gl.UNSIGNED_BYTE, px);
    var rgb = new Uint8Array(S * S * 3);
    for (var i = 0, p = 0; i < px.length; i += 4, p += 3) {
      rgb[p] = px[i]; rgb[p + 1] = px[i + 1]; rgb[p + 2] = px[i + 2];
    }
    var bin = '';
    var CHUNK = 0x8000;
    for (var o = 0; o < rgb.length; o += CHUNK) {
      bin += String.fromCharCode.apply(null, rgb.subarray(o, o + CHUNK));
    }
    return btoa(bin);
  };

  /**
   * Everything an offline renderer would have to match to be a valid reference for this scene.
   *
   * §11 is blunt about the stakes: if the offline reference cannot be matched on light units, the
   * RMSE gates in §8 are not usable AT ALL. A prose description of the scene is how that goes
   * wrong — someone reads "a point light at the ceiling" and picks their own units. This returns
   * the actual numbers, read off the objects that were built, including the flag that is worth a
   * factor of PI.
   */
  window.benchSceneSpec = function (index, total) {
    if (!state.spec) return null;
    state.place(state.camera, index, total);
    var cam = state.camera;
    return {
      size: state.size,
      legacyLights: state.legacyLights,
      legacyLightsNote: state.legacyLights
        ? 'useLegacyLights is TRUE, matching GDevelop. Light contributions carry a factor of PI ' +
          'relative to the physically-correct form. An offline reference MUST apply the same factor.'
        : 'useLegacyLights is FALSE, the three r160 default. GDevelop sets it TRUE, so this does ' +
          'NOT match the engine.',
      toneMapping: 'NoToneMapping',
      outputColorSpace: state.renderer.outputColorSpace,
      camera: {
        type: 'PerspectiveCamera', fov: cam.fov, aspect: cam.aspect,
        near: cam.near, far: cam.far,
        position: [cam.position.x, cam.position.y, cam.position.z],
        matrixWorld: cam.matrixWorld.elements.slice(),
      },
      surfaces: state.spec.surfaces,
      lights: state.spec.lights,
      ambient: state.spec.ambient,
    };
  };

  /**
    * Where the scene's declared point of interest lands in PIXELS for a given frame.
    * Returned in readPixels' bottom-up row order, so a caller indexing a frame buffer does not have
    * to flip it and silently sample a mirrored profile.
    */
  window.benchProjectMarker = function (index, total, point) {
    // An explicit world point wins over the scene's declared marker. A test that needs the pixel
    // for a KNOWN world position must not have to guess it from the frame: scene 1's falloff check
    // compares brightness against a distance, and a probe pixel that is not the point the distance
    // was computed for compares two different places.
    var target = point ? new THREE.Vector3(point[0], point[1], point[2]) : state.marker;
    if (!target) return null;
    state.place(state.camera, index, total);
    var v = target.clone().project(state.camera);
    return {
      x: Math.round((v.x * 0.5 + 0.5) * state.size),
      y: Math.round((v.y * 0.5 + 0.5) * state.size),
      ndc: [v.x, v.y, v.z],
      onScreen: v.x >= -1 && v.x <= 1 && v.y >= -1 && v.y <= 1 && v.z < 1,
    };
  };

  window.benchRaycastCoverage = function (index, total, grid) {
    grid = grid || 8;
    state.place(state.camera, index, total);
    // Load-bearing, and it was missing. A Raycaster walks WORLD matrices, and nothing updates them
    // until the first render — so calling this straight after benchBuild raycast a scene whose
    // meshes were all still stacked at the origin. Scene 3 reported 100% coverage anyway because
    // its test happened to render frames first; scene 1's test did not, and the Cornell box came
    // back at exactly 50% with every miss in the upper half, which is the signature of a back wall
    // sitting at the origin spanning y +/-277 instead of 0..555.
    state.scene.updateMatrixWorld(true);
    var raycaster = new THREE.Raycaster();
    var hits = 0, cast = 0, misses = [];
    for (var y = 0; y < grid; y++) {
      for (var x = 0; x < grid; x++) {
        var ndc = new THREE.Vector2(
          ((x + 0.5) / grid) * 2 - 1,
          ((y + 0.5) / grid) * 2 - 1);
        raycaster.setFromCamera(ndc, state.camera);
        cast++;
        if (raycaster.intersectObject(state.scene, true).length > 0) hits++;
        // WHERE the misses are, not just how many. "Half the rays missed" is not actionable;
        // "every ray in the upper half missed" says which surface is absent or mis-oriented.
        else if (misses.length < 24) misses.push([Number(ndc.x.toFixed(3)), Number(ndc.y.toFixed(3))]);
      }
    }
    return { hits: hits, cast: cast, fraction: cast ? hits / cast : 0, misses: misses };
  };

  /**
   * Every mesh in the built scene, with its WORLD-space bounding box.
   *
   * A coverage number says how many rays missed; this says what geometry exists to be hit. The two
   * together turn "half the rays missed" into "the ceiling is 555 units from where it should be",
   * which is the difference between a diagnosis and a guess.
   */
  window.benchSceneDump = function () {
    var out = [];
    state.scene.updateMatrixWorld(true);
    state.scene.traverse(function (node) {
      if (!node.isMesh) return;
      var box = new THREE.Box3().setFromObject(node);
      out.push({
        type: node.geometry && node.geometry.type,
        material: node.material && node.material.type,
        side: node.material && node.material.side,
        min: [Math.round(box.min.x), Math.round(box.min.y), Math.round(box.min.z)],
        max: [Math.round(box.max.x), Math.round(box.max.y), Math.round(box.max.z)],
      });
    });
    return out;
  };

  window.benchTime = function (frames) {
    // Section 0.3: 200 frames, discard the first 20, report median and p95.
    var warmup = Math.min(20, Math.floor(frames / 4));
    var samples = [];
    for (var n = 0; n < frames; n++) {
      state.place(state.camera, n % 60, 60);
      var t0 = performance.now();
      if (state.composer) state.composer.render(0.016);
      else state.renderer.render(state.scene, state.camera);
      // Without a fence, render() only queues work — the read forces it to complete, which is what
      // makes a wall-clock number mean anything at all here. It still measures submission plus
      // completion, NOT isolated GPU pass time, which is why section 0.4 forbids treating it as a
      // GPU budget measurement.
      var gl = state.renderer.getContext();
      var one = new Uint8Array(4);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one);
      var dt = performance.now() - t0;
      if (n >= warmup) samples.push(dt);
    }
    return {
      samples: samples,
      method: state.timer ? 'wall-clock (timer query present but not used for whole-frame timing)'
                          : 'wall-clock (EXT_disjoint_timer_query_webgl2 unavailable)',
      timerQueryAvailable: !!state.timer,
    };
  };
})();
