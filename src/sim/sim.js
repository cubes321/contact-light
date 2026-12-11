// Flight simulation core. Pure: no DOM, no three.js, no wall clock.
// It runs a whole flight headlessly and returns a telemetry tape, which the
// UI plays back. Runs unchanged in a web worker and in Node (for tests).
//
// The world: the pad is at the origin on flat ground. x and z are the two
// horizontal directions ("offset" and "cross" to the player) and altitude is
// height. The lander's attitude is a full 3D orientation. Its engine pushes
// along the lander's own vertical axis, so leaning is how it moves sideways.
//
// The player sees attitude as three angles in degrees:
//   pitch  lean toward +x        roll  lean toward +z
//   yaw    how far the lander has turned about its own vertical axis
//
// Simpler missions are special cases of the same physics: a 2D mission never
// leaves the x plane, and a vertical-only mission cannot change attitude.

import { mulberry32, gaussianFrom } from './prng.js';

export const GRAVITY = 1.62; // m/s^2, lunar surface
export const CONTROL_DT = 0.05; // s, the flight program runs at 20 Hz
const SUBSTEPS = 5; // physics runs at 100 Hz
const PHYSICS_DT = CONTROL_DT / SUBSTEPS;
const RAD = Math.PI / 180;

export const LANDER = Object.freeze({
  dryMass: 2000, // kg, without fuel
  maxThrust: 16000, // N at full throttle
  exhaustVelocity: 3050, // m/s; fuel flow = thrust / exhaustVelocity
  maxPitchAccel: 20, // deg/s^2, the most the attitude thrusters can do
});

export const SOFT_LANDING_SPEED = 2; // m/s vertical, at or below is a good landing
export const HARD_LANDING_SPEED = 6; // m/s, above this the lander is destroyed
export const MAX_LANDING_DRIFT = 1; // m/s sideways at touchdown before it tips
export const MAX_LANDING_TILT = 8; // degrees from upright at touchdown

// Attitude-hold autopilot (fitted on some missions). It picks a turn rate
// from the angle still to go, never faster than it can stop in that angle,
// so large turns arrive without swinging past the commanded pitch.
const HOLD_RATE_GAIN = 2; // 1/s, turn rate per degree of error when close
const HOLD_RATE_TRACKING = 8; // 1/s, how hard it chases the wanted rate
const HOLD_BRAKE_MARGIN = 0.7; // fraction of thruster authority planned for stopping
const HOLD_MAX_PITCH = 75; // degrees
const CORRIDOR_HALF_LENGTH = 3200; // m; stray further from the pad and signal is lost

const MAX_LOG_LINES = 200;

/**
 * Fly one mission with one flight program.
 *
 * @param mission  mission definition (see missions.js)
 * @param tick     the player's tick(sensors) function
 * @param io       optional { logs: [] } shared with the program's log() calls
 * @returns { tape, outcome }
 */
