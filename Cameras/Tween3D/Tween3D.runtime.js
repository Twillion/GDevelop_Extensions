/**
 * Tween3D v2.6.2 — 3D Camera & 3D Object Tweening for GDevelop 5 (Three.js backend).
 *
 * Provides:
 *  - Smooth 3D Camera position, shortest-path quaternion SLERP rotation, FOV, push/dolly, and full shot tweens
 *  - CameraShot3D markers + instant cuts & smooth blends with automatic channel conflict cancellation
 *  - Camera Look-At position & object (with XYZ offset, Dutch roll, and live target tracking)
 *  - Camera Orbit/Arc around a point or object (Relative delta or Absolute angle)
 *  - Constant-speed Centripetal Catmull-Rom 3D spline paths (PathWaypoint3D behaviors, coordinates, or JSON)
 *  - Async await actions (AwaitCameraTween3D / AwaitTween3D) for top-to-bottom cutscene sequencing
 *  - 3D Object behavior tweens (Position XYZ, SLERP Rotation, Uniform/XYZ Scale, Size W/H/D,
 *    Look-At, Match 3D Object, Follow 3D Path, per-object TimeScale, Destroy on finish)
 *  - Full compatibility with CameraTweens3D and InGameCamera3D
 *
 * Verified against GDevelop 5.6.279 GDJS runtime conventions:
 *  - Frame order: behavior doStepPreEvents -> callbacksRuntimeScenePreEvents -> events ->
 *    behavior doStepPostEvents -> callbacksRuntimeScenePostEvents -> render().
 *  - Camera Y is negated in Three.js space; camera Euler order is 'ZYX' with Z negated
 *    (`layer.setCameraRotation(deg)` sets `cam.rotation.z = -toRad(deg)`).
 *  - 3D object Euler order is 'ZYX' with NO Z negation (`setRotationX`, `setRotationY`, `setAngle`).
 *  - `layer.getCameraZ(fov)` and `layer.setCameraZ(z, fov)` always receive explicit `fov` (or `null`
 *    for orthographic cameras) so `_isCameraZDirty` never causes drift.
 *
 * Author: Twillion
 */
