const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const fetch = require('node-fetch');
const YAML = require('yaml');
const { getPool } = require('../database/init');
require('dotenv').config();

const GO2RTC_DIR = path.join(__dirname, '..', '..');
const GO2RTC_BIN = path.join(GO2RTC_DIR, 'go2rtc.exe');
const GO2RTC_CONFIG = path.join(GO2RTC_DIR, 'go2rtc.yaml');
const GO2RTC_API_PORT = parseInt(process.env.GO2RTC_API_PORT || '1984');
const GO2RTC_WEBRTC_PORT = parseInt(process.env.GO2RTC_WEBRTC_PORT || '8555');

let go2rtcProcess = null;

/**
 * Check if go2rtc binary exists.
 */
function binaryExists() {
  return fs.existsSync(GO2RTC_BIN);
}

/**
 * Download go2rtc binary for Windows.
 */
async function downloadBinary() {
  if (binaryExists()) {
    console.log('✅ go2rtc binary already exists');
    return true;
  }

  console.log('📥 Downloading go2rtc binary...');
  try {
    // Get latest release info from GitHub
    const releaseRes = await fetch('https://api.github.com/repos/AlexxIT/go2rtc/releases/latest');
    const releaseData = await releaseRes.json();

    // Find Windows AMD64 binary
    const asset = releaseData.assets.find(a =>
      a.name.includes('win64') || a.name.includes('windows_amd64')
    );

    if (!asset) {
      console.error('❌ Could not find go2rtc Windows binary in latest release');
      return false;
    }

    console.log(`📥 Downloading ${asset.name} (${(asset.size / 1024 / 1024).toFixed(1)} MB)...`);
    const downloadRes = await fetch(asset.browser_download_url);
    const buffer = await downloadRes.buffer();

    // If it's a zip, we need to extract; if it's an exe, save directly
    if (asset.name.endsWith('.zip')) {
      // Save zip and extract
      const zipPath = path.join(GO2RTC_DIR, 'go2rtc.zip');
      fs.writeFileSync(zipPath, buffer);
      // Use PowerShell to extract
      const { execSync } = require('child_process');
      execSync(`powershell -Command "Expand-Archive -Path '${zipPath}' -DestinationPath '${GO2RTC_DIR}' -Force"`, { timeout: 30000 });
      // Clean up zip
      if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
      // Rename if needed
      const extractedFiles = fs.readdirSync(GO2RTC_DIR).filter(f => f.startsWith('go2rtc') && f.endsWith('.exe'));
      if (extractedFiles.length > 0 && extractedFiles[0] !== 'go2rtc.exe') {
        fs.renameSync(path.join(GO2RTC_DIR, extractedFiles[0]), GO2RTC_BIN);
      }
    } else {
      fs.writeFileSync(GO2RTC_BIN, buffer);
    }

    console.log('✅ go2rtc downloaded successfully');
    return true;
  } catch (err) {
    console.error('❌ Failed to download go2rtc:', err.message);
    console.log('⚠️ Please download go2rtc manually from https://github.com/AlexxIT/go2rtc/releases');
    console.log(`   Place the go2rtc.exe file in: ${GO2RTC_DIR}`);
    return false;
  }
}

/**
 * Generate go2rtc configuration from database cameras.
 */
