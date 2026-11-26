// MeshDamage3D.runtime.js — GDevelop behavior runtime for 3D physical mesh deformation,
// pillow puffing, softbody dynamics, and Jolt physics collider integration.

if (typeof gdjs !== 'undefined' && !gdjs.__meshDamage3D) {
  gdjs.__meshDamage3D = (function () {
    'use strict';

    var CTL = gdjs.__geometryDamageController3D;

    function finite(v, d) {
      var n = Number(v);
      return Number.isFinite(n) ? n : d;
    }

    function clamp(v, min, max) {
      return Math.max(min, Math.min(max, v));
    }

    function rootOf(o) {
      if (!o || typeof o.get3DRendererObject !== 'function') return null;
      try { return o.get3DRendererObject() || null; } catch (e) { return null; }
    }

    function findTargetMesh(root, targetName) {
      if (!root) return null;
      var found = null;
      var name = String(targetName || '').trim();

      root.traverse(function (child) {
        if (found) return;
        if (child && child.isMesh && child.geometry) {
          if (!name || child.name === name) {
            found = child;
          }
        }
      });
      return found;
    }

    function read(b) {
      return {
        enabled:              b._getEnabled              ? !!b._getEnabled() : true,
        deformationMode:      b._getDeformationMode      ? String(b._getDeformationMode()) : 'Dent',
        hardness:             clamp(finite(b._getHardness             ? b._getHardness() : 50.0, 50.0), 1.0, 100.0),
        toughness:            clamp(finite(b._getToughness            ? b._getToughness() : 50.0, 50.0), 1.0, 100.0),
        density:              clamp(finite(b._getDensity              ? b._getDensity() : 50.0, 50.0), 1.0, 100.0),
        plasticity:           clamp(finite(b._getPlasticity           ? b._getPlasticity() : 70.0, 70.0), 0.0, 100.0),
        yieldStrength:        Math.max(0.0, finite(b._getYieldStrength        ? b._getYieldStrength() : 20.0, 20.0)),
        punctureThreshold:    Math.max(0.0, finite(b._getPunctureThreshold    ? b._getPunctureThreshold() : 80.0, 80.0)),
        maxDeformationDepth:  Math.max(0.1, finite(b._getMaxDeformationDepth  ? b._getMaxDeformationDepth() : 50.0, 50.0)),
        subdivideLevels:      clamp(Math.floor(finite(b._getSubdivideLevels   ? b._getSubdivideLevels() : 0, 0)), 0, 3),
        autoPillowPuff:       b._getAutoPillowPuff       ? !!b._getAutoPillowPuff() : false,
        pillowPuffAmount:     finite(b._getPillowPuffAmount      ? b._getPillowPuffAmount() : 5.0, 5.0),
        pillowSeamTension:    Math.max(0.5, finite(b._getPillowSeamTension     ? b._getPillowSeamTension() : 2.0, 2.0)),
        pillowCornerRounding: clamp(finite(b._getPillowCornerRounding ? b._getPillowCornerRounding() : 0.2, 0.2), 0.0, 1.0),
        softbodyStiffness:    Math.max(1.0, finite(b._getSoftbodyStiffness    ? b._getSoftbodyStiffness() : 50.0, 50.0)),
        softbodyDamping:      Math.max(0.1, finite(b._getSoftbodyDamping      ? b._getSoftbodyDamping() : 5.0, 5.0)),
        autoSyncPhysics:      b._getAutoSyncPhysics      ? !!b._getAutoSyncPhysics() : true,
        targetMeshName:       b._getTargetMeshName       ? String(b._getTargetMeshName()) : ''
      };
    }

    function stateOf(b) {
      if (!b.__meshDamageState) {
        b.__meshDamageState = {
          params: null,
          root: null,
          mesh: null,
          record: null,
          state: 'Uninitialized',
          error: '',
          prevVelX: 0,
          prevVelY: 0,
          prevVelZ: 0,
          hasPrevVel: false,
          physicsSynced: false
        };
      }
      return b.__meshDamageState;
    }

    function sync(behavior, object) {
      var s = stateOf(behavior);
      var root = rootOf(object);

      if (!root) {
        s.state = 'WaitingForMesh';
        return false;
      }

      s.params = read(behavior);
      var p = s.params;

      var mesh = findTargetMesh(root, p.targetMeshName);
      if (!mesh) {
        s.state = 'NoMeshFound';
        return false;
      }

      // If root or mesh changed, acquire geometry ownership
      if (s.root !== root || s.mesh !== mesh || !s.record) {
        if (s.root && s.mesh) {
          CTL.restoreMesh(s.root, behavior, s.mesh);
        }

        s.root = root;
        s.mesh = mesh;
        s.record = CTL.acquireMesh(root, behavior, mesh, p.subdivideLevels);

        if (!s.record) {
          s.state = 'Error';
          s.error = 'Could not acquire geometry ownership (mesh already owned).';
          return false;
        }

        // Apply pillow puff if enabled
        if (p.autoPillowPuff && (p.pillowPuffAmount !== 0 || p.pillowCornerRounding !== 0)) {
          CTL.applyPillowPuff(s.record, {
            puffAmount: p.pillowPuffAmount,
            seamTension: p.pillowSeamTension,
            cornerRounding: p.pillowCornerRounding
          });
        }

        s.state = 'Ready';
        s.error = '';

        if (p.autoSyncPhysics) {
          syncPhysics(behavior, object);
        }
      }

      return true;
    }

    function getPhysicsBehavior(object) {
      if (!object || typeof object.getBehavior !== 'function') return null;
      try {
        if (object.hasBehavior && object.hasBehavior('Physics3D')) {
          return object.getBehavior('Physics3D');
        }
      } catch (e) {}
      return null;
    }

    function syncPhysics(behavior, object) {
      var s = stateOf(behavior);
      if (!s.record || !s.record.workingGeometry) return false;

      var pb = getPhysicsBehavior(object);
      if (!pb) {
        s.physicsSynced = false;
        return false;
      }

      var success = CTL.syncJoltCollider(pb, s.record.workingGeometry, object);
      s.physicsSynced = success;
      return success;
    }

    function tick(behavior, object, dt) {
      var s = stateOf(behavior);
      var root = rootOf(object);

      if (!root || s.state === 'Uninitialized' || s.root !== root) {
        sync(behavior, object);
      }
      if (s.state !== 'Ready' || !s.record) return;

      var p = s.params || read(behavior);
      if (!p.enabled) return;

      // Softbody spring-damper jiggle simulation
      if (s.record.isSoftbodyActive) {
        CTL.tickSoftbody(s.record, dt, {
          stiffness: p.softbodyStiffness,
          damping: p.softbodyDamping,
          density: p.density
        });
      }

      // Physics velocity shock detection
      var pb = getPhysicsBehavior(object);
      if (pb && pb._body && typeof pb.getLinearVelocityX === 'function') {
        var vx = pb.getLinearVelocityX();
        var vy = pb.getLinearVelocityY();
        var vz = pb.getLinearVelocityZ();

        if (s.hasPrevVel) {
          var dvx = vx - s.prevVelX;
          var dvy = vy - s.prevVelY;
          var dvz = vz - s.prevVelZ;
          var deltaV = Math.sqrt(dvx * dvx + dvy * dvy + dvz * dvz);

          // If velocity impulse exceeds yield strength, automatically deform
          if (deltaV >= p.yieldStrength && deltaV > 1.0) {
            var normLen = deltaV;
            var nx = -dvx / normLen;
            var ny = -dvy / normLen;
            var nz = -dvz / normLen;

            // Point of contact approximated along the impact normal on mesh bounding box
            var bx = 0, by = 0, bz = 0;
            if (s.mesh.geometry && s.mesh.geometry.boundingBox) {
              var bb = s.mesh.geometry.boundingBox;
              bx = nx > 0 ? bb.max.x : (nx < 0 ? bb.min.x : 0);
              by = ny > 0 ? bb.max.y : (ny < 0 ? bb.min.y : 0);
              bz = nz > 0 ? bb.max.z : (nz < 0 ? bb.min.z : 0);
            }

            var impactRadius = Math.max(5.0, deltaV * 1.2);
            var impactDepth = Math.min(p.maxDeformationDepth, deltaV * 0.8);

            CTL.applyDeformation(s.record, {
              mode: p.deformationMode,
              x: bx, y: by, z: bz,
              nx: nx, ny: ny, nz: nz,
              radius: impactRadius,
              depth: impactDepth,
              hardness: p.hardness,
              toughness: p.toughness,
              plasticity: p.plasticity,
              yieldStrength: p.yieldStrength,
              maxDepth: p.maxDeformationDepth
            });

            if (p.autoSyncPhysics) {
              syncPhysics(behavior, object);
            }
          }
        }

        s.prevVelX = vx;
        s.prevVelY = vy;
        s.prevVelZ = vz;
        s.hasPrevVel = true;
      }
    }

    function dispose(behavior) {
      var s = stateOf(behavior);
      if (s.root && s.mesh) {
        CTL.restoreMesh(s.root, behavior, s.mesh);
      }
      s.root = null;
      s.mesh = null;
      s.record = null;
      s.state = 'Uninitialized';
    }

    // ------------------------------------------------------------- Manual Deformation API
    function applyDent(behavior, object, x, y, z, nx, ny, nz, radius, depth) {
      var s = stateOf(behavior);
      if (!s.record) sync(behavior, object);
      if (!s.record) return 0;
      var p = s.params || read(behavior);

      var count = CTL.applyDeformation(s.record, {
        mode: 'Dent',
        x: x, y: y, z: z,
        nx: nx, ny: ny, nz: nz,
        radius: radius,
        depth: depth,
        hardness: p.hardness,
        toughness: p.toughness,
        plasticity: p.plasticity,
        yieldStrength: p.yieldStrength,
        maxDepth: p.maxDeformationDepth
      });

      if (p.autoSyncPhysics) syncPhysics(behavior, object);
      return count;
    }

    function applyCrumple(behavior, object, x, y, z, nx, ny, nz, radius, depth) {
      var s = stateOf(behavior);
      if (!s.record) sync(behavior, object);
      if (!s.record) return 0;
      var p = s.params || read(behavior);

      var count = CTL.applyDeformation(s.record, {
        mode: 'Crumple',
        x: x, y: y, z: z,
        nx: nx, ny: ny, nz: nz,
        radius: radius,
        depth: depth,
        hardness: p.hardness,
        toughness: p.toughness,
        plasticity: p.plasticity,
        yieldStrength: p.yieldStrength,
        maxDepth: p.maxDeformationDepth
      });

      if (p.autoSyncPhysics) syncPhysics(behavior, object);
      return count;
    }

    function applyCrater(behavior, object, x, y, z, nx, ny, nz, radius, depth) {
      var s = stateOf(behavior);
      if (!s.record) sync(behavior, object);
      if (!s.record) return 0;
      var p = s.params || read(behavior);

      var count = CTL.applyDeformation(s.record, {
        mode: 'Crater',
        x: x, y: y, z: z,
        nx: nx, ny: ny, nz: nz,
        radius: radius,
        depth: depth,
        hardness: p.hardness,
        toughness: p.toughness,
        plasticity: p.plasticity,
        yieldStrength: p.yieldStrength,
        maxDepth: p.maxDeformationDepth
      });

      if (p.autoSyncPhysics) syncPhysics(behavior, object);
      return count;
    }

    function applyBlast(behavior, object, x, y, z, radius, depth) {
      var s = stateOf(behavior);
      if (!s.record) sync(behavior, object);
      if (!s.record) return 0;
      var p = s.params || read(behavior);

      var count = CTL.applyDeformation(s.record, {
        mode: 'Blast',
        x: x, y: y, z: z,
        radius: radius,
        depth: depth,
        hardness: p.hardness,
        toughness: p.toughness,
        plasticity: p.plasticity,
        yieldStrength: p.yieldStrength,
        maxDepth: p.maxDeformationDepth
      });

      if (p.autoSyncPhysics) syncPhysics(behavior, object);
      return count;
    }

    function applyChip(behavior, object, x, y, z, nx, ny, nz, radius, depth) {
      var s = stateOf(behavior);
      if (!s.record) sync(behavior, object);
      if (!s.record) return 0;
      var p = s.params || read(behavior);

      var count = CTL.applyDeformation(s.record, {
        mode: 'Chip',
        x: x, y: y, z: z,
        nx: nx, ny: ny, nz: nz,
        radius: radius,
        depth: depth,
        hardness: p.hardness,
        toughness: p.toughness,
        plasticity: p.plasticity,
        yieldStrength: p.yieldStrength,
        maxDepth: p.maxDeformationDepth
      });

      if (p.autoSyncPhysics) syncPhysics(behavior, object);
      return count;
    }

    function applyPillowPuff(behavior, object, puffAmount, seamTension, cornerRounding) {
      var s = stateOf(behavior);
      if (!s.record) sync(behavior, object);
      if (!s.record) return;

      CTL.applyPillowPuff(s.record, {
        puffAmount: puffAmount,
        seamTension: seamTension,
        cornerRounding: cornerRounding
      });

      var p = s.params || read(behavior);
      if (p.autoSyncPhysics) syncPhysics(behavior, object);
    }

    function triggerSoftbodyJiggle(behavior, object, impulseX, impulseY, impulseZ) {
      var s = stateOf(behavior);
      if (!s.record) sync(behavior, object);
      if (!s.record) return;

      var vel = s.record.elasticVelocities;
      var vCount = s.record.vertexCount;
      for (var i = 0; i < vCount; i++) {
        var idx = i * 3;
        vel[idx] += impulseX;
        vel[idx + 1] += impulseY;
        vel[idx + 2] += impulseZ;
      }
      s.record.isSoftbodyActive = true;
    }

    function resetDeformation(behavior, object) {
      var s = stateOf(behavior);
      if (!s.record) return;
      CTL.resetDeformation(s.record);
      var p = s.params || read(behavior);
      if (p.autoSyncPhysics) syncPhysics(behavior, object);
    }

    return {
      read: read,
      stateOf: stateOf,
      sync: sync,
      tick: tick,
      dispose: dispose,
      syncPhysics: syncPhysics,
      applyDent: applyDent,
      applyCrumple: applyCrumple,
      applyCrater: applyCrater,
      applyBlast: applyBlast,
      applyChip: applyChip,
      applyPillowPuff: applyPillowPuff,
      triggerSoftbodyJiggle: triggerSoftbodyJiggle,
      resetDeformation: resetDeformation
    };
  })();
}
