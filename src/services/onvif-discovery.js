const onvif = require('onvif');
const IPCIDR = require('ip-cidr').default || require('ip-cidr');
const net = require('net');
const { getPool } = require('../database/init');
const go2rtcManager = require('./go2rtc-manager');
require('dotenv').config();
let discoveryInterval = null;
let isScanning = false;

/**
 * Discover ONVIF devices on the network.
 * Returns an array of discovered device info objects.
 */
function probeDevices(timeout = 5000) {
  return new Promise((resolve, reject) => {
    const devices = [];
    onvif.Discovery.probe({ timeout }, (err, cams) => {
      if (err) {
        console.warn('⚠️ ONVIF Discovery probe error:', err.message);
        return resolve([]);
      }
      if (cams && cams.length > 0) {
        cams.forEach(cam => {
          // Extract hostname/IP from the probe match
          let ip = '';
          let port = 80;
          try {
            if (cam.probeMatches && cam.probeMatches.probeMatch) {
              const xaddrs = cam.probeMatches.probeMatch.XAddrs || cam.probeMatches.probeMatch.xaddrs || '';
              const match = xaddrs.match(/https?:\/\/([^:/]+)(?::(\d+))?/);
              if (match) {
                ip = match[1];
                port = match[2] ? parseInt(match[2]) : 80;
              }
            }
            if (!ip && cam.hostname) {
              ip = cam.hostname;
              port = cam.port || 80;
            }
          } catch (e) {
            // fallback
          }
          if (ip) {
            devices.push({ ip, port });
          }
        });
      }
      resolve(devices);
    });
  });
}

/**
 * Connect to a single ONVIF camera and retrieve its details.
 */
function connectCamera(ip, port, username, password) {
  return new Promise((resolve, reject) => {
    const cam = new onvif.Cam({
      hostname: ip,
      port: port,
      username: username,
      password: password,
      timeout: 10000,
    }, function (err) {
      if (err) {
        return reject(err);
      }
      resolve(this);
    });
  });
}

/**
 * Get camera details including RTSP URL and PTZ support.
 */
async function getCameraDetails(ip, port, username, password, allowFallback = true) {
  const info = {
    ip,
    onvif_port: port,
    name: 'Camera',
    manufacturer: '',
    model: '',
    firmware: '',
    rtsp_url: '',
    ptz_supported: false,
  };

  try {
    const cam = await connectCamera(ip, port, username, password);

    // Get device information
    try {
      const deviceInfo = await new Promise((resolve, reject) => {
        cam.getDeviceInformation((err, data) => {
          if (err) return reject(err);
          resolve(data);
        });
      });
      info.manufacturer = deviceInfo.manufacturer || '';
      info.model = deviceInfo.model || '';
      info.firmware = deviceInfo.firmwareVersion || '';
      info.name = `${info.manufacturer} ${info.model}`.trim() || 'Camera';
    } catch (e) {
      // Device info not available
    }

    // Get stream URI
    try {
      const streamUri = await new Promise((resolve, reject) => {
        cam.getStreamUri({ protocol: 'RTSP' }, (err, stream) => {
          if (err) return reject(err);
          resolve(stream);
        });
      });
      let uri = streamUri.uri || '';
      // Replace internal IP in URI if needed and inject credentials
      if (uri) {
        const creds = (username && password) ? `${encodeURIComponent(username)}:${encodeURIComponent(password)}@` : (username ? `${encodeURIComponent(username)}:@` : '');
        uri = uri.replace(/rtsp:\/\/([^@]*@)?/, `rtsp://${creds}`);
      }
      info.rtsp_url = uri;
    } catch (e) {
      // Try alternative method
      try {
        const profiles = await new Promise((resolve, reject) => {
          cam.getProfiles((err, data) => {
            if (err) return reject(err);
            resolve(data);
          });
        });
        if (profiles && profiles.length > 0) {
          const streamUri = await new Promise((resolve, reject) => {
            cam.getStreamUri({
              protocol: 'RTSP',
              profileToken: profiles[0].$.token || profiles[0].token
            }, (err, stream) => {
              if (err) return reject(err);
              resolve(stream);
            });
          });
          let uri = streamUri.uri || '';
          if (uri) {
            const creds = (username && password) ? `${encodeURIComponent(username)}:${encodeURIComponent(password)}@` : (username ? `${encodeURIComponent(username)}:@` : '');
            uri = uri.replace(/rtsp:\/\/([^@]*@)?/, `rtsp://${creds}`);
          }
          info.rtsp_url = uri;
        }
      } catch (e2) {
        console.warn(`⚠️ Could not get stream URI for ${ip}:${port}`);
      }
    }

    // Check PTZ support
    try {
      if (cam.capabilities && cam.capabilities.PTZ) {
        info.ptz_supported = true;
      } else {
        // Try to get PTZ configurations
        const ptzConfigs = await new Promise((resolve, reject) => {
          cam.getConfigurations((err, data) => {
            if (err) return reject(err);
            resolve(data);
          });
        });
        info.ptz_supported = !!(ptzConfigs && ptzConfigs.length > 0);
      }
    } catch (e) {
      info.ptz_supported = false;
    }

    if (ip === '192.168.2.2') {
      console.log(`💡 ONVIF succeeded for NVR at 192.168.2.2, expanding to 8 analog channels...`);
      const channels = [];
      const creds = (username && password) ? `${encodeURIComponent(username)}:${encodeURIComponent(password)}@` : (username ? `${encodeURIComponent(username)}:@` : '');
      for (let i = 1; i <= 8; i++) {
        channels.push({
          ip,
          onvif_port: port,
          name: `NVR Channel ${i}`,
          manufacturer: info.manufacturer || 'NVR',
          model: info.model || 'Analog',
          firmware: info.firmware || '',
          rtsp_url: `rtsp://${creds}${ip}:554/Streaming/Channels/${i}01`,
          ptz_supported: false
        });
      }
      return channels;
    }

    return info;
  } catch (err) {
    console.warn(`⚠️ Could not connect to camera at ${ip}:${port} - ${err.message}`);
    
    // Fallback for Hikvision/Dahua devices where the ONVIF library crashes on 401 HTML responses or returns SOAP Auth faults
    if (allowFallback && (err.message.includes('null') || err.message.includes('Wrong ONVIF SOAP response') || err.message.includes('ONVIF SOAP Fault') || err.message.includes('401'))) {
      console.log(`🔍 ONVIF failed for ${ip}. Checking if RTSP port 554 is open as a fallback...`);
      const rtspOpen = await checkPort(ip, 554, 1500);
      if (rtspOpen) {
        console.log(`💡 RTSP 554 is open! Applying fallback for suspected camera at ${ip}`);
        const creds = (username && password) ? `${encodeURIComponent(username)}:${encodeURIComponent(password)}@` : (username ? `${encodeURIComponent(username)}:@` : '');
        
        if (ip === '192.168.2.2') {
          console.log(`💡 Detected NVR at 192.168.2.2, adding 8 analog channels...`);
          const channels = [];
          for (let i = 1; i <= 8; i++) {
            channels.push({
              ip,
              onvif_port: port,
              name: `NVR Channel ${i}`,
              manufacturer: 'NVR',
              model: 'Analog',
              firmware: '',
              rtsp_url: `rtsp://${creds}${ip}:554/Streaming/Channels/${i}01`,
              ptz_supported: false
            });
          }
          return channels;
        }

        info.name = `Camera ${ip}`;
        info.manufacturer = 'Unknown (Fallback)';
        // Default to Hikvision RTSP format (Channel 1, Main stream)
        info.rtsp_url = `rtsp://${creds}${ip}:554/Streaming/Channels/101`;
        return info;
      }
    }
    return null;
  }
}

/**
 * Expand ONVIF_SCAN_TARGETS into an array of individual IP addresses.
 */
function getTargetIps() {
  const targetsEnv = process.env.ONVIF_SCAN_TARGETS || '';
  if (!targetsEnv) return [];

  const targets = targetsEnv.split(',').map(t => t.trim()).filter(Boolean);
  const ips = new Set();

  for (const target of targets) {
    if (target.includes('/')) {
      try {
        const cidr = new IPCIDR(target);
        const cidrIps = cidr.toArray();
        cidrIps.forEach(ip => ips.add(ip));
      } catch (e) {
        console.warn(`⚠️ Invalid CIDR format: ${target}`);
      }
    } else {
      ips.add(target);
    }
  }
  return Array.from(ips);
}

/**
 * Get ports to scan.
 */
function getTargetPorts() {
  const portsEnv = process.env.ONVIF_SCAN_PORTS || '80';
  return portsEnv.split(',').map(p => parseInt(p.trim())).filter(p => !isNaN(p));
}

/**
 * Quick TCP port check to see if an IP has a port open before trying ONVIF.
 */
function checkPort(ip, port, timeout = 1000) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let status = false;

    socket.on('connect', () => {
      status = true;
      socket.destroy();
    });

    socket.setTimeout(timeout);
    socket.on('timeout', () => {
      socket.destroy();
    });

    socket.on('error', () => {
      // Ignored
    });

    socket.on('close', () => {
      resolve(status);
    });

    socket.connect(port, ip);
  });
}

/**
 * Scan the network for ONVIF cameras and update the database.
 */
async function scanNetwork() {
  if (isScanning) {
    console.log('🔍 Scan already in progress, skipping...');
    return [];
  }

  isScanning = true;
  console.log('🔍 Starting ONVIF network scan...');

  const defaultUser = process.env.ONVIF_DEFAULT_USER || 'admin';
  const defaultPass = process.env.ONVIF_DEFAULT_PASS !== undefined ? process.env.ONVIF_DEFAULT_PASS : 'admin123';
  let configChanged = false;

  try {
    const discoveredDevices = await probeDevices(5000);
    console.log(`📡 Found ${discoveredDevices.length} ONVIF device(s) on network via multicast`);

    // Add unicast targets
    const targetIps = getTargetIps();
    const targetPorts = getTargetPorts();

    if (targetIps.length > 0) {
      console.log(`🔍 Quick TCP checking ${targetIps.length} specific IP(s) on ${targetPorts.length} port(s)...`);
      
      const checkPromises = [];
      const BATCH_SIZE = 20; // Check 20 IPs at a time to prevent socket exhaustion
      
      for (let i = 0; i < targetIps.length; i += BATCH_SIZE) {
        const batchIps = targetIps.slice(i, i + BATCH_SIZE);
        const batchPromises = [];
        
        for (const ip of batchIps) {
          for (const port of targetPorts) {
            if (!discoveredDevices.some(d => d.ip === ip && d.port === port)) {
              batchPromises.push(
                checkPort(ip, port, 1000).then(isOpen => {
                  if (isOpen) {
                    discoveredDevices.push({ ip, port });
                  }
                })
              );
            }
          }
        }
        await Promise.all(batchPromises);
      }
      console.log(`📡 Total devices to perform ONVIF check: ${discoveredDevices.length}`);
    }

    const pool = getPool();
    const results = [];

    for (const device of discoveredDevices) {
      // Check if camera already exists in DB
      const [existing] = await pool.query(
        'SELECT * FROM cameras WHERE ip = ? AND onvif_port = ?',
        [device.ip, device.port]
      );

      const username = existing.length > 0 && existing[0].onvif_username !== null
        ? existing[0].onvif_username
        : defaultUser;
      let password = existing.length > 0 && existing[0].onvif_password !== null
        ? existing[0].onvif_password
        : defaultPass;

      let originalPassword = password;
      let details = await getCameraDetails(device.ip, device.port, username, originalPassword, false); // Try without fallback first
      
      if (!details && originalPassword !== '') {
        console.log(`🔍 Try without password for ${device.ip}...`);
        details = await getCameraDetails(device.ip, device.port, username, '', false);
        if (details) {
          password = ''; // It worked without password, update the variable so DB gets updated
        }
      }
      
      if (!details) {
        // Try again with fallback enabled using the original password
        // If the user hasn't saved a password and default is empty, it will use empty.
        details = await getCameraDetails(device.ip, device.port, username, originalPassword, true);
      }

      const cameraList = Array.isArray(details) ? details : (details ? [details] : []);

      if (cameraList.length === 0) {
        // Mark as offline if already in DB
        if (existing.length > 0) {
          await pool.query('UPDATE cameras SET status = ? WHERE ip = ? AND onvif_port = ?', ['offline', device.ip, device.port]);
        }
        continue;
      }

      for (const camDetails of cameraList) {
        // Check again using rtsp_url or name to handle multiple channels for the same IP
        let [existingCam] = await pool.query(
          'SELECT * FROM cameras WHERE ip = ? AND onvif_port = ? AND (rtsp_url = ? OR name = ?)',
          [camDetails.ip, camDetails.onvif_port, camDetails.rtsp_url, camDetails.name]
        );

        // If ONVIF now succeeded for a camera previously saved via RTSP fallback, upgrade that row in place
        let upgradingFallback = false;
        if (existingCam.length === 0 && cameraList.length === 1) {
          const [fallbackCam] = await pool.query(
            "SELECT * FROM cameras WHERE ip = ? AND onvif_port = ? AND manufacturer = 'Unknown (Fallback)' LIMIT 1",
            [camDetails.ip, camDetails.onvif_port]
          );
          if (fallbackCam.length > 0) {
            existingCam = fallbackCam;
            upgradingFallback = true;
          }
        }

        if (existingCam.length > 0) {
          // Update existing camera (upgrade name too if transitioning from fallback)
          const nextName = upgradingFallback ? camDetails.name : existingCam[0].name;
          await pool.query(
            `UPDATE cameras SET 
              name = ?, rtsp_url = ?, manufacturer = ?, model = ?, firmware = ?,
              ptz_supported = ?, onvif_username = ?, onvif_password = ?, status = 'online', updated_at = NOW()
            WHERE id = ?`,
            [nextName, camDetails.rtsp_url, camDetails.manufacturer, camDetails.model, camDetails.firmware,
             camDetails.ptz_supported ? 1 : 0, username, password, existingCam[0].id]
          );
          if (existingCam[0].rtsp_url !== camDetails.rtsp_url) {
            configChanged = true;
          }
          camDetails.id = existingCam[0].id;
          camDetails.name = nextName;
        } else {
          // Insert new camera
          const [result] = await pool.query(
            `INSERT INTO cameras (name, ip, onvif_port, onvif_username, onvif_password, 
              rtsp_url, manufacturer, model, firmware, ptz_supported, status) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'online')`,
            [camDetails.name, camDetails.ip, camDetails.onvif_port, username, password,
             camDetails.rtsp_url, camDetails.manufacturer, camDetails.model, camDetails.firmware,
             camDetails.ptz_supported ? 1 : 0]
          );
          camDetails.id = result.insertId;
          configChanged = true;
          console.log(`✅ New camera discovered: ${camDetails.name} (${camDetails.ip})`);
        }
        results.push(camDetails);
      }
    }

    // Mark cameras not found in scan as offline
    if (discoveredDevices.length > 0) {
      const foundIps = discoveredDevices.map(d => d.ip);
      await pool.query(
        `UPDATE cameras SET status = 'offline' WHERE ip NOT IN (?) AND status = 'online' AND (rtsp_url IS NULL OR rtsp_url = '')`,
        [foundIps]
      );
    }

    console.log(`✅ Scan complete. ${results.length} camera(s) online.`);
    
    if (configChanged) {
      console.log('🔄 Camera config changed, restarting go2rtc...');
      await go2rtcManager.restart();
    }

    isScanning = false;
    return results;
  } catch (err) {
    console.error('❌ Scan error:', err);
    isScanning = false;
    return [];
  }
}

/**
 * Start periodic auto-discovery.
 */
function startAutoDiscovery(intervalMs = 60000) {
  // Run first scan immediately
  scanNetwork();

  // Then scan periodically
  discoveryInterval = setInterval(() => {
    scanNetwork();
  }, intervalMs);

  console.log(`🔄 Auto-discovery started (every ${intervalMs / 1000}s)`);
}

/**
 * Stop auto-discovery.
 */
function stopAutoDiscovery() {
  if (discoveryInterval) {
    clearInterval(discoveryInterval);
    discoveryInterval = null;
    console.log('⏹️ Auto-discovery stopped');
  }
}

module.exports = {
  scanNetwork,
  startAutoDiscovery,
  stopAutoDiscovery,
  getCameraDetails,
  connectCamera,
};