async function generateConfig() {
  const pool = getPool();
  const [cameras] = await pool.query(
    "SELECT * FROM cameras WHERE status = 'online' AND rtsp_url != ''"
  );

  const hasFfmpeg = fs.existsSync(path.join(GO2RTC_DIR, 'ffmpeg.exe'));

  const streams = {};
  cameras.forEach(cam => {
    const streamName = `camera_${cam.id}`;
    // Force transcoding to H.264 for Ezviz cameras because they use H.265 natively
    if (hasFfmpeg && cam.ip && cam.ip.startsWith('192.168.33.')) {
      streams[streamName] = `ffmpeg:${cam.rtsp_url}#video=h264`;
    } else {
      streams[streamName] = cam.rtsp_url;
    }
  });

  const config = {
    api: {
      listen: `:${GO2RTC_API_PORT}`,
      origin: '*',
    },
    webrtc: {
      listen: `:${GO2RTC_WEBRTC_PORT}`,
    },
    streams: streams,
  };

  if (hasFfmpeg) {
    config.ffmpeg = {
      bin: path.join(GO2RTC_DIR, 'ffmpeg.exe')
    };
  }

  const yamlContent = YAML.stringify(config);
  fs.writeFileSync(GO2RTC_CONFIG, yamlContent, 'utf8');
  console.log(`📝 go2rtc config generated with ${cameras.length} stream(s)`);
  return config;
}

/**
 * Start go2rtc process.
 */
async function start() {
  if (!binaryExists()) {
    const downloaded = await downloadBinary();
    if (!downloaded) {
      console.warn('⚠️ go2rtc not available. Live streaming will not work.');
      console.warn('   Download from: https://github.com/AlexxIT/go2rtc/releases');
      return false;
    }
  }

  await generateConfig();

  // Kill existing process if any
  await stopProcess();

  console.log('🚀 Starting go2rtc...');
  go2rtcProcess = spawn(GO2RTC_BIN, ['-config', GO2RTC_CONFIG], {
    cwd: GO2RTC_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  go2rtcProcess.stdout.on('data', (data) => {
    const line = data.toString().trim();
    if (line) console.log(`[go2rtc] ${line}`);
  });

  go2rtcProcess.stderr.on('data', (data) => {
    const line = data.toString().trim();
    if (line) console.error(`[go2rtc ERR] ${line}`);
  });

  go2rtcProcess.on('exit', (code) => {
    console.log(`[go2rtc] Process exited with code ${code}`);
    go2rtcProcess = null;
  });

  go2rtcProcess.on('error', (err) => {
    console.error('[go2rtc] Process error:', err.message);
    go2rtcProcess = null;
  });

  // Wait a moment for it to start
  await new Promise(resolve => setTimeout(resolve, 2000));
  console.log('✅ go2rtc started');
  return true;
}

/**
 * Stop go2rtc process.
 */
async function stopProcess() {
  if (go2rtcProcess) {
    go2rtcProcess.kill('SIGTERM');
    go2rtcProcess = null;
    await new Promise(resolve => setTimeout(resolve, 1000));
    console.log('⏹️ go2rtc stopped');
  }
}

/**
 * Restart go2rtc (regenerate config and restart).
 */
async function restart() {
  await stopProcess();
  return await start();
}

/**
 * Add a stream to go2rtc via API (hot-reload without restart).
 */
async function addStream(cameraId, rtspUrl) {
  try {
    const streamName = `camera_${cameraId}`;
    const response = await fetch(
      `http://127.0.0.1:${GO2RTC_API_PORT}/api/streams?src=${encodeURIComponent(rtspUrl)}&name=${streamName}`,
      { method: 'PUT' }
    );
    return response.ok;
  } catch (err) {
    console.warn('⚠️ Could not add stream to go2rtc:', err.message);
    return false;
  }
}

/**
 * Check go2rtc health.
 */
async function healthCheck() {
  try {
    const response = await fetch(`http://127.0.0.1:${GO2RTC_API_PORT}/api`);
    return response.ok;
  } catch (err) {
    return false;
  }
}

/**
 * Get go2rtc API base URL (for frontend).
 */
function getApiUrl() {
  return `http://127.0.0.1:${GO2RTC_API_PORT}`;
}

module.exports = {
  start,
  stopProcess,
  restart,
  addStream,
  healthCheck,
  generateConfig,
  getApiUrl,
  downloadBinary,
  GO2RTC_API_PORT,
  GO2RTC_WEBRTC_PORT,
};