export function runFlight(mission, tick, io = {}) {
  const gaussian = gaussianFrom(mulberry32(mission.seed));
  const noise = mission.sensors.altitudeNoise;
  const attitude = mission.attitude ?? null; // null | 'hold' | 'rcs'

  // Noise on the other sensors: standard deviations per reading, as
  // { velocity, position, drift, attitude, rate }. Each reading has its own
  // generator, so switching one on never reshuffles another's sequence.
  const jitter = mission.sensors.noise ?? null;
  const spread = jitter && {
    velocity: jitter.velocity, offset: jitter.position, cross: jitter.position,
    drift: jitter.drift, crossDrift: jitter.drift,
    pitch: jitter.attitude, roll: jitter.attitude, yaw: jitter.attitude,
    pitchRate: jitter.rate, rollRate: jitter.rate, yawRate: jitter.rate,
  };
  const jitterOf = {};
  if (spread) {
    Object.keys(spread).forEach((name, i) => {
      jitterOf[name] = gaussianFrom(mulberry32((mission.seed ^ (0x51ed27 * (i + 1))) >>> 0));
    });
  }
  // Lag, as { radar, gyros } in seconds. The radar readings (altitude,
  // velocity, offset, drift and their z twins) or the gyro readings (the
  // angles and rates) describe the lander as it was that long ago.
  // sensors.age and sensors.gyroAge say how old they are. (Just after
  // release the age is the time since release: the oldest thing a sensor
  // can report is the release itself.) The clock and the fuel gauge are
  // never late. The attitude-hold autopilot has its own reference and is
  // not affected by noise or lag on the readings the program is given.
  const ticksOf = (seconds) => Math.max(0, Math.round((seconds ?? 0) / CONTROL_DT));
  const radarLag = ticksOf(mission.sensors.lag?.radar);
  const gyroLag = ticksOf(mission.sensors.lag?.gyros);
  const RADAR = ['altitude', 'velocity', 'offset', 'drift', 'cross', 'crossDrift'];
  const GYROS = ['pitch', 'roll', 'yaw', 'pitchRate', 'rollRate', 'yawRate'];
  const pipeline = [];
  const threeD = mission.dims === 3; // may the lander leave the x plane?
  // Trial scenarios can fit an engine that is a little stronger or weaker
  // than the nominal figure the program is told about.
  let fullThrust = LANDER.maxThrust * (mission.engine?.thrustScale ?? 1);

  // Things that go wrong (see the fault missions). A sensor that has failed
  // reads NaN, so any arithmetic done with it is visibly poisoned rather
  // than quietly wrong. A stuck sensor is worse: it keeps repeating its last
  // reading and looks perfectly healthy.
  const faults = mission.faults ?? null;
  // Events fire at a time, or (given `below`) on first sinking under a height.
  const allEvents = faults?.events ?? [];
  const pendingEvents = allEvents.filter((e) => e.below == null).sort((a, b) => a.time - b.time);
  const heightEvents = allEvents.filter((e) => e.below != null);
  let altimeterDead = false;
  const events = []; // what actually happened, for the flight log
  let velocityDead = false;
  let velocityStuckAt = null;
  let altimeterOutUntil = -1;
  let altimeterLocked = true;
  const maxTicks = Math.ceil(mission.maxTime / CONTROL_DT);

  const channels = [
    'time', 'altitude', 'velocity', 'fuel', 'throttle', 'sensedAltitude', 'sensedVelocity',
    'x', 'drift', 'pitch', 'z', 'crossDrift', 'roll', 'yaw',
    'sensedPitch', 'sensedRoll', // what the attitude sensors reported
    'sensedDrift', 'sensedOffset', // what the horizontal sensors reported
    'qx', 'qy', 'qz', 'qw', // orientation, for the 3D view
  ];
  const tape = { length: 0 };
  for (const name of channels) tape[name] = new Float32Array(maxTicks + 2);

  const logs = io.logs ?? [];
  const warnings = [];
  let fault = null;
  let badCommandWarned = false;

  const start = mission.start;
  let altitude = start.altitude;
  let velocity = start.velocity;
  let x = start.x ?? 0;
  let z = start.z ?? 0;
  let drift = start.drift ?? 0;
  let crossDrift = start.crossDrift ?? 0;
  let fuel = start.fuel;
  let time = 0;
  let throttle = 0;
  let status = null;
  let impactSpeed = 0;
  const ceiling = start.altitude * 2 + 500;

  // Orientation: a unit quaternion turning lander axes into world axes.
  // Built as "turn to the yaw heading, lean by roll, then lean by pitch".
  let q = startOrientation(start);
  // Turn rates about the lander's own axes, in degrees per second, with the
  // player's sign conventions (positive pitch rate leans it toward +x, etc).
  let pitchRate = start.pitchRate ?? 0;
  let rollRate = start.rollRate ?? 0;
  let yawRate = start.yawRate ?? 0;
  // The three angles as the player sees them. They keep counting through
  // full turns rather than jumping from 180 to -180.
  let pitch = start.pitch ?? 0;
  let roll = start.roll ?? 0;
  let yaw = start.yaw ?? 0;
  let up = qRotate(q, 0, 1, 0); // which way the engine pushes

  let holdTarget = [0, 0, 0, 1];
  let rcsPitch = 0;
  let rcsRoll = 0;
  let rcsYaw = 0;

  // Gyro drift: the attitude reference slowly stops matching the truth, by
  // so many degrees per second. `pitch` and `roll` add a growing error to
  // those angles. `heading` turns the whole reference about the vertical,
  // so what the lander calls +x is no longer +x. The autopilot steers by the
  // same drifting reference, so it is fooled in exactly the same way.
  const gyroDrift = faults?.gyroDrift ?? null;
  const dead = new Set(faults?.deadThrusters ?? []);
  for (const name of dead) events.push({ time: 0, message: `${name.toUpperCase()} THRUSTERS OFFLINE. Commands to them do nothing.` });
  let sensedPitch = pitch;
  let sensedRoll = roll;
  let sensedDrift = drift;
  let sensedOffset = x;
  let biasPitch = 0;
  let biasRoll = 0;
  let biasHeading = 0;

  const record = (sensedAltitude, sensedVelocity) => {
    const i = tape.length++;
    tape.time[i] = time;
    tape.altitude[i] = altitude;
    tape.velocity[i] = velocity;
    tape.fuel[i] = fuel;
    tape.throttle[i] = throttle;
    tape.sensedAltitude[i] = sensedAltitude;
    tape.sensedVelocity[i] = sensedVelocity;
    tape.x[i] = x;
    tape.drift[i] = drift;
    tape.pitch[i] = pitch;
    tape.sensedPitch[i] = sensedPitch;
    tape.sensedRoll[i] = sensedRoll;
    tape.sensedDrift[i] = sensedDrift;
    tape.sensedOffset[i] = sensedOffset;
    tape.z[i] = z;
    tape.crossDrift[i] = crossDrift;
    tape.roll[i] = roll;
    tape.yaw[i] = yaw;
    tape.qx[i] = q[0];
    tape.qy[i] = q[1];
    tape.qz[i] = q[2];
    tape.qw[i] = q[3];
  };

  for (let n = 0; n < maxTicks && status === null; n++) {
    // --- Sensors -----------------------------------------------------
    let sensedAltitude = altitude;
    if (noise) {
      sensedAltitude += gaussian() * (noise.base + noise.perMetre * altitude);
    }
    let sensedVelocity = mission.sensors.velocity ? velocity : NaN;

    if (faults) {
      while (pendingEvents.length > 0 && pendingEvents[0].time <= time) {
        const event = pendingEvents.shift();
        if (event.type === 'velocityDead') {
          velocityDead = true;
          events.push({ time, message: 'VELOCITY SENSOR FAILED. It now reads NaN.' });
        } else if (event.type === 'velocityStuck') {
          velocityStuckAt = velocity;
          events.push({ time, message: `VELOCITY SENSOR STUCK at ${velocity.toFixed(1)} m/s. It still looks healthy.` });
        } else if (event.type === 'altimeterOut') {
          altimeterOutUntil = time + event.duration;
          events.push({ time, message: `ALTIMETER OUTAGE for ${event.duration.toFixed(1)} s. It reads NaN meanwhile.` });
        } else if (event.type === 'engine') {
          fullThrust = LANDER.maxThrust * event.thrustScale;
          events.push({ time, message: `ENGINE DEGRADED to ${Math.round(event.thrustScale * 100)}% of rated thrust.` });
        }
      }
      for (let i = heightEvents.length - 1; i >= 0; i--) {
        if (altitude >= heightEvents[i].below) continue;
        const [event] = heightEvents.splice(i, 1);
        if (event.type === 'altimeterDead') {
          altimeterDead = true;
          events.push({ time, message: `ALTIMETER BLINDED BY DUST below ${event.below} m. It reads NaN from here down.` });
        }
      }
      // The radar altimeter loses lock when the lander leans too far.
      if (faults.altimeterMaxTilt != null) {
        const locked = tiltOf(up) <= faults.altimeterMaxTilt;
        if (locked !== altimeterLocked && events.length < 40) {
          events.push({ time, message: locked ? 'Altimeter lock regained.' : 'ALTIMETER LOST LOCK (leaning too far). It reads NaN.' });
        }
        altimeterLocked = locked;
        if (!locked) sensedAltitude = NaN;
      }
      if (time < altimeterOutUntil || altimeterDead) sensedAltitude = NaN;
      if (velocityStuckAt !== null) sensedVelocity = velocityStuckAt;
      if (velocityDead) sensedVelocity = NaN;
    }

    const sensors = { time, altitude: sensedAltitude, fuel };
    if (mission.sensors.velocity) sensors.velocity = sensedVelocity;
    if (mission.sensors.horizontal) {
      sensors.offset = x;
      sensors.drift = drift;
      if (threeD) {
        sensors.cross = z;
        sensors.crossDrift = crossDrift;
      }
    }
    sensedPitch = pitch;
    sensedRoll = roll;
    let sensedYaw = yaw;
    if (gyroDrift && attitude) {
      biasPitch = (gyroDrift.pitch ?? 0) * time;
      biasRoll = threeD ? (gyroDrift.roll ?? 0) * time : 0;
      biasHeading = threeD ? (gyroDrift.heading ?? 0) * time : 0;
      if (up[1] > 0.05) {
        // The true lean, seen in the drifted reference's idea of x and z.
        const c = Math.cos(biasHeading * RAD);
        const s = Math.sin(biasHeading * RAD);
        const tx = up[0] / up[1];
        const tz = up[2] / up[1];
        sensedPitch = Math.atan(tx * c + tz * s) / RAD + biasPitch;
        sensedRoll = Math.atan(-tx * s + tz * c) / RAD + biasRoll;
      } else {
        sensedPitch = pitch + biasPitch;
        sensedRoll = roll + biasRoll;
      }
      sensedYaw = yaw + biasHeading;
    }
    if (attitude) {
      // The drift is in the rate gyros themselves (the angles are those
      // rates added up), so summing the rates reproduces the drifted angle
      // and cannot be used to find the truth.
      sensors.pitch = sensedPitch;
      sensors.pitchRate = pitchRate + (gyroDrift?.pitch ?? 0);
      if (threeD) {
        sensors.roll = sensedRoll;
        sensors.rollRate = rollRate + (gyroDrift?.roll ?? 0);
        sensors.yaw = sensedYaw;
        sensors.yawRate = yawRate + (gyroDrift?.heading ?? 0);
      }
    }

    // Noise, then lag, on whatever the sensors made of the truth above.
    let delivered = sensors;
    if (spread) {
      for (const name in spread) {
        if (spread[name] && Number.isFinite(sensors[name])) sensors[name] += jitterOf[name]() * spread[name];
      }
    }
    if (radarLag > 0 || gyroLag > 0) {
      pipeline.push(sensors);
      delivered = { ...sensors };
      const late = (names, lag, label) => {
        if (lag === 0) return;
        const age = Math.min(n, lag);
        const old = pipeline[n - age];
        for (const name of names) if (name in sensors) delivered[name] = old[name];
        delivered[label] = age * CONTROL_DT;
      };
      late(RADAR, radarLag, 'age');
      late(GYROS, gyroLag, 'gyroAge');
    }
    sensedDrift = drift;
    sensedOffset = x;
    if (spread || radarLag > 0 || gyroLag > 0) {
      // The tapes show what the program was actually given.
      sensedAltitude = delivered.altitude;
      if (mission.sensors.velocity) sensedVelocity = delivered.velocity;
      if (mission.sensors.horizontal) {
        sensedDrift = delivered.drift;
        sensedOffset = delivered.offset;
      }
      if (attitude) {
        sensedPitch = delivered.pitch;
        if (threeD) sensedRoll = delivered.roll;
      }
    }

    // --- Flight program ----------------------------------------------
    if (fault) {
      throttle = 0;
    } else {
      io.now = time;
      try {
        const command = tick(delivered);
        const value = command == null ? NaN : Number(command.throttle);
        if (Number.isFinite(value)) {
          throttle = clamp(value, 0, 1);
        } else {
          throttle = 0;
          if (!badCommandWarned) {
            badCommandWarned = true;
            warnings.push({
              time,
              message:
                'tick() did not return a usable throttle (got ' +
                describe(command) +
                '). Engine commanded to 0.',
            });
          }
        }
        // Attitude commands default to "do nothing" when absent or unusable.
        // Roll and yaw commands only exist on 3D missions.
        const number = (v, limit) => (Number.isFinite(Number(v)) ? clamp(Number(v), -limit, limit) : 0);
        if (attitude === 'hold') {
          const wantPitch = number(command?.pitch, HOLD_MAX_PITCH);
          const wantRoll = threeD ? number(command?.roll, HOLD_MAX_PITCH) : 0;
          const wantYaw = threeD && Number.isFinite(Number(command?.yaw)) ? Number(command.yaw) : 0;
          // The autopilot brings the *sensed* attitude to the command, so
          // the true attitude it reaches is off by whatever the drift is.
          const ux = Math.tan((wantPitch - biasPitch) * RAD);
          const uz = Math.tan((wantRoll - biasRoll) * RAD);
          const c = Math.cos(biasHeading * RAD);
          const s = Math.sin(biasHeading * RAD);
          holdTarget = attitudeForLean(ux * c - uz * s, ux * s + uz * c, wantYaw - biasHeading);
        } else if (attitude === 'rcs') {
          rcsPitch = number(command?.rcs, 1);
          rcsRoll = threeD ? number(command?.rcsRoll, 1) : 0;
          rcsYaw = threeD ? number(command?.rcsYaw, 1) : 0;
          if (dead.has('pitch')) rcsPitch = 0;
          if (dead.has('roll')) rcsRoll = 0;
          if (dead.has('yaw')) rcsYaw = 0;
        }
      } catch (error) {
        throttle = 0;
        fault = { time, message: String(error?.message ?? error), line: errorLine(error) };
      }
    }

    record(sensedAltitude, sensedVelocity);

    // --- Physics -----------------------------------------------------
    for (let s = 0; s < SUBSTEPS; s++) {
      // Attitude.
      if (attitude) {
        let pitchAccel = 0;
        let rollAccel = 0;
        let yawAccel = 0;
        if (fault) {
          // A dead computer fires no thrusters; the lander keeps turning.
        } else if (attitude === 'hold') {
          // The turn still needed, as a rotation about the lander's own axes.
          const [ex, ey, ez] = rotationBetween(q, holdTarget);
          const angle = Math.hypot(ex, ey, ez);
          if (angle > 1e-9) {
            const stoppable = Math.sqrt(2 * HOLD_BRAKE_MARGIN * LANDER.maxPitchAccel * angle);
            const rate = Math.min(HOLD_RATE_GAIN * angle, stoppable) / angle;
            pitchAccel = HOLD_RATE_TRACKING * (-ez * rate - pitchRate);
            rollAccel = HOLD_RATE_TRACKING * (ex * rate - rollRate);
            yawAccel = HOLD_RATE_TRACKING * (-ey * rate - yawRate);
          } else {
            pitchAccel = -HOLD_RATE_TRACKING * pitchRate;
            rollAccel = -HOLD_RATE_TRACKING * rollRate;
            yawAccel = -HOLD_RATE_TRACKING * yawRate;
          }
        } else {
          // Like the engine, the thrusters may not be exactly as rated.
          const rated = LANDER.maxPitchAccel * (mission.engine?.rcsScale ?? 1);
          pitchAccel = rcsPitch * rated;
          rollAccel = rcsRoll * rated;
          yawAccel = rcsYaw * rated;
        }
        const limit = LANDER.maxPitchAccel;
        pitchRate += clamp(pitchAccel, -limit, limit) * PHYSICS_DT;
        rollRate += clamp(rollAccel, -limit, limit) * PHYSICS_DT;
        yawRate += clamp(yawAccel, -limit, limit) * PHYSICS_DT;

        // Turn by the rates for one step. About the lander's own axes:
        // roll is +x, yaw is -y, pitch is -z.
        const wx = rollRate * RAD * PHYSICS_DT;
        const wy = -yawRate * RAD * PHYSICS_DT;
        const wz = -pitchRate * RAD * PHYSICS_DT;
        const turned = Math.hypot(wx, wy, wz);
        if (turned > 0) {
          q = qNormalize(qMultiply(q, qAxisAngle(wx / turned, wy / turned, wz / turned, turned)));
        }
        up = qRotate(q, 0, 1, 0);
        pitch += wrap180(Math.atan2(up[0], up[1]) / RAD - pitch);
        if (threeD) {
          roll += wrap180(Math.atan2(up[2], up[1]) / RAD - roll);
          const side = qRotate(q, 1, 0, 0);
          yaw += wrap180(Math.atan2(side[2], side[0]) / RAD - yaw);
        }
      }

      // Engine.
      let thrust = fuel > 0 ? throttle * fullThrust : 0;
      let burned = (thrust / LANDER.exhaustVelocity) * PHYSICS_DT;
      if (burned > fuel) {
        // Tank runs dry part-way through this step.
        thrust *= fuel / burned;
        burned = fuel;
      }
      const push = thrust / (LANDER.dryMass + fuel);
      const accelX = push * up[0];
      const accelY = push * up[1] - GRAVITY;
      const accelZ = push * up[2];
      const nextVelocity = velocity + accelY * PHYSICS_DT;
      const nextAltitude = altitude + nextVelocity * PHYSICS_DT;

      if (nextAltitude <= 0) {
        // Solve for the speed at the instant of ground contact rather than
        // using the overshot step, so the verdict does not depend on where
        // the timestep happened to fall.
        const speedSquared = velocity * velocity - 2 * accelY * altitude;
        impactSpeed = Math.sqrt(Math.max(0, speedSquared));
        const fraction = altitude / (altitude - nextAltitude);
        const dt = PHYSICS_DT * fraction;
        time += dt;
        fuel -= burned * fraction;
        drift += accelX * dt;
        x += drift * dt;
        crossDrift += accelZ * dt;
        z += crossDrift * dt;
        altitude = 0;
        velocity = -impactSpeed;
        status = touchdownStatus(mission, impactSpeed, Math.hypot(drift, crossDrift), tiltOf(up), Math.hypot(x, z));
        break;
      }

      fuel -= burned;
      velocity = nextVelocity;
      altitude = nextAltitude;
      drift += accelX * PHYSICS_DT;
      x += drift * PHYSICS_DT;
      crossDrift += accelZ * PHYSICS_DT;
      z += crossDrift * PHYSICS_DT;
      time += PHYSICS_DT;
    }

    if (status === null && (altitude > ceiling || Math.abs(x) > CORRIDOR_HALF_LENGTH || Math.abs(z) > CORRIDOR_HALF_LENGTH)) {
      status = 'lost';
    }
  }

  if (status === null) status = 'timeout';
  const touchedDown = status !== 'timeout' && status !== 'lost';
  if (touchedDown) throttle = 0;
  else impactSpeed = 0;
  record(altitude, velocity);

  const miss = Math.hypot(x, z);
  const outcome = {
    status,
    time,
    impactSpeed,
    drift: touchedDown ? Math.hypot(drift, crossDrift) : 0,
    tilt: touchedDown ? tiltOf(up) : 0,
    offset: x,
    cross: z,
    miss, // straight-line distance from the pad centre
    fuelLeft: fuel,
    fuelStart: start.fuel,
    score: status === 'landed' ? score(mission, time, impactSpeed, fuel, miss) : 0,
    fault,
    warnings,
    events,
    logs: logs.slice(0, MAX_LOG_LINES),
    logsDropped: Math.max(0, logs.length - MAX_LOG_LINES),
  };

  return { tape: trim(tape, channels), outcome };
}

/** The orientation [x, y, z, w] a mission's start conditions describe. */
export function startOrientation(start) {
  return qMultiply(
    qAxisAngle(0, 0, 1, -(start.pitch ?? 0) * RAD),
    qMultiply(qAxisAngle(1, 0, 0, (start.roll ?? 0) * RAD), qAxisAngle(0, 1, 0, -(start.yaw ?? 0) * RAD)),
  );
}

// Worst problem first: destroyed, then gear collapse, then tipping over,
// then a good landing in the wrong place.
function touchdownStatus(mission, impactSpeed, sideways, tilt, miss) {
  if (impactSpeed > HARD_LANDING_SPEED || sideways > HARD_LANDING_SPEED || tilt > 45) return 'crashed';
  if (impactSpeed > SOFT_LANDING_SPEED) return 'hard';
  if (sideways > MAX_LANDING_DRIFT || tilt > MAX_LANDING_TILT) return 'tipped';
  if (mission.pad && miss > mission.pad.radius) return 'missed';
  return 'landed';
}

// ---------------------------------------------------------------------
// Orientation arithmetic. Quaternions are [x, y, z, w].
// ---------------------------------------------------------------------

function qAxisAngle(ax, ay, az, angle) {
  const s = Math.sin(angle / 2);
  return [ax * s, ay * s, az * s, Math.cos(angle / 2)];
}

