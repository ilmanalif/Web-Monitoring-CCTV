const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const { initDatabase } = require('./database/init');
const { startAutoDiscovery } = require('./services/onvif-discovery');
const go2rtcManager = require('./services/go2rtc-manager');

const authRoutes = require('./routes/auth');
const cameraRoutes = require('./routes/cameras');

const app = express();
const PORT = parseInt(process.env.PORT || '3000');

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve static files
app.use(express.static(path.join(__dirname, '..', 'public')));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/cameras', cameraRoutes);

// go2rtc proxy info endpoint
app.get('/api/go2rtc/info', (req, res) => {
  res.json({
    apiPort: go2rtcManager.GO2RTC_API_PORT,
    webrtcPort: go2rtcManager.GO2RTC_WEBRTC_PORT,
    apiUrl: go2rtcManager.getApiUrl(),
  });
});

// go2rtc health check
app.get('/api/go2rtc/health', async (req, res) => {
  const healthy = await go2rtcManager.healthCheck();
  res.json({ healthy });
});

// Restart go2rtc (admin endpoint, we skip auth for simplicity on this internal route)
app.post('/api/go2rtc/restart', async (req, res) => {
  try {
    await go2rtcManager.restart();
    res.json({ message: 'go2rtc restarted successfully.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// SPA fallback - serve index.html for any non-API route
app.get('*', (req, res) => {
  if (!req.path.startsWith('/api')) {
    res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
  }
});

// Start the server
async function startServer() {
  try {
    console.log('');
    console.log('╔══════════════════════════════════════╗');
    console.log('║     WebMonitorCCTV - Starting...     ║');
    console.log('╚══════════════════════════════════════╝');
    console.log('');

    // Initialize database
    console.log('📦 Initializing database...');
    await initDatabase();

    // Start go2rtc
    console.log('🎥 Starting go2rtc media server...');
    const go2rtcReady = await go2rtcManager.start();
    if (!go2rtcReady) {
      console.warn('⚠️ go2rtc not started. Streaming may not work.');
      console.warn('   Download go2rtc.exe from: https://github.com/AlexxIT/go2rtc/releases');
      console.warn(`   Place it in: ${path.join(__dirname, '..')}`);
    }

    // Start ONVIF auto-discovery
    console.log('🔍 Starting ONVIF auto-discovery...');
    startAutoDiscovery(60000);

    // Start Express server
    app.listen(PORT, () => {
      console.log('');
      console.log('╔══════════════════════════════════════╗');
      console.log(`║  🌐 Server running on port ${PORT}       ║`);
      console.log('╠══════════════════════════════════════╣');
      console.log(`║  📺 Dashboard: http://localhost:${PORT}  ║`);
      console.log(`║  🔌 go2rtc:    http://localhost:${go2rtcManager.GO2RTC_API_PORT}  ║`);
      console.log('╚══════════════════════════════════════╝');
      console.log('');
    });
  } catch (err) {
    console.error('❌ Failed to start server:', err);
    process.exit(1);
  }
}

// Graceful shutdown
process.on('SIGTERM', async () => {
  console.log('Shutting down...');
  await go2rtcManager.stopProcess();
  process.exit(0);
});

process.on('SIGINT', async () => {
  console.log('\nShutting down...');
  await go2rtcManager.stopProcess();
  process.exit(0);
});

startServer();

// force restart nodemon

// final restart

// Update from ezviz script
// Clean restart
// Transcode trigger
// Clean restart
// Fix ffmpeg path
// Restart nodemon
// Clean restart