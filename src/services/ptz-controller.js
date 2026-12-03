const onvif = require('onvif');
require('dotenv').config();

// Cache of connected cameras for PTZ
const cameraConnections = {};

/**
 * Get or create an ONVIF camera connection for PTZ control.
 */
async function getConnection(camera) {
  const key = `${camera.ip}:${camera.onvif_port}`;

  if (cameraConnections[key] && cameraConnections[key].connected) {
    return cameraConnections[key].cam;
  }

  return new Promise((resolve, reject) => {
    const cam = new onvif.Cam({
      hostname: camera.ip,
      port: camera.onvif_port,
      username: camera.onvif_username || process.env.ONVIF_DEFAULT_USER || 'admin',
      password: camera.onvif_password || process.env.ONVIF_DEFAULT_PASS || 'admin123',
      timeout: 10000,
    }, function (err) {
      if (err) {
        return reject(err);
      }
      cameraConnections[key] = { cam: this, connected: true };
      resolve(this);
    });
  });
}

/**
 * Continuous PTZ move.
 * @param {object} camera - Camera DB record
 * @param {number} x - Pan speed (-1 to 1)
 * @param {number} y - Tilt speed (-1 to 1)
 * @param {number} zoom - Zoom speed (-1 to 1)
 */
async function continuousMove(camera, x = 0, y = 0, zoom = 0) {
  const cam = await getConnection(camera);
  return new Promise((resolve, reject) => {
    cam.continuousMove(
      { x, y, zoom },
      (err) => {
        if (err) return reject(err);
        resolve({ success: true });
      }
    );
  });
}

/**
 * Stop PTZ movement.
 */
async function stop(camera) {
  const cam = await getConnection(camera);
  return new Promise((resolve, reject) => {
    cam.stop({}, (err) => {
      if (err) return reject(err);
      resolve({ success: true });
    });
  });
}

/**
 * Absolute PTZ move.
 */
async function absoluteMove(camera, x = 0, y = 0, zoom = 0) {
  const cam = await getConnection(camera);
  return new Promise((resolve, reject) => {
    cam.absoluteMove(
      { x, y, zoom },
      (err) => {
        if (err) return reject(err);
        resolve({ success: true });
      }
    );
  });
}

/**
 * Relative PTZ move.
 */
async function relativeMove(camera, x = 0, y = 0, zoom = 0) {
  const cam = await getConnection(camera);
  return new Promise((resolve, reject) => {
    cam.relativeMove(
      { x, y, zoom },
      (err) => {
        if (err) return reject(err);
        resolve({ success: true });
      }
    );
  });
}

/**
 * Get PTZ presets.
 */
async function getPresets(camera) {
  const cam = await getConnection(camera);
  return new Promise((resolve, reject) => {
    cam.getPresets({}, (err, presets) => {
      if (err) return reject(err);
      resolve(presets || []);
    });
  });
}

/**
 * Go to a PTZ preset.
 */
async function gotoPreset(camera, presetToken) {
  const cam = await getConnection(camera);
  return new Promise((resolve, reject) => {
    cam.gotoPreset({ preset: presetToken }, (err) => {
      if (err) return reject(err);
      resolve({ success: true });
    });
  });
}

/**
 * Set a PTZ preset at current position.
 */
async function setPreset(camera, presetName) {
  const cam = await getConnection(camera);
  return new Promise((resolve, reject) => {
    cam.setPreset({ presetName }, (err, result) => {
      if (err) return reject(err);
      resolve(result);
    });
  });
}

/**
 * Go to home position.
 */
async function gotoHome(camera) {
  const cam = await getConnection(camera);
  return new Promise((resolve, reject) => {
    cam.gotoHomePosition({}, (err) => {
      if (err) return reject(err);
      resolve({ success: true });
    });
  });
}

/**
 * Get current PTZ status/position.
 */
async function getStatus(camera) {
  const cam = await getConnection(camera);
  return new Promise((resolve, reject) => {
    cam.getStatus({}, (err, status) => {
      if (err) return reject(err);
      resolve(status);
    });
  });
}

module.exports = {
  continuousMove,
  stop,
  absoluteMove,
  relativeMove,
  getPresets,
  gotoPreset,
  setPreset,
  gotoHome,
  getStatus,
};