function qMultiply(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

function qNormalize(q) {
  const n = Math.hypot(q[0], q[1], q[2], q[3]);
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}

// Rotate the vector (vx, vy, vz) by q.
function qRotate(q, vx, vy, vz) {
  const [x, y, z, w] = q;
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
}

// The turn that takes orientation `from` to orientation `to`, as a rotation
// vector in degrees about the lander's own axes, the short way round.
function rotationBetween(from, to) {
  let [x, y, z, w] = qMultiply([-from[0], -from[1], -from[2], from[3]], to);
  if (w < 0) {
    x = -x;
    y = -y;
    z = -z;
    w = -w;
  }
  const s = Math.hypot(x, y, z);
  if (s < 1e-12) return [0, 0, 0];
  const angle = (2 * Math.atan2(s, w)) / RAD;
  return [(x / s) * angle, (y / s) * angle, (z / s) * angle];
}

// The orientation the attitude-hold autopilot aims for: engine axis leaning
// `pitch` toward +x and `roll` toward +z, turned to heading `yaw`.
// The lean is given as the tangents of the pitch and roll angles.
function attitudeForLean(dx, dz, yaw) {
  const n = Math.hypot(dx, 1, dz);
  // Shortest turn that takes straight-up to the direction (dx, 1, dz) / n.
  const axisLength = Math.hypot(dx, dz);
  const lean =
    axisLength < 1e-12 ? [0, 0, 0, 1] : qAxisAngle(dz / axisLength, 0, -dx / axisLength, Math.acos(1 / n));
  return qMultiply(lean, qAxisAngle(0, 1, 0, -yaw * RAD));
}

// Lean of the engine axis from straight up, 0 to 180 degrees.
function tiltOf(up) {
  return Math.acos(clamp(up[1], -1, 1)) / RAD;
}

function wrap180(angle) {
  return angle - 360 * Math.round(angle / 360);
}

// Score out of 1000. Fuel margin matters most, then softness, then speed;
// missions with a target pad also reward landing near its centre.
function score(mission, time, impactSpeed, fuelLeft, miss) {
  const fuelFraction = fuelLeft / mission.start.fuel;
  const softness = 1 - impactSpeed / SOFT_LANDING_SPEED;
  const pace = Math.max(0, 1 - time / mission.parTime);
  if (!mission.pad) return Math.round(fuelFraction * 600 + softness * 300 + pace * 100);
  const accuracy = 1 - miss / mission.pad.radius;
  return Math.round(fuelFraction * 450 + softness * 200 + accuracy * 250 + pace * 100);
}

function trim(tape, channels) {
  const out = { length: tape.length };
  for (const name of channels) out[name] = tape[name].slice(0, tape.length);
  return out;
}

function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}

function describe(command) {
  if (command == null) return String(command);
  if (typeof command !== 'object') return typeof command + ' ' + String(command);
  return '{ throttle: ' + String(command.throttle) + ' }';
}

// Best-effort line number inside the player's source. Programs are compiled
// with new Function, which puts two wrapper lines ahead of the source.
function errorLine(error) {
  const match = /<anonymous>:(\d+):\d+/.exec(String(error?.stack ?? ''));
  if (!match) return null;
  const line = Number(match[1]) - 2;
  return line > 0 ? line : null;
}