(function () {
  if (typeof gdjs === 'undefined') return;
  if (gdjs.__tween3D) return;

  var VERSION = '2.6.2';
  var nextAnonymousTweenId = 0;
  var DEG2RAD = Math.PI / 180;
  var RAD2DEG = 180 / Math.PI;
  var EPS = 1e-6;
  var SAMPLES_PER_SEGMENT = 32;

  var CH_POS = 1;
  var CH_ROT = 2;
  var CH_FOV = 4;

  /* ---------------------------------------------------------------- Warnings */

  var warnedKeys = {};
  function warnOnce(key, message) {
    if (warnedKeys[key]) return;
    warnedKeys[key] = true;
    if (typeof console !== 'undefined' && console.warn) {
      console.warn('[Tween3D] ' + message);
    }
  }

  /* ----------------------------------------------------------------- Helpers */

  function optBool(v, def) {
    if (v === undefined || v === null || v === '') return !!def;
    if (typeof v === 'string') {
      var s = v.toLowerCase();
      if (s === 'false' || s === 'no' || s === '0') return false;
      if (s === 'true' || s === 'yes' || s === '1') return true;
    }
    return !!v;
  }

  function optNum(v, def) {
    if (v === undefined || v === null || v === '') return def;
    var n = Number(v);
    return isFinite(n) ? n : def;
  }

  function clamp(v, min, max) {
    return v < min ? min : (v > max ? max : v);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function expLerp(a, b, t) {
    if (!(a > 0) || !(b > 0)) return a + (b - a) * t;
    return a * Math.pow(b / a, t);
  }

  function shortestAngleDeltaDeg(fromDeg, toDeg) {
    var diff = toDeg - fromDeg;
    var wrapped = (((diff + 180) % 360) + 360) % 360 - 180;
    return wrapped;
  }

  function isDead(obj) {
    return !obj || obj._livingOnScene === false;
  }

  function isInGameEditor(runtimeScene) {
    try {
      var game = runtimeScene && typeof runtimeScene.getGame === 'function' ? runtimeScene.getGame() : null;
      return !!(game && typeof game.isInGameEdition === 'function' && game.isInGameEdition());
    } catch (e) {
      return false;
    }
  }

  function objCenterX(obj) {
    if (!obj) return 0;
    return typeof obj.getCenterXInScene === 'function' ? obj.getCenterXInScene() : (obj.getX ? obj.getX() : 0);
  }

  function objCenterY(obj) {
    if (!obj) return 0;
    return typeof obj.getCenterYInScene === 'function' ? obj.getCenterYInScene() : (obj.getY ? obj.getY() : 0);
  }

  function objCenterZ(obj) {
    if (!obj) return 0;
    if (typeof obj.getCenterZInScene === 'function') return obj.getCenterZInScene();
    return typeof obj.getZ === 'function' ? obj.getZ() : 0;
  }

  function objZ(obj) {
    return obj && typeof obj.getZ === 'function' ? obj.getZ() : 0;
  }

  function safeSetZ(obj, z) {
    if (obj && typeof obj.setZ === 'function') obj.setZ(z);
  }

  function objRotX(obj) {
    return obj && typeof obj.getRotationX === 'function' ? obj.getRotationX() : 0;
  }

  function objRotY(obj) {
    return obj && typeof obj.getRotationY === 'function' ? obj.getRotationY() : 0;
  }

  function objRotZ(obj) {
    return obj && typeof obj.getAngle === 'function' ? obj.getAngle() : 0;
  }

  function setObjEulerDeg(obj, rx, ry, rz) {
    if (!obj) return;
    if (typeof obj.setRotationX === 'function') obj.setRotationX(rx);
    if (typeof obj.setRotationY === 'function') obj.setRotationY(ry);
    if (typeof obj.setAngle === 'function') obj.setAngle(rz);
  }

  function setObjScale(obj, sx, sy, sz) {
    if (!obj) return;
    if (typeof obj.setScaleX === 'function') obj.setScaleX(sx);
    if (typeof obj.setScaleY === 'function') obj.setScaleY(sy);
    if (typeof obj.setScaleZ === 'function') obj.setScaleZ(sz);
    var r = obj._renderer || (typeof obj.getRenderer === 'function' ? obj.getRenderer() : null);
    if (
      r &&
      typeof r.updateTextureUvMapping === 'function' &&
      r._boxMesh &&
      r._boxMesh.scale &&
      typeof r._boxMesh.scale.set === 'function' &&
      typeof obj.getOriginalWidth === 'function' &&
      typeof obj.getOriginalHeight === 'function' &&
      typeof obj.getOriginalDepth === 'function' &&
      typeof obj.getWidth === 'function' &&
      typeof obj.getHeight === 'function' &&
      typeof obj.getDepth === 'function'
    ) {
      // Lock Cube3D UV tiling to base dimensions so scale tweens zoom the texture cleanly
      var curW = typeof obj.isFlippedX === 'function' && obj.isFlippedX() ? -obj.getWidth() : obj.getWidth();
      var curH = typeof obj.isFlippedY === 'function' && obj.isFlippedY() ? -obj.getHeight() : obj.getHeight();
      var curD = typeof obj.isFlippedZ === 'function' && obj.isFlippedZ() ? -obj.getDepth() : obj.getDepth();
      r._boxMesh.scale.set(
        obj.getOriginalWidth(),
        obj.getOriginalHeight(),
        obj.getOriginalDepth()
      );
      r.updateTextureUvMapping();
      r._boxMesh.scale.set(curW, curH, curD);
    }
  }

  function readObjEulerQuat(obj) {
    return eulerZYXToQuat(
      objRotX(obj) * DEG2RAD,
      objRotY(obj) * DEG2RAD,
      objRotZ(obj) * DEG2RAD
    );
  }

  /* ------------------------------------------------------------- Math Module */

  function quatIdentity() {
    return { x: 0, y: 0, z: 0, w: 1 };
  }

  function quatCopy(q) {
    return { x: q.x, y: q.y, z: q.z, w: q.w };
  }

  function quatNormalize(q) {
    var len = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
    if (len < 1e-12) return { x: 0, y: 0, z: 0, w: 1 };
    var inv = 1 / len;
    return { x: q.x * inv, y: q.y * inv, z: q.z * inv, w: q.w * inv };
  }

  function quatConjugate(q) {
    return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
  }

  function quatMultiply(a, b) {
    var qax = a.x, qay = a.y, qaz = a.z, qaw = a.w;
    var qbx = b.x, qby = b.y, qbz = b.z, qbw = b.w;
    return {
      x: qax * qbw + qaw * qbx + qay * qbz - qaz * qby,
      y: qay * qbw + qaw * qby + qaz * qbx - qax * qbz,
      z: qaz * qbw + qaw * qbz + qax * qby - qay * qbx,
      w: qaw * qbw - qax * qbx - qay * qby - qaz * qbz
    };
  }

  function quatFromAxisAngle(ax, ay, az, angleRad) {
    var half = angleRad * 0.5;
    var s = Math.sin(half);
    return { x: ax * s, y: ay * s, z: az * s, w: Math.cos(half) };
  }

  function rotateVecByQuat(v, q) {
    var vx = v[0], vy = v[1], vz = v[2];
    var qx = q.x, qy = q.y, qz = q.z, qw = q.w;
    var ix = qw * vx + qy * vz - qz * vy;
    var iy = qw * vy + qz * vx - qx * vz;
    var iz = qw * vz + qx * vy - qy * vx;
    var iw = -qx * vx - qy * vy - qz * vz;
    return [
      ix * qw + iw * -qx + iy * -qz - iz * -qy,
      iy * qw + iw * -qy + iz * -qx - ix * -qz,
      iz * qw + iw * -qz + ix * -qy - iy * -qx
    ];
  }

  /** Matches Three.js Quaternion.setFromEuler(Euler(rx, ry, rz, 'ZYX')). */
  function eulerZYXToQuat(rxRad, ryRad, rzRad) {
    var c1 = Math.cos(rxRad * 0.5), s1 = Math.sin(rxRad * 0.5);
    var c2 = Math.cos(ryRad * 0.5), s2 = Math.sin(ryRad * 0.5);
    var c3 = Math.cos(rzRad * 0.5), s3 = Math.sin(rzRad * 0.5);
    return quatNormalize({
      x: s1 * c2 * c3 - c1 * s2 * s3,
      y: c1 * s2 * c3 + s1 * c2 * s3,
      z: c1 * c2 * s3 - s1 * s2 * c3,
      w: c1 * c2 * c3 + s1 * s2 * s3
    });
  }

  /** Matches Three.js Euler.setFromRotationMatrix(..., 'ZYX'). */
  function quatToEulerZYX(q) {
    var n = quatNormalize(q);
    var x = n.x, y = n.y, z = n.z, w = n.w;
    var xx = x * x, yy = y * y, zz = z * z;
    var xy = x * y, xz = x * z, yz = y * z;
    var xw = x * w, yw = y * w, zw = z * w;

    var m11 = 1 - 2 * (yy + zz);
    var m12 = 2 * (xy - zw);
    var m21 = 2 * (xy + zw);
    var m22 = 1 - 2 * (xx + zz);
    var m31 = 2 * (xz - yw);
    var m32 = 2 * (yz + xw);
    var m33 = 1 - 2 * (xx + yy);

    var ry = Math.asin(-clamp(m31, -1, 1));
    var rx, rz;
    if (Math.abs(m31) < 0.9999999) {
      rx = Math.atan2(m32, m33);
      rz = Math.atan2(m21, m11);
    } else {
      rx = 0;
      rz = Math.atan2(-m12, m22);
    }
    return { x: rx, y: ry, z: rz };
  }

  /** Build quaternion from 3x3 column vectors (row-major args). Matches Three.js setFromRotationMatrix. */
  function basisToQuat(m11, m12, m13, m21, m22, m23, m31, m32, m33) {
    var trace = m11 + m22 + m33;
    var s, x, y, z, w;
    if (trace > 0) {
      s = 0.5 / Math.sqrt(trace + 1.0);
      w = 0.25 / s;
      x = (m32 - m23) * s;
      y = (m13 - m31) * s;
      z = (m21 - m12) * s;
    } else if (m11 > m22 && m11 > m33) {
      s = 2.0 * Math.sqrt(1.0 + m11 - m22 - m33);
      w = (m32 - m23) / s;
      x = 0.25 * s;
      y = (m12 + m21) / s;
      z = (m13 + m31) / s;
    } else if (m22 > m33) {
      s = 2.0 * Math.sqrt(1.0 + m22 - m11 - m33);
      w = (m13 - m31) / s;
      x = (m12 + m21) / s;
      y = 0.25 * s;
      z = (m23 + m32) / s;
    } else {
      s = 2.0 * Math.sqrt(1.0 + m33 - m11 - m22);
      w = (m21 - m12) / s;
      x = (m13 + m31) / s;
      y = (m23 + m32) / s;
      z = 0.25 * s;
    }
    return quatNormalize({ x: x, y: y, z: z, w: w });
  }

  /** Shortest-path SLERP supporting unclamped t (e.g. easeOutBack / elastic). */
  function slerpQuatUnclamped(q0, q1, t) {
    var ax = q0.x, ay = q0.y, az = q0.z, aw = q0.w;
    var bx = q1.x, by = q1.y, bz = q1.z, bw = q1.w;

    var dot = ax * bx + ay * by + az * bz + aw * bw;
    if (dot < 0) {
      bx = -bx; by = -by; bz = -bz; bw = -bw;
      dot = -dot;
    }

    if (t === 0) return quatNormalize({ x: ax, y: ay, z: az, w: aw });
    if (t === 1) return quatNormalize({ x: bx, y: by, z: bz, w: bw });

    var cosHalf = clamp(dot, -1, 1);
    var halfTheta = Math.acos(cosHalf);
    var sinHalf = Math.sqrt(Math.max(0, 1 - cosHalf * cosHalf));

    if (halfTheta < 1e-5 || sinHalf < 1e-5) {
      return quatNormalize({
        x: ax + t * (bx - ax),
        y: ay + t * (by - ay),
        z: az + t * (bz - az),
        w: aw + t * (bw - aw)
      });
    }

    var w0 = Math.sin((1 - t) * halfTheta) / sinHalf;
    var w1 = Math.sin(t * halfTheta) / sinHalf;
    return quatNormalize({
      x: w0 * ax + w1 * bx,
      y: w0 * ay + w1 * by,
      z: w0 * az + w1 * bz,
      w: w0 * aw + w1 * bw
    });
  }

  function cross(ax, ay, az, bx, by, bz) {
    return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
  }

  function norm3(x, y, z) {
    var l = Math.sqrt(x * x + y * y + z * z);
    if (l < 1e-12) return null;
    return [x / l, y / l, z / l];
  }

  /**
   * Compute Three.js camera quaternion looking from GDevelop (ex, ey, ez)
   * toward GDevelop (tx, ty, tz), matching Scene3DTools.turnCameraTowardPosition.
   */
  function cameraLookAtQuat(ex, ey, ez, tx, ty, tz, standOnY, rollDeg, fallbackQuat) {
    // Convert eye and target to Three.js world space (Y negated).
    var zx = ex - tx;
    var zy = (-ey) - (-ty);
    var zz = ez - tz;
    var zAxis = norm3(zx, zy, zz);
    if (!zAxis) return fallbackQuat ? quatCopy(fallbackQuat) : quatIdentity();

    var upX = 0, upY = standOnY ? 1 : 0, upZ = standOnY ? 0 : 1;
    var xRaw = cross(upX, upY, upZ, zAxis[0], zAxis[1], zAxis[2]);
    var xAxis = norm3(xRaw[0], xRaw[1], xRaw[2]);

    if (!xAxis) {
      // Degenerate: look direction is collinear with up vector. Match Three.js Matrix4.lookAt nudge.
      var tzNudgeX = zAxis[0], tzNudgeY = zAxis[1], tzNudgeZ = zAxis[2];
      if (Math.abs(upZ) === 1) tzNudgeX += 0.0001;
      else tzNudgeZ += 0.0001;
      var zNudged = norm3(tzNudgeX, tzNudgeY, tzNudgeZ) || zAxis;
      zAxis = zNudged;
      var xNudged = cross(upX, upY, upZ, zAxis[0], zAxis[1], zAxis[2]);
      xAxis = norm3(xNudged[0], xNudged[1], xNudged[2]) || [1, 0, 0];
    }

    var yRaw = cross(zAxis[0], zAxis[1], zAxis[2], xAxis[0], xAxis[1], xAxis[2]);
    var yAxis = norm3(yRaw[0], yRaw[1], yRaw[2]) || [0, 1, 0];

    var q = basisToQuat(
      xAxis[0], yAxis[0], zAxis[0],
      xAxis[1], yAxis[1], zAxis[1],
      xAxis[2], yAxis[2], zAxis[2]
    );

    if (rollDeg) {
      // Negative rollDeg around local +Z matches layer.setCameraRotation(+deg) -> cam.rotation.z = -toRad(deg).
      q = quatMultiply(q, quatFromAxisAngle(0, 0, 1, -rollDeg * DEG2RAD));
    }
    return q;
  }

  var FORWARD_VECTORS = {
    '+X': [1, 0, 0],
    '-X': [-1, 0, 0],
    '+Y': [0, 1, 0],
    '-Y': [0, -1, 0],
    '+Z': [0, 0, 1],
    '-Z': [0, 0, -1]
  };

  /** Aligns object local axis -> +X in object space so (qBasis * qAlign) points local axis at target. */
  var AXIS_ALIGN_QUAT = {
    '+X': { x: 0, y: 0, z: 0, w: 1 },
    '-X': quatFromAxisAngle(0, 0, 1, Math.PI),
    '+Y': quatFromAxisAngle(0, 0, 1, -Math.PI * 0.5),
    '-Y': quatFromAxisAngle(0, 0, 1, Math.PI * 0.5),
    '+Z': quatFromAxisAngle(0, 1, 0, Math.PI * 0.5),
    '-Z': quatFromAxisAngle(0, 1, 0, -Math.PI * 0.5)
  };

  /**
   * Compute Three.js camera quaternion matching a 3D marker object's pose,
   * using the same convention as InGameCamera3D (+X forward, +Z up; -Y up when filming along +-Z).
   */
  function markerCameraQuat(markerObj, forwardAxis, rollDeg) {
    var qObj = readObjEulerQuat(markerObj);
    var axisKey = FORWARD_VECTORS[forwardAxis] ? forwardAxis : '+X';
    var fwdLocal = FORWARD_VECTORS[axisKey];
    var upLocal = (axisKey === '+Z' || axisKey === '-Z') ? [0, -1, 0] : [0, 0, 1];

    var fwdGD = rotateVecByQuat(fwdLocal, qObj);
    var upGD = rotateVecByQuat(upLocal, qObj);

    // GDevelop -> Three world space (negate Y).
    var zAxis = norm3(-fwdGD[0], fwdGD[1], -fwdGD[2]) || [0, 0, 1];
    var up3 = [upGD[0], -upGD[1], upGD[2]];

    var xRaw = cross(up3[0], up3[1], up3[2], zAxis[0], zAxis[1], zAxis[2]);
    var xAxis = norm3(xRaw[0], xRaw[1], xRaw[2]);
    if (!xAxis) {
      var nudge = [zAxis[0], zAxis[1], zAxis[2]];
      if (Math.abs(up3[2]) > 0.9) nudge[0] += 0.0001; else nudge[2] += 0.0001;
      zAxis = norm3(nudge[0], nudge[1], nudge[2]) || zAxis;
      xRaw = cross(up3[0], up3[1], up3[2], zAxis[0], zAxis[1], zAxis[2]);
      xAxis = norm3(xRaw[0], xRaw[1], xRaw[2]) || [1, 0, 0];
    }

    var yRaw = cross(zAxis[0], zAxis[1], zAxis[2], xAxis[0], xAxis[1], xAxis[2]);
    var yAxis = norm3(yRaw[0], yRaw[1], yRaw[2]) || [0, 1, 0];

    var q = basisToQuat(
      xAxis[0], yAxis[0], zAxis[0],
      xAxis[1], yAxis[1], zAxis[1],
      xAxis[2], yAxis[2], zAxis[2]
    );

    if (rollDeg) {
      q = quatMultiply(q, quatFromAxisAngle(0, 0, 1, -rollDeg * DEG2RAD));
    }
    return q;
  }

  /**
   * Compute 3D object quaternion (GDevelop object space, ZYX order, +Z world up)
   * pointing `forwardAxis` from (ox, oy, oz) toward (tx, ty, tz).
   */
  function objectLookAtQuat(ox, oy, oz, tx, ty, tz, forwardAxis, fallbackQuat) {
    var fwd = norm3(tx - ox, ty - oy, tz - oz);
    if (!fwd) return fallbackQuat ? quatCopy(fallbackQuat) : quatIdentity();

    var upX = 0, upY = 0, upZ = 1;
    var yRaw = cross(upX, upY, upZ, fwd[0], fwd[1], fwd[2]);
    var colY = norm3(yRaw[0], yRaw[1], yRaw[2]);
    if (!colY) {
      // Looking straight along Z+ or Z-: use +Y as temporary reference up.
      yRaw = cross(0, 1, 0, fwd[0], fwd[1], fwd[2]);
      colY = norm3(yRaw[0], yRaw[1], yRaw[2]) || [0, 1, 0];
    }
    var zRaw = cross(fwd[0], fwd[1], fwd[2], colY[0], colY[1], colY[2]);
    var colZ = norm3(zRaw[0], zRaw[1], zRaw[2]) || [0, 0, 1];

    var qBasis = basisToQuat(
      fwd[0], colY[0], colZ[0],
      fwd[1], colY[1], colZ[1],
      fwd[2], colY[2], colZ[2]
    );
    var align = AXIS_ALIGN_QUAT[forwardAxis] || AXIS_ALIGN_QUAT['+X'];
    return quatMultiply(qBasis, align);
  }

  /* ----------------------------------------------------------- Easing Module */

  // All 35 standard GDevelop Shifty/Penner easings + cubic-bezier(x1, y1, x2, y2).
  var EASINGS = {
    linear: function (t) { return t; },
    easeInQuad: function (t) { return t * t; },
    easeOutQuad: function (t) { return -(Math.pow(t - 1, 2) - 1); },
    easeInOutQuad: function (t) { return (t /= 0.5) < 1 ? 0.5 * t * t : -0.5 * ((t -= 2) * t - 2); },
    easeInCubic: function (t) { return t * t * t; },
    easeOutCubic: function (t) { return Math.pow(t - 1, 3) + 1; },
    easeInOutCubic: function (t) { return (t /= 0.5) < 1 ? 0.5 * Math.pow(t, 3) : 0.5 * (Math.pow(t - 2, 3) + 2); },
    easeInQuart: function (t) { return Math.pow(t, 4); },
    easeOutQuart: function (t) { return -(Math.pow(t - 1, 4) - 1); },
    easeInOutQuart: function (t) { return (t /= 0.5) < 1 ? 0.5 * Math.pow(t, 4) : -0.5 * ((t -= 2) * Math.pow(t, 3) - 2); },
    easeInQuint: function (t) { return Math.pow(t, 5); },
    easeOutQuint: function (t) { return Math.pow(t - 1, 5) + 1; },
    easeInOutQuint: function (t) { return (t /= 0.5) < 1 ? 0.5 * Math.pow(t, 5) : 0.5 * (Math.pow(t - 2, 5) + 2); },
    easeInSine: function (t) { return -Math.cos(t * (Math.PI / 2)) + 1; },
    easeOutSine: function (t) { return Math.sin(t * (Math.PI / 2)); },
    easeInOutSine: function (t) { return -0.5 * (Math.cos(Math.PI * t) - 1); },
    easeInExpo: function (t) { return t === 0 ? 0 : Math.pow(2, 10 * (t - 1)); },
    easeOutExpo: function (t) { return t === 1 ? 1 : -Math.pow(2, -10 * t) + 1; },
    easeInOutExpo: function (t) {
      if (t === 0) return 0;
      if (t === 1) return 1;
      return (t /= 0.5) < 1 ? 0.5 * Math.pow(2, 10 * (t - 1)) : 0.5 * (-Math.pow(2, -10 * --t) + 2);
    },
    easeInCirc: function (t) { return -(Math.sqrt(Math.max(0, 1 - t * t)) - 1); },
    easeOutCirc: function (t) { return Math.sqrt(Math.max(0, 1 - Math.pow(t - 1, 2))); },
    easeInOutCirc: function (t) {
      return (t /= 0.5) < 1
        ? -0.5 * (Math.sqrt(Math.max(0, 1 - t * t)) - 1)
        : 0.5 * (Math.sqrt(Math.max(0, 1 - (t -= 2) * t)) + 1);
    },
    easeOutBounce: function (t) {
      if (t < 1 / 2.75) return 7.5625 * t * t;
      if (t < 2 / 2.75) return 7.5625 * (t -= 1.5 / 2.75) * t + 0.75;
      if (t < 2.5 / 2.75) return 7.5625 * (t -= 2.25 / 2.75) * t + 0.9375;
      return 7.5625 * (t -= 2.625 / 2.75) * t + 0.984375;
    },
    easeInBack: function (t) {
      var s = 1.70158;
      return t * t * ((s + 1) * t - s);
    },
    easeOutBack: function (t) {
      var s = 1.70158;
      return (t = t - 1) * t * ((s + 1) * t + s) + 1;
    },
    easeInOutBack: function (t) {
      var s = 1.70158;
      return (t /= 0.5) < 1
        ? 0.5 * (t * t * (((s *= 1.525) + 1) * t - s))
        : 0.5 * ((t -= 2) * t * (((s *= 1.525) + 1) * t + s) + 2);
    },
    elastic: function (t) {
      return -1 * Math.pow(4, -8 * t) * Math.sin((t * 6 - 1) * (2 * Math.PI) / 2) + 1;
    },
    swingFromTo: function (t) {
      var s = 1.70158;
      return (t /= 0.5) < 1
        ? 0.5 * (t * t * (((s *= 1.525) + 1) * t - s))
        : 0.5 * ((t -= 2) * t * (((s *= 1.525) + 1) * t + s) + 2);
    },
    swingFrom: function (t) {
      var s = 1.70158;
      return t * t * ((s + 1) * t - s);
    },
    swingTo: function (t) {
      var s = 1.70158;
      return (t -= 1) * t * ((s + 1) * t + s) + 1;
    },
    bounce: function (t) {
      return EASINGS.easeOutBounce(t);
    },
    bouncePast: function (t) {
      if (t < 1 / 2.75) return 7.5625 * t * t;
      if (t < 2 / 2.75) return 2 - (7.5625 * (t -= 1.5 / 2.75) * t + 0.75);
      if (t < 2.5 / 2.75) return 2 - (7.5625 * (t -= 2.25 / 2.75) * t + 0.9375);
      return 2 - (7.5625 * (t -= 2.625 / 2.75) * t + 0.984375);
    },
    easeFromTo: function (t) {
      return (t /= 0.5) < 1 ? 0.5 * Math.pow(t, 4) : -0.5 * ((t -= 2) * Math.pow(t, 3) - 2);
    },
    easeFrom: function (t) { return Math.pow(t, 4); },
    easeTo: function (t) { return Math.pow(t, 0.25); }
  };

  var CUBIC_NUM = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
  var CUBIC_RE = new RegExp(
    '^\\s*cubic-bezier\\s*\\(\\s*(' + CUBIC_NUM + ')\\s*,\\s*(' + CUBIC_NUM +
    ')\\s*,\\s*(' + CUBIC_NUM + ')\\s*,\\s*(' + CUBIC_NUM + ')\\s*\\)\\s*$',
    'i'
  );
  var bezierCache = new Map();

  function bezierA(a1, a2) { return 1 - 3 * a2 + 3 * a1; }
  function bezierB(a1, a2) { return 3 * a2 - 6 * a1; }
  function bezierC(a1) { return 3 * a1; }
  function calcBezier(t, a1, a2) { return ((bezierA(a1, a2) * t + bezierB(a1, a2)) * t + bezierC(a1)) * t; }
  function getSlope(t, a1, a2) { return 3 * bezierA(a1, a2) * t * t + 2 * bezierB(a1, a2) * t + bezierC(a1); }

  function createCubicBezier(x1, y1, x2, y2) {
    if (x1 === y1 && x2 === y2) return EASINGS.linear;
    var kSplineSize = 11;
    var kStep = 1 / (kSplineSize - 1);
    var samples = new Array(kSplineSize);
    for (var i = 0; i < kSplineSize; i++) samples[i] = calcBezier(i * kStep, x1, x2);

    function getTForX(x) {
      var intervalStart = 0;
      var currentSample = 1;
      var lastSample = kSplineSize - 1;
      for (; currentSample !== lastSample && samples[currentSample] <= x; ++currentSample) {
        intervalStart += kStep;
      }
      --currentSample;
      var dist = (x - samples[currentSample]) / Math.max(1e-12, samples[currentSample + 1] - samples[currentSample]);
      var guess = intervalStart + dist * kStep;
      var slope = getSlope(guess, x1, x2);
      if (slope >= 0.001) {
        for (var k = 0; k < 4; ++k) {
          var s = getSlope(guess, x1, x2);
          if (s === 0) return guess;
          guess -= (calcBezier(guess, x1, x2) - x) / s;
        }
        return guess;
      }
      if (slope === 0) return guess;
      var a = intervalStart, b = intervalStart + kStep, err = 0, it = 0;
      do {
        guess = a + (b - a) * 0.5;
        err = calcBezier(guess, x1, x2) - x;
        if (err > 0) b = guess; else a = guess;
      } while (Math.abs(err) > 1e-7 && ++it < 10);
      return guess;
    }

    return function (t) {
      if (t <= 0) return 0;
      if (t >= 1) return 1;
      return calcBezier(getTForX(t), y1, y2);
    };
  }

  function resolveEasing(name) {
    if (!name) return EASINGS.linear;
    if (Object.prototype.hasOwnProperty.call(EASINGS, name)) return EASINGS[name];
    var cached = bezierCache.get(name);
    if (cached) return cached;

    var m = CUBIC_RE.exec(name);
    if (m) {
      var x1 = Number(m[1]), y1 = Number(m[2]), x2 = Number(m[3]), y2 = Number(m[4]);
      if (isFinite(x1) && isFinite(y1) && isFinite(x2) && isFinite(y2) &&
          x1 >= 0 && x1 <= 1 && x2 >= 0 && x2 <= 1) {
        var fn = createCubicBezier(x1, y1, x2, y2);
        if (bezierCache.size >= 256) {
          var firstKey = bezierCache.keys().next().value;
          if (firstKey !== undefined) bezierCache.delete(firstKey);
        }
        bezierCache.set(name, fn);
        return fn;
      }
    }

    if (gdjs.evtTools && gdjs.evtTools.tween && typeof gdjs.evtTools.tween.getEasingFunction === 'function') {
      var gdFn = gdjs.evtTools.tween.getEasingFunction(name);
      if (gdFn) return gdFn;
    }

    warnOnce('easing:' + name, 'Unknown easing "' + name + '", falling back to linear.');
    return EASINGS.linear;
  }

  /* --------------------------------------------------- 3D Spline Path Engine */

  function dist3(a, b) {
    var dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  /** Centripetal Catmull-Rom (alpha = 0.5) evaluation on 4 control points. */
  function evalCentripetalSegment(p0, p1, p2, p3, u) {
    var d01 = Math.max(1e-4, Math.sqrt(dist3(p0, p1)));
    var d12 = Math.max(1e-4, Math.sqrt(dist3(p1, p2)));
    var d23 = Math.max(1e-4, Math.sqrt(dist3(p2, p3)));

    var t0 = 0;
    var t1 = t0 + d01;
    var t2 = t1 + d12;
    var t3 = t2 + d23;
    var t = t1 + u * (t2 - t1);

    var w01a = (t1 - t) / (t1 - t0), w01b = (t - t0) / (t1 - t0);
    var A1x = w01a * p0.x + w01b * p1.x;
    var A1y = w01a * p0.y + w01b * p1.y;
    var A1z = w01a * p0.z + w01b * p1.z;

    var w12a = (t2 - t) / (t2 - t1), w12b = (t - t1) / (t2 - t1);
    var A2x = w12a * p1.x + w12b * p2.x;
    var A2y = w12a * p1.y + w12b * p2.y;
    var A2z = w12a * p1.z + w12b * p2.z;

    var w23a = (t3 - t) / (t3 - t2), w23b = (t - t2) / (t3 - t2);
    var A3x = w23a * p2.x + w23b * p3.x;
    var A3y = w23a * p2.y + w23b * p3.y;
    var A3z = w23a * p2.z + w23b * p3.z;

    var w02a = (t2 - t) / (t2 - t0), w02b = (t - t0) / (t2 - t0);
    var B1x = w02a * A1x + w02b * A2x;
    var B1y = w02a * A1y + w02b * A2y;
    var B1z = w02a * A1z + w02b * A2z;

    var w13a = (t3 - t) / (t3 - t1), w13b = (t - t1) / (t3 - t1);
    var B2x = w13a * A2x + w13b * A3x;
    var B2y = w13a * A2y + w13b * A3y;
    var B2z = w13a * A2z + w13b * A3z;

    return {
      x: w12a * B1x + w12b * B2x,
      y: w12a * B1y + w12b * B2y,
      z: w12a * B1z + w12b * B2z
    };
  }

  function compileSpline(rawPoints, closed) {
    if (!rawPoints || rawPoints.length === 0) return null;

    // Deduplicate consecutive near-identical points.
    var pts = [];
    for (var i = 0; i < rawPoints.length; i++) {
      var rp = rawPoints[i];
      if (!pts.length || dist3(pts[pts.length - 1], rp) >= 1e-5) {
        pts.push({ x: rp.x, y: rp.y, z: rp.z });
      }
    }
    if (closed && pts.length > 2 && dist3(pts[pts.length - 1], pts[0]) < 1e-5) {
      pts.pop();
    }

    var n = pts.length;
    if (n === 1) {
      var single = pts[0];
      return {
        pointCount: 1,
        totalLength: 0,
        sampleAt: function () { return { x: single.x, y: single.y, z: single.z }; },
        sampleTangent: function () { return null; }
      };
    }

    if (n === 2) {
      var pA = pts[0], pB = pts[1];
      var len2 = dist3(pA, pB);
      var tan2 = norm3(pB.x - pA.x, pB.y - pA.y, pB.z - pA.z);
      return {
        pointCount: 2,
        totalLength: len2,
        sampleAt: function (u) {
          // Like the guide geometry, a loop needs at least three distinct points.
          return { x: lerp(pA.x, pB.x, u), y: lerp(pA.y, pB.y, u), z: lerp(pA.z, pB.z, u) };
        },
        sampleTangent: function () { return tan2; }
      };
    }

    var isClosed = !!closed && n >= 3;
    var segCount = isClosed ? n : n - 1;

    function getSegPoints(segIdx) {
      var p0, p1, p2, p3;
      if (isClosed) {
        p0 = pts[(segIdx - 1 + n) % n];
        p1 = pts[segIdx % n];
        p2 = pts[(segIdx + 1) % n];
        p3 = pts[(segIdx + 2) % n];
      } else {
        p1 = pts[segIdx];
        p2 = pts[segIdx + 1];
        p0 = segIdx > 0
          ? pts[segIdx - 1]
          : { x: 2 * pts[0].x - pts[1].x, y: 2 * pts[0].y - pts[1].y, z: 2 * pts[0].z - pts[1].z };
        p3 = (segIdx + 2 < n)
          ? pts[segIdx + 2]
          : { x: 2 * pts[n - 1].x - pts[n - 2].x, y: 2 * pts[n - 1].y - pts[n - 2].y, z: 2 * pts[n - 1].z - pts[n - 2].z };
      }
      return [p0, p1, p2, p3];
    }

    // Build arc-length LUT across all segments.
    var totalSamples = segCount * SAMPLES_PER_SEGMENT;
    var cumLen = new Array(totalSamples + 1);
    cumLen[0] = 0;
    var prev = pts[0];
    for (var s = 1; s <= totalSamples; s++) {
      var segIdx = Math.min(segCount - 1, Math.floor((s - 1) / SAMPLES_PER_SEGMENT));
      var localSample = s - segIdx * SAMPLES_PER_SEGMENT;
      var localU = localSample / SAMPLES_PER_SEGMENT;
      var sp = getSegPoints(segIdx);
      var pt = evalCentripetalSegment(sp[0], sp[1], sp[2], sp[3], localU);
      cumLen[s] = cumLen[s - 1] + dist3(prev, pt);
      prev = pt;
    }
    var totalLength = cumLen[totalSamples];

    function sampleUnit(uClamped) {
      if (totalLength <= 1e-8) return { x: pts[0].x, y: pts[0].y, z: pts[0].z };
      if (uClamped <= 0) return { x: pts[0].x, y: pts[0].y, z: pts[0].z };
      if (uClamped >= 1) {
        var lastPt = isClosed ? pts[0] : pts[n - 1];
        return { x: lastPt.x, y: lastPt.y, z: lastPt.z };
      }

      var targetDist = uClamped * totalLength;
      var lo = 0, hi = totalSamples;
      while (lo < hi) {
        var mid = (lo + hi + 1) >> 1;
        if (cumLen[mid] <= targetDist) lo = mid; else hi = mid - 1;
      }

      var idx = Math.min(lo, totalSamples - 1);
      var d0 = cumLen[idx], d1 = cumLen[idx + 1];
      var frac = d1 > d0 + 1e-12 ? (targetDist - d0) / (d1 - d0) : 0;
      var tGlobal = (idx + frac) / totalSamples;
      var segFloat = tGlobal * segCount;
      var seg = Math.min(segCount - 1, Math.floor(segFloat));
      var localU = segFloat - seg;
      var sp = getSegPoints(seg);
      return evalCentripetalSegment(sp[0], sp[1], sp[2], sp[3], localU);
    }

    function sampleAt(u) {
      if (isClosed) {
        var wrapped = ((u % 1) + 1) % 1;
        return sampleUnit(wrapped);
      }
      if (u < 0) {
        var pStart = sampleUnit(0);
        var pNext = sampleUnit(0.002);
        var dtStart = (pNext.x !== pStart.x || pNext.y !== pStart.y || pNext.z !== pStart.z)
          ? norm3(pNext.x - pStart.x, pNext.y - pStart.y, pNext.z - pStart.z)
          : null;
        if (!dtStart) return pStart;
        var extra0 = u * totalLength;
        return { x: pStart.x + dtStart[0] * extra0, y: pStart.y + dtStart[1] * extra0, z: pStart.z + dtStart[2] * extra0 };
      }
      if (u > 1) {
        var pEnd = sampleUnit(1);
        var pPrev = sampleUnit(0.998);
        var dtEnd = (pEnd.x !== pPrev.x || pEnd.y !== pPrev.y || pEnd.z !== pPrev.z)
          ? norm3(pEnd.x - pPrev.x, pEnd.y - pPrev.y, pEnd.z - pPrev.z)
          : null;
        if (!dtEnd) return pEnd;
        var extra1 = (u - 1) * totalLength;
        return { x: pEnd.x + dtEnd[0] * extra1, y: pEnd.y + dtEnd[1] * extra1, z: pEnd.z + dtEnd[2] * extra1 };
      }
      return sampleUnit(u);
    }

    function sampleTangent(u) {
      var eps = 0.002;
      var uA, uB;
      if (isClosed) {
        uA = u - eps;
        uB = u + eps;
      } else {
        var uc = clamp(u, 0, 1);
        uA = Math.max(0, uc - eps);
        uB = Math.min(1, uc + eps);
      }
      var a = sampleAt(uA);
      var b = sampleAt(uB);
      return norm3(b.x - a.x, b.y - a.y, b.z - a.z);
    }

    return {
      pointCount: n,
      totalLength: totalLength,
      sampleAt: sampleAt,
      sampleTangent: sampleTangent
    };
  }

  /* --------------------------------------------------- Layer & Camera Access */

  function getLayer(runtimeScene, layerName) {
    if (!runtimeScene || typeof runtimeScene.getLayer !== 'function') return null;
    try {
      return runtimeScene.getLayer(layerName || '');
    } catch (e) {
      return null;
    }
  }

  function getThreeCamera(layer) {
    if (!layer || typeof layer.getRenderer !== 'function') return null;
    var lr = layer.getRenderer();
    return lr && typeof lr.getThreeCamera === 'function' ? lr.getThreeCamera() : null;
  }

  function getCameraFovParamForZ(layer) {
    var cam = getThreeCamera(layer);
    if (cam && cam.isOrthographicCamera) return null;
    if (cam && typeof cam.fov === 'number' && cam.fov > 0) return cam.fov;
    if (layer && typeof layer.getCamera3DFieldOfView === 'function') {
      var lf = layer.getCamera3DFieldOfView();
      if (lf > 0) return lf;
    }
    return 45;
  }

  function readCameraPose(layer) {
    var fov = layer && typeof layer.getCamera3DFieldOfView === 'function'
      ? layer.getCamera3DFieldOfView()
      : 45;
    if (!(fov > 0)) fov = 45;
    var fovParam = getCameraFovParamForZ(layer);
    var rx = layer && typeof layer.getCameraRotationX === 'function' ? layer.getCameraRotationX() : 0;
    var ry = layer && typeof layer.getCameraRotationY === 'function' ? layer.getCameraRotationY() : 0;
    var rz = layer && typeof layer.getCameraRotation === 'function' ? layer.getCameraRotation() : 0;
    return {
      x: layer && typeof layer.getCameraX === 'function' ? layer.getCameraX() : 0,
      y: layer && typeof layer.getCameraY === 'function' ? layer.getCameraY() : 0,
      z: layer && typeof layer.getCameraZ === 'function' ? layer.getCameraZ(fovParam) : 0,
      rx: rx,
      ry: ry,
      rz: rz,
      fov: fov,
      quat: eulerZYXToQuat(rx * DEG2RAD, ry * DEG2RAD, -rz * DEG2RAD)
    };
  }

  function writeCameraPosition(layer, x, y, z) {
    if (!layer) return;
    if (typeof layer.setCameraX === 'function') layer.setCameraX(x);
    if (typeof layer.setCameraY === 'function') layer.setCameraY(y);
    if (typeof layer.setCameraZ === 'function') {
      layer.setCameraZ(z, getCameraFovParamForZ(layer));
    }
  }

  function writeCameraQuat(layer, q) {
    if (!layer) return;
    var e = quatToEulerZYX(q);
    if (typeof layer.setCameraRotationX === 'function') layer.setCameraRotationX(e.x * RAD2DEG);
    if (typeof layer.setCameraRotationY === 'function') layer.setCameraRotationY(e.y * RAD2DEG);
    // Layer camera Z rotation is negated relative to Three.js camera rotation.z.
    if (typeof layer.setCameraRotation === 'function') layer.setCameraRotation(-e.z * RAD2DEG);
  }

  function writeCameraFOV(layer, fov) {
    if (!layer) return;
    var cam = getThreeCamera(layer);
    if (cam && cam.isOrthographicCamera) return;
    var clamped = clamp(fov, 1, 179);
    if (typeof layer.setCamera3DFieldOfView === 'function') {
      layer.setCamera3DFieldOfView(clamped);
    } else if (cam) {
      cam.fov = clamped;
    }
    if (cam && typeof cam.updateProjectionMatrix === 'function') {
      cam.updateProjectionMatrix();
    }
  }

  /* --------------------------------------------------- Scene State & Tweens */

  var scenes = new Map();

  function getSceneState(runtimeScene) {
    var st = scenes.get(runtimeScene);
    if (!st) {
      st = {
        cameraTweens: new Map(),
        paths: new Map(),
        pathGuides: new Map(),
        splineCache: new Map()
      };
      scenes.set(runtimeScene, st);
    }
    return st;
  }

  function resolveEntryTasks(entry) {
    if (!entry || !entry.tasks || entry.tasks.length === 0) return;
    var list = entry.tasks;
    entry.tasks = [];
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      if (t && typeof t.resolve === 'function') {
        try { t.resolve(); } catch (e) {}
      }
    }
  }

  function makeTweenEntry(name, layerName, duration, easingName, applyFn, onFinishFn, channels) {
    return {
      name: name ? String(name) : '',
      isAnonymous: !name,
      layerName: String(layerName || ''),
      duration: Math.max(0, Number(duration) || 0),
      elapsed: 0,
      easing: resolveEasing(easingName),
      isPaused: false,
      isFinished: false,
      progress: 0,
      easedProgress: 0,
      apply: applyFn,
      onFinish: onFinishFn || null,
      channels: Number(channels) || 0,
      tasks: []
    };
  }

  function finishEntry(entry) {
    entry.elapsed = entry.duration;
    entry.progress = 1;
    entry.easedProgress = entry.easing(1);
    entry.isPaused = false;
    entry.isFinished = true;
    entry.apply(entry.easedProgress, 1, true);
    if (entry.onFinish) {
      var cb = entry.onFinish;
      entry.onFinish = null;
      cb();
    }
    resolveEntryTasks(entry);
  }

  function stepEntry(entry, dtSec) {
    if (!entry || entry.isPaused || entry.isFinished) return;
    if (entry.duration <= 0) {
      finishEntry(entry);
      return;
    }
    if (!(dtSec > 0)) return;
    entry.elapsed = Math.min(entry.duration, entry.elapsed + dtSec);
    var rawT = entry.elapsed / entry.duration;
    if (entry.elapsed >= entry.duration) {
      finishEntry(entry);
    } else {
      entry.progress = rawT;
      entry.easedProgress = entry.easing(rawT);
      entry.apply(entry.easedProgress, rawT, false);
    }
  }

  function registerCameraTween(runtimeScene, entry) {
    if (!runtimeScene || !entry) return entry;
    var st = getSceneState(runtimeScene);
    if (!entry.name) {
      do {
        entry.name = '__t3d_auto_cam_' + (++nextAnonymousTweenId);
      } while (st.cameraTweens.has(entry.name));
    }
    var prev = st.cameraTweens.get(entry.name);
    if (prev && prev !== entry) {
      if (!prev.isFinished) {
        prev.isPaused = false;
        prev.isFinished = true;
      }
      resolveEntryTasks(prev);
    }
    if (entry.channels) {
      var layerKey = String(entry.layerName || '');
      var toRemove = [];
      st.cameraTweens.forEach(function (other, key) {
        if (!other || other === entry || other.isFinished) return;
        if (String(other.layerName || '') !== layerKey) return;
        if ((other.channels & entry.channels) !== 0) {
          other.isPaused = false;
          other.isFinished = true;
          resolveEntryTasks(other);
          toRemove.push(key);
        }
      });
      for (var ri = 0; ri < toRemove.length; ri++) {
        st.cameraTweens.delete(toRemove[ri]);
      }
    }
    st.cameraTweens.set(entry.name, entry);
    if (entry.duration <= 0) {
      finishEntry(entry);
      if (entry.isAnonymous) st.cameraTweens.delete(entry.name);
    }
    return entry;
  }

  function getDeltaSecondsLayer(runtimeScene, layerName) {
    var layer = getLayer(runtimeScene, layerName);
    if (layer && typeof layer.getElapsedTime === 'function') {
      return Math.max(0, layer.getElapsedTime() / 1000);
    }
    if (runtimeScene && typeof runtimeScene.getElapsedTime === 'function') {
      return Math.max(0, runtimeScene.getElapsedTime() / 1000);
    }
    return 0;
  }

  /* --------------------------------------------------- Behavior Instance Map */

  var behaviors = new Map();

  function getBehaviorState(behavior, object) {
    if (!behavior) return null;
    var st = behaviors.get(behavior);
    if (!st) {
      st = {
        object: object || behavior.owner || null,
        behavior: behavior,
        tweens: new Map(),
        timeScale: 1,
        enabled: true
      };
      behaviors.set(behavior, st);
    }
    return st;
  }

  function registerObjectTween(behavior, object, entry, destroyOnFinish, runtimeScene) {
    var st = getBehaviorState(behavior, object);
    if (!st || !entry) return entry;
    if (!entry.name) {
      do {
        entry.name = '__t3d_auto_obj_' + (++nextAnonymousTweenId);
      } while (st.tweens.has(entry.name));
    }
    var prev = st.tweens.get(entry.name);
    if (prev && prev !== entry) {
      if (!prev.isFinished) {
        prev.isPaused = false;
        prev.isFinished = true;
      }
      resolveEntryTasks(prev);
    }
    if (destroyOnFinish) {
      var prevFinish = entry.onFinish;
      entry.onFinish = function () {
        if (prevFinish) prevFinish();
        var owner = st.object;
        if (owner && !isDead(owner) && typeof owner.deleteFromScene === 'function') {
          owner.deleteFromScene(runtimeScene);
        }
      };
    }
    st.tweens.set(entry.name, entry);
    if (entry.duration <= 0) {
      finishEntry(entry);
      if (entry.isAnonymous) st.tweens.delete(entry.name);
    }
    return entry;
  }

  /* ------------------------------------------------ Shots & Waypoints Registry */

  function getShotsArray(runtimeScene) {
    if (!runtimeScene) return null;
    if (!Array.isArray(runtimeScene.__t3dShots)) runtimeScene.__t3dShots = [];
    return runtimeScene.__t3dShots;
  }

  function getWaypointsArray(runtimeScene) {
    if (!runtimeScene) return null;
    if (!Array.isArray(runtimeScene.__t3dWaypoints)) runtimeScene.__t3dWaypoints = [];
    return runtimeScene.__t3dWaypoints;
  }

  function resolveParentScene(runtimeScene, object) {
    if (object && typeof object.getRuntimeScene === 'function') {
      var rs = object.getRuntimeScene();
      if (rs) return rs;
    }
    if (runtimeScene && typeof runtimeScene.getScene === 'function') {
      var sc = runtimeScene.getScene();
      if (sc) return sc;
    }
    return runtimeScene;
  }

  function getTracksArray(runtimeScene) {
    if (!runtimeScene) return null;
    if (!Array.isArray(runtimeScene.__t3dTracks)) runtimeScene.__t3dTracks = [];
    return runtimeScene.__t3dTracks;
  }

  function parseTrackPointsJSON(jsonStr) {
    var fallback = [
      { x: -80, y: -40, z: 0 },
      { x: 80, y: -40, z: 40 },
      { x: 80, y: 40, z: 0 },
      { x: -80, y: 40, z: 40 }
    ];
    if (typeof jsonStr !== 'string' || !jsonStr.trim()) return fallback;
    try {
      var parsed = JSON.parse(jsonStr);
      if (!Array.isArray(parsed) || parsed.length < 2) return fallback;
      var pts = [];
      for (var i = 0; i < parsed.length; i++) {
        var it = parsed[i];
        if (Array.isArray(it) && it.length >= 2) {
          pts.push({ x: Number(it[0]) || 0, y: Number(it[1]) || 0, z: Number(it[2]) || 0 });
        } else if (it && typeof it === 'object') {
          pts.push({ x: Number(it.x) || 0, y: Number(it.y) || 0, z: Number(it.z) || 0 });
        }
      }
      return pts.length >= 2 ? pts : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function stringifyTrackPointsJSON(pts) {
    var arr = [];
    for (var i = 0; i < pts.length; i++) {
      arr.push([
        Math.round((Number(pts[i].x) || 0) * 10) / 10,
        Math.round((Number(pts[i].y) || 0) * 10) / 10,
        Math.round((Number(pts[i].z) || 0) * 10) / 10
      ]);
    }
    return JSON.stringify(arr);
  }

  function rgbSemiToHexStr(rgbStr, fallbackHex) {
    var hex = parseGuideColorHex(rgbStr, fallbackHex !== undefined ? fallbackHex : 0xffc328);
    var s = hex.toString(16);
    while (s.length < 6) s = '0' + s;
    return '#' + s;
  }

  function hexStrToRgbSemi(hexStr) {
    var hex = parseGuideColorHex(hexStr, 0xffc328);
    var r = (hex >> 16) & 255;
    var g = (hex >> 8) & 255;
    var b = hex & 255;
    return r + ';' + g + ';' + b;
  }

  function transformTrackLocalToWorld(obj, lx, ly, lz) {
    if (!obj) return { x: lx, y: ly, z: lz };
    var sx = (typeof obj.getScaleX === 'function' ? Number(obj.getScaleX()) : 1);
    var sy = (typeof obj.getScaleY === 'function' ? Number(obj.getScaleY()) : 1);
    var sz = (typeof obj.getScaleZ === 'function' ? Number(obj.getScaleZ()) : 1);
    if (!isFinite(sx)) sx = 1;
    if (!isFinite(sy)) sy = 1;
    if (!isFinite(sz)) sz = 1;
    if (typeof obj.isFlippedX === 'function' && obj.isFlippedX()) sx = -sx;
    if (typeof obj.isFlippedY === 'function' && obj.isFlippedY()) sy = -sy;
    if (typeof obj.isFlippedZ === 'function' && obj.isFlippedZ()) sz = -sz;
    var rx = (typeof obj.getRotationX === 'function' ? Number(obj.getRotationX()) : 0) * DEG2RAD;
    var ry = (typeof obj.getRotationY === 'function' ? Number(obj.getRotationY()) : 0) * DEG2RAD;
    var rz = (typeof obj.getAngle === 'function' ? Number(obj.getAngle()) : 0) * DEG2RAD;
    var q = eulerZYXToQuat(rx, ry, rz);
    var v = rotateVecByQuat([lx * sx, ly * sy, lz * sz], q);
    return {
      x: (typeof obj.getX === 'function' ? Number(obj.getX()) : 0) + v[0],
      y: (typeof obj.getY === 'function' ? Number(obj.getY()) : 0) + v[1],
      z: objZ(obj) + v[2]
    };
  }

  function readTrackPropPathName(rec) {
    if (rec.object && typeof rec.object._getPathName === 'function') {
      return String(rec.object._getPathName() || '');
    }
    return String(rec.pathName || '');
  }

  function readTrackPropPointsJSON(rec) {
    if (rec.object && typeof rec.object._getPointsJSON === 'function') {
      return String(rec.object._getPointsJSON() || '');
    }
    return String(rec.pointsJSON || '');
  }

  function readTrackPropClosedLoop(rec) {
    if (rec.object && typeof rec.object._getClosedLoop === 'function') {
      return !!rec.object._getClosedLoop();
    }
    return !!rec.closedLoop;
  }

  function readTrackPropGuideColor(rec) {
    if (rec.object && typeof rec.object._getGuideColor === 'function') {
      return String(rec.object._getGuideColor() || '255;195;40');
    }
    return String(rec.guideColor || '255;195;40');
  }

  function readTrackPropThickness(rec) {
    if (rec.object && typeof rec.object._getGuideThickness === 'function') {
      var n = Number(rec.object._getGuideThickness());
      return isFinite(n) && n > 0.1 ? n : 2.2;
    }
    return optNum(rec.guideThickness, 2.2);
  }

  function readTrackPropShowInEditor(rec) {
    if (rec.object && typeof rec.object._getShowGuideInEditor === 'function') {
      return !!rec.object._getShowGuideInEditor();
    }
    return rec.showGuideInEditor !== undefined ? !!rec.showGuideInEditor : true;
  }

  function findSplineTrackRecord(runtimeScene, pathName) {
    var arr = runtimeScene && Array.isArray(runtimeScene.__t3dTracks) ? runtimeScene.__t3dTracks : null;
    if (!arr || arr.length === 0) return null;
    var key = String(pathName || '');
    for (var i = arr.length - 1; i >= 0; i--) {
      var rec = arr[i];
      if (!rec || isDead(rec.object)) continue;
      if (readTrackPropPathName(rec) === key) return rec;
    }
    return null;
  }

  function getSplineTrackWorldPoints(runtimeScene, pathName) {
    var rec = findSplineTrackRecord(runtimeScene, pathName);
    if (!rec) return [];
    var localPts = parseTrackPointsJSON(readTrackPropPointsJSON(rec));
    var out = new Array(localPts.length);
    for (var i = 0; i < localPts.length; i++) {
      out[i] = transformTrackLocalToWorld(rec.object, localPts[i].x, localPts[i].y, localPts[i].z);
    }
    return out;
  }

  function readObjVar(object, varName) {
    if (!object || typeof object.getVariables !== 'function') return null;
    try {
      var vars = object.getVariables();
      if (vars && typeof vars.has === 'function' && vars.has(varName)) {
        return vars.get(varName);
      }
    } catch (e) {}
    return null;
  }

  function resolveShotName(e) {
    var v = readObjVar(e && e.object, 'ShotName');
    if (v && typeof v.getAsString === 'function') {
      var s = String(v.getAsString() || '');
      if (s) return s;
    }
    return (e.behavior && typeof e.behavior._getShotName === 'function')
      ? String(e.behavior._getShotName())
      : String(e.shotName || '');
  }

  function resolveShotFOV(e) {
    var v = readObjVar(e && e.object, 'FOV');
    if (v && typeof v.getAsNumber === 'function') {
      var n = Number(v.getAsNumber());
      if (isFinite(n)) return n;
    }
    var fov = (e.behavior && typeof e.behavior._getFOV === 'function')
      ? Number(e.behavior._getFOV())
      : Number(e.fov);
    return isFinite(fov) ? fov : 0;
  }

  function resolveWaypointPathName(e) {
    var v = readObjVar(e && e.object, 'PathName');
    if (v && typeof v.getAsString === 'function') {
      var s = String(v.getAsString() || '');
      if (s) return s;
    }
    return (e.behavior && typeof e.behavior._getPathName === 'function')
      ? String(e.behavior._getPathName())
      : String(e.pathName || '');
  }

  function resolveWaypointOrderVarName(e) {
    if (e && e.behavior && typeof e.behavior._getOrderVariable === 'function') {
      return String(e.behavior._getOrderVariable() || '').trim();
    }
    if (e && e.orderVariable !== undefined) {
      return String(e.orderVariable || '').trim();
    }
    return 'Order';
  }

  function resolveWaypointOrder(e) {
    var varName = resolveWaypointOrderVarName(e);
    if (varName) {
      var v = readObjVar(e && e.object, varName);
      if (v && typeof v.getAsNumber === 'function') {
        var n = Number(v.getAsNumber());
        if (isFinite(n)) return n;
      }
    }
    var ord = Number(e && e.order);
    return isFinite(ord) ? ord : 0;
  }

  function resolveWaypointClosedLoop(e) {
    var v = readObjVar(e && e.object, 'ClosedLoop');
    if (v && typeof v.getAsBoolean === 'function') {
      return !!v.getAsBoolean();
    }
    return (e.behavior && typeof e.behavior._getClosedLoop === 'function')
      ? !!e.behavior._getClosedLoop()
      : !!e.closedLoop;
  }

  function resolveWaypointGuideColor(e) {
    var v = readObjVar(e && e.object, 'GuideColor');
    if (v && typeof v.getAsString === 'function') {
      var s = String(v.getAsString() || '');
      if (s) return s;
    }
    return (e.behavior && typeof e.behavior._getGuideColor === 'function')
      ? String(e.behavior._getGuideColor() || '')
      : String(e.guideColor || '');
  }

  function findCameraShot(runtimeScene, shotName) {
    var arr = runtimeScene && Array.isArray(runtimeScene.__t3dShots) ? runtimeScene.__t3dShots : null;
    if (!arr || arr.length === 0) return null;
    var targetName = String(shotName || '');
    for (var i = arr.length - 1; i >= 0; i--) {
      var e = arr[i];
      if (!e || isDead(e.object)) continue;
      var sn = resolveShotName(e);
      if (sn === targetName) {
        var fov = resolveShotFOV(e);
        var axis = (e.behavior && typeof e.behavior._getForwardAxis === 'function')
          ? e.behavior._getForwardAxis()
          : e.forwardAxis;
        return {
          object: e.object,
          behavior: e.behavior,
          shotName: sn,
          fov: isFinite(fov) ? fov : 0,
          forwardAxis: FORWARD_VECTORS[axis] ? axis : '+X'
        };
      }
    }
    return null;
  }

  function getWaypointSortedPoints(runtimeScene, pathName) {
    var wps = runtimeScene && Array.isArray(runtimeScene.__t3dWaypoints) ? runtimeScene.__t3dWaypoints : null;
    if (!wps || wps.length === 0) return [];
    var key = String(pathName || '');
    var items = [];
    for (var i = 0; i < wps.length; i++) {
      var e = wps[i];
      if (!e || isDead(e.object)) continue;
      var pn = resolveWaypointPathName(e);
      if (pn !== key) continue;
      var ord = resolveWaypointOrder(e);
      items.push({
        order: ord,
        seq: i,
        x: objCenterX(e.object),
        y: objCenterY(e.object),
        z: objCenterZ(e.object)
      });
    }
    items.sort(function (a, b) {
      return a.order !== b.order ? (a.order - b.order) : (a.seq - b.seq);
    });
    var pts = new Array(items.length);
    for (var k = 0; k < items.length; k++) {
      pts[k] = { x: items[k].x, y: items[k].y, z: items[k].z };
    }
    return pts;
  }

  function getEffectivePathPoints(runtimeScene, pathName) {
    var st = scenes.get(runtimeScene);
    var key = String(pathName || '');
    if (st && st.paths.has(key)) {
      var explicit = st.paths.get(key);
      if (explicit && explicit.length > 0) return explicit;
    }
    var trackPts = getSplineTrackWorldPoints(runtimeScene, key);
    if (trackPts && trackPts.length > 0) return trackPts;
    return getWaypointSortedPoints(runtimeScene, key);
  }

  function resolveEffectiveClosed(runtimeScene, pathName, closedArg) {
    var st = scenes.get(runtimeScene);
    var key = String(pathName || '');
    if (st && st.paths.has(key)) {
      var explicit = st.paths.get(key);
      if (explicit && explicit.length > 0) return optBool(closedArg, false);
    }
    var trackRec = findSplineTrackRecord(runtimeScene, key);
    if (trackRec) return readTrackPropClosedLoop(trackRec);
    return optBool(closedArg, false);
  }

  function pointsSignature(pts, closed) {
    if (!pts || pts.length === 0) return '';
    var s = closed ? '1|' : '0|';
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i];
      s += Math.round(p.x * 1000) + ',' + Math.round(p.y * 1000) + ',' + Math.round(p.z * 1000) + ';';
    }
    return s;
  }

  function getCompiledPathSpline(runtimeScene, pathName, closedArg) {
    var arr = getEffectivePathPoints(runtimeScene, pathName);
    if (!arr || arr.length === 0) return null;
    var effClosed = resolveEffectiveClosed(runtimeScene, pathName, closedArg);
    var key = String(pathName || '') + (effClosed ? '|1' : '|0');
    var sig = pointsSignature(arr, effClosed);
    var st = getSceneState(runtimeScene);
    if (!st.splineCache) st.splineCache = new Map();
    var cached = st.splineCache.get(key);
    if (cached && cached.sig === sig) return cached.spline;
    var spline = compileSpline(arr, effClosed);
    if (spline) st.splineCache.set(key, { sig: sig, spline: spline });
    return spline;
  }

  function resolvePathOffsetFraction(spline, distanceOffset, fractionOffset) {
    var fracOff = optNum(fractionOffset, 0);
    var distOff = optNum(distanceOffset, 0);
    return fracOff + (spline && spline.totalLength > 1e-8 ? distOff / spline.totalLength : 0);
  }

  /* ------------------------------------------------ Camera Path / Spline API */

  function getPathArray(runtimeScene, pathName) {
    var st = getSceneState(runtimeScene);
    var key = String(pathName || '');
    var arr = st.paths.get(key);
    if (!arr) {
      arr = [];
      st.paths.set(key, arr);
    }
    return arr;
  }

  /* ------------------------------------------------- 3D Path Guide Visualizer */

  function parseGuideColorHex(colorInput, fallbackHex) {
    var def = fallbackHex !== undefined ? fallbackHex : 0x3ceb78;
    if (typeof colorInput === 'number' && isFinite(colorInput)) return colorInput & 0xffffff;
    if (typeof colorInput !== 'string') return def;
    var s = colorInput.trim();
    if (!s) return def;
    if (s.indexOf(';') !== -1) {
      var parts = s.split(';');
      if (parts.length >= 3) {
        var r = clamp(Math.round(Number(parts[0]) || 0), 0, 255);
        var g = clamp(Math.round(Number(parts[1]) || 0), 0, 255);
        var b = clamp(Math.round(Number(parts[2]) || 0), 0, 255);
        return (r << 16) | (g << 8) | b;
      }
    }
    if (s[0] === '#') {
      var parsed = parseInt(s.slice(1), 16);
      if (isFinite(parsed)) return parsed & 0xffffff;
    }
    var hexNum = parseInt(s, 16);
    return isFinite(hexNum) ? (hexNum & 0xffffff) : def;
  }

  function getWaypointGuideMeta(runtimeScene, pathName) {
    var wps = runtimeScene && Array.isArray(runtimeScene.__t3dWaypoints) ? runtimeScene.__t3dWaypoints : null;
    var key = String(pathName || '');
    var closed = false;
    var color = '';
    var showInEditor = false;
    var layerName = '';
    var trackRec = findSplineTrackRecord(runtimeScene, key);
    if (trackRec) {
      return {
        closed: readTrackPropClosedLoop(trackRec),
        color: readTrackPropGuideColor(trackRec),
        showInEditor: readTrackPropShowInEditor(trackRec),
        layerName: trackRec.object && typeof trackRec.object.getLayer === 'function'
          ? String(trackRec.object.getLayer() || '')
          : ''
      };
    }
    if (!wps) return { closed: closed, color: color, showInEditor: showInEditor, layerName: layerName };
    for (var i = 0; i < wps.length; i++) {
      var e = wps[i];
      if (!e || isDead(e.object)) continue;
      var pn = resolveWaypointPathName(e);
      if (pn !== key) continue;
      if (resolveWaypointClosedLoop(e)) closed = true;
      var se = (e.behavior && typeof e.behavior._getShowGuideInEditor === 'function')
        ? !!e.behavior._getShowGuideInEditor()
        : (e.showGuideInEditor !== undefined ? !!e.showGuideInEditor : true);
      if (se) showInEditor = true;
      if (!color) {
        var gc = resolveWaypointGuideColor(e);
        if (gc) color = gc;
      }
      if (!layerName && e.object && typeof e.object.getLayer === 'function') {
        layerName = String(e.object.getLayer() || '');
      }
    }
    return { closed: closed, color: color, showInEditor: showInEditor, layerName: layerName };
  }

  function computeGuideSignature(pts, closed, hexColor, radius) {
    var out = (closed ? '1' : '0') + '|' + hexColor + '|' + radius.toFixed(2);
    for (var i = 0; i < pts.length; i++) {
      out += '|' + Math.round(pts[i].x * 10) + ',' + Math.round(pts[i].y * 10) + ',' + Math.round(pts[i].z * 10);
    }
    return out;
  }

  function disposeGuideGroup(guideRec) {
    if (!guideRec || !guideRec.group) return;
    var grp = guideRec.group;
    if (guideRec.layerRenderer && typeof guideRec.layerRenderer.remove3DRendererObject === 'function') {
      try { guideRec.layerRenderer.remove3DRendererObject(grp); } catch (e) {}
    } else if (grp.parent && typeof grp.parent.remove === 'function') {
      try { grp.parent.remove(grp); } catch (e) {}
    }
    if (Array.isArray(grp.children)) {
      for (var i = 0; i < grp.children.length; i++) {
        var child = grp.children[i];
        if (child && child.geometry && typeof child.geometry.dispose === 'function') {
          try { child.geometry.dispose(); } catch (e) {}
        }
        if (child && child.material) {
          if (Array.isArray(child.material)) {
            for (var m = 0; m < child.material.length; m++) {
              if (child.material[m] && typeof child.material[m].dispose === 'function') {
                try { child.material[m].dispose(); } catch (e) {}
              }
            }
          } else if (typeof child.material.dispose === 'function') {
            try { child.material.dispose(); } catch (e) {}
          }
        }
      }
    }
    guideRec.group = null;
    guideRec.layerRenderer = null;
    guideRec.signature = '';
  }

  function buildGuideGroup3D(pts, closed, hexColor, radius) {
    if (typeof THREE === 'undefined' || !THREE || !pts || pts.length < 2) return null;
    var isClosed = !!closed && pts.length >= 3;
    var spline = compileSpline(pts, isClosed);
    if (!spline) return null;

    var group = new THREE.Group();
    group.name = '__tween3d_path_guide';
    var mat = new THREE.MeshBasicMaterial({
      color: hexColor,
      transparent: true,
      opacity: 0.92
    });

    if (typeof THREE.TubeGeometry === 'function' && typeof THREE.Curve === 'function') {
      var curve = new THREE.Curve();
      curve.getPoint = function (t, optionalTarget) {
        var p = spline.sampleAt(t);
        var target = optionalTarget || new THREE.Vector3();
        return target.set(p.x, p.y, p.z);
      };
      var segs = Math.max(24, Math.min(256, pts.length * 24));
      var tubeGeo = new THREE.TubeGeometry(curve, segs, radius, 8, isClosed);
      var tubeMesh = new THREE.Mesh(tubeGeo, mat);
      tubeMesh.renderOrder = 2;
      group.add(tubeMesh);
    } else if (typeof THREE.BufferGeometry === 'function' && typeof THREE.Line === 'function') {
      var samples = Math.max(24, pts.length * 16);
      var verts = [];
      for (var s = 0; s <= samples; s++) {
        var pt = spline.sampleAt(s / samples);
        verts.push(new THREE.Vector3(pt.x, pt.y, pt.z));
      }
      var lineGeo = new THREE.BufferGeometry().setFromPoints(verts);
      var lineMat = new THREE.LineBasicMaterial({ color: hexColor });
      var lineObj = new THREE.Line(lineGeo, lineMat);
      lineObj.renderOrder = 2;
      group.add(lineObj);
    }

    if (typeof THREE.SphereGeometry === 'function') {
      var nodeGeo = new THREE.SphereGeometry(radius * 1.85, 10, 8);
      var startGeo = new THREE.SphereGeometry(radius * 2.5, 12, 10);
      var startMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.96
      });
      for (var i = 0; i < pts.length; i++) {
        var isStart = (i === 0);
        var nodeMesh = new THREE.Mesh(isStart ? startGeo : nodeGeo, isStart ? startMat : mat);
        nodeMesh.position.set(pts[i].x, pts[i].y, pts[i].z);
        nodeMesh.renderOrder = isStart ? 4 : 3;
        group.add(nodeMesh);
      }
    }

    if (typeof THREE.ConeGeometry === 'function' && typeof THREE.Vector3 === 'function' && typeof THREE.Quaternion === 'function') {
      var arrowCount = isClosed ? pts.length : Math.max(1, pts.length - 1);
      var coneGeo = new THREE.ConeGeometry(radius * 2.1, radius * 5.2, 8);
      var upVec = new THREE.Vector3(0, 1, 0);
      for (var a = 0; a < arrowCount; a++) {
        var uMid = (a + 0.5) / arrowCount;
        var posMid = spline.sampleAt(uMid);
        var tanMid = spline.sampleTangent(uMid);
        if (!tanMid) continue;
        var coneMesh = new THREE.Mesh(coneGeo, mat);
        coneMesh.position.set(posMid.x, posMid.y, posMid.z);
        var dirVec = new THREE.Vector3(tanMid[0], tanMid[1], tanMid[2]).normalize();
        if (dirVec.lengthSq() > 1e-6) {
          coneMesh.quaternion.setFromUnitVectors(upVec, dirVec);
        }
        coneMesh.renderOrder = 3;
        group.add(coneMesh);
      }
    }

    return group;
  }

  function refreshPathGuide(runtimeScene, pathName) {
    var st = scenes.get(runtimeScene);
    if (!st || !st.pathGuides) return;
    var key = String(pathName || '');
    var rec = st.pathGuides.get(key);
    if (!rec) return;
    if (!rec.visible) {
      disposeGuideGroup(rec);
      return;
    }
    var pts = getEffectivePathPoints(runtimeScene, key);
    if (!pts || pts.length < 2) {
      disposeGuideGroup(rec);
      return;
    }
    var radius = Math.max(0.25, optNum(rec.lineRadius, 2.2));
    var hexColor = parseGuideColorHex(rec.color, 0x3ceb78);
    var sig = computeGuideSignature(pts, rec.closed, hexColor, radius);
    if (rec.group && rec.signature === sig) return;

    disposeGuideGroup(rec);
    var layer = getLayer(runtimeScene, rec.layerName || '');
    var renderer = layer && typeof layer.getRenderer === 'function' ? layer.getRenderer() : null;
    if (!renderer || typeof renderer.add3DRendererObject !== 'function') return;

    var grp = buildGuideGroup3D(pts, rec.closed, hexColor, radius);
    if (!grp) return;
    renderer.add3DRendererObject(grp);
    rec.group = grp;
    rec.layerRenderer = renderer;
    rec.signature = sig;
  }

  function refreshAllVisibleGuides(runtimeScene) {
    var st = scenes.get(runtimeScene);
    if (!st || !st.pathGuides || st.pathGuides.size === 0) return;
    st.pathGuides.forEach(function (rec, key) {
      if (rec && rec.visible) {
        refreshPathGuide(runtimeScene, key);
      }
    });
  }

  function collectAllKnownPathNames(runtimeScene) {
    var names = new Set();
    var st = scenes.get(runtimeScene);
    if (st && st.paths) {
      st.paths.forEach(function (pts, k) {
        if (pts && pts.length >= 2) names.add(k);
      });
    }
    if (st && st.pathGuides) {
      st.pathGuides.forEach(function (_, k) { names.add(k); });
    }
    var wps = runtimeScene && Array.isArray(runtimeScene.__t3dWaypoints) ? runtimeScene.__t3dWaypoints : null;
    if (wps) {
      for (var i = 0; i < wps.length; i++) {
        var e = wps[i];
        if (!e || isDead(e.object)) continue;
        var pn = resolveWaypointPathName(e);
        if (pn) names.add(pn);
      }
    }
    var tracks = runtimeScene && Array.isArray(runtimeScene.__t3dTracks) ? runtimeScene.__t3dTracks : null;
    if (tracks) {
      for (var ti = 0; ti < tracks.length; ti++) {
        var tr = tracks[ti];
        if (!tr || isDead(tr.object)) continue;
        var tpn = readTrackPropPathName(tr);
        if (tpn) names.add(tpn);
      }
    }
    return Array.from(names);
  }

  /* ---------------------------------------------- SplineTrack3D Local Visuals */

  function disposeThreeChildren(grp) {
    if (!grp || !Array.isArray(grp.children)) return;
    for (var i = 0; i < grp.children.length; i++) {
      var child = grp.children[i];
      if (!child) continue;
      if (Array.isArray(child.children) && child.children.length > 0) {
        disposeThreeChildren(child);
      }
      if (child.geometry && typeof child.geometry.dispose === 'function') {
        try { child.geometry.dispose(); } catch (e) {}
      }
      if (child.material) {
        if (Array.isArray(child.material)) {
          for (var m = 0; m < child.material.length; m++) {
            if (child.material[m] && typeof child.material[m].dispose === 'function') {
              try { child.material[m].dispose(); } catch (e) {}
            }
          }
        } else if (typeof child.material.dispose === 'function') {
          try { child.material.dispose(); } catch (e) {}
        }
      }
    }
  }

  function disposeTrackLocalVisual(rec) {
    if (!rec) return;
    if (rec.visualGroup) {
      if (rec.visualGroup.parent && typeof rec.visualGroup.parent.remove === 'function') {
        try { rec.visualGroup.parent.remove(rec.visualGroup); } catch (e) {}
      }
      disposeThreeChildren(rec.visualGroup);
      rec.visualGroup = null;
    }
    rec.handleMeshes = [];
    rec.pickTubeMesh = null;
    rec.previewMesh = null;
    rec.pointGizmoGroup = null;
    rec.gizmoHitMeshes = [];
    rec.gizmoVisualByAxis = null;
    rec.dropLineGroup = null;
    rec.appendLineMesh = null;
    rec.previewDropMesh = null;
    rec.visualSig = '';
  }

  function findClosestSplineSegment(localPts, isClosed, targetLocal) {
    if (!localPts || localPts.length < 2) return 0;
    var closedFlag = !!isClosed && localPts.length >= 3;
    var spline = compileSpline(localPts, closedFlag);
    if (!spline) return 0;
    var segCount = closedFlag ? localPts.length : (localPts.length - 1);
    var totalSamples = Math.max(48, segCount * 24);
    var bestU = 0;
    var bestDistSq = Infinity;
    for (var s = 0; s <= totalSamples; s++) {
      var u = s / totalSamples;
      var p = spline.sampleAt(u);
      var dx = p.x - targetLocal.x;
      var dy = p.y - targetLocal.y;
      var dz = p.z - targetLocal.z;
      var d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestU = u;
      }
    }
    var segIdx = Math.min(segCount - 1, Math.floor(bestU * segCount));
    return segIdx;
  }

  function getSplineTrackWorldFrame(runtimeScene, object) {
    var layer = getLayer(runtimeScene, object && object.getLayer ? object.getLayer() : '');
    var renderer = layer && layer.getRenderer ? layer.getRenderer() : null;
    // This scene supplies GDevelop's world axes, including its Y reflection and world scale.
    return renderer && renderer.getThreeScene ? renderer.getThreeScene() : null;
  }

  function refreshSplineTrackVisual(rec, runtimeScene, highlightOpts) {
    if (!rec || !rec.object || isDead(rec.object)) {
      disposeTrackLocalVisual(rec);
      return;
    }
    var inEditor = isInGameEditor(runtimeScene);
    var shouldShow = inEditor ? readTrackPropShowInEditor(rec) : !!rec.runtimeGuideVisible;
    if (!shouldShow) {
      disposeTrackLocalVisual(rec);
      return;
    }
    if (typeof THREE === 'undefined' || !THREE) return;
    var parentGroup = typeof rec.object.get3DRendererObject === 'function'
      ? rec.object.get3DRendererObject()
      : null;
    if (!parentGroup || typeof parentGroup.add !== 'function') return;

    var pts = parseTrackPointsJSON(readTrackPropPointsJSON(rec));
    if (!pts || pts.length < 2) {
      disposeTrackLocalVisual(rec);
      return;
    }
    var closed = readTrackPropClosedLoop(rec) && pts.length >= 3;
    var hexColor = parseGuideColorHex(readTrackPropGuideColor(rec), 0xffc328);
    var radius = Math.max(0.25, readTrackPropThickness(rec));
    var sig = (inEditor ? 'E|' : 'R|') + computeGuideSignature(pts, closed, hexColor, radius);

    if (!rec.visualGroup || rec.visualGroup.parent !== parentGroup || rec.visualSig !== sig) {
      disposeTrackLocalVisual(rec);
      var baseGroup = buildGuideGroup3D(pts, closed, hexColor, radius);
      if (!baseGroup) return;
      baseGroup.name = '__tween3d_spline_track';

      var handleMeshes = [];
      var pickTubeMesh = null;
      var previewMesh = null;
      var dropLineGroup = null;
      var pointGizmoGroup = null;
      var gizmoHitMeshes = [];
      var gizmoVisualByAxis = { x: [], y: [], z: [], xy: [] };
      var appendLineMesh = null;
      var previewDropMesh = null;

      if (inEditor) {
        var spline = compileSpline(pts, closed);
        if (spline && typeof THREE.TubeGeometry === 'function' && typeof THREE.Curve === 'function') {
          var pickCurve = new THREE.Curve();
          pickCurve.getPoint = function (t, optionalTarget) {
            var sp = spline.sampleAt(t);
            var target = optionalTarget || new THREE.Vector3();
            return target.set(sp.x, sp.y, sp.z);
          };
          var pickSegs = Math.max(24, Math.min(200, pts.length * 20));
          var pickGeo = new THREE.TubeGeometry(pickCurve, pickSegs, Math.max(radius * 4.0, 9.0), 8, closed);
          var pickMat = new THREE.MeshBasicMaterial({
            color: hexColor,
            transparent: true,
            opacity: 0.001,
            depthWrite: false
          });
          pickTubeMesh = new THREE.Mesh(pickGeo, pickMat);
          pickTubeMesh.userData = { t3dPickTube: true };
          pickTubeMesh.renderOrder = 1;
          baseGroup.add(pickTubeMesh);
        }

        // A. Vertical elevation drop-lines & ground footprint discs (shown while track is selected)
        if (typeof THREE.Group === 'function') {
          dropLineGroup = new THREE.Group();
          dropLineGroup.visible = false;
          var dropVerts = [];
          for (var di = 0; di < pts.length; di++) {
            if (Math.abs(pts[di].z) >= 0.5) {
              dropVerts.push(pts[di].x, pts[di].y, 0, pts[di].x, pts[di].y, pts[di].z);
            }
          }
          if (
            dropVerts.length > 0 &&
            typeof THREE.BufferGeometry === 'function' &&
            typeof THREE.BufferAttribute === 'function' &&
            typeof THREE.LineSegments === 'function' &&
            typeof THREE.LineBasicMaterial === 'function'
          ) {
            var dropGeo = new THREE.BufferGeometry();
            dropGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(dropVerts), 3));
            var dropMat = new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.6 });
            var dropLines = new THREE.LineSegments(dropGeo, dropMat);
            dropLines.renderOrder = 2;
            dropLineGroup.add(dropLines);
          }
          if (typeof THREE.CylinderGeometry === 'function' && typeof THREE.MeshBasicMaterial === 'function') {
            var discR = Math.max(radius * 1.35, 3.2);
            for (var dc = 0; dc < pts.length; dc++) {
              var discGeo = new THREE.CylinderGeometry(discR, discR, 0.7, 10);
              var discMat = new THREE.MeshBasicMaterial({
                color: dc === 0 ? 0xffffff : hexColor,
                transparent: true,
                opacity: 0.42,
                depthWrite: false
              });
              var discMesh = new THREE.Mesh(discGeo, discMat);
              discMesh.rotation.x = Math.PI / 2;
              discMesh.position.set(pts[dc].x, pts[dc].y, 0);
              discMesh.renderOrder = 2;
              dropLineGroup.add(discMesh);
            }
          }
          baseGroup.add(dropLineGroup);
        }

        if (typeof THREE.BoxGeometry === 'function') {
          var hSize = Math.max(radius * 5.2, 13);
          for (var i = 0; i < pts.length; i++) {
            var isStart = (i === 0);
            var hGeo = new THREE.BoxGeometry(
              isStart ? hSize * 1.18 : hSize,
              isStart ? hSize * 1.18 : hSize,
              isStart ? hSize * 1.18 : hSize
            );
            var hMat = new THREE.MeshBasicMaterial({
              color: isStart ? 0xffffff : hexColor,
              transparent: true,
              opacity: 0.92
            });
            var hMesh = new THREE.Mesh(hGeo, hMat);
            hMesh.position.set(pts[i].x, pts[i].y, pts[i].z);
            hMesh.userData = { t3dHandleIndex: i, t3dBaseColor: isStart ? 0xffffff : hexColor };
            hMesh.renderOrder = 5;
            baseGroup.add(hMesh);
            handleMeshes.push(hMesh);
          }
        }

        // B. 3-Axis Point Gizmo (X red, Y green, Z blue, XY square)
        if (
          typeof THREE.Group === 'function' &&
          typeof THREE.CylinderGeometry === 'function' &&
          typeof THREE.ConeGeometry === 'function' &&
          typeof THREE.MeshBasicMaterial === 'function'
        ) {
          pointGizmoGroup = new THREE.Group();
          pointGizmoGroup.visible = false;
          pointGizmoGroup.renderOrder = 20;

          var buildAxisArrow = function (axisName, axisHex) {
            var axisGrp = new THREE.Group();
            var shaftGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.78, 8);
            var shaftMat = new THREE.MeshBasicMaterial({
              color: axisHex,
              transparent: true,
              opacity: 0.95,
              depthTest: false,
              depthWrite: false
            });
            var shaft = new THREE.Mesh(shaftGeo, shaftMat);
            shaft.position.y = 0.39;
            shaft.renderOrder = 20;
            shaft.userData = { t3dBaseColor: axisHex };
            axisGrp.add(shaft);

            var coneGeo = new THREE.ConeGeometry(0.11, 0.28, 10);
            var coneMat = new THREE.MeshBasicMaterial({
              color: axisHex,
              transparent: true,
              opacity: 0.95,
              depthTest: false,
              depthWrite: false
            });
            var cone = new THREE.Mesh(coneGeo, coneMat);
            cone.position.y = 0.92;
            cone.renderOrder = 20;
            cone.userData = { t3dBaseColor: axisHex };
            axisGrp.add(cone);

            var hitGeo = new THREE.CylinderGeometry(0.19, 0.19, 1.08, 8);
            var hitMat = new THREE.MeshBasicMaterial({
              color: axisHex,
              transparent: true,
              opacity: 0.001,
              depthTest: false,
              depthWrite: false
            });
            var hitMesh = new THREE.Mesh(hitGeo, hitMat);
            hitMesh.position.y = 0.54;
            hitMesh.renderOrder = 20;
            hitMesh.userData = { t3dGizmoAxis: axisName };
            axisGrp.add(hitMesh);

            if (axisName === 'x') axisGrp.rotation.z = -Math.PI / 2;
            else if (axisName === 'z') axisGrp.rotation.x = Math.PI / 2;

            pointGizmoGroup.add(axisGrp);
            gizmoHitMeshes.push(hitMesh);
            gizmoVisualByAxis[axisName] = [shaft, cone];
          };

          buildAxisArrow('x', 0xef4444);
          buildAxisArrow('y', 0x22c55e);
          buildAxisArrow('z', 0x3b82f6);

          if (typeof THREE.PlaneGeometry === 'function') {
            var xyGeo = new THREE.PlaneGeometry(0.28, 0.28);
            var xyMat = new THREE.MeshBasicMaterial({
              color: 0xfacc15,
              side: THREE.DoubleSide !== undefined ? THREE.DoubleSide : 2,
              transparent: true,
              opacity: 0.45,
              depthTest: false,
              depthWrite: false
            });
            var xyMesh = new THREE.Mesh(xyGeo, xyMat);
            xyMesh.position.set(0.27, 0.27, 0);
            xyMesh.renderOrder = 20;
            xyMesh.userData = { t3dGizmoAxis: 'xy', t3dBaseColor: 0xfacc15 };
            pointGizmoGroup.add(xyMesh);
            gizmoHitMeshes.push(xyMesh);
            gizmoVisualByAxis.xy = [xyMesh];
          }

          baseGroup.add(pointGizmoGroup);
        }

        if (typeof THREE.SphereGeometry === 'function') {
          var prevGeo = new THREE.SphereGeometry(Math.max(radius * 2.8, 7), 12, 10);
          var prevMat = new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.95
          });
          previewMesh = new THREE.Mesh(prevGeo, prevMat);
          previewMesh.visible = false;
          previewMesh.renderOrder = 6;
          baseGroup.add(previewMesh);
        }

        // C. Add-mode preview connector & elevation drop-line
        if (
          typeof THREE.BufferGeometry === 'function' &&
          typeof THREE.BufferAttribute === 'function' &&
          typeof THREE.Line === 'function' &&
          typeof THREE.LineBasicMaterial === 'function'
        ) {
          var appendGeo = new THREE.BufferGeometry();
          appendGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
          appendLineMesh = new THREE.Line(
            appendGeo,
            new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 })
          );
          appendLineMesh.visible = false;
          appendLineMesh.renderOrder = 5;
          appendLineMesh.frustumCulled = false;
          baseGroup.add(appendLineMesh);

          var pDropGeo = new THREE.BufferGeometry();
          pDropGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
          previewDropMesh = new THREE.Line(
            pDropGeo,
            new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.75 })
          );
          previewDropMesh.visible = false;
          previewDropMesh.renderOrder = 5;
          previewDropMesh.frustumCulled = false;
          baseGroup.add(previewDropMesh);
        }
      }

      parentGroup.add(baseGroup);
      rec.visualGroup = baseGroup;
      rec.handleMeshes = handleMeshes;
      rec.pickTubeMesh = pickTubeMesh;
      rec.previewMesh = previewMesh;
      rec.dropLineGroup = dropLineGroup;
      rec.pointGizmoGroup = pointGizmoGroup;
      rec.gizmoHitMeshes = gizmoHitMeshes;
      rec.gizmoVisualByAxis = gizmoVisualByAxis;
      rec.appendLineMesh = appendLineMesh;
      rec.previewDropMesh = previewDropMesh;
      rec.visualSig = sig;
    }

    // Update interactive hover/drag/gizmo/preview highlights cheaply without rebuilding tube geometry
    if (inEditor) {
      var isSelected = !!(highlightOpts && highlightOpts.isSelected);
      var hIdx = highlightOpts && typeof highlightOpts.hoverIndex === 'number' ? highlightOpts.hoverIndex : -1;
      var dIdx = highlightOpts && typeof highlightOpts.dragIndex === 'number' ? highlightOpts.dragIndex : -1;
      var activeIdx = highlightOpts && typeof highlightOpts.activeIndex === 'number' ? highlightOpts.activeIndex : -1;
      var mode = highlightOpts && highlightOpts.mode ? highlightOpts.mode : 'select';
      var hoverAxis = highlightOpts && highlightOpts.hoverAxis ? highlightOpts.hoverAxis : null;
      var dragAxis = highlightOpts && highlightOpts.dragAxis ? highlightOpts.dragAxis : null;

      if (rec.dropLineGroup) {
        rec.dropLineGroup.visible = isSelected;
      }

      if (rec.handleMeshes && rec.handleMeshes.length > 0) {
        for (var k = 0; k < rec.handleMeshes.length; k++) {
          var hm = rec.handleMeshes[k];
          if (!hm || !hm.material || !hm.material.color) continue;
          var baseC = hm.userData ? hm.userData.t3dBaseColor : hexColor;
          if (k === dIdx) {
            hm.material.color.setHex(0x22d3ee);
            hm.scale.set(1.35, 1.35, 1.35);
          } else if (k === hIdx && mode === 'remove') {
            hm.material.color.setHex(0xef4444);
            hm.scale.set(1.3, 1.3, 1.3);
          } else if (k === hIdx && mode === 'move') {
            hm.material.color.setHex(0x38bdf8);
            hm.scale.set(1.25, 1.25, 1.25);
          } else if (k === activeIdx && mode === 'move') {
            hm.material.color.setHex(0xfde047);
            hm.scale.set(1.2, 1.2, 1.2);
          } else {
            hm.material.color.setHex(baseC);
            hm.scale.set(1, 1, 1);
          }
        }
      }

      if (rec.pointGizmoGroup) {
        if (mode === 'move' && activeIdx >= 0 && activeIdx < pts.length) {
          var ap = pts[activeIdx];
          var gs = highlightOpts && typeof highlightOpts.gizmoWorldSize === 'number'
            ? highlightOpts.gizmoWorldSize
            : 42;
          var worldFrame = getSplineTrackWorldFrame(runtimeScene, rec.object);
          rec.visualGroup.updateWorldMatrix(true, false);
          if (worldFrame) worldFrame.updateWorldMatrix(true, false);
          var pointWorld = parentGroup.localToWorld(new THREE.Vector3(ap.x, ap.y, ap.z));
          var gizmoWorldMatrix = worldFrame
            ? worldFrame.matrixWorld.clone()
            : new THREE.Matrix4();
          gizmoWorldMatrix.multiply(new THREE.Matrix4().makeScale(gs, gs, gs));
          gizmoWorldMatrix.setPosition(pointWorld);
          // Cancel the full inherited transform. Quaternion-only cancellation would still skew
          // the arrows under a rotated, non-uniformly scaled (or mirrored) track.
          rec.pointGizmoGroup.matrixAutoUpdate = false;
          rec.pointGizmoGroup.matrix.copy(rec.visualGroup.matrixWorld).invert().multiply(gizmoWorldMatrix);
          rec.pointGizmoGroup.matrixWorldNeedsUpdate = true;
          rec.pointGizmoGroup.updateMatrixWorld(true);
          rec.pointGizmoGroup.visible = true;
          if (rec.gizmoVisualByAxis) {
            var axesList = ['x', 'y', 'z', 'xy'];
            for (var ai = 0; ai < axesList.length; ai++) {
              var ax = axesList[ai];
              var meshes = rec.gizmoVisualByAxis[ax];
              if (!meshes) continue;
              var lit = (ax === dragAxis || ax === hoverAxis);
              for (var mi = 0; mi < meshes.length; mi++) {
                var gm = meshes[mi];
                if (!gm || !gm.material || !gm.material.color) continue;
                var axBase = gm.userData && gm.userData.t3dBaseColor !== undefined ? gm.userData.t3dBaseColor : 0xffffff;
                gm.material.color.setHex(lit ? 0xfef08a : axBase);
                if (ax === 'xy') {
                  gm.material.opacity = lit ? 0.85 : 0.45;
                }
              }
            }
          }
        } else {
          rec.pointGizmoGroup.visible = false;
        }
      }

      var pl = highlightOpts && highlightOpts.previewLocal ? highlightOpts.previewLocal : null;
      if (rec.previewMesh) {
        if (pl) {
          rec.previewMesh.position.set(pl.x, pl.y, pl.z);
          if (rec.previewMesh.material && rec.previewMesh.material.color) {
            rec.previewMesh.material.color.setHex(highlightOpts.previewIsInsert ? 0x4ade80 : 0x38bdf8);
          }
          rec.previewMesh.visible = true;
        } else {
          rec.previewMesh.visible = false;
        }
      }
      if (rec.previewDropMesh) {
        if (pl && Math.abs(pl.z) >= 0.5 && rec.previewDropMesh.geometry && rec.previewDropMesh.geometry.attributes && rec.previewDropMesh.geometry.attributes.position) {
          var pdAttr = rec.previewDropMesh.geometry.attributes.position;
          if (typeof pdAttr.setXYZ === 'function') {
            pdAttr.setXYZ(0, pl.x, pl.y, 0);
            pdAttr.setXYZ(1, pl.x, pl.y, pl.z);
          } else if (pdAttr.array) {
            pdAttr.array[0] = pl.x; pdAttr.array[1] = pl.y; pdAttr.array[2] = 0;
            pdAttr.array[3] = pl.x; pdAttr.array[4] = pl.y; pdAttr.array[5] = pl.z;
          }
          pdAttr.needsUpdate = true;
          rec.previewDropMesh.visible = true;
        } else {
          rec.previewDropMesh.visible = false;
        }
      }
      if (rec.appendLineMesh) {
        if (pl && !highlightOpts.previewIsInsert && pts.length > 0 && rec.appendLineMesh.geometry && rec.appendLineMesh.geometry.attributes && rec.appendLineMesh.geometry.attributes.position) {
          var lp = pts[pts.length - 1];
          var alAttr = rec.appendLineMesh.geometry.attributes.position;
          if (typeof alAttr.setXYZ === 'function') {
            alAttr.setXYZ(0, lp.x, lp.y, lp.z);
            alAttr.setXYZ(1, pl.x, pl.y, pl.z);
          } else if (alAttr.array) {
            alAttr.array[0] = lp.x; alAttr.array[1] = lp.y; alAttr.array[2] = lp.z;
            alAttr.array[3] = pl.x; alAttr.array[4] = pl.y; alAttr.array[5] = pl.z;
          }
          alAttr.needsUpdate = true;
          rec.appendLineMesh.visible = true;
        } else {
          rec.appendLineMesh.visible = false;
        }
      }
    }
  }

  function refreshAllSplineTracks(runtimeScene) {
    var tracks = runtimeScene && Array.isArray(runtimeScene.__t3dTracks) ? runtimeScene.__t3dTracks : null;
    if (!tracks || tracks.length === 0) return;
    for (var i = 0; i < tracks.length; i++) {
      refreshSplineTrackVisual(tracks[i], runtimeScene, null);
    }
  }

  /* -------------------------------------------------------------- Public API */

  var NS = {
    VERSION: VERSION,
    math: {
      eulerZYXToQuat: eulerZYXToQuat,
      quatToEulerZYX: quatToEulerZYX,
      slerpQuatUnclamped: slerpQuatUnclamped,
      quatMultiply: quatMultiply,
      quatConjugate: quatConjugate,
      quatNormalize: quatNormalize,
      rotateVecByQuat: rotateVecByQuat,
      cameraLookAtQuat: cameraLookAtQuat,
      markerCameraQuat: markerCameraQuat,
      objectLookAtQuat: objectLookAtQuat,
      shortestAngleDeltaDeg: shortestAngleDeltaDeg,
      compileSpline: compileSpline,
      resolveEasing: resolveEasing
    },

    /* ---- Lifecycle ---- */

    stepScene: function (runtimeScene) {
      var st = scenes.get(runtimeScene);
      if (st) {
        if (st.cameraTweens.size > 0) {
          var snapshot = Array.from(st.cameraTweens.values());
          for (var i = 0; i < snapshot.length; i++) {
            var entry = snapshot[i];
            if (!entry) continue;
            if (!entry.isPaused && !entry.isFinished) {
              var dt = getDeltaSecondsLayer(runtimeScene, entry.layerName);
              stepEntry(entry, dt);
            }
            if (entry.isAnonymous && entry.isFinished && st.cameraTweens.get(entry.name) === entry) {
              st.cameraTweens.delete(entry.name);
            }
          }
        }
        if (st.pathGuides && st.pathGuides.size > 0) {
          refreshAllVisibleGuides(runtimeScene);
        }
      }
      refreshAllSplineTracks(runtimeScene);
    },

    disposeScene: function (runtimeScene) {
      var tracks = runtimeScene && Array.isArray(runtimeScene.__t3dTracks) ? runtimeScene.__t3dTracks : null;
      if (tracks) {
        for (var ti = 0; ti < tracks.length; ti++) {
          disposeTrackLocalVisual(tracks[ti]);
        }
        runtimeScene.__t3dTracks = [];
      }
      var st = scenes.get(runtimeScene);
      if (st) {
        st.cameraTweens.forEach(function (entry) {
          if (entry && !entry.isFinished) {
            entry.isPaused = false;
            entry.isFinished = true;
          }
          resolveEntryTasks(entry);
        });
        if (st.pathGuides) {
          st.pathGuides.forEach(function (rec) {
            disposeGuideGroup(rec);
          });
          st.pathGuides.clear();
        }
      }
      scenes.delete(runtimeScene);
      if (runtimeScene) {
        delete runtimeScene.__t3dShots;
        delete runtimeScene.__t3dWaypoints;
      }
    },

    initBehavior: function (object, behavior, options) {
      var st = getBehaviorState(behavior, object);
      if (st && options && options.timeScale !== undefined) {
        var ts = Number(options.timeScale);
        st.timeScale = isFinite(ts) && ts >= 0 ? ts : 1;
      }
      return st;
    },

    stepBehavior: function (runtimeScene, object, behavior) {
      var st = behaviors.get(behavior);
      if (!st || !st.enabled || st.tweens.size === 0) return;
      if (isDead(object)) return;
      var rawMs = typeof object.getElapsedTime === 'function'
        ? object.getElapsedTime()
        : (runtimeScene && typeof runtimeScene.getElapsedTime === 'function' ? runtimeScene.getElapsedTime() : 0);
      var dt = Math.max(0, (rawMs / 1000) * st.timeScale);
      var snapshot = Array.from(st.tweens.values());
      for (var i = 0; i < snapshot.length; i++) {
        var entry = snapshot[i];
        stepEntry(entry, dt);
        if (entry.isAnonymous && entry.isFinished && st.tweens.get(entry.name) === entry) {
          st.tweens.delete(entry.name);
        }
      }
    },

    onActivateBehavior: function (behavior) {
      var st = behaviors.get(behavior);
      if (st) st.enabled = true;
    },

    onDeActivateBehavior: function (behavior) {
      var st = behaviors.get(behavior);
      if (st) st.enabled = false;
    },

    disposeBehavior: function (behavior) {
      var st = behaviors.get(behavior);
      if (st) {
        st.tweens.forEach(function (entry) {
          if (entry && !entry.isFinished) {
            entry.isPaused = false;
            entry.isFinished = true;
          }
          resolveEntryTasks(entry);
        });
      }
      behaviors.delete(behavior);
    },

    registerCameraShot: function (runtimeScene, object, behavior, options) {
      var arr = getShotsArray(runtimeScene);
      if (!arr || !object || !behavior) return null;
      var opts = options || {};
      var rec = null;
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].behavior === behavior) { rec = arr[i]; break; }
      }
      if (!rec) {
        rec = { object: object, behavior: behavior };
        arr.push(rec);
      }
      rec.shotName = opts.shotName !== undefined ? String(opts.shotName) : '';
      rec.fov = optNum(opts.fov, 0);
      rec.forwardAxis = FORWARD_VECTORS[opts.forwardAxis] ? opts.forwardAxis : '+X';
      if (optBool(opts.autoHide, true) && !isInGameEditor(runtimeScene) && typeof object.hide === 'function') {
        object.hide(true);
      }
      return rec;
    },

    unregisterCameraShot: function (runtimeScene, behavior) {
      var arr = runtimeScene && Array.isArray(runtimeScene.__t3dShots) ? runtimeScene.__t3dShots : null;
      if (!arr) return;
      for (var i = arr.length - 1; i >= 0; i--) {
        if (arr[i].behavior === behavior) arr.splice(i, 1);
      }
    },

    registerPathWaypoint: function (runtimeScene, object, behavior, options) {
      var arr = getWaypointsArray(runtimeScene);
      if (!arr || !object || !behavior) return null;
      var opts = options || {};
      var rec = null;
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].behavior === behavior) { rec = arr[i]; break; }
      }
      if (!rec) {
        rec = { object: object, behavior: behavior };
        arr.push(rec);
      }
      rec.pathName = opts.pathName !== undefined ? String(opts.pathName) : '';
      rec.order = optNum(opts.order, 0);
      rec.orderVariable = opts.orderVariable !== undefined ? String(opts.orderVariable) : 'Order';
      rec.closedLoop = optBool(opts.closedLoop, false);
      rec.showGuideInEditor = optBool(opts.showGuideInEditor, true);
      rec.guideColor = opts.guideColor !== undefined ? String(opts.guideColor) : '';
      var inEditor = isInGameEditor(runtimeScene);
      if (optBool(opts.autoHide, true) && !inEditor && typeof object.hide === 'function') {
        object.hide(true);
      }
      var effPathName = resolveWaypointPathName(rec);
      if (inEditor && effPathName) {
        var meta = getWaypointGuideMeta(runtimeScene, effPathName);
        if (meta.showInEditor) {
          NS.setPathGuideVisible(
            runtimeScene,
            effPathName,
            true,
            meta.closed,
            meta.color || '60;235;120',
            2.2,
            meta.layerName || ''
          );
        }
      } else if (effPathName) {
        refreshPathGuide(runtimeScene, effPathName);
      }
      return rec;
    },

    unregisterPathWaypoint: function (runtimeScene, behavior) {
      var arr = runtimeScene && Array.isArray(runtimeScene.__t3dWaypoints) ? runtimeScene.__t3dWaypoints : null;
      if (!arr) return;
      var affected = [];
      for (var i = arr.length - 1; i >= 0; i--) {
        if (arr[i].behavior === behavior) {
          var pn = resolveWaypointPathName(arr[i]);
          if (pn) affected.push(pn);
          arr.splice(i, 1);
        }
      }
      for (var k = 0; k < affected.length; k++) {
        refreshPathGuide(runtimeScene, affected[k]);
      }
    },

    /* ---- SplineTrack3D Custom 3D Object API ---- */

    registerSplineTrack: function (runtimeScene, object, options) {
      var scene = resolveParentScene(runtimeScene, object);
      var arr = getTracksArray(scene);
      if (!arr || !object) return null;
      var opts = options || {};
      var rec = null;
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].object === object) { rec = arr[i]; break; }
      }
      if (!rec) {
        rec = {
          object: object,
          visualGroup: null,
          handleMeshes: [],
          pickTubeMesh: null,
          previewMesh: null,
          visualSig: '',
          runtimeGuideVisible: false
        };
        arr.push(rec);
      }
      rec.pathName = opts.pathName !== undefined ? String(opts.pathName) : '';
      rec.pointsJSON = opts.pointsJSON !== undefined ? String(opts.pointsJSON) : '';
      rec.closedLoop = optBool(opts.closedLoop, false);
      rec.guideColor = opts.guideColor !== undefined ? String(opts.guideColor) : '255;195;40';
      rec.guideThickness = optNum(opts.guideThickness, 2.2);
      rec.showGuideInEditor = optBool(opts.showGuideInEditor, true);
      rec.runtimeGuideVisible = optBool(opts.showGuideAtRuntime, false);

      // Hide CenterPivot child box at runtime so only the clean 3D guide tube renders when shown
      var inEditor = isInGameEditor(scene);
      if (!inEditor && typeof object.getChildrenContainer === 'function') {
        try {
          var cc = object.getChildrenContainer();
          var pivots = cc && typeof cc.getObjects === 'function' ? cc.getObjects('CenterPivot') : null;
          if (pivots) {
            for (var p = 0; p < pivots.length; p++) {
              if (pivots[p] && typeof pivots[p].hide === 'function') pivots[p].hide(true);
            }
          }
        } catch (e) {}
      }

      refreshSplineTrackVisual(rec, scene, null);
      return rec;
    },

    unregisterSplineTrack: function (runtimeScene, object) {
      var scene = resolveParentScene(runtimeScene, object);
      var arr = scene && Array.isArray(scene.__t3dTracks) ? scene.__t3dTracks : null;
      if (!arr) return;
      for (var i = arr.length - 1; i >= 0; i--) {
        if (arr[i].object === object) {
          disposeTrackLocalVisual(arr[i]);
          arr.splice(i, 1);
        }
      }
    },

    setSplineTrackGuideVisible: function (runtimeScene, object, visible) {
      var scene = resolveParentScene(runtimeScene, object);
      var arr = scene && Array.isArray(scene.__t3dTracks) ? scene.__t3dTracks : null;
      if (!arr || !object) return false;
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].object === object) {
          arr[i].runtimeGuideVisible = optBool(visible, true);
          refreshSplineTrackVisual(arr[i], scene, null);
          return arr[i].runtimeGuideVisible;
        }
      }
      return false;
    },

    toggleSplineTrackGuide: function (runtimeScene, object) {
      var scene = resolveParentScene(runtimeScene, object);
      var arr = scene && Array.isArray(scene.__t3dTracks) ? scene.__t3dTracks : null;
      if (!arr || !object) return false;
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].object === object) {
          arr[i].runtimeGuideVisible = !arr[i].runtimeGuideVisible;
          refreshSplineTrackVisual(arr[i], scene, null);
          return arr[i].runtimeGuideVisible;
        }
      }
      return false;
    },

    splineTrackGuideIsVisible: function (runtimeScene, object) {
      var scene = resolveParentScene(runtimeScene, object);
      var arr = scene && Array.isArray(scene.__t3dTracks) ? scene.__t3dTracks : null;
      if (!arr || !object) return false;
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].object === object) return !!arr[i].runtimeGuideVisible;
      }
      return false;
    },

    setSplineTrackPointsJSON: function (runtimeScene, object, jsonStr) {
      if (!object) return;
      var scene = resolveParentScene(runtimeScene, object);
      var s = String(jsonStr || '');
      if (typeof object._setPointsJSON === 'function') object._setPointsJSON(s);
      var arr = scene && Array.isArray(scene.__t3dTracks) ? scene.__t3dTracks : null;
      if (!arr) return;
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].object === object) {
          arr[i].pointsJSON = s;
          refreshSplineTrackVisual(arr[i], scene, null);
        }
      }
    },

    setSplineTrackClosedLoop: function (runtimeScene, object, closed) {
      if (!object) return;
      var scene = resolveParentScene(runtimeScene, object);
      var b = optBool(closed, false);
      if (typeof object._setClosedLoop === 'function') object._setClosedLoop(b);
      var arr = scene && Array.isArray(scene.__t3dTracks) ? scene.__t3dTracks : null;
      if (!arr) return;
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].object === object) {
          arr[i].closedLoop = b;
          refreshSplineTrackVisual(arr[i], scene, null);
        }
      }
    },

    setSplineTrackGuideColor: function (runtimeScene, object, colorStr) {
      if (!object) return;
      var scene = resolveParentScene(runtimeScene, object);
      var c = String(colorStr || '255;195;40');
      if (typeof object._setGuideColor === 'function') object._setGuideColor(c);
      var arr = scene && Array.isArray(scene.__t3dTracks) ? scene.__t3dTracks : null;
      if (!arr) return;
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].object === object) {
          arr[i].guideColor = c;
          refreshSplineTrackVisual(arr[i], scene, null);
        }
      }
    },

    setSplineTrackGuideThickness: function (runtimeScene, object, thickness) {
      if (!object) return;
      var scene = resolveParentScene(runtimeScene, object);
      var raw = Number(thickness);
      var th = isFinite(raw) ? Math.max(0.25, Math.min(20, Math.round(raw * 10) / 10)) : 2.2;
      if (typeof object._setGuideThickness === 'function') object._setGuideThickness(th);
      var arr = scene && Array.isArray(scene.__t3dTracks) ? scene.__t3dTracks : null;
      if (!arr) return;
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].object === object) {
          arr[i].guideThickness = th;
          refreshSplineTrackVisual(arr[i], scene, null);
        }
      }
    },

    getSplineTrackPointCount: function (runtimeScene, object) {
      var scene = resolveParentScene(runtimeScene, object);
      var arr = scene && Array.isArray(scene.__t3dTracks) ? scene.__t3dTracks : null;
      if (!arr || !object) return 0;
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].object === object) {
          return parseTrackPointsJSON(readTrackPropPointsJSON(arr[i])).length;
        }
      }
      return 0;
    },

    getSplineTrackLength: function (runtimeScene, object) {
      var scene = resolveParentScene(runtimeScene, object);
      var arr = scene && Array.isArray(scene.__t3dTracks) ? scene.__t3dTracks : null;
      if (!arr || !object) return 0;
      for (var i = 0; i < arr.length; i++) {
        if (arr[i].object === object) {
          var pn = readTrackPropPathName(arr[i]);
          var pts = getSplineTrackWorldPoints(scene, pn);
          if (pts.length < 2) return 0;
          var sp = compileSpline(pts, readTrackPropClosedLoop(arr[i]));
          return sp ? sp.totalLength : 0;
        }
      }
      return 0;
    },

    /* ---- 3D Path Guide Lines ---- */

    setPathGuideVisible: function (runtimeScene, pathName, visible, closed, color, lineRadius, layerName) {
      if (!runtimeScene) return false;
      var key = String(pathName || '');
      if (!key) return false;
      var trackRec = findSplineTrackRecord(runtimeScene, key);
      if (trackRec) {
        trackRec.runtimeGuideVisible = optBool(visible, true);
        if (closed !== undefined && closed !== null && closed !== '') {
          NS.setSplineTrackClosedLoop(runtimeScene, trackRec.object, closed);
        }
        if (color !== undefined && color !== null && String(color).trim() !== '') {
          NS.setSplineTrackGuideColor(runtimeScene, trackRec.object, color);
        }
        refreshSplineTrackVisual(trackRec, runtimeScene, null);
        return trackRec.runtimeGuideVisible;
      }
      var st = getSceneState(runtimeScene);
      var prev = st.pathGuides.get(key);
      var meta = getWaypointGuideMeta(runtimeScene, key);
      var rec = prev || {
        visible: false,
        closed: meta.closed,
        color: meta.color || '60;235;120',
        lineRadius: 2.2,
        layerName: meta.layerName || '',
        group: null,
        layerRenderer: null,
        signature: ''
      };
      rec.visible = optBool(visible, true);
      if (closed !== undefined && closed !== null && closed !== '') rec.closed = optBool(closed, meta.closed);
      if (color !== undefined && color !== null && String(color).trim() !== '') rec.color = String(color);
      if (lineRadius !== undefined && lineRadius !== null && lineRadius !== '' && Number(lineRadius) > 0) {
        rec.lineRadius = Number(lineRadius);
      }
      if (layerName !== undefined && layerName !== null && String(layerName) !== '') {
        rec.layerName = String(layerName);
      }
      st.pathGuides.set(key, rec);
      refreshPathGuide(runtimeScene, key);
      return rec.visible;
    },

    togglePathGuide: function (runtimeScene, pathName, closed, color, lineRadius, layerName) {
      if (!runtimeScene) return false;
      var nowVisible = !NS.pathGuideIsVisible(runtimeScene, pathName);
      return NS.setPathGuideVisible(runtimeScene, pathName, nowVisible, closed, color, lineRadius, layerName);
    },

    setAllPathGuidesVisible: function (runtimeScene, visible) {
      if (!runtimeScene) return;
      var show = optBool(visible, true);
      var names = collectAllKnownPathNames(runtimeScene);
      for (var i = 0; i < names.length; i++) {
        var meta = getWaypointGuideMeta(runtimeScene, names[i]);
        NS.setPathGuideVisible(
          runtimeScene,
          names[i],
          show,
          meta.closed,
          meta.color || '60;235;120',
          2.2,
          meta.layerName || ''
        );
      }
    },

    pathGuideIsVisible: function (runtimeScene, pathName) {
      var key = String(pathName || '');
      var trackRec = findSplineTrackRecord(runtimeScene, key);
      if (trackRec) return !!trackRec.runtimeGuideVisible;
      var st = scenes.get(runtimeScene);
      if (!st || !st.pathGuides) return false;
      var rec = st.pathGuides.get(key);
      return !!(rec && rec.visible);
    },

    anyPathGuideIsVisible: function (runtimeScene) {
      var tracks = runtimeScene && Array.isArray(runtimeScene.__t3dTracks) ? runtimeScene.__t3dTracks : null;
      if (tracks) {
        for (var ti = 0; ti < tracks.length; ti++) {
          if (tracks[ti] && !isDead(tracks[ti].object) && tracks[ti].runtimeGuideVisible) return true;
        }
      }
      var st = scenes.get(runtimeScene);
      if (!st || !st.pathGuides) return false;
      var any = false;
      st.pathGuides.forEach(function (rec) {
        if (rec && rec.visible) any = true;
      });
      return any;
    },

    /* ---- Camera Tweens ---- */

    tweenCameraPosition: function (runtimeScene, name, layerName, x, y, z, easing, duration) {
      var layer = getLayer(runtimeScene, layerName);
      if (!layer) return;
      var start = readCameraPose(layer);
      var tx = Number(x) || 0, ty = Number(y) || 0, tz = Number(z) || 0;
      registerCameraTween(runtimeScene, makeTweenEntry(
        name, layerName, duration, easing,
        function (t) {
          var l = getLayer(runtimeScene, layerName);
          if (!l) return;
          writeCameraPosition(l, lerp(start.x, tx, t), lerp(start.y, ty, t), lerp(start.z, tz, t));
        },
        null, CH_POS
      ));
    },

    tweenCameraRotation: function (runtimeScene, name, layerName, rxDeg, ryDeg, rzDeg, easing, duration) {
      var layer = getLayer(runtimeScene, layerName);
      if (!layer) return;
      var start = readCameraPose(layer);
      var q0 = start.quat;
      var q1 = eulerZYXToQuat((Number(rxDeg) || 0) * DEG2RAD, (Number(ryDeg) || 0) * DEG2RAD, -(Number(rzDeg) || 0) * DEG2RAD);
      registerCameraTween(runtimeScene, makeTweenEntry(
        name, layerName, duration, easing,
        function (t) {
          var l = getLayer(runtimeScene, layerName);
          if (!l) return;
          writeCameraQuat(l, slerpQuatUnclamped(q0, q1, t));
        },
        null, CH_ROT
      ));
    },

    tweenCameraFOV: function (runtimeScene, name, layerName, targetFOV, easing, duration) {
      var layer = getLayer(runtimeScene, layerName);
      if (!layer) return;
      var start = readCameraPose(layer);
      var f1 = clamp(Number(targetFOV) || 45, 1, 179);
      registerCameraTween(runtimeScene, makeTweenEntry(
        name, layerName, duration, easing,
        function (t) {
          var l = getLayer(runtimeScene, layerName);
          if (!l) return;
          writeCameraFOV(l, lerp(start.fov, f1, t));
        },
        null, CH_FOV
      ));
    },

    tweenCameraTransform: function (runtimeScene, name, layerName, x, y, z, rxDeg, ryDeg, rzDeg, targetFOV, easing, duration) {
      var layer = getLayer(runtimeScene, layerName);
      if (!layer) return;
      var start = readCameraPose(layer);
      var tx = Number(x) || 0, ty = Number(y) || 0, tz = Number(z) || 0;
      var q0 = start.quat;
      var q1 = eulerZYXToQuat((Number(rxDeg) || 0) * DEG2RAD, (Number(ryDeg) || 0) * DEG2RAD, -(Number(rzDeg) || 0) * DEG2RAD);
      var fovArg = optNum(targetFOV, 0);
      var useFov = fovArg > 0;
      var f1 = useFov ? clamp(fovArg, 1, 179) : start.fov;

      registerCameraTween(runtimeScene, makeTweenEntry(
        name, layerName, duration, easing,
        function (t) {
          var l = getLayer(runtimeScene, layerName);
          if (!l) return;
          // Write FOV before Z so setCameraZ keeps zoomFactor in sync with updated FOV.
          if (useFov) writeCameraFOV(l, lerp(start.fov, f1, t));
          writeCameraPosition(l, lerp(start.x, tx, t), lerp(start.y, ty, t), lerp(start.z, tz, t));
          writeCameraQuat(l, slerpQuatUnclamped(q0, q1, t));
        },
        null, CH_POS | CH_ROT | (useFov ? CH_FOV : 0)
      ));
    },

    tweenCameraToMarker: function (runtimeScene, name, layerName, markerObj, forwardAxis, targetFOV, easing, duration, trackMarker) {
      var layer = getLayer(runtimeScene, layerName);
      if (!layer || !markerObj) return;
      var start = readCameraPose(layer);
      var q0 = start.quat;
      var fovArg = optNum(targetFOV, 0);
      var useFov = fovArg > 0;
      var f1 = useFov ? clamp(fovArg, 1, 179) : start.fov;
      var axis = FORWARD_VECTORS[forwardAxis] ? forwardAxis : '+X';
      var track = optBool(trackMarker, false);

      var cachedPos = { x: objCenterX(markerObj), y: objCenterY(markerObj), z: objCenterZ(markerObj) };
      var cachedQuat = markerCameraQuat(markerObj, axis, 0);

      registerCameraTween(runtimeScene, makeTweenEntry(
        name, layerName, duration, easing,
        function (t) {
          var l = getLayer(runtimeScene, layerName);
          if (!l) return;
          if (track && !isDead(markerObj)) {
            cachedPos.x = objCenterX(markerObj);
            cachedPos.y = objCenterY(markerObj);
            cachedPos.z = objCenterZ(markerObj);
            cachedQuat = markerCameraQuat(markerObj, axis, 0);
          }
          if (useFov) writeCameraFOV(l, lerp(start.fov, f1, t));
          writeCameraPosition(l, lerp(start.x, cachedPos.x, t), lerp(start.y, cachedPos.y, t), lerp(start.z, cachedPos.z, t));
          writeCameraQuat(l, slerpQuatUnclamped(q0, cachedQuat, t));
        },
        null, CH_POS | CH_ROT | (useFov ? CH_FOV : 0)
      ));
    },

    cutCameraToMarker: function (runtimeScene, layerName, markerObj, forwardAxis, targetFOV) {
      NS.tweenCameraToMarker(runtimeScene, '__cam_cut', layerName, markerObj, forwardAxis, targetFOV, 'linear', 0, false);
    },

    cutCameraToShot: function (runtimeScene, shotName, layerName) {
      var shot = findCameraShot(runtimeScene, shotName);
      if (!shot) {
        warnOnce('missingShot:' + shotName, 'CameraShot3D "' + shotName + '" not found in scene.');
        return;
      }
      NS.cutCameraToMarker(runtimeScene, layerName, shot.object, shot.forwardAxis, shot.fov);
    },

    blendCameraToShot: function (runtimeScene, name, shotName, easing, duration, layerName, trackMarker) {
      var shot = findCameraShot(runtimeScene, shotName);
      if (!shot) {
        warnOnce('missingShot:' + shotName, 'CameraShot3D "' + shotName + '" not found in scene.');
        return;
      }
      NS.tweenCameraToMarker(runtimeScene, name, layerName, shot.object, shot.forwardAxis, shot.fov, easing, duration, optBool(trackMarker, false));
    },

    pushCameraForward: function (runtimeScene, name, layerName, distance, easing, duration) {
      var layer = getLayer(runtimeScene, layerName);
      if (!layer) return;
      var start = readCameraPose(layer);
      var d = optNum(distance, 0);
      var fwd3 = rotateVecByQuat([0, 0, -1], start.quat);
      var tx = start.x + fwd3[0] * d;
      var ty = start.y - fwd3[1] * d;
      var tz = start.z + fwd3[2] * d;
      NS.tweenCameraPosition(runtimeScene, name, layerName, tx, ty, tz, easing, duration);
    },

    tweenCameraLookAtPosition: function (runtimeScene, name, layerName, tx, ty, tz, standOnY, rollDeg, easing, duration) {
      var layer = getLayer(runtimeScene, layerName);
      if (!layer) return;
      var start = readCameraPose(layer);
      var q0 = start.quat;
      var targetX = Number(tx) || 0, targetY = Number(ty) || 0, targetZ = Number(tz) || 0;
      var yUp = optBool(standOnY, false);
      var roll = optNum(rollDeg, 0);

      registerCameraTween(runtimeScene, makeTweenEntry(
        name, layerName, duration, easing,
        function (t) {
          var l = getLayer(runtimeScene, layerName);
          if (!l) return;
          var cur = readCameraPose(l);
          var qTarget = cameraLookAtQuat(cur.x, cur.y, cur.z, targetX, targetY, targetZ, yUp, roll, cur.quat);
          writeCameraQuat(l, slerpQuatUnclamped(q0, qTarget, t));
        },
        null, CH_ROT
      ));
    },

    tweenCameraLookAtObject: function (runtimeScene, name, layerName, targetObj, offX, offY, offZ, standOnY, rollDeg, trackObject, easing, duration) {
      var layer = getLayer(runtimeScene, layerName);
      if (!layer || !targetObj) return;
      var start = readCameraPose(layer);
      var q0 = start.quat;
      var ox = optNum(offX, 0), oy = optNum(offY, 0), oz = optNum(offZ, 0);
      var yUp = optBool(standOnY, false);
      var roll = optNum(rollDeg, 0);
      var track = optBool(trackObject, true);

      var cachedTarget = {
        x: objCenterX(targetObj) + ox,
        y: objCenterY(targetObj) + oy,
        z: objCenterZ(targetObj) + oz
      };

      registerCameraTween(runtimeScene, makeTweenEntry(
        name, layerName, duration, easing,
        function (t) {
          var l = getLayer(runtimeScene, layerName);
          if (!l) return;
          if (track && !isDead(targetObj)) {
            cachedTarget.x = objCenterX(targetObj) + ox;
            cachedTarget.y = objCenterY(targetObj) + oy;
            cachedTarget.z = objCenterZ(targetObj) + oz;
          }
          var cur = readCameraPose(l);
          var qTarget = cameraLookAtQuat(cur.x, cur.y, cur.z, cachedTarget.x, cachedTarget.y, cachedTarget.z, yUp, roll, cur.quat);
          writeCameraQuat(l, slerpQuatUnclamped(q0, qTarget, t));
        },
        null, CH_ROT
      ));
    },

    orbitCameraAroundPosition: function (runtimeScene, name, layerName, cx, cy, cz, mode, distance, azimuthDeg, elevationDeg, rollDeg, easing, duration) {
      var layer = getLayer(runtimeScene, layerName);
      if (!layer) return;
      var start = readCameraPose(layer);
      var tcx = Number(cx) || 0, tcy = Number(cy) || 0, tcz = Number(cz) || 0;

      var dx = start.x - tcx, dy = start.y - tcy, dz = start.z - tcz;
      var rawDist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      var dist0 = rawDist < 0.01 ? 100 : rawDist;
      var az0 = rawDist < 0.01 ? 0 : Math.atan2(dy, dx) * RAD2DEG;
      var el0 = rawDist < 0.01 ? 0 : Math.asin(clamp(dz / rawDist, -1, 1)) * RAD2DEG;

      var isRelative = !mode || mode.indexOf('Relative') === 0;
      var distArg = optNum(distance, 0);
      var azArg = optNum(azimuthDeg, 0);
      var elArg = optNum(elevationDeg, 0);
      var roll = optNum(rollDeg, 0);

      var dist1 = isRelative ? Math.max(0.01, dist0 + distArg) : (distArg > 0 ? distArg : dist0);
      var az1 = isRelative ? (az0 + azArg) : (az0 + shortestAngleDeltaDeg(az0, azArg));
      var el1 = isRelative ? clamp(el0 + elArg, -89.5, 89.5) : clamp(elArg, -89.5, 89.5);

      var qLook0 = cameraLookAtQuat(start.x, start.y, start.z, tcx, tcy, tcz, false, 0, start.quat);
      var qOffset0 = quatMultiply(quatConjugate(qLook0), start.quat);
      var qIdent = quatIdentity();

      registerCameraTween(runtimeScene, makeTweenEntry(
        name, layerName, duration, easing,
        function (t) {
          var l = getLayer(runtimeScene, layerName);
          if (!l) return;
          var dist = Math.max(0.01, lerp(dist0, dist1, t));
          var az = lerp(az0, az1, t) * DEG2RAD;
          var el = clamp(lerp(el0, el1, t), -89.5, 89.5) * DEG2RAD;
          var cosEl = Math.cos(el);
          var px = tcx + dist * cosEl * Math.cos(az);
          var py = tcy + dist * cosEl * Math.sin(az);
          var pz = tcz + dist * Math.sin(el);

          writeCameraPosition(l, px, py, pz);
          var qLook = cameraLookAtQuat(px, py, pz, tcx, tcy, tcz, false, roll * t, start.quat);
          var qErr = slerpQuatUnclamped(qOffset0, qIdent, clamp(t, 0, 1));
          writeCameraQuat(l, quatMultiply(qLook, qErr));
        },
        null, CH_POS | CH_ROT
      ));
    },

    orbitCameraAroundObject: function (runtimeScene, name, layerName, targetObj, offX, offY, offZ, mode, distance, azimuthDeg, elevationDeg, rollDeg, trackObject, easing, duration) {
      var layer = getLayer(runtimeScene, layerName);
      if (!layer || !targetObj) return;
      var start = readCameraPose(layer);
      var ox = optNum(offX, 0), oy = optNum(offY, 0), oz = optNum(offZ, 0);
      var track = optBool(trackObject, true);

      var center = {
        x: objCenterX(targetObj) + ox,
        y: objCenterY(targetObj) + oy,
        z: objCenterZ(targetObj) + oz
      };

      var dx = start.x - center.x, dy = start.y - center.y, dz = start.z - center.z;
      var rawDist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      var dist0 = rawDist < 0.01 ? 100 : rawDist;
      var az0 = Math.atan2(dy, dx) * RAD2DEG;
      var el0 = rawDist < 0.01 ? 0 : Math.asin(clamp(dz / rawDist, -1, 1)) * RAD2DEG;

      var isRelative = !mode || mode.indexOf('Relative') === 0;
      var distArg = optNum(distance, 0);
      var azArg = optNum(azimuthDeg, 0);
      var elArg = optNum(elevationDeg, 0);
      var roll = optNum(rollDeg, 0);

      var dist1 = isRelative ? Math.max(0.01, dist0 + distArg) : (distArg > 0 ? distArg : dist0);
      var az1 = isRelative ? (az0 + azArg) : (az0 + shortestAngleDeltaDeg(az0, azArg));
      var el1 = isRelative ? clamp(el0 + elArg, -89.5, 89.5) : clamp(elArg, -89.5, 89.5);

      var qLook0 = cameraLookAtQuat(start.x, start.y, start.z, center.x, center.y, center.z, false, 0, start.quat);
      var qOffset0 = quatMultiply(quatConjugate(qLook0), start.quat);
      var qIdent = quatIdentity();

      registerCameraTween(runtimeScene, makeTweenEntry(
        name, layerName, duration, easing,
        function (t) {
          var l = getLayer(runtimeScene, layerName);
          if (!l) return;
          if (track && !isDead(targetObj)) {
            center.x = objCenterX(targetObj) + ox;
            center.y = objCenterY(targetObj) + oy;
            center.z = objCenterZ(targetObj) + oz;
          }
          var dist = Math.max(0.01, lerp(dist0, dist1, t));
          var az = lerp(az0, az1, t) * DEG2RAD;
          var el = clamp(lerp(el0, el1, t), -89.5, 89.5) * DEG2RAD;
          var cosEl = Math.cos(el);
          var px = center.x + dist * cosEl * Math.cos(az);
          var py = center.y + dist * cosEl * Math.sin(az);
          var pz = center.z + dist * Math.sin(el);

          writeCameraPosition(l, px, py, pz);
          var qLook = cameraLookAtQuat(px, py, pz, center.x, center.y, center.z, false, roll * t, start.quat);
          var qErr = slerpQuatUnclamped(qOffset0, qIdent, clamp(t, 0, 1));
          writeCameraQuat(l, quatMultiply(qLook, qErr));
        },
        null, CH_POS | CH_ROT
      ));
    },

    /* ---- 3D Spline Paths ---- */

    clearPath: function (runtimeScene, pathName) {
      var st = getSceneState(runtimeScene);
      st.paths.set(String(pathName || ''), []);
      refreshPathGuide(runtimeScene, pathName);
    },

    addPathPoint: function (runtimeScene, pathName, x, y, z) {
      var arr = getPathArray(runtimeScene, pathName);
      arr.push({ x: Number(x) || 0, y: Number(y) || 0, z: Number(z) || 0 });
      refreshPathGuide(runtimeScene, pathName);
    },

    addPathObjectPoint: function (runtimeScene, pathName, obj, offsetZ) {
      if (!obj) return;
      var arr = getPathArray(runtimeScene, pathName);
      arr.push({
        x: objCenterX(obj),
        y: objCenterY(obj),
        z: objCenterZ(obj) + optNum(offsetZ, 0)
      });
      refreshPathGuide(runtimeScene, pathName);
    },

    loadPathFromJSON: function (runtimeScene, pathName, jsonStr) {
      var arr = [];
      try {
        var parsed = JSON.parse(String(jsonStr || '[]'));
        if (Array.isArray(parsed)) {
          for (var i = 0; i < parsed.length; i++) {
            var item = parsed[i];
            if (Array.isArray(item) && item.length >= 3) {
              arr.push({ x: Number(item[0]) || 0, y: Number(item[1]) || 0, z: Number(item[2]) || 0 });
            } else if (item && typeof item === 'object') {
              arr.push({ x: Number(item.x) || 0, y: Number(item.y) || 0, z: Number(item.z) || 0 });
            }
          }
        }
      } catch (e) {
        warnOnce('json:' + pathName, 'Failed to parse JSON for 3D path "' + pathName + '": ' + e.message);
      }
      var st = getSceneState(runtimeScene);
      st.paths.set(String(pathName || ''), arr);
      refreshPathGuide(runtimeScene, pathName);
    },

    rebuildPathFromWaypoints: function (runtimeScene, pathName) {
      if (!runtimeScene) return 0;
      var key = String(pathName || '');
      var st = scenes.get(runtimeScene);
      if (st) st.paths.delete(key);
      refreshPathGuide(runtimeScene, key);
      return getWaypointSortedPoints(runtimeScene, key).length;
    },

    getPathPointCount: function (runtimeScene, pathName) {
      var pts = getEffectivePathPoints(runtimeScene, pathName);
      return pts ? pts.length : 0;
    },

    getPathLength: function (runtimeScene, pathName, closed) {
      var spline = getCompiledPathSpline(runtimeScene, pathName, closed);
      return spline ? spline.totalLength : 0;
    },

    tweenCameraAlongPath: function (runtimeScene, name, layerName, pathName, closed, followTangent, startFrac, endFrac, easing, duration, distanceOffset, fractionOffset) {
      var layer = getLayer(runtimeScene, layerName);
      if (!layer) return;
      var spline = getCompiledPathSpline(runtimeScene, pathName, closed);
      if (!spline) {
        warnOnce('emptyPath:' + pathName, '3D path "' + pathName + '" has no points.');
        return;
      }

      var f0 = optNum(startFrac, 0);
      var f1 = optNum(endFrac, 1);
      var off = resolvePathOffsetFraction(spline, distanceOffset, fractionOffset);
      var u0 = f0 + off;
      var u1 = f1 + off;

      var start = readCameraPose(layer);
      var follow = optBool(followTangent, true);
      var dirSign = u1 >= u0 ? 1 : -1;

      registerCameraTween(runtimeScene, makeTweenEntry(
        name, layerName, duration, easing,
        function (t) {
          var l = getLayer(runtimeScene, layerName);
          if (!l) return;
          var u = lerp(u0, u1, t);
          var pos = spline.sampleAt(u);
          writeCameraPosition(l, pos.x, pos.y, pos.z);
          if (follow) {
            var tan = spline.sampleTangent(u);
            if (tan) {
              var qLook = cameraLookAtQuat(
                pos.x, pos.y, pos.z,
                pos.x + tan[0] * dirSign, pos.y + tan[1] * dirSign, pos.z + tan[2] * dirSign,
                false, 0, start.quat
              );
              writeCameraQuat(l, qLook);
            }
          }
        },
        null, follow ? (CH_POS | CH_ROT) : CH_POS
      ));
    },

    tweenCameraAlongPathLookingAtObject: function (runtimeScene, name, layerName, pathName, targetObj, offX, offY, offZ, closed, trackObject, easing, duration, startFrac, endFrac, distanceOffset, fractionOffset) {
      var layer = getLayer(runtimeScene, layerName);
      if (!layer || !targetObj) return;
      var spline = getCompiledPathSpline(runtimeScene, pathName, closed);
      if (!spline) {
        warnOnce('emptyPath:' + pathName, '3D path "' + pathName + '" has no points.');
        return;
      }

      var f0 = optNum(startFrac, 0);
      var f1 = optNum(endFrac, 1);
      var off = resolvePathOffsetFraction(spline, distanceOffset, fractionOffset);
      var u0 = f0 + off;
      var u1 = f1 + off;

      var ox = optNum(offX, 0), oy = optNum(offY, 0), oz = optNum(offZ, 0);
      var track = optBool(trackObject, true);
      var cachedTarget = {
        x: objCenterX(targetObj) + ox,
        y: objCenterY(targetObj) + oy,
        z: objCenterZ(targetObj) + oz
      };

      var start = readCameraPose(layer);

      registerCameraTween(runtimeScene, makeTweenEntry(
        name, layerName, duration, easing,
        function (t) {
          var l = getLayer(runtimeScene, layerName);
          if (!l) return;
          if (track && !isDead(targetObj)) {
            cachedTarget.x = objCenterX(targetObj) + ox;
            cachedTarget.y = objCenterY(targetObj) + oy;
            cachedTarget.z = objCenterZ(targetObj) + oz;
          }
          var pos = spline.sampleAt(lerp(u0, u1, t));
          writeCameraPosition(l, pos.x, pos.y, pos.z);
          var qLook = cameraLookAtQuat(pos.x, pos.y, pos.z, cachedTarget.x, cachedTarget.y, cachedTarget.z, false, 0, start.quat);
          writeCameraQuat(l, qLook);
        },
        null, CH_POS | CH_ROT
      ));
    },

    setCameraPositionOnPath: function (runtimeScene, layerName, pathName, progress, distanceOffset, followTangent, closed) {
      var layer = getLayer(runtimeScene, layerName);
      if (!layer) return false;
      var spline = getCompiledPathSpline(runtimeScene, pathName, closed);
      if (!spline) {
        warnOnce('emptyPath:' + pathName, '3D path "' + pathName + '" has no points.');
        return false;
      }
      var u = optNum(progress, 0) + resolvePathOffsetFraction(spline, distanceOffset, 0);
      var pos = spline.sampleAt(u);
      writeCameraPosition(layer, pos.x, pos.y, pos.z);
      if (optBool(followTangent, true)) {
        var tan = spline.sampleTangent(u);
        if (tan) {
          var cur = readCameraPose(layer);
          var qLook = cameraLookAtQuat(
            pos.x, pos.y, pos.z,
            pos.x + tan[0], pos.y + tan[1], pos.z + tan[2],
            false, 0, cur.quat
          );
          writeCameraQuat(layer, qLook);
        }
      }
      return true;
    },

    /* ---- Camera Tween Control ---- */

    awaitCameraTween: function (runtimeScene, name, task) {
      if (!task || typeof task.resolve !== 'function') return;
      var st = scenes.get(runtimeScene);
      var entry = st && st.cameraTweens.get(String(name || ''));
      if (!entry || entry.isFinished) {
        task.resolve();
        return;
      }
      entry.tasks.push(task);
    },

    pauseCameraTween: function (runtimeScene, name) {
      var st = scenes.get(runtimeScene);
      var entry = st && st.cameraTweens.get(String(name));
      if (entry && !entry.isFinished) entry.isPaused = true;
    },

    resumeCameraTween: function (runtimeScene, name) {
      var st = scenes.get(runtimeScene);
      var entry = st && st.cameraTweens.get(String(name));
      if (entry && !entry.isFinished) entry.isPaused = false;
    },

    stopCameraTween: function (runtimeScene, name, jumpToEnd) {
      var st = scenes.get(runtimeScene);
      var entry = st && st.cameraTweens.get(String(name));
      if (!entry || entry.isFinished) return;
      if (optBool(jumpToEnd, false)) {
        finishEntry(entry);
      } else {
        entry.isPaused = false;
        entry.isFinished = true;
        resolveEntryTasks(entry);
      }
    },

    removeCameraTween: function (runtimeScene, name) {
      var st = scenes.get(runtimeScene);
      if (!st) return;
      var key = String(name);
      var entry = st.cameraTweens.get(key);
      if (entry) {
        if (!entry.isFinished) {
          entry.isPaused = false;
          entry.isFinished = true;
        }
        resolveEntryTasks(entry);
        st.cameraTweens.delete(key);
      }
    },

    pauseAllCameraTweens: function (runtimeScene, layerName) {
      var st = scenes.get(runtimeScene);
      if (!st) return;
      var filterLayer = layerName !== undefined && layerName !== null && String(layerName) !== '';
      var targetLayer = filterLayer ? String(layerName) : '';
      st.cameraTweens.forEach(function (entry) {
        if (entry && !entry.isFinished && (!filterLayer || entry.layerName === targetLayer)) {
          entry.isPaused = true;
        }
      });
    },

    resumeAllCameraTweens: function (runtimeScene, layerName) {
      var st = scenes.get(runtimeScene);
      if (!st) return;
      var filterLayer = layerName !== undefined && layerName !== null && String(layerName) !== '';
      var targetLayer = filterLayer ? String(layerName) : '';
      st.cameraTweens.forEach(function (entry) {
        if (entry && !entry.isFinished && (!filterLayer || entry.layerName === targetLayer)) {
          entry.isPaused = false;
        }
      });
    },

    stopAllCameraTweens: function (runtimeScene, jumpToEnd) {
      var st = scenes.get(runtimeScene);
      if (!st) return;
      var snap = optBool(jumpToEnd, false);
      st.cameraTweens.forEach(function (entry) {
        if (entry && !entry.isFinished) {
          if (snap) {
            finishEntry(entry);
          } else {
            entry.isPaused = false;
            entry.isFinished = true;
            resolveEntryTasks(entry);
          }
        }
      });
    },

    removeAllCameraTweens: function (runtimeScene) {
      var st = scenes.get(runtimeScene);
      if (!st) return;
      st.cameraTweens.forEach(function (entry) {
        if (entry && !entry.isFinished) {
          entry.isPaused = false;
          entry.isFinished = true;
        }
        resolveEntryTasks(entry);
      });
      st.cameraTweens.clear();
    },

    stopAllCameraTweensOnLayer: function (runtimeScene, layerName, jumpToEnd) {
      var st = scenes.get(runtimeScene);
      if (!st) return;
      var targetLayer = String(layerName || '');
      var snap = optBool(jumpToEnd, false);
      st.cameraTweens.forEach(function (entry) {
        if (entry.layerName === targetLayer && !entry.isFinished) {
          if (snap) {
            finishEntry(entry);
          } else {
            entry.isPaused = false;
            entry.isFinished = true;
            resolveEntryTasks(entry);
          }
        }
      });
    },

    removeAllCameraTweensOnLayer: function (runtimeScene, layerName) {
      var st = scenes.get(runtimeScene);
      if (!st) return;
      var targetLayer = String(layerName || '');
      var toDelete = [];
      st.cameraTweens.forEach(function (entry, key) {
        if (entry.layerName === targetLayer) {
          if (!entry.isFinished) {
            entry.isPaused = false;
            entry.isFinished = true;
          }
          resolveEntryTasks(entry);
          toDelete.push(key);
        }
      });
      for (var i = 0; i < toDelete.length; i++) st.cameraTweens.delete(toDelete[i]);
    },

    cameraTweenExists: function (runtimeScene, name) {
      var st = scenes.get(runtimeScene);
      return !!(st && st.cameraTweens.has(String(name)));
    },

    cameraTweenIsPlaying: function (runtimeScene, name) {
      var st = scenes.get(runtimeScene);
      var entry = st && st.cameraTweens.get(String(name));
      return !!(entry && !entry.isPaused && !entry.isFinished);
    },

    anyCameraTweenIsPlaying: function (runtimeScene) {
      var st = scenes.get(runtimeScene);
      if (!st) return false;
      var playing = false;
      st.cameraTweens.forEach(function (entry) {
        if (entry && !entry.isPaused && !entry.isFinished) playing = true;
      });
      return playing;
    },

    cameraTweenHasFinished: function (runtimeScene, name) {
      var st = scenes.get(runtimeScene);
      var entry = st && st.cameraTweens.get(String(name));
      return !!(entry && entry.isFinished);
    },

    cameraTweenProgress: function (runtimeScene, name) {
      var st = scenes.get(runtimeScene);
      var entry = st && st.cameraTweens.get(String(name));
      return entry ? entry.progress : 0;
    },

    cameraTweenEasedProgress: function (runtimeScene, name) {
      var st = scenes.get(runtimeScene);
      var entry = st && st.cameraTweens.get(String(name));
      return entry ? entry.easedProgress : 0;
    },

    easeValue: function (easingName, fromVal, toVal, weight) {
      var fn = resolveEasing(easingName);
      var w = Number(weight) || 0;
      return lerp(Number(fromVal) || 0, Number(toVal) || 0, fn(w));
    },

    /* ---- Object Behavior Tweens ---- */

    tweenObjectPosition: function (runtimeScene, object, behavior, name, x, y, z, easing, duration, destroyOnFinish) {
      if (!object || !behavior) return;
      var sx = object.getX(), sy = object.getY(), sz = objZ(object);
      var tx = Number(x) || 0, ty = Number(y) || 0, tz = Number(z) || 0;
      registerObjectTween(behavior, object, makeTweenEntry(
        name, object.getLayer ? object.getLayer() : '', duration, easing,
        function (t) {
          object.setX(lerp(sx, tx, t));
          object.setY(lerp(sy, ty, t));
          safeSetZ(object, lerp(sz, tz, t));
        }
      ), optBool(destroyOnFinish, false), runtimeScene);
    },

    tweenObjectRotation: function (runtimeScene, object, behavior, name, rxDeg, ryDeg, rzDeg, easing, duration, destroyOnFinish) {
      if (!object || !behavior) return;
      var q0 = readObjEulerQuat(object);
      var q1 = eulerZYXToQuat((Number(rxDeg) || 0) * DEG2RAD, (Number(ryDeg) || 0) * DEG2RAD, (Number(rzDeg) || 0) * DEG2RAD);
      registerObjectTween(behavior, object, makeTweenEntry(
        name, object.getLayer ? object.getLayer() : '', duration, easing,
        function (t) {
          var q = slerpQuatUnclamped(q0, q1, t);
          var e = quatToEulerZYX(q);
          setObjEulerDeg(object, e.x * RAD2DEG, e.y * RAD2DEG, e.z * RAD2DEG);
        }
      ), optBool(destroyOnFinish, false), runtimeScene);
    },

    tweenObjectScale: function (runtimeScene, object, behavior, name, sx1, sy1, sz1, easing, duration, exponential, scaleFromCenter, destroyOnFinish) {
      if (!object || !behavior || !object.getScaleX || !object.setScaleX) return;
      var sx0 = object.getScaleX();
      var sy0 = object.getScaleY ? object.getScaleY() : sx0;
      var sz0 = object.getScaleZ ? object.getScaleZ() : 1;
      var tx = Math.max(0.0001, optNum(sx1, 1));
      var ty = Math.max(0.0001, optNum(sy1, 1));
      var tz = Math.max(0.0001, optNum(sz1, 1));
      var fn = optBool(exponential, true) ? expLerp : lerp;
      var centered = optBool(scaleFromCenter, true);

      registerObjectTween(behavior, object, makeTweenEntry(
        name, object.getLayer ? object.getLayer() : '', duration, easing,
        function (t) {
          var cx, cy, cz;
          if (centered) {
            cx = objCenterX(object);
            cy = objCenterY(object);
            cz = objCenterZ(object);
          }
          setObjScale(
            object,
            Math.max(0.0001, fn(sx0, tx, t)),
            Math.max(0.0001, fn(sy0, ty, t)),
            Math.max(0.0001, fn(sz0, tz, t))
          );
          if (centered) {
            if (object.setCenterPositionInScene) object.setCenterPositionInScene(cx, cy);
            if (object.setCenterZInScene) object.setCenterZInScene(cz);
          }
        }
      ), optBool(destroyOnFinish, false), runtimeScene);
    },

    tweenObjectUniformScale: function (runtimeScene, object, behavior, name, targetScale, easing, duration, destroyOnFinish, scaleFromCenter) {
      var s = optNum(targetScale, 1);
      NS.tweenObjectScale(
        runtimeScene, object, behavior, name,
        s, s, s, easing, duration,
        true, optBool(scaleFromCenter, true), optBool(destroyOnFinish, false)
      );
    },

    tweenObjectSize: function (runtimeScene, object, behavior, name, w1, h1, d1, easing, duration, destroyOnFinish) {
      if (!object || !behavior) return;
      var w0 = object.getWidth ? object.getWidth() : 0;
      var h0 = object.getHeight ? object.getHeight() : 0;
      var d0 = object.getDepth ? object.getDepth() : 0;
      var tw = Math.max(0.0001, Number(w1) || 0);
      var th = Math.max(0.0001, Number(h1) || 0);
      var td = Math.max(0.0001, Number(d1) || 0);

      registerObjectTween(behavior, object, makeTweenEntry(
        name, object.getLayer ? object.getLayer() : '', duration, easing,
        function (t) {
          if (object.setWidth) object.setWidth(Math.max(0.0001, lerp(w0, tw, t)));
          if (object.setHeight) object.setHeight(Math.max(0.0001, lerp(h0, th, t)));
          if (object.setDepth) object.setDepth(Math.max(0.0001, lerp(d0, td, t)));
        }
      ), optBool(destroyOnFinish, false), runtimeScene);
    },

    tweenObjectLookAtPosition: function (runtimeScene, object, behavior, name, tx, ty, tz, forwardAxis, easing, duration, destroyOnFinish) {
      if (!object || !behavior) return;
      var q0 = readObjEulerQuat(object);
      var targetX = Number(tx) || 0, targetY = Number(ty) || 0, targetZ = Number(tz) || 0;
      var axis = FORWARD_VECTORS[forwardAxis] ? forwardAxis : '+X';

      registerObjectTween(behavior, object, makeTweenEntry(
        name, object.getLayer ? object.getLayer() : '', duration, easing,
        function (t) {
          var qCur = readObjEulerQuat(object);
          var qTarget = objectLookAtQuat(objCenterX(object), objCenterY(object), objCenterZ(object), targetX, targetY, targetZ, axis, qCur);
          var e = quatToEulerZYX(slerpQuatUnclamped(q0, qTarget, t));
          setObjEulerDeg(object, e.x * RAD2DEG, e.y * RAD2DEG, e.z * RAD2DEG);
        }
      ), optBool(destroyOnFinish, false), runtimeScene);
    },

    tweenObjectLookAtObject: function (runtimeScene, object, behavior, name, targetObj, offX, offY, offZ, forwardAxis, trackObject, easing, duration, destroyOnFinish) {
      if (!object || !behavior || !targetObj) return;
      var q0 = readObjEulerQuat(object);
      var ox = optNum(offX, 0), oy = optNum(offY, 0), oz = optNum(offZ, 0);
      var axis = FORWARD_VECTORS[forwardAxis] ? forwardAxis : '+X';
      var track = optBool(trackObject, true);

      var cachedTarget = {
        x: objCenterX(targetObj) + ox,
        y: objCenterY(targetObj) + oy,
        z: objCenterZ(targetObj) + oz
      };

      registerObjectTween(behavior, object, makeTweenEntry(
        name, object.getLayer ? object.getLayer() : '', duration, easing,
        function (t) {
          if (track && !isDead(targetObj)) {
            cachedTarget.x = objCenterX(targetObj) + ox;
            cachedTarget.y = objCenterY(targetObj) + oy;
            cachedTarget.z = objCenterZ(targetObj) + oz;
          }
          var qCur = readObjEulerQuat(object);
          var qTarget = objectLookAtQuat(objCenterX(object), objCenterY(object), objCenterZ(object), cachedTarget.x, cachedTarget.y, cachedTarget.z, axis, qCur);
          var e = quatToEulerZYX(slerpQuatUnclamped(q0, qTarget, t));
          setObjEulerDeg(object, e.x * RAD2DEG, e.y * RAD2DEG, e.z * RAD2DEG);
        }
      ), optBool(destroyOnFinish, false), runtimeScene);
    },

    tweenObjectToObject: function (runtimeScene, object, behavior, name, targetObj, includePos, includeRot, includeScale, easing, duration, destroyOnFinish) {
      if (!object || !behavior || !targetObj) return;
      var doPos = optBool(includePos, true);
      var doRot = optBool(includeRot, true);
      var doScale = optBool(includeScale, true);

      var x0 = object.getX(), y0 = object.getY(), z0 = objZ(object);
      var x1 = targetObj.getX(), y1 = targetObj.getY(), z1 = objZ(targetObj);

      var q0 = readObjEulerQuat(object);
      var q1 = readObjEulerQuat(targetObj);

      var sx0 = object.getScaleX ? object.getScaleX() : 1;
      var sy0 = object.getScaleY ? object.getScaleY() : sx0;
      var sz0 = object.getScaleZ ? object.getScaleZ() : 1;
      var sx1 = targetObj.getScaleX ? targetObj.getScaleX() : 1;
      var sy1 = targetObj.getScaleY ? targetObj.getScaleY() : sx1;
      var sz1 = targetObj.getScaleZ ? targetObj.getScaleZ() : 1;

      registerObjectTween(behavior, object, makeTweenEntry(
        name, object.getLayer ? object.getLayer() : '', duration, easing,
        function (t) {
          if (doPos) {
            object.setX(lerp(x0, x1, t));
            object.setY(lerp(y0, y1, t));
            safeSetZ(object, lerp(z0, z1, t));
          }
          if (doRot) {
            var e = quatToEulerZYX(slerpQuatUnclamped(q0, q1, t));
            setObjEulerDeg(object, e.x * RAD2DEG, e.y * RAD2DEG, e.z * RAD2DEG);
          }
          if (doScale) {
            setObjScale(
              object,
              Math.max(0.0001, lerp(sx0, sx1, t)),
              Math.max(0.0001, lerp(sy0, sy1, t)),
              Math.max(0.0001, lerp(sz0, sz1, t))
            );
          }
        }
      ), optBool(destroyOnFinish, false), runtimeScene);
    },

    tweenObjectAlongPath: function (runtimeScene, object, behavior, name, pathName, closed, followPath, forwardAxis, startFrac, endFrac, easing, duration, destroyOnFinish, centerOnPath, distanceOffset, fractionOffset) {
      if (!object || !behavior) return;
      var spline = getCompiledPathSpline(runtimeScene, pathName, closed);
      if (!spline) {
        warnOnce('emptyObjPath:' + pathName, '3D path "' + pathName + '" has no points.');
        return;
      }

      var f0 = optNum(startFrac, 0);
      var f1 = optNum(endFrac, 1);
      var off = resolvePathOffsetFraction(spline, distanceOffset, fractionOffset);
      var u0 = f0 + off;
      var u1 = f1 + off;

      var follow = optBool(followPath, true);
      var useCenter = optBool(centerOnPath, false);
      var axis = FORWARD_VECTORS[forwardAxis] ? forwardAxis : '+X';
      var dirSign = u1 >= u0 ? 1 : -1;

      var qStart = readObjEulerQuat(object);
      var p0 = spline.sampleAt(u0);
      var tan0 = follow ? spline.sampleTangent(u0) : null;
      var qLook0 = (follow && tan0)
        ? objectLookAtQuat(p0.x, p0.y, p0.z, p0.x + tan0[0] * dirSign, p0.y + tan0[1] * dirSign, p0.z + tan0[2] * dirSign, axis, qStart)
        : qStart;
      var qOffset0 = quatMultiply(quatConjugate(qLook0), qStart);
      var qIdent = quatIdentity();

      registerObjectTween(behavior, object, makeTweenEntry(
        name, object.getLayer ? object.getLayer() : '', duration, easing,
        function (t) {
          var u = lerp(u0, u1, t);
          var pos = spline.sampleAt(u);
          if (useCenter && typeof object.setCenterPositionInScene === 'function' && typeof object.setCenterZInScene === 'function') {
            object.setCenterPositionInScene(pos.x, pos.y);
            object.setCenterZInScene(pos.z);
          } else {
            object.setX(pos.x);
            object.setY(pos.y);
            safeSetZ(object, pos.z);
          }
          if (follow) {
            var tan = spline.sampleTangent(u);
            if (tan) {
              var qLook = objectLookAtQuat(
                pos.x, pos.y, pos.z,
                pos.x + tan[0] * dirSign, pos.y + tan[1] * dirSign, pos.z + tan[2] * dirSign,
                axis, qStart
              );
              var qErr = slerpQuatUnclamped(qOffset0, qIdent, clamp(t, 0, 1));
              var e = quatToEulerZYX(quatMultiply(qLook, qErr));
              setObjEulerDeg(object, e.x * RAD2DEG, e.y * RAD2DEG, e.z * RAD2DEG);
            }
          }
        }
      ), optBool(destroyOnFinish, false), runtimeScene);
    },

    setObjectPositionOnPath: function (runtimeScene, object, pathName, progress, distanceOffset, followPath, forwardAxis, closed, centerOnPath) {
      if (!object) return false;
      var spline = getCompiledPathSpline(runtimeScene, pathName, closed);
      if (!spline) {
        warnOnce('emptyObjPath:' + pathName, '3D path "' + pathName + '" has no points.');
        return false;
      }
      var u = optNum(progress, 0) + resolvePathOffsetFraction(spline, distanceOffset, 0);
      var pos = spline.sampleAt(u);
      var useCenter = optBool(centerOnPath, true);
      if (useCenter && typeof object.setCenterPositionInScene === 'function' && typeof object.setCenterZInScene === 'function') {
        object.setCenterPositionInScene(pos.x, pos.y);
        object.setCenterZInScene(pos.z);
      } else {
        object.setX(pos.x);
        object.setY(pos.y);
        safeSetZ(object, pos.z);
      }
      if (optBool(followPath, true)) {
        var tan = spline.sampleTangent(u);
        if (tan) {
          var axis = FORWARD_VECTORS[forwardAxis] ? forwardAxis : '+X';
          var qRef = readObjEulerQuat(object);
          var qLook = objectLookAtQuat(
            pos.x, pos.y, pos.z,
            pos.x + tan[0], pos.y + tan[1], pos.z + tan[2],
            axis, qRef
          );
          var e = quatToEulerZYX(qLook);
          setObjEulerDeg(object, e.x * RAD2DEG, e.y * RAD2DEG, e.z * RAD2DEG);
        }
      }
      return true;
    },

    /* ---- Behavior Control ---- */

    awaitObjectTween: function (behavior, name, task) {
      if (!task || typeof task.resolve !== 'function') return;
      var st = behaviors.get(behavior);
      var entry = st && st.tweens.get(String(name || ''));
      if (!entry || entry.isFinished) {
        task.resolve();
        return;
      }
      entry.tasks.push(task);
    },

    pauseObjectTween: function (behavior, name) {
      var st = behaviors.get(behavior);
      var entry = st && st.tweens.get(String(name));
      if (entry && !entry.isFinished) entry.isPaused = true;
    },

    resumeObjectTween: function (behavior, name) {
      var st = behaviors.get(behavior);
      var entry = st && st.tweens.get(String(name));
      if (entry && !entry.isFinished) entry.isPaused = false;
    },

    stopObjectTween: function (behavior, name, jumpToEnd) {
      var st = behaviors.get(behavior);
      var entry = st && st.tweens.get(String(name));
      if (!entry || entry.isFinished) return;
      if (optBool(jumpToEnd, false)) {
        finishEntry(entry);
      } else {
        entry.isPaused = false;
        entry.isFinished = true;
        resolveEntryTasks(entry);
      }
    },

    removeObjectTween: function (behavior, name) {
      var st = behaviors.get(behavior);
      if (!st) return;
      var key = String(name);
      var entry = st.tweens.get(key);
      if (entry) {
        if (!entry.isFinished) {
          entry.isPaused = false;
          entry.isFinished = true;
        }
        resolveEntryTasks(entry);
        st.tweens.delete(key);
      }
    },

    stopAllObjectTweens: function (behavior, jumpToEnd) {
      var st = behaviors.get(behavior);
      if (!st) return;
      var snap = optBool(jumpToEnd, false);
      st.tweens.forEach(function (entry) {
        if (!entry.isFinished) {
          if (snap) {
            finishEntry(entry);
          } else {
            entry.isPaused = false;
            entry.isFinished = true;
            resolveEntryTasks(entry);
          }
        }
      });
    },

    removeAllObjectTweens: function (behavior) {
      var st = behaviors.get(behavior);
      if (!st) return;
      st.tweens.forEach(function (entry) {
        if (entry && !entry.isFinished) {
          entry.isPaused = false;
          entry.isFinished = true;
        }
        resolveEntryTasks(entry);
      });
      st.tweens.clear();
    },

    setObjectTimeScale: function (behavior, scale) {
      var st = getBehaviorState(behavior, behavior && behavior.owner);
      if (!st) return;
      var s = Number(scale);
      st.timeScale = isFinite(s) && s >= 0 ? s : 1;
    },

    getObjectTimeScale: function (behavior) {
      var st = behaviors.get(behavior);
      return st ? st.timeScale : 1;
    },

    objectTweenExists: function (behavior, name) {
      var st = behaviors.get(behavior);
      return !!(st && st.tweens.has(String(name)));
    },

    objectTweenIsPlaying: function (behavior, name) {
      var st = behaviors.get(behavior);
      var entry = st && st.tweens.get(String(name));
      return !!(entry && !entry.isPaused && !entry.isFinished);
    },

    anyObjectTweenIsPlaying: function (behavior) {
      var st = behaviors.get(behavior);
      if (!st) return false;
      var playing = false;
      st.tweens.forEach(function (entry) {
        if (entry && !entry.isPaused && !entry.isFinished) playing = true;
      });
      return playing;
    },

    objectTweenHasFinished: function (behavior, name) {
      var st = behaviors.get(behavior);
      var entry = st && st.tweens.get(String(name));
      return !!(entry && entry.isFinished);
    },

    objectTweenProgress: function (behavior, name) {
      var st = behaviors.get(behavior);
      var entry = st && st.tweens.get(String(name));
      return entry ? entry.progress : 0;
    },

    objectTweenEasedProgress: function (behavior, name) {
      var st = behaviors.get(behavior);
      var entry = st && st.tweens.get(String(name));
      return entry ? entry.easedProgress : 0;
    }
  };

  gdjs.__tween3D = NS;

  /* ----------------------------------------------------------- Engine Hooks */

  if (gdjs.registerRuntimeScenePreEventsCallback) {
    gdjs.registerRuntimeScenePreEventsCallback(function (runtimeScene) {
      try {
        NS.stepScene(runtimeScene);
      } catch (e) {
        warnOnce('stepScene', 'stepScene failed: ' + (e && e.message ? e.message : e));
      }
    });
  }

  if (gdjs.registerRuntimeSceneUnloadedCallback) {
    gdjs.registerRuntimeSceneUnloadedCallback(function (runtimeScene) {
      try {
        NS.disposeScene(runtimeScene);
      } catch (e) { /* ignore cleanup error */ }
    });
  }

  function hookEditorReloadInstances(editor) {
    if (!editor || editor.__t3dReloadHooked || typeof editor.reloadInstances !== 'function') return;
    editor.__t3dReloadHooked = true;
    var origReload = editor.reloadInstances.bind(editor);
    editor.reloadInstances = function (instancesData) {
      var ret = origReload(instancesData);
      try {
        var cont = (typeof editor.getEditedInstanceContainer === 'function' && editor.getEditedInstanceContainer()) ||
          editor._currentScene ||
          null;
        if (cont && Array.isArray(instancesData) && typeof cont.getAdhocListOfAllInstances === 'function') {
          var all = cont.getAdhocListOfAllInstances();
          for (var k = 0; k < all.length; k++) {
            var obj = all[k];
            if (!obj || !obj.persistentUuid || typeof obj.getVariables !== 'function') continue;
            var match = null;
            for (var j = 0; j < instancesData.length; j++) {
              if (instancesData[j] && instancesData[j].persistentUuid === obj.persistentUuid) {
                match = instancesData[j];
                break;
              }
            }
            if (!match) continue;
            var vars = obj.getVariables();
            if (!vars || typeof vars.initFrom !== 'function') continue;
            var objData = cont._objects && typeof cont._objects.containsKey === 'function' && cont._objects.containsKey(obj.getName())
              ? cont._objects.get(obj.getName())
              : null;
            if (objData && Array.isArray(objData.variables)) {
              vars.initFrom(objData.variables, false);
            }
            if (Array.isArray(match.initialVariables) && match.initialVariables.length > 0) {
              vars.initFrom(match.initialVariables, true);
            }
          }
        }
      } catch (err) { /* ignore editor variable sync error */ }
      return ret;
    };
  }

  var TRACK_TOOLBAR_ICONS = {
    whole: 'data:image/svg+xml;utf8,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="white"><path d="M12 2l4 4h-3v5h5V8l4 4-4 4v-3h-5v5h3l-4 4-4-4h3v-5H6v3l-4-4 4-4v3h5V6H8l4-4z"/></svg>'
    ),
    move: 'data:image/svg+xml;utf8,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17c3-9 13-9 16 0"/><rect x="9" y="5" width="6" height="6" fill="white" stroke="none"/><circle cx="4" cy="17" r="2.2" fill="white" stroke="none"/><circle cx="20" cy="17" r="2.2" fill="white" stroke="none"/></svg>'
    ),
    add: 'data:image/svg+xml;utf8,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="white"><path d="M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7V4z"/></svg>'
    ),
    remove: 'data:image/svg+xml;utf8,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="white"><path d="M5 11h14v2H5z"/></svg>'
    ),
    undo: 'data:image/svg+xml;utf8,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="white"><path d="M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z"/></svg>'
    ),
    redo: 'data:image/svg+xml;utf8,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="white"><path d="M18.4 10.6C16.55 8.99 14.15 8 11.5 8c-4.65 0-8.58 3.03-9.96 7.22L3.9 16c1.05-3.19 4.05-5.5 7.6-5.5 1.95 0 3.73.72 5.12 1.88L13 16h9V7l-3.6 3.6z"/></svg>'
    ),
    closed: 'data:image/svg+xml;utf8,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>'
    ),
    reverse: 'data:image/svg+xml;utf8,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="white"><path d="M7 7h11l-3-3 1.4-1.4L21.8 8l-5.4 5.4L15 12l3-3H7V7zm10 10H6l3 3-1.4 1.4L2.2 16l5.4-5.4L9 12l-3 3h11v2z"/></svg>'
    ),
    thickness: 'data:image/svg+xml;utf8,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="white"><rect x="3" y="4" width="18" height="2" rx="1"/><rect x="3" y="9" width="18" height="3.5" rx="1.5"/><rect x="3" y="15.5" width="18" height="5.5" rx="2"/></svg>'
    )
  };

  function resolveEditorScene(editor) {
    if (!editor) return null;
    return (
      editor._currentScene ||
      (typeof editor.getEditedInstanceContainer === 'function' && editor.getEditedInstanceContainer()) ||
      (typeof editor.getRuntimeScene === 'function' && editor.getRuntimeScene()) ||
      editor._runtimeScene ||
      editor._scene ||
      null
    );
  }

  function findSelectedTrackRec(editor, edScene) {
    if (!editor || !edScene || typeof editor.getSelectedObjects !== 'function') return null;
    var tracks = Array.isArray(edScene.__t3dTracks) ? edScene.__t3dTracks : null;
    if (!tracks || tracks.length === 0) return null;
    var sel = editor.getSelectedObjects();
    if (!Array.isArray(sel) || sel.length === 0) return null;
    for (var s = sel.length - 1; s >= 0; s--) {
      for (var t = 0; t < tracks.length; t++) {
        if (tracks[t] && tracks[t].object === sel[s] && !isDead(tracks[t].object)) {
          return tracks[t];
        }
      }
    }
    return null;
  }

  function getTrackHistory(editor, rec) {
    if (!editor || !rec || !rec.object) return null;
    if (!editor.__t3dTrackHistories) editor.__t3dTrackHistories = {};
    var key = typeof rec.object.getName === 'function' ? String(rec.object.getName() || '__track') : '__track';
    var h = editor.__t3dTrackHistories[key];
    if (!h) {
      h = {
        undoStack: [],
        redoStack: [],
        lastTransformSig: '',
        wholeMovedDirty: false,
        pendingSceneUndos: 0,
        lastWasTrackUndo: false
      };
      editor.__t3dTrackHistories[key] = h;
    }
    return h;
  }

  function captureTrackSnapshot(rec) {
    return {
      PointsJSON: readTrackPropPointsJSON(rec),
      ClosedLoop: readTrackPropClosedLoop(rec),
      GuideColor: readTrackPropGuideColor(rec),
      GuideThickness: readTrackPropThickness(rec)
    };
  }

  function snapshotsEqual(a, b) {
    if (!a || !b) return false;
    return (
      String(a.PointsJSON) === String(b.PointsJSON) &&
      !!a.ClosedLoop === !!b.ClosedLoop &&
      String(a.GuideColor) === String(b.GuideColor) &&
      Math.abs(Number(a.GuideThickness) - Number(b.GuideThickness)) < 1e-4
    );
  }

  function pushTrackUndoSnapshot(editor, rec, beforeSnap, coalesceKey) {
    if (!editor || !rec || !beforeSnap) return;
    var afterSnap = captureTrackSnapshot(rec);
    if (snapshotsEqual(beforeSnap, afterSnap)) return;
    var hist = getTrackHistory(editor, rec);
    if (!hist) return;
    var now = Date.now();
    if (coalesceKey && hist.undoStack.length > 0) {
      var top = hist.undoStack[hist.undoStack.length - 1];
      if (top && top.coalesceKey === coalesceKey && (now - top.time) < 800) {
        top.time = now;
        hist.redoStack = [];
        hist.pendingSceneUndos = 0;
        hist.lastWasTrackUndo = false;
        return;
      }
    }
    hist.undoStack.push({ snap: beforeSnap, coalesceKey: coalesceKey || '', time: now });
    if (hist.undoStack.length > 60) hist.undoStack.shift();
    hist.redoStack = [];
    hist.pendingSceneUndos = 0;
    hist.lastWasTrackUndo = false;
  }

  function computeTrackTransformSig(obj) {
    if (!obj) return '';
    return (
      (Math.round((typeof obj.getX === 'function' ? obj.getX() : 0) * 100) / 100) + '|' +
      (Math.round((typeof obj.getY === 'function' ? obj.getY() : 0) * 100) / 100) + '|' +
      (Math.round(objZ(obj) * 100) / 100) + '|' +
      (Math.round(objRotX(obj) * 100) / 100) + '|' +
      (Math.round(objRotY(obj) * 100) / 100) + '|' +
      (Math.round(objRotZ(obj) * 100) / 100) + '|' +
      (Math.round((typeof obj.getScaleX === 'function' ? obj.getScaleX() : 1) * 100) / 100) + '|' +
      (Math.round((typeof obj.getScaleY === 'function' ? obj.getScaleY() : 1) * 100) / 100) + '|' +
      (Math.round((typeof obj.getScaleZ === 'function' ? obj.getScaleZ() : 1) * 100) / 100)
    );
  }

  function commitSplineTrackProps(editor, rec, propMap, historyOpts) {
    if (!rec || !rec.object) return;
    var recordHistory = !(historyOpts && historyOpts.recordHistory === false);
    var beforeSnap = (historyOpts && historyOpts.beforeSnapshot)
      ? historyOpts.beforeSnapshot
      : (recordHistory ? captureTrackSnapshot(rec) : null);

    var serializedProps = {};
    if (propMap.PointsJSON !== undefined) {
      rec.pointsJSON = String(propMap.PointsJSON);
      if (typeof rec.object._setPointsJSON === 'function') rec.object._setPointsJSON(rec.pointsJSON);
      serializedProps.PointsJSON = rec.pointsJSON;
    }
    if (propMap.ClosedLoop !== undefined) {
      rec.closedLoop = !!propMap.ClosedLoop;
      if (typeof rec.object._setClosedLoop === 'function') rec.object._setClosedLoop(rec.closedLoop);
      serializedProps.ClosedLoop = rec.closedLoop ? '1' : '0';
    }
    if (propMap.GuideColor !== undefined) {
      rec.guideColor = String(propMap.GuideColor);
      if (typeof rec.object._setGuideColor === 'function') rec.object._setGuideColor(rec.guideColor);
      serializedProps.GuideColor = rec.guideColor;
    }
    if (propMap.GuideThickness !== undefined) {
      var rawTh = Number(propMap.GuideThickness);
      var th = isFinite(rawTh) ? Math.max(0.25, Math.min(20, Math.round(rawTh * 10) / 10)) : 2.2;
      propMap.GuideThickness = th;
      rec.guideThickness = th;
      if (typeof rec.object._setGuideThickness === 'function') rec.object._setGuideThickness(th);
      serializedProps.GuideThickness = String(th);
    }
    if (editor && typeof editor.updateObjectProperties === 'function' && typeof rec.object.getName === 'function') {
      try {
        editor.updateObjectProperties(rec.object.getName(), serializedProps);
      } catch (err) { /* ignore persistence error */ }
    }
    if (recordHistory && beforeSnap) {
      pushTrackUndoSnapshot(
        editor,
        rec,
        beforeSnap,
        historyOpts && historyOpts.coalesceKey ? historyOpts.coalesceKey : ''
      );
    }
  }

  function undoSplineTrack(editor, edScene, rec) {
    if (!editor || !rec || isDead(rec.object)) return false;
    var hist = getTrackHistory(editor, rec);
    var edState = editor.__t3dTrackEd;
    if (edState && edState.dragIndex >= 0 && edState.dragBeforeSnapshot) {
      var restoreSnap = edState.dragBeforeSnapshot;
      edState.dragIndex = -1;
      edState.dragAxis = null;
      edState.dragPlane = null;
      edState.dragStartOriginW = null;
      edState.dragAxisDirW = null;
      edState.dragStartPlaneOffsetW = null;
      edState.dragStartPtLocal = null;
      edState.dragBeforeSnapshot = null;
      commitSplineTrackProps(editor, rec, restoreSnap, { recordHistory: false });
      refreshSplineTrackVisual(rec, edScene, {
        isSelected: true,
        mode: edState.mode,
        activeIndex: edState.activeIndex
      });
      return true;
    }
    if (!hist || hist.undoStack.length === 0) return false;
    var entry = hist.undoStack.pop();
    hist.redoStack.push({ snap: captureTrackSnapshot(rec) });
    if (hist.redoStack.length > 60) hist.redoStack.shift();
    commitSplineTrackProps(editor, rec, entry.snap, { recordHistory: false });
    if (edState) {
      var curPts = parseTrackPointsJSON(readTrackPropPointsJSON(rec));
      if (edState.activeIndex >= curPts.length) edState.activeIndex = curPts.length - 1;
    }
    hist.lastWasTrackUndo = true;
    refreshSplineTrackVisual(rec, edScene, {
      isSelected: true,
      mode: edState ? edState.mode : 'select',
      activeIndex: edState ? edState.activeIndex : -1
    });
    return true;
  }

  function redoSplineTrack(editor, edScene, rec) {
    if (!editor || !rec || isDead(rec.object)) return false;
    var hist = getTrackHistory(editor, rec);
    if (!hist || hist.redoStack.length === 0) return false;
    var edState = editor.__t3dTrackEd;
    var entry = hist.redoStack.pop();
    hist.undoStack.push({ snap: captureTrackSnapshot(rec), coalesceKey: '', time: Date.now() });
    if (hist.undoStack.length > 60) hist.undoStack.shift();
    commitSplineTrackProps(editor, rec, entry.snap, { recordHistory: false });
    if (edState) {
      var curPts = parseTrackPointsJSON(readTrackPropPointsJSON(rec));
      if (edState.activeIndex >= curPts.length) edState.activeIndex = curPts.length - 1;
    }
    hist.lastWasTrackUndo = true;
    refreshSplineTrackVisual(rec, edScene, {
      isSelected: true,
      mode: edState ? edState.mode : 'select',
      activeIndex: edState ? edState.activeIndex : -1
    });
    return true;
  }

  function hookEditorUndoRedo(editor) {
    if (!editor || editor.__t3dUndoHooked) return;
    editor.__t3dUndoHooked = true;
    if (typeof editor._sendUndo === 'function') {
      var origSendUndo = editor._sendUndo.bind(editor);
      editor._sendUndo = function () {
        try {
          var sc = resolveEditorScene(editor);
          var rec = findSelectedTrackRec(editor, sc);
          if (rec) {
            var hist = getTrackHistory(editor, rec);
            var edState = editor.__t3dTrackEd;
            if (
              (edState && edState.dragIndex >= 0 && edState.dragBeforeSnapshot) ||
              (hist && hist.undoStack.length > 0 && ((edState && edState.mode !== 'select') || hist.pendingSceneUndos <= 0))
            ) {
              if (undoSplineTrack(editor, sc, rec)) return;
            }
            if (hist && hist.pendingSceneUndos > 0) hist.pendingSceneUndos--;
            if (hist) hist.lastWasTrackUndo = false;
          }
        } catch (err) { /* fall through to scene undo */ }
        return origSendUndo();
      };
    }
    if (typeof editor._sendRedo === 'function') {
      var origSendRedo = editor._sendRedo.bind(editor);
      editor._sendRedo = function () {
        try {
          var sc = resolveEditorScene(editor);
          var rec = findSelectedTrackRec(editor, sc);
          if (rec) {
            var hist = getTrackHistory(editor, rec);
            var edState = editor.__t3dTrackEd;
            if (hist && hist.redoStack.length > 0 && ((edState && edState.mode !== 'select') || hist.lastWasTrackUndo)) {
              if (redoSplineTrack(editor, sc, rec)) return;
            }
            if (hist) hist.lastWasTrackUndo = false;
          }
        } catch (err) { /* fall through to scene redo */ }
        return origSendRedo();
      };
    }
  }

  function stepSplineTrackEditor(editor, edScene) {
    if (!editor || !edScene) return;
    var tracks = Array.isArray(edScene.__t3dTracks) ? edScene.__t3dTracks : null;
    if (!tracks || tracks.length === 0) return;

    var edState = editor.__t3dTrackEd;
    if (!edState) {
      edState = {
        mode: 'select',
        selectedObj: null,
        activeIndex: -1,
        dragIndex: -1,
        dragAxis: null,
        dragShift: false,
        dragPlane: null,
        dragStartOriginW: null,
        dragAxisDirW: null,
        dragStartPlaneOffsetW: null,
        dragStartAxisProj: 0,
        dragStartPtLocal: null,
        dragBeforeSnapshot: null,
        wasDown: false,
        wasDeleteDown: false,
        raycaster: null
      };
      editor.__t3dTrackEd = edState;
    }

    var selectedTrackRec = findSelectedTrackRec(editor, edScene);

    // Refresh visuals for all non-selected tracks cleanly
    for (var ti = 0; ti < tracks.length; ti++) {
      if (tracks[ti] !== selectedTrackRec) {
        refreshSplineTrackVisual(tracks[ti], edScene, null);
      }
    }

    if (!selectedTrackRec) {
      edState.selectedObj = null;
      edState.mode = 'select';
      edState.activeIndex = -1;
      edState.dragIndex = -1;
      edState.dragAxis = null;
      edState.dragBeforeSnapshot = null;
      edState.wasDown = false;
      edState.wasDeleteDown = false;
      return;
    }

    var hist = getTrackHistory(editor, selectedTrackRec);
    if (edState.selectedObj !== selectedTrackRec.object) {
      edState.selectedObj = selectedTrackRec.object;
      edState.activeIndex = -1;
      edState.dragIndex = -1;
      edState.dragAxis = null;
      edState.dragBeforeSnapshot = null;
      edState.wasDown = false;
      edState.wasDeleteDown = false;
      if (hist) {
        hist.lastTransformSig = computeTrackTransformSig(selectedTrackRec.object);
        hist.wholeMovedDirty = false;
      }
    }

    var input = editor.getRuntimeGame && editor.getRuntimeGame() && editor.getRuntimeGame().getInputManager
      ? editor.getRuntimeGame().getInputManager()
      : null;

    // Track whole-track gizmo transforms so Ctrl+Z in Whole-Track mode interleaves scene vs. track undo properly
    if (hist) {
      var tfSig = computeTrackTransformSig(selectedTrackRec.object);
      var rawMouseDown = !!(input && typeof input.isMouseButtonPressed === 'function' && input.isMouseButtonPressed(0));
      if (hist.lastTransformSig && hist.lastTransformSig !== tfSig && edState.mode === 'select') {
        hist.wholeMovedDirty = true;
      }
      if (!rawMouseDown && hist.wholeMovedDirty) {
        if (hist.undoStack.length > 0) hist.pendingSceneUndos++;
        hist.wholeMovedDirty = false;
      }
      hist.lastTransformSig = tfSig;
    }

    // Escape exits point-edit mode back to Whole-Track move gizmo
    if (input && typeof input.isKeyPressed === 'function' && input.isKeyPressed(27)) {
      edState.mode = 'select';
      edState.dragIndex = -1;
      edState.dragAxis = null;
      edState.dragBeforeSnapshot = null;
    }

    // Show native GDevelop 5.6 floating 3D Editor Toolbar
    if (typeof editor.showToolbar === 'function') {
      var isClosedNow = readTrackPropClosedLoop(selectedTrackRec);
      var hexColorNow = rgbSemiToHexStr(readTrackPropGuideColor(selectedTrackRec), 0xffc328);
      var thicknessNow = readTrackPropThickness(selectedTrackRec);
      editor.showToolbar('tween3d-spline-track', [
        {
          type: 'button',
          id: 't3d-whole',
          iconUrl: TRACK_TOOLBAR_ICONS.whole,
          tooltip: 'Move Whole Track (Normal 3D Gizmo)',
          isActive: edState.mode === 'select',
          onClick: function () { edState.mode = 'select'; edState.dragIndex = -1; edState.dragAxis = null; edState.dragBeforeSnapshot = null; }
        },
        {
          type: 'button',
          id: 't3d-move-pt',
          iconUrl: TRACK_TOOLBAR_ICONS.move,
          tooltip: 'Move Points (World X/Y/Z arrows; drag points on XY; Shift = Z; Del = Delete; Esc = Done)',
          isActive: edState.mode === 'move',
          onClick: function () {
            edState.mode = edState.mode === 'move' ? 'select' : 'move';
            edState.dragIndex = -1;
            edState.dragAxis = null;
            edState.dragBeforeSnapshot = null;
            if (edState.mode === 'move') {
              var curPts = parseTrackPointsJSON(readTrackPropPointsJSON(selectedTrackRec));
              edState.activeIndex = (edState.activeIndex >= 0 && edState.activeIndex < curPts.length) ? edState.activeIndex : 0;
            }
          }
        },
        {
          type: 'button',
          id: 't3d-add-pt',
          iconUrl: TRACK_TOOLBAR_ICONS.add,
          tooltip: 'Add Point (Click on track to insert, or open space to append)',
          isActive: edState.mode === 'add',
          onClick: function () {
            edState.mode = edState.mode === 'add' ? 'select' : 'add';
            edState.dragIndex = -1;
            edState.dragAxis = null;
            edState.dragBeforeSnapshot = null;
          }
        },
        {
          type: 'button',
          id: 't3d-del-pt',
          iconUrl: TRACK_TOOLBAR_ICONS.remove,
          tooltip: 'Remove Point (Click a control point handle to delete)',
          isActive: edState.mode === 'remove',
          onClick: function () {
            edState.mode = edState.mode === 'remove' ? 'select' : 'remove';
            edState.dragIndex = -1;
            edState.dragAxis = null;
            edState.dragBeforeSnapshot = null;
          }
        },
        { type: 'divider', id: 't3d-div-0' },
        {
          type: 'button',
          id: 't3d-undo',
          iconUrl: TRACK_TOOLBAR_ICONS.undo,
          tooltip: 'Undo Track Edit (Ctrl+Z)',
          isActive: false,
          onClick: function () {
            undoSplineTrack(editor, edScene, selectedTrackRec);
          }
        },
        {
          type: 'button',
          id: 't3d-redo',
          iconUrl: TRACK_TOOLBAR_ICONS.redo,
          tooltip: 'Redo Track Edit (Ctrl+Y / Ctrl+Shift+Z)',
          isActive: false,
          onClick: function () {
            redoSplineTrack(editor, edScene, selectedTrackRec);
          }
        },
        { type: 'divider', id: 't3d-div-1' },
        {
          type: 'button',
          id: 't3d-closed',
          iconUrl: TRACK_TOOLBAR_ICONS.closed,
          tooltip: 'Toggle Closed Loop Cycle',
          isActive: isClosedNow,
          onClick: function () {
            commitSplineTrackProps(editor, selectedTrackRec, { ClosedLoop: !readTrackPropClosedLoop(selectedTrackRec) });
          }
        },
        {
          type: 'button',
          id: 't3d-reverse',
          iconUrl: TRACK_TOOLBAR_ICONS.reverse,
          tooltip: 'Reverse Track Direction (Flip Start & Flow)',
          isActive: false,
          onClick: function () {
            var curPts = parseTrackPointsJSON(readTrackPropPointsJSON(selectedTrackRec));
            if (curPts.length < 2) return;
            curPts.reverse();
            if (edState.activeIndex >= 0 && edState.activeIndex < curPts.length) {
              edState.activeIndex = curPts.length - 1 - edState.activeIndex;
            }
            commitSplineTrackProps(editor, selectedTrackRec, { PointsJSON: stringifyTrackPointsJSON(curPts) });
          }
        },
        { type: 'divider', id: 't3d-div-2' },
        {
          type: 'slider',
          id: 't3d-thickness',
          iconUrl: TRACK_TOOLBAR_ICONS.thickness,
          tooltip: 'Track Guide Tube Thickness',
          min: 0.5,
          max: 12,
          value: thicknessNow,
          onChange: function (val) {
            commitSplineTrackProps(editor, selectedTrackRec, { GuideThickness: val }, { coalesceKey: 'GuideThickness' });
          }
        },
        {
          type: 'color',
          id: 't3d-color',
          tooltip: 'Track Guide Line Color',
          value: hexColorNow,
          onChange: function (hexVal) {
            commitSplineTrackProps(editor, selectedTrackRec, { GuideColor: hexStrToRgbSemi(hexVal) }, { coalesceKey: 'GuideColor' });
          }
        }
      ]);
    }

    var pts = parseTrackPointsJSON(readTrackPropPointsJSON(selectedTrackRec));
    if (edState.activeIndex >= pts.length) edState.activeIndex = pts.length - 1;

    var objLayerName = typeof selectedTrackRec.object.getLayer === 'function' ? selectedTrackRec.object.getLayer() : '';
    var edLayer = (typeof editor.getEditorLayer === 'function' && editor.getEditorLayer(objLayerName)) ||
      getLayer(edScene, objLayerName);
    var threeCam = getThreeCamera(edLayer);
    var trackGroup = typeof selectedTrackRec.object.get3DRendererObject === 'function'
      ? selectedTrackRec.object.get3DRendererObject()
      : null;
    var trackWorldFrame = getSplineTrackWorldFrame(edScene, selectedTrackRec.object);

    var gizmoWorldSize = 42;
    if (
      edState.mode === 'move' &&
      edState.activeIndex >= 0 &&
      edState.activeIndex < pts.length &&
      threeCam &&
      trackGroup &&
      typeof THREE !== 'undefined' &&
      THREE &&
      typeof THREE.Vector3 === 'function' &&
      typeof trackGroup.localToWorld === 'function'
    ) {
      if (typeof trackGroup.updateMatrixWorld === 'function') trackGroup.updateMatrixWorld(true);
      var ap = pts[edState.activeIndex];
      var ptW = trackGroup.localToWorld(new THREE.Vector3(ap.x, ap.y, ap.z));
      var camW = new THREE.Vector3();
      if (typeof threeCam.getWorldPosition === 'function') threeCam.getWorldPosition(camW);
      else if (threeCam.position) camW.copy(threeCam.position);
      var camDist = ptW.distanceTo(camW);
      if (isFinite(camDist) && camDist > 0) gizmoWorldSize = clamp(camDist * 0.11, 22, 130);
    }

    // Ensure visual, drop-lines, handles, and gizmo exist & are scaled before raycasting
    refreshSplineTrackVisual(selectedTrackRec, edScene, {
      isSelected: true,
      mode: edState.mode,
      activeIndex: edState.activeIndex,
      hoverIndex: -1,
      dragIndex: edState.dragIndex,
      hoverAxis: null,
      dragAxis: edState.dragAxis,
      gizmoWorldSize: gizmoWorldSize
    });

    if (edState.mode === 'select') {
      edState.wasDown = false;
      edState.dragIndex = -1;
      edState.dragAxis = null;
      edState.dragBeforeSnapshot = null;
      edState.wasDeleteDown = false;
      return;
    }

    // Capture left mouse button so GDevelop's built-in gizmo doesn't deselect/move the whole track while editing points
    if (typeof editor.captureLeftMouseButton === 'function') {
      editor.captureLeftMouseButton();
    }

    var hoveringToolbar = false;
    if (typeof document !== 'undefined' && document && typeof document.querySelector === 'function') {
      try {
        hoveringToolbar = !!document.querySelector('.InGameEditor-Extension-Toolbars-Container:hover');
      } catch (e) {}
    }

    var isDown = !hoveringToolbar && (
      (typeof editor.isCapturedLeftMouseButtonPressed === 'function' && editor.isCapturedLeftMouseButtonPressed()) ||
      (input && typeof input.isMouseButtonPressed === 'function' && input.isMouseButtonPressed(0))
    );
    var justPressed = isDown && !edState.wasDown;
    var justReleased = !isDown && edState.wasDown;
    edState.wasDown = !!isDown;

    // Delete / Backspace removes the currently active control point in Move Points mode (min 2 points kept)
    if (edState.mode === 'move') {
      var delDown = !!(input && typeof input.isKeyPressed === 'function' && (input.isKeyPressed(46) || input.isKeyPressed(8)));
      var activeEl = typeof document !== 'undefined' && document ? document.activeElement : null;
      var inInput = !!(activeEl && activeEl.tagName && /^(INPUT|TEXTAREA|SELECT)$/i.test(activeEl.tagName));
      if (
        delDown &&
        !edState.wasDeleteDown &&
        !inInput &&
        edState.dragIndex < 0 &&
        edState.activeIndex >= 0 &&
        edState.activeIndex < pts.length &&
        pts.length > 2
      ) {
        pts.splice(edState.activeIndex, 1);
        edState.activeIndex = Math.min(edState.activeIndex, pts.length - 1);
        commitSplineTrackProps(editor, selectedTrackRec, { PointsJSON: stringifyTrackPointsJSON(pts) });
        refreshSplineTrackVisual(selectedTrackRec, edScene, {
          isSelected: true,
          mode: edState.mode,
          activeIndex: edState.activeIndex,
          hoverIndex: -1,
          dragIndex: -1,
          gizmoWorldSize: gizmoWorldSize
        });
      }
      edState.wasDeleteDown = delDown;
    } else {
      edState.wasDeleteDown = false;
    }

    if (typeof THREE === 'undefined' || !THREE || typeof THREE.Raycaster !== 'function') return;
    if (!threeCam || !trackGroup || typeof editor.setRayFromCursor !== 'function') return;

    if (!edState.raycaster) edState.raycaster = new THREE.Raycaster();
    var raycaster = edState.raycaster;
    editor.setRayFromCursor(raycaster, threeCam);
    if (typeof trackGroup.updateMatrixWorld === 'function') trackGroup.updateMatrixWorld(true);

    var closed = readTrackPropClosedLoop(selectedTrackRec);
    var hoverIndex = -1;
    var hoverAxis = null;
    var previewLocal = null;
    var previewIsInsert = false;
    var shiftHeld = !!(input && typeof input.isKeyPressed === 'function' && (input.isKeyPressed(16) || input.isKeyPressed(1016) || input.isKeyPressed(2016)));
    var altHeld = !!(input && typeof input.isKeyPressed === 'function' && (input.isKeyPressed(18) || input.isKeyPressed(1018) || input.isKeyPressed(2018)));

    function makeDragPlane(anchorWorld, verticalMode) {
      var normal;
      if (verticalMode) {
        normal = new THREE.Vector3(0, 0, -1).applyQuaternion(threeCam.quaternion);
        normal.z = 0;
        if (normal.lengthSq() < 1e-4) normal.set(0, 1, 0);
        normal.normalize();
      } else {
        normal = new THREE.Vector3(0, 0, 1);
      }
      return new THREE.Plane().setFromNormalAndCoplanarPoint(normal, anchorWorld);
    }

    function makeAxisDragPlane(originW, axisDirW) {
      var camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(threeCam.quaternion);
      var side = new THREE.Vector3().crossVectors(axisDirW, camFwd);
      if (side.lengthSq() < 1e-4) side.crossVectors(axisDirW, new THREE.Vector3(0, 1, 0));
      if (side.lengthSq() < 1e-4) side.crossVectors(axisDirW, new THREE.Vector3(1, 0, 0));
      var planeNormal = new THREE.Vector3().crossVectors(side, axisDirW).normalize();
      return new THREE.Plane().setFromNormalAndCoplanarPoint(planeNormal, originW);
    }

    function applyGridSnap(worldVec, snapX, snapY, snapZ) {
      var grid = typeof editor.getEditorGrid === 'function' ? editor.getEditorGrid() : null;
      if (!grid || !grid.isSnappingEnabledByDefault || altHeld) return;
      // Raycasting uses Three.js world units; the editor grid uses GDevelop scene coordinates.
      var gridVec = trackWorldFrame ? trackWorldFrame.worldToLocal(worldVec.clone()) : worldVec;
      if (snapX && grid.gridWidth > 0 && typeof grid.getSnappedX === 'function') {
        gridVec.x = grid.getSnappedX(gridVec.x);
      }
      if (snapY && grid.gridHeight > 0 && typeof grid.getSnappedY === 'function') {
        gridVec.y = grid.getSnappedY(gridVec.y);
      }
      if (snapZ && grid.gridDepth > 0 && typeof grid.getSnappedZ === 'function') {
        gridVec.z = grid.getSnappedZ(gridVec.z);
      }
      if (trackWorldFrame) worldVec.copy(trackWorldFrame.localToWorld(gridVec));
    }

    if (edState.mode === 'move') {
      if (edState.dragIndex >= 0 && edState.dragIndex < pts.length) {
        if (isDown) {
          var dAxis = edState.dragAxis || 'free';
          if (dAxis === 'x' || dAxis === 'y' || dAxis === 'z') {
            if (edState.dragPlane && edState.dragStartOriginW && edState.dragAxisDirW && edState.dragStartPtLocal) {
              var curHitW = new THREE.Vector3();
              if (raycaster.ray.intersectPlane(edState.dragPlane, curHitW)) {
                var projNow = curHitW.sub(edState.dragStartOriginW).dot(edState.dragAxisDirW);
                var delta = projNow - edState.dragStartAxisProj;
                var targetW = edState.dragStartOriginW.clone().addScaledVector(edState.dragAxisDirW, delta);
                applyGridSnap(targetW, dAxis === 'x', dAxis === 'y', dAxis === 'z');
                var axLocalP = trackGroup.worldToLocal(targetW);
                pts[edState.dragIndex] = { x: axLocalP.x, y: axLocalP.y, z: axLocalP.z };
                var axNextJson = stringifyTrackPointsJSON(pts);
                selectedTrackRec.pointsJSON = axNextJson;
                if (typeof selectedTrackRec.object._setPointsJSON === 'function') {
                  selectedTrackRec.object._setPointsJSON(axNextJson);
                }
              }
            }
          } else if (dAxis === 'xy') {
            if (edState.dragPlane && edState.dragStartPtLocal) {
              var xyHitW = new THREE.Vector3();
              if (raycaster.ray.intersectPlane(edState.dragPlane, xyHitW)) {
                if (edState.dragStartPlaneOffsetW) xyHitW.sub(edState.dragStartPlaneOffsetW);
                applyGridSnap(xyHitW, true, true, false);
                var xyLocalP = trackGroup.worldToLocal(xyHitW.clone());
                pts[edState.dragIndex] = {
                  x: xyLocalP.x,
                  y: xyLocalP.y,
                  z: xyLocalP.z
                };
                var xyNextJson = stringifyTrackPointsJSON(pts);
                selectedTrackRec.pointsJSON = xyNextJson;
                if (typeof selectedTrackRec.object._setPointsJSON === 'function') {
                  selectedTrackRec.object._setPointsJSON(xyNextJson);
                }
              }
            }
          } else {
            if (shiftHeld !== edState.dragShift && selectedTrackRec.handleMeshes[edState.dragIndex]) {
              var curWorld = new THREE.Vector3();
              selectedTrackRec.handleMeshes[edState.dragIndex].getWorldPosition(curWorld);
              edState.dragPlane = makeDragPlane(curWorld, shiftHeld);
              edState.dragShift = shiftHeld;
            }
            if (edState.dragPlane) {
              var hitW = new THREE.Vector3();
              if (raycaster.ray.intersectPlane(edState.dragPlane, hitW)) {
                if (!shiftHeld) applyGridSnap(hitW, true, true, false);
                else applyGridSnap(hitW, false, false, true);
                var localP = trackGroup.worldToLocal(hitW.clone());
                pts[edState.dragIndex] = { x: localP.x, y: localP.y, z: localP.z };
                var nextJson = stringifyTrackPointsJSON(pts);
                selectedTrackRec.pointsJSON = nextJson;
                if (typeof selectedTrackRec.object._setPointsJSON === 'function') {
                  selectedTrackRec.object._setPointsJSON(nextJson);
                }
              }
            }
          }
        } else if (justReleased) {
          commitSplineTrackProps(
            editor,
            selectedTrackRec,
            { PointsJSON: stringifyTrackPointsJSON(pts) },
            { beforeSnapshot: edState.dragBeforeSnapshot }
          );
          edState.dragIndex = -1;
          edState.dragAxis = null;
          edState.dragPlane = null;
          edState.dragStartOriginW = null;
          edState.dragAxisDirW = null;
          edState.dragStartPlaneOffsetW = null;
          edState.dragStartPtLocal = null;
          edState.dragBeforeSnapshot = null;
        }
      } else if (!hoveringToolbar) {
        var hitGizmo = false;
        if (
          selectedTrackRec.pointGizmoGroup &&
          selectedTrackRec.pointGizmoGroup.visible &&
          selectedTrackRec.gizmoHitMeshes &&
          selectedTrackRec.gizmoHitMeshes.length > 0 &&
          edState.activeIndex >= 0 &&
          edState.activeIndex < pts.length
        ) {
          var gHits = raycaster.intersectObjects(selectedTrackRec.gizmoHitMeshes, false);
          if (gHits.length > 0 && gHits[0].object && gHits[0].object.userData && gHits[0].object.userData.t3dGizmoAxis) {
            hoverAxis = gHits[0].object.userData.t3dGizmoAxis;
            hitGizmo = true;
            if (justPressed) {
              var curPt = pts[edState.activeIndex];
              edState.dragBeforeSnapshot = captureTrackSnapshot(selectedTrackRec);
              edState.dragIndex = edState.activeIndex;
              edState.dragAxis = hoverAxis;
              edState.dragStartPtLocal = { x: curPt.x, y: curPt.y, z: curPt.z };
              var originW = trackGroup.localToWorld(new THREE.Vector3(curPt.x, curPt.y, curPt.z));
              if (hoverAxis === 'xy') {
                var planeNormalW = new THREE.Vector3(0, 0, 1).transformDirection(selectedTrackRec.pointGizmoGroup.matrixWorld);
                edState.dragPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(planeNormalW, originW);
                var planeStartHitW = new THREE.Vector3();
                edState.dragStartPlaneOffsetW = raycaster.ray.intersectPlane(edState.dragPlane, planeStartHitW)
                  ? planeStartHitW.sub(originW)
                  : new THREE.Vector3();
              } else {
                var endW = selectedTrackRec.pointGizmoGroup.localToWorld(new THREE.Vector3(
                  hoverAxis === 'x' ? 1 : 0,
                  hoverAxis === 'y' ? 1 : 0,
                  hoverAxis === 'z' ? 1 : 0
                ));
                var axisDirW = endW.sub(originW).normalize();
                edState.dragStartOriginW = originW;
                edState.dragAxisDirW = axisDirW;
                edState.dragPlane = makeAxisDragPlane(originW, axisDirW);
                var initHitW = new THREE.Vector3();
                edState.dragStartAxisProj = raycaster.ray.intersectPlane(edState.dragPlane, initHitW)
                  ? initHitW.sub(originW).dot(axisDirW)
                  : 0;
              }
            }
          }
        }
        if (!hitGizmo && selectedTrackRec.handleMeshes && selectedTrackRec.handleMeshes.length > 0) {
          var hHits = raycaster.intersectObjects(selectedTrackRec.handleMeshes, false);
          if (hHits.length > 0 && hHits[0].object && hHits[0].object.userData) {
            hoverIndex = hHits[0].object.userData.t3dHandleIndex;
            if (justPressed && hoverIndex >= 0 && hoverIndex < pts.length) {
              edState.dragBeforeSnapshot = captureTrackSnapshot(selectedTrackRec);
              edState.activeIndex = hoverIndex;
              edState.dragIndex = hoverIndex;
              edState.dragAxis = 'free';
              edState.dragShift = shiftHeld;
              edState.dragStartPtLocal = {
                x: pts[hoverIndex].x,
                y: pts[hoverIndex].y,
                z: pts[hoverIndex].z
              };
              var anchorW = new THREE.Vector3();
              hHits[0].object.getWorldPosition(anchorW);
              edState.dragPlane = makeDragPlane(anchorW, shiftHeld);
            }
          }
        }
      }
    } else if (edState.mode === 'add' && !hoveringToolbar) {
      var insertSeg = -1;
      if (selectedTrackRec.pickTubeMesh) {
        var tHits = raycaster.intersectObject(selectedTrackRec.pickTubeMesh, false);
        if (tHits.length > 0) {
          var locHit = trackGroup.worldToLocal(tHits[0].point.clone());
          previewLocal = { x: locHit.x, y: locHit.y, z: locHit.z };
          insertSeg = findClosestSplineSegment(pts, closed, previewLocal);
          previewIsInsert = true;
        }
      }
      if (!previewLocal && pts.length > 0) {
        var lastPt = pts[pts.length - 1];
        var lastW = trackGroup.localToWorld(new THREE.Vector3(lastPt.x, lastPt.y, lastPt.z));
        var addPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 0, 1), lastW);
        var planeHit = new THREE.Vector3();
        if (raycaster.ray.intersectPlane(addPlane, planeHit)) {
          applyGridSnap(planeHit, true, true, false);
          var locAppend = trackGroup.worldToLocal(planeHit.clone());
          previewLocal = { x: locAppend.x, y: locAppend.y, z: locAppend.z };
        }
      }
      if (justPressed && previewLocal) {
        if (insertSeg >= 0) {
          pts.splice(insertSeg + 1, 0, previewLocal);
          edState.activeIndex = insertSeg + 1;
        } else {
          pts.push(previewLocal);
          edState.activeIndex = pts.length - 1;
        }
        commitSplineTrackProps(editor, selectedTrackRec, { PointsJSON: stringifyTrackPointsJSON(pts) });
      }
    } else if (edState.mode === 'remove' && !hoveringToolbar) {
      if (selectedTrackRec.handleMeshes && selectedTrackRec.handleMeshes.length > 0) {
        var rHits = raycaster.intersectObjects(selectedTrackRec.handleMeshes, false);
        if (rHits.length > 0 && rHits[0].object && rHits[0].object.userData) {
          hoverIndex = rHits[0].object.userData.t3dHandleIndex;
          if (justPressed && hoverIndex >= 0 && hoverIndex < pts.length && pts.length > 2) {
            pts.splice(hoverIndex, 1);
            if (edState.activeIndex === hoverIndex) edState.activeIndex = Math.min(hoverIndex, pts.length - 1);
            else if (edState.activeIndex > hoverIndex) edState.activeIndex--;
            commitSplineTrackProps(editor, selectedTrackRec, { PointsJSON: stringifyTrackPointsJSON(pts) });
            hoverIndex = -1;
          }
        }
      }
    }

    refreshSplineTrackVisual(selectedTrackRec, edScene, {
      isSelected: true,
      mode: edState.mode,
      activeIndex: edState.activeIndex,
      hoverIndex: hoverIndex,
      dragIndex: edState.dragIndex,
      hoverAxis: hoverAxis,
      dragAxis: edState.dragAxis,
      gizmoWorldSize: gizmoWorldSize,
      previewLocal: previewLocal,
      previewIsInsert: previewIsInsert
    });
  }

  if (gdjs.registerInGameEditorPostStepCallback) {
    gdjs.registerInGameEditorPostStepCallback(function (editor) {
      try {
        hookEditorReloadInstances(editor);
        hookEditorUndoRedo(editor);
        var edScene = resolveEditorScene(editor);
        if (edScene) {
          stepSplineTrackEditor(editor, edScene);
        }
        if (edScene && Array.isArray(edScene.__t3dWaypoints) && edScene.__t3dWaypoints.length > 0) {
          var wpNames = new Set();
          for (var w = 0; w < edScene.__t3dWaypoints.length; w++) {
            var we = edScene.__t3dWaypoints[w];
            if (!we || isDead(we.object)) continue;
            var wpn = resolveWaypointPathName(we);
            if (wpn && !findSplineTrackRecord(edScene, wpn)) wpNames.add(wpn);
          }
          wpNames.forEach(function (pn) {
            var meta = getWaypointGuideMeta(edScene, pn);
            NS.setPathGuideVisible(
              edScene,
              pn,
              meta.showInEditor,
              meta.closed,
              meta.color || '60;235;120',
              2.2,
              meta.layerName || ''
            );
          });
        }
        scenes.forEach(function (st, sc) {
          if (sc && isInGameEditor(sc)) {
            refreshAllVisibleGuides(sc);
          }
        });
      } catch (e) { /* ignore editor guide refresh error */ }
    });
  }
})();
