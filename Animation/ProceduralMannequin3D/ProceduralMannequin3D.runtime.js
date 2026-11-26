/**
 * ProceduralMannequin3D — runtime engine.
 *
 * Drives dynamic, procedural walking animations and modular joint IK directly
 * from equipped 3D limb objects (Cube3D, Model3D) without pre-baked animation clips.
 *
 * Key capabilities:
 *  - Socket-based attachment hierarchy (Head, Hips, Knees, Feet, Shoulders, Elbows, Hands).
 *  - Ground-displacement driven gait cycle (stance vs swing phase).
 *  - Emergent limp physics: asymmetric leg lengths automatically produce pelvis drop,
 *    lateral roll tilt, and cadence variations.
 *  - Closed-form analytical 2-bone IK for knees and elbows with sagittal bend constraints.
 *  - Contralateral arm swing with mass-inertia lag and drag damping.
 *  - Foot touchdown detection for triggering dynamic footstep audio.
 *  - Limp severity metric (0.0 to 1.0) to drive resident suspicion, stealth penalties,
 *    and audio pitch cues.
 */

/* global gdjs, THREE */

if (!gdjs.__proceduralMannequin3D) {
  gdjs.__proceduralMannequin3D = (function () {
    const RAD2DEG = 180 / Math.PI;
    const DEG2RAD = Math.PI / 180;
    const TWO_PI = Math.PI * 2;

    // Temporary math objects reused across frames to prevent GC pressure
    const _vHip = { x: 0, y: 0, z: 0 };
    const _vKnee = { x: 0, y: 0, z: 0 };
    const _vFoot = { x: 0, y: 0, z: 0 };
    const _vDir = { x: 0, y: 0, z: 0 };
    const _vFwd = { x: 0, y: 0, z: 0 };
    const _vRight = { x: 0, y: 0, z: 0 };

    // Standard joint socket names
    const SOCKET_NAMES = [
      'Head',
      'Thigh_L', 'Shin_L', 'Foot_L',
      'Thigh_R', 'Shin_R', 'Foot_R',
      'UpperArm_L', 'Forearm_L', 'Hand_L',
      'UpperArm_R', 'Forearm_R', 'Hand_R',
    ];

    /**
     * Internal state per behavior instance.
     */
    function createState() {
      return {
        // Configuration
        pelvisWidth: 32,
        shoulderWidth: 44,
        torsoHeight: 50,
        groundZ: 0,
        stepHeight: 14,
        stepFrequency: 1.0,
        armSwingDrag: 0.5,

        // Locomotion & Gait State
        lastX: null,
        lastY: null,
        gaitPhase: 0,
        currentSpeed: 0,
        pelvisRoll: 0,       // in degrees
        pelvisPitch: 0,      // in degrees
        limpSeverity: 0,     // 0.0 to 1.0
        leftFootPlanted: true,
        rightFootPlanted: true,
        leftJustTouchdown: false,
        rightJustTouchdown: false,

        // Sockets: map of socketName -> { object, length, mass, anchor: [x,y,z] }
        sockets: new Map(),

        // Dynamic Foot Targets (world space coords)
        footPlantL: { x: 0, y: 0, z: 0, planted: true },
        footPlantR: { x: 0, y: 0, z: 0, planted: true },
        footLiftoffL: { x: 0, y: 0, z: 0 },
        footLiftoffR: { x: 0, y: 0, z: 0 },

        // Arm swing angles (degrees)
        armAngleL: 0,
        armAngleR: 0,

        // Error message
        error: '',
      };
    }

    function getState(behavior) {
      if (!behavior.__pmState) {
        behavior.__pmState = createState();
      }
      return behavior.__pmState;
    }

    function dispose(behavior) {
      if (behavior.__pmState) {
        behavior.__pmState.sockets.clear();
        behavior.__pmState = null;
      }
    }

    /**
     * Auto-detect length of a limb object if not explicitly specified.
     * Checks Depth, Height, or Width in priority order.
     */
    function detectLimbLength(obj) {
      if (!obj) return 30;
      const d = obj.getDepth ? obj.getDepth() : 0;
      const h = obj.getHeight ? obj.getHeight() : 0;
      const w = obj.getWidth ? obj.getWidth() : 0;
      // In 3D, depth or height typically represents segment length
      const maxDim = Math.max(d, h, w);
      return maxDim > 2 ? maxDim : 30;
    }

    /**
     * Auto-detect mass of a limb object from custom variable or volume.
     */
    function detectLimbMass(obj) {
      if (!obj) return 1.0;
      if (obj.hasVariable && obj.hasVariable('Mass')) {
        const m = obj.getVariables().get('Mass').getAsNumber();
        if (m > 0) return m;
      }
      return 1.0;
    }

    /**
     * Measure anchor offset between object position and mesh center.
     */
    function measureAnchor(obj) {
      const anchor = [0, 0, 0];
      if (!obj) return anchor;
      const renderer = obj.getRenderer ? obj.getRenderer() : null;
      const three = renderer && renderer.get3DRendererObject ? renderer.get3DRendererObject() : null;
      if (three && three.position) {
        if (renderer.updatePosition) renderer.updatePosition();
        anchor[0] = three.position.x - obj.getX();
        anchor[1] = three.position.y - obj.getY();
        anchor[2] = three.position.z - (obj.getZ ? obj.getZ() : 0);
      }
      return anchor;
    }

    /**
     * Attach a limb object to a named socket.
     */
    function attachLimb(state, obj, socketName, length, mass) {
      if (!obj) return false;
      const len = length && length > 0 ? length : detectLimbLength(obj);
      const m = mass && mass > 0 ? mass : detectLimbMass(obj);
      const anchor = measureAnchor(obj);

      state.sockets.set(socketName, {
        object: obj,
        length: len,
        mass: m,
        anchor: anchor,
      });
      return true;
    }

    /**
     * Detach a limb from a socket.
     */
    function detachLimb(state, socketName) {
      return state.sockets.delete(socketName);
    }

    /**
     * Query limb length in a socket.
     */
    function getLimbLength(state, socketName) {
      const slot = state.sockets.get(socketName);
      return slot ? slot.length : 0;
    }

    /**
     * Compute total leg length (Thigh + Shin).
     */
    function getLegLength(state, side) {
      const thigh = getLimbLength(state, 'Thigh_' + side);
      const shin = getLimbLength(state, 'Shin_' + side);
      return thigh + shin;
    }

    /**
     * Analytical Closed-Form 2-Bone IK Solver (Sagittal Plane Constraint).
     * Solves Hip -> Knee -> Foot.
     *
     * @param {Object} hip   - {x, y, z}
     * @param {Object} foot  - {x, y, z}
     * @param {number} l1    - thigh length
     * @param {number} l2    - shin length
     * @param {Object} fwd   - {x, y} unit forward vector of torso
     * @param {Object} outKnee - {x, y, z} destination for calculated knee position
     */
    function solveTwoBoneIK(hip, foot, l1, l2, fwd, outKnee) {
      const dx = foot.x - hip.x;
      const dy = foot.y - hip.y;
      const dz = foot.z - hip.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);

      // Clamp distance to avoid triangle inequality violations / NaN
      const minD = Math.max(1, Math.abs(l1 - l2) + 0.1);
      const maxD = Math.max(minD, l1 + l2 - 0.1);
      const clampedD = Math.min(Math.max(d, minD), maxD);

      // Law of Cosines for knee interior angle: cos(B) = (l1^2 + l2^2 - d^2) / (2 * l1 * l2)
      const cosBeta = (l1 * l1 + l2 * l2 - clampedD * clampedD) / (2 * l1 * l2);
      const clampedCosBeta = Math.min(Math.max(cosBeta, -1), 1);
      const beta = Math.acos(clampedCosBeta);

      // Angle from hip-to-foot line to thigh: cos(A) = (l1^2 + d^2 - l2^2) / (2 * l1 * d)
      const cosAlpha = (l1 * l1 + clampedD * clampedD - l2 * l2) / (2 * l1 * clampedD);
      const clampedCosAlpha = Math.min(Math.max(cosAlpha, -1), 1);
      const alpha = Math.acos(clampedCosAlpha);

      // Unit vector from hip to foot
      const invD = 1 / (d > 0.001 ? d : 0.001);
      const ux = dx * invD;
      const uy = dy * invD;
      const uz = dz * invD;

      // Sagittal bend plane: perpendicular to hip-to-foot vector pointing forward
      // Projected fwd onto plane perpendicular to u: p = fwd - (fwd . u) * u
      const dot = fwd.x * ux + fwd.y * uy;
      let px = fwd.x - dot * ux;
      let py = fwd.y - dot * uy;
      let pz = -dot * uz;
      const pLen = Math.sqrt(px * px + py * py + pz * pz);
      if (pLen > 0.001) {
        px /= pLen;
        py /= pLen;
        pz /= pLen;
      } else {
        // Degenerate: pick horizontal forward fallback
        px = fwd.x;
        py = fwd.y;
        pz = 0;
      }

      // Knee position = hip + (cos(alpha) * u + sin(alpha) * p) * l1
      const sinAlpha = Math.sin(alpha);
      const cosA = Math.cos(alpha);
      outKnee.x = hip.x + (cosA * ux + sinAlpha * px) * l1;
      outKnee.y = hip.y + (cosA * uy + sinAlpha * py) * l1;
      outKnee.z = hip.z + (cosA * uz + sinAlpha * pz) * l1;
    }

    /**
     * Position and orient a 3D limb segment connecting joint A to joint B.
     * The segment's depth/length extends from A to B.
     */
    function orientSegment(obj, anchor, ax, ay, az, bx, by, bz) {
      if (!obj || obj._livingOnScene === false) return;
      const dx = bx - ax;
      const dy = by - ay;
      const dz = bz - az;
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (len < 0.001) return;

      // Position center of segment halfway between A and B
      const midX = ax + dx * 0.5;
      const midY = ay + dy * 0.5;
      const midZ = az + dz * 0.5;

      obj.setX(midX - anchor[0]);
      obj.setY(midY - anchor[1]);
      if (obj.setZ) obj.setZ(midZ - anchor[2]);

      // Calculate orientation (Yaw and Pitch)
      const dxy = Math.sqrt(dx * dx + dy * dy);
      const yaw = Math.atan2(dy, dx) * RAD2DEG;
      // In GDevelop: RotationX tilts on X, RotationY tilts on Y, Angle is Z yaw
      const pitch = Math.atan2(-dz, Math.max(0.001, dxy)) * RAD2DEG;

      if (obj.setRotationX && obj.setRotationY) {
        // Point depth axis along (dx, dy, dz)
        obj.setRotationX(pitch);
        obj.setRotationY(0);
        obj.setAngle(yaw);
      } else if (obj.setAngle) {
        obj.setAngle(yaw);
      }
    }

    /**
     * Main simulation tick running in doStepPreEvents.
     */
    function step(owner, behavior) {
      const state = getState(behavior);
      if (!owner || owner._livingOnScene === false) return;

      const ownerX = owner.getX();
      const ownerY = owner.getY();
      const ownerZ = owner.getZ ? owner.getZ() : 0;
      const angleRad = (owner.getAngle ? owner.getAngle() : 0) * DEG2RAD;

      // Unit Forward and Right vectors on ground plane
      _vFwd.x = Math.cos(angleRad);
      _vFwd.y = Math.sin(angleRad);
      _vFwd.z = 0;

      // Right is perpendicular (clockwise): (sin, -cos) in standard 2D, (sin, -cos) or (-sin, cos)
      _vRight.x = -Math.sin(angleRad);
      _vRight.y = Math.cos(angleRad);
      _vRight.z = 0;

      // Track horizontal movement delta
      if (state.lastX === null) {
        state.lastX = ownerX;
        state.lastY = ownerY;
      }
      const dx = ownerX - state.lastX;
      const dy = ownerY - state.lastY;
      const moveDist = Math.sqrt(dx * dx + dy * dy);
      state.lastX = ownerX;
      state.lastY = ownerY;
      state.currentSpeed = moveDist;

      // Measure Leg Lengths
      const lenL = getLegLength(state, 'L');
      const lenR = getLegLength(state, 'R');
      const hasLegL = lenL > 5;
      const hasLegR = lenR > 5;

      // Calculate Limp Severity: 0.0 = symmetric, 1.0 = missing leg or massive discrepancy
      if (!hasLegL && !hasLegR) {
        state.limpSeverity = 1.0;
      } else if (!hasLegL || !hasLegR) {
        state.limpSeverity = 1.0;
      } else {
        const maxLen = Math.max(lenL, lenR);
        state.limpSeverity = Math.min(1.0, Math.abs(lenL - lenR) / (maxLen > 0 ? maxLen : 1));
      }

      // Stride Length Calculation
      const strideL = hasLegL ? lenL * 0.75 : 30;
      const strideR = hasLegR ? lenR * 0.75 : 30;
      const nominalStride = Math.max(20, (strideL + strideR) * 0.5);

      // Advance Gait Phase
      if (moveDist > 0.01) {
        const dPhase = (moveDist / nominalStride) * state.stepFrequency;
        state.gaitPhase = (state.gaitPhase + dPhase) % 1.0;
      }

      const phase = state.gaitPhase;
      const halfPelvis = state.pelvisWidth * 0.5;

      // Hip Sockets in World Coordinates
      const hipLX = ownerX - _vRight.x * halfPelvis;
      const hipLY = ownerY - _vRight.y * halfPelvis;
      const hipRX = ownerX + _vRight.x * halfPelvis;
      const hipRY = ownerY + _vRight.y * halfPelvis;

      // Leg Gait Phases: Left is phase, Right is (phase + 0.5) % 1
      const phaseL = phase;
      const phaseR = (phase + 0.5) % 1.0;

      // Leg L Stance vs Swing: [0, 0.5) is Stance, [0.5, 1.0) is Swing
      const isStanceL = phaseL < 0.5;
      const isStanceR = phaseR < 0.5;

      state.leftJustTouchdown = false;
      state.rightJustTouchdown = false;

      // Update Left Foot
      if (isStanceL) {
        if (!state.leftFootPlanted) {
          state.leftFootPlanted = true;
          state.leftJustTouchdown = true;
        }
        // Foot planted on floor, hip travels forward relative to it
        // Target plant position updates when swing completes
      } else {
        // Swing Phase for Left Foot: Normalized progress u in [0, 1]
        state.leftFootPlanted = false;
        const u = (phaseL - 0.5) * 2.0;

        // Liftoff point -> Target Landing Point
        const landX = hipLX + _vFwd.x * (strideL * 0.5);
        const landY = hipLY + _vFwd.y * (strideL * 0.5);

        if (u < 0.1) {
          // Initialize liftoff anchor
          state.footLiftoffL.x = state.footPlantL.x;
          state.footLiftoffL.y = state.footPlantL.y;
        }

        // Parabolic step clearance height
        const liftZ = state.groundZ + 4.0 * state.stepHeight * u * (1.0 - u);

        state.footPlantL.x = state.footLiftoffL.x + (landX - state.footLiftoffL.x) * u;
        state.footPlantL.y = state.footLiftoffL.y + (landY - state.footLiftoffL.y) * u;
        state.footPlantL.z = liftZ;
      }

      // Update Right Foot
      if (isStanceR) {
        if (!state.rightFootPlanted) {
          state.rightFootPlanted = true;
          state.rightJustTouchdown = true;
        }
      } else {
        state.rightFootPlanted = false;
        const u = (phaseR - 0.5) * 2.0;

        const landX = hipRX + _vFwd.x * (strideR * 0.5);
        const landY = hipRY + _vFwd.y * (strideR * 0.5);

        if (u < 0.1) {
          state.footLiftoffR.x = state.footPlantR.x;
          state.footLiftoffR.y = state.footPlantR.y;
        }

        const liftZ = state.groundZ + 4.0 * state.stepHeight * u * (1.0 - u);

        state.footPlantR.x = state.footLiftoffR.x + (landX - state.footLiftoffR.x) * u;
        state.footPlantR.y = state.footLiftoffR.y + (landY - state.footLiftoffR.y) * u;
        state.footPlantR.z = liftZ;
      }

      // When stationary, keep feet under hips
      if (moveDist < 0.01) {
        state.footPlantL.x = hipLX;
        state.footPlantL.y = hipLY;
        state.footPlantL.z = state.groundZ;
        state.footPlantR.x = hipRX;
        state.footPlantR.y = hipRY;
        state.footPlantR.z = state.groundZ;
      }

      // Emergent Pelvis Height & Limp Roll Tilt
      let hipZ_L = state.groundZ + (hasLegL ? lenL * 0.95 : 20);
      let hipZ_R = state.groundZ + (hasLegR ? lenR * 0.95 : 20);

      // Height bobbing driven by stance leg support
      if (isStanceL && hasLegL) {
        const dX = hipLX - state.footPlantL.x;
        const dY = hipLY - state.footPlantL.y;
        const dHoriz = Math.sqrt(dX * dX + dY * dY);
        hipZ_L = state.groundZ + Math.sqrt(Math.max(1, lenL * lenL - dHoriz * dHoriz));
      }
      if (isStanceR && hasLegR) {
        const dX = hipRX - state.footPlantR.x;
        const dY = hipRY - state.footPlantR.y;
        const dHoriz = Math.sqrt(dX * dX + dY * dY);
        hipZ_R = state.groundZ + Math.sqrt(Math.max(1, lenR * lenR - dHoriz * dHoriz));
      }

      // Torso Root Elevation
      const nominalPelvisZ = (hipZ_L + hipZ_R) * 0.5;
      if (owner.setZ) {
        owner.setZ(nominalPelvisZ);
      }

      // Pelvis Roll Angle (degrees): Tilt towards shorter leg
      const zDiff = hipZ_L - hipZ_R;
      state.pelvisRoll = Math.atan2(zDiff, state.pelvisWidth) * RAD2DEG;

      // Apply tilt to Torso if supported
      if (owner.setRotationY) {
        owner.setRotationY(state.pelvisRoll);
      }

      // Assemble Left Leg IK
      const l1_L = getLimbLength(state, 'Thigh_L');
      const l2_L = getLimbLength(state, 'Shin_L');
      _vHip.x = hipLX; _vHip.y = hipLY; _vHip.z = hipZ_L;
      _vFoot.x = state.footPlantL.x; _vFoot.y = state.footPlantL.y; _vFoot.z = state.footPlantL.z;

      solveTwoBoneIK(_vHip, _vFoot, l1_L, l2_L, _vFwd, _vKnee);

      const slotThighL = state.sockets.get('Thigh_L');
      if (slotThighL) {
        orientSegment(slotThighL.object, slotThighL.anchor, _vHip.x, _vHip.y, _vHip.z, _vKnee.x, _vKnee.y, _vKnee.z);
      }
      const slotShinL = state.sockets.get('Shin_L');
      if (slotShinL) {
        orientSegment(slotShinL.object, slotShinL.anchor, _vKnee.x, _vKnee.y, _vKnee.z, _vFoot.x, _vFoot.y, _vFoot.z);
      }
      const slotFootL = state.sockets.get('Foot_L');
      if (slotFootL && slotFootL.object && slotFootL.object._livingOnScene !== false) {
        slotFootL.object.setX(_vFoot.x - slotFootL.anchor[0]);
        slotFootL.object.setY(_vFoot.y - slotFootL.anchor[1]);
        if (slotFootL.object.setZ) slotFootL.object.setZ(_vFoot.z - slotFootL.anchor[2]);
        if (slotFootL.object.setAngle) slotFootL.object.setAngle(owner.getAngle ? owner.getAngle() : 0);
      }

      // Assemble Right Leg IK
      const l1_R = getLimbLength(state, 'Thigh_R');
      const l2_R = getLimbLength(state, 'Shin_R');
      _vHip.x = hipRX; _vHip.y = hipRY; _vHip.z = hipZ_R;
      _vFoot.x = state.footPlantR.x; _vFoot.y = state.footPlantR.y; _vFoot.z = state.footPlantR.z;

      solveTwoBoneIK(_vHip, _vFoot, l1_R, l2_R, _vFwd, _vKnee);

      const slotThighR = state.sockets.get('Thigh_R');
      if (slotThighR) {
        orientSegment(slotThighR.object, slotThighR.anchor, _vHip.x, _vHip.y, _vHip.z, _vKnee.x, _vKnee.y, _vKnee.z);
      }
      const slotShinR = state.sockets.get('Shin_R');
      if (slotShinR) {
        orientSegment(slotShinR.object, slotShinR.anchor, _vKnee.x, _vKnee.y, _vKnee.z, _vFoot.x, _vFoot.y, _vFoot.z);
      }
      const slotFootR = state.sockets.get('Foot_R');
      if (slotFootR && slotFootR.object && slotFootR.object._livingOnScene !== false) {
        slotFootR.object.setX(_vFoot.x - slotFootR.anchor[0]);
        slotFootR.object.setY(_vFoot.y - slotFootR.anchor[1]);
        if (slotFootR.object.setZ) slotFootR.object.setZ(_vFoot.z - slotFootR.anchor[2]);
        if (slotFootR.object.setAngle) slotFootR.object.setAngle(owner.getAngle ? owner.getAngle() : 0);
      }

      // Head Attachment
      const slotHead = state.sockets.get('Head');
      if (slotHead && slotHead.object && slotHead.object._livingOnScene !== false) {
        const neckZ = nominalPelvisZ + state.torsoHeight;
        slotHead.object.setX(ownerX - slotHead.anchor[0]);
        slotHead.object.setY(ownerY - slotHead.anchor[1]);
        if (slotHead.object.setZ) slotHead.object.setZ(neckZ - slotHead.anchor[2]);
        if (slotHead.object.setAngle) slotHead.object.setAngle(owner.getAngle ? owner.getAngle() : 0);
      }

      // Arms Simulation: Contralateral swing with mass inertia lag
      const halfShoulder = state.shoulderWidth * 0.5;
      const shoulderZ = nominalPelvisZ + state.torsoHeight * 0.85;

      const shoulderLX = ownerX - _vRight.x * halfShoulder;
      const shoulderLY = ownerY - _vRight.y * halfShoulder;
      const shoulderRX = ownerX + _vRight.x * halfShoulder;
      const shoulderRY = ownerY + _vRight.y * halfShoulder;

      // Target swing angle (contralateral: left arm swings forward with right leg)
      const targetSwingL = Math.sin(phase * TWO_PI) * 28.0;
      const targetSwingR = -Math.sin(phase * TWO_PI) * 28.0;

      // Inertia lag filter based on arm mass
      const slotArmL = state.sockets.get('UpperArm_L');
      const massL = slotArmL ? slotArmL.mass : 1.0;
      const lagL = 1.0 / (1.0 + massL * state.armSwingDrag);
      state.armAngleL += (targetSwingL - state.armAngleL) * lagL;

      const slotArmR = state.sockets.get('UpperArm_R');
      const massR = slotArmR ? slotArmR.mass : 1.0;
      const lagR = 1.0 / (1.0 + massR * state.armSwingDrag);
      state.armAngleR += (targetSwingR - state.armAngleR) * lagR;

      // Position Left Arm
      if (slotArmL) {
        const armLen = slotArmL.length;
        const swingRad = state.armAngleL * DEG2RAD;
        const handX = shoulderLX + _vFwd.x * Math.sin(swingRad) * armLen;
        const handY = shoulderLY + _vFwd.y * Math.sin(swingRad) * armLen;
        const handZ = shoulderZ - Math.cos(swingRad) * armLen;
        orientSegment(slotArmL.object, slotArmL.anchor, shoulderLX, shoulderLY, shoulderZ, handX, handY, handZ);

        // Forearm / Hand if attached
        const slotForearmL = state.sockets.get('Forearm_L');
        if (slotForearmL) {
          const foreLen = slotForearmL.length;
          const elbowRad = (state.armAngleL + 20.0) * DEG2RAD;
          const endX = handX + _vFwd.x * Math.sin(elbowRad) * foreLen;
          const endY = handY + _vFwd.y * Math.sin(elbowRad) * foreLen;
          const endZ = handZ - Math.cos(elbowRad) * foreLen;
          orientSegment(slotForearmL.object, slotForearmL.anchor, handX, handY, handZ, endX, endY, endZ);
        }
      }

      // Position Right Arm
      if (slotArmR) {
        const armLen = slotArmR.length;
        const swingRad = state.armAngleR * DEG2RAD;
        const handX = shoulderRX + _vFwd.x * Math.sin(swingRad) * armLen;
        const handY = shoulderRY + _vFwd.y * Math.sin(swingRad) * armLen;
        const handZ = shoulderZ - Math.cos(swingRad) * armLen;
        orientSegment(slotArmR.object, slotArmR.anchor, shoulderRX, shoulderRY, shoulderZ, handX, handY, handZ);

        const slotForearmR = state.sockets.get('Forearm_R');
        if (slotForearmR) {
          const foreLen = slotForearmR.length;
          const elbowRad = (state.armAngleR + 20.0) * DEG2RAD;
          const endX = handX + _vFwd.x * Math.sin(elbowRad) * foreLen;
          const endY = handY + _vFwd.y * Math.sin(elbowRad) * foreLen;
          const endZ = handZ - Math.cos(elbowRad) * foreLen;
          orientSegment(slotForearmR.object, slotForearmR.anchor, handX, handY, handZ, endX, endY, endZ);
        }
      }
    }

    return {
      getState: getState,
      dispose: dispose,
      attachLimb: attachLimb,
      detachLimb: detachLimb,
      getLimbLength: getLimbLength,
      getLegLength: getLegLength,
      solveTwoBoneIK: solveTwoBoneIK,
      step: step,
      SOCKET_NAMES: SOCKET_NAMES,
    };
  })();
}
