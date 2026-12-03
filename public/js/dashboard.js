/**
 * WebMonitorCCTV — Dashboard Module
 * Handles camera grid, video streaming, and real-time updates.
 */
const Dashboard = {
  cameras: [],
  refreshInterval: null,
  currentLayout: 'auto',
  layoutIndex: 0,
  layouts: ['auto', 'layout-1', 'layout-2', 'layout-3', 'layout-4'],

  /**
   * Initialize the dashboard.
   */
  init() {
    this.setupEventListeners();
    this.loadCameras();

    // Refresh camera list every 15 seconds
    this.refreshInterval = setInterval(() => this.loadCameras(), 15000);

    // Check go2rtc health periodically
    setInterval(() => App.checkGo2rtcHealth(), 30000);
  },

  /**
   * Cleanup on logout.
   */
  cleanup() {
    if (this.refreshInterval) {
      clearInterval(this.refreshInterval);
      this.refreshInterval = null;
    }
    this.cameras = [];
    document.getElementById('camera-grid').innerHTML = '';
  },

  /**
   * Setup event listeners.
   */
  setupEventListeners() {
    // Logout
    document.getElementById('btn-logout').addEventListener('click', () => App.logout());

    // User dropdown toggle
    document.getElementById('user-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      document.getElementById('user-dropdown').classList.toggle('open');
    });

    // Close dropdown on outside click
    document.addEventListener('click', () => {
      document.getElementById('user-dropdown').classList.remove('open');
    });

    // Scan button
    document.getElementById('btn-scan').addEventListener('click', () => this.triggerScan());
    const manualScanBtn = document.getElementById('btn-manual-scan');
    if (manualScanBtn) manualScanBtn.addEventListener('click', () => this.triggerScan());

    // Layout toggle
    document.getElementById('btn-layout').addEventListener('click', () => this.toggleLayout());

    // Settings
    document.getElementById('btn-settings').addEventListener('click', () => {
      document.getElementById('user-dropdown').classList.remove('open');
      Settings.loadCameraCredentials();
      App.openModal('modal-settings');
    });

    // Users management
    document.getElementById('btn-users').addEventListener('click', () => {
      document.getElementById('user-dropdown').classList.remove('open');
      App.openModal('modal-users');
      Settings.loadUsers();
    });

    // Add camera
    document.getElementById('btn-add-camera').addEventListener('click', () => {
      document.getElementById('user-dropdown').classList.remove('open');
      App.openModal('modal-add-camera');
    });

    // Fullscreen close
    document.getElementById('fullscreen-close').addEventListener('click', () => this.closeFullscreen());

    // ESC key to close fullscreen
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.closeFullscreen();
    });
  },

  /**
   * Load cameras from API.
   */
  async loadCameras() {
    try {
      const cameras = await App.api('GET', '/api/cameras');
      this.cameras = cameras;
      this.renderGrid(cameras);
      this.updateStatusBar(cameras);
    } catch (err) {
      console.error('Failed to load cameras:', err);
    }
  },

  /**
   * Update the status bar counters.
   */
  updateStatusBar(cameras) {
    const online = cameras.filter(c => c.status === 'online').length;
    const offline = cameras.filter(c => c.status !== 'online').length;
    document.getElementById('cameras-online-count').textContent = online;
    document.getElementById('cameras-offline-count').textContent = offline;
  },

  /**
   * Render camera grid.
   */
  renderGrid(cameras) {
    const grid = document.getElementById('camera-grid');
    const emptyState = document.getElementById('empty-state');

    if (cameras.length === 0) {
      grid.style.display = 'none';
      emptyState.style.display = '';
      return;
    }

    grid.style.display = '';
    emptyState.style.display = 'none';

    // Check which cameras are already rendered
    const existingIds = new Set();
    grid.querySelectorAll('.camera-card').forEach(card => {
      existingIds.add(parseInt(card.dataset.cameraId));
    });

    const newIds = new Set(cameras.map(c => c.id));

    // Remove cards for cameras that no longer exist
    grid.querySelectorAll('.camera-card').forEach(card => {
      const id = parseInt(card.dataset.cameraId);
      if (!newIds.has(id)) card.remove();
    });

    // Add or update camera cards
    cameras.forEach((camera, index) => {
      let card = grid.querySelector(`.camera-card[data-camera-id="${camera.id}"]`);

      if (!card) {
        card = this.createCameraCard(camera, index);
        grid.appendChild(card);
        // Start video stream
        this.startStream(camera);
      } else {
        // Update status badge
        this.updateCameraStatus(card, camera);
      }
    });
  },

  /**
   * Create a camera card DOM element.
   */
  createCameraCard(camera, index) {
    const card = document.createElement('div');
    card.className = 'camera-card';
    card.dataset.cameraId = camera.id;
    card.style.animationDelay = `${index * 0.1}s`;

    const isOnline = camera.status === 'online';
    const isAdmin = App.isAdmin();
    const hasPTZ = camera.ptz_supported && isAdmin;

    card.innerHTML = `
      <div class="camera-video-wrapper" id="video-wrapper-${camera.id}">
        <div class="loading-stream" id="loading-${camera.id}">
          <div class="loading-spinner"></div>
          <span class="loading-text">Connecting...</span>
        </div>
        ${isOnline ? `<div class="live-badge"><span class="live-dot"></span>LIVE</div>` : ''}
        <span class="camera-status-badge ${isOnline ? 'online' : 'offline'}">
          ${isOnline ? 'Online' : 'Offline'}
        </span>
        <div class="camera-actions">
          <button class="cam-action-btn" title="Fullscreen" onclick="Dashboard.openFullscreen(${camera.id})">
            <span class="material-icons-round">fullscreen</span>
          </button>
          ${hasPTZ ? `
            <button class="cam-action-btn" title="PTZ Control" onclick="PTZControl.open(${camera.id}, '${this.escapeHtml(camera.name)}')">
              <span class="material-icons-round">control_camera</span>
            </button>
          ` : ''}
          ${isAdmin ? `
            <button class="cam-action-btn" title="Edit Credentials" onclick="Settings.openEditCamera(${camera.id})">
              <span class="material-icons-round">edit</span>
            </button>
            <button class="cam-action-btn" title="Delete" onclick="Dashboard.deleteCamera(${camera.id})">
              <span class="material-icons-round">delete</span>
            </button>
          ` : ''}
        </div>
      </div>
      <div class="camera-info">
        <div class="camera-info-left">
          <span class="camera-name">${this.escapeHtml(camera.name)}</span>
          <span class="camera-detail">${camera.ip} • ${camera.manufacturer || 'Unknown'}</span>
        </div>
        <div class="camera-info-right">
          ${camera.ptz_supported ? `
            <span class="ptz-badge">
              <span class="material-icons-round">control_camera</span>
              PTZ
            </span>
          ` : ''}
        </div>
      </div>
    `;

    // Double-click for fullscreen
    card.querySelector('.camera-video-wrapper').addEventListener('dblclick', () => {
      this.openFullscreen(camera.id);
    });

    return card;
  },

  /**
   * Update camera status badge and metadata.
   */
  updateCameraStatus(card, camera) {
    const badge = card.querySelector('.camera-status-badge');
    if (badge) {
      badge.className = `camera-status-badge ${camera.status === 'online' ? 'online' : 'offline'}`;
      badge.textContent = camera.status === 'online' ? 'Online' : 'Offline';
    }
    const nameEl = card.querySelector('.camera-name');
    if (nameEl) nameEl.textContent = camera.name;
    const detailEl = card.querySelector('.camera-detail');
    if (detailEl) detailEl.textContent = `${camera.ip} • ${camera.manufacturer || 'Unknown'}`;
  },

  /**
   * Stop and remove active stream media element for a camera.
   */
  stopStream(cameraId) {
    const mediaEl = document.getElementById(`video-${cameraId}`);
    if (mediaEl) {
      if (mediaEl._pc) {
        try { mediaEl._pc.close(); } catch (e) { /* ignore */ }
      }
      if (mediaEl._ws) {
        try { mediaEl._ws.close(); } catch (e) { /* ignore */ }
      }
      mediaEl.remove();
    }
    const loading = document.getElementById(`loading-${cameraId}`);
    if (loading) loading.style.display = 'flex';
  },

  /**
   * Restart stream(s) after camera credentials or RTSP URL change.
   */
  restartStreamsAfterEdit(cameraId, ip, applyToSameIp) {
    const targets = applyToSameIp
      ? this.cameras.filter(c => c.ip === ip)
      : this.cameras.filter(c => c.id === cameraId);

    targets.forEach(cam => this.stopStream(cam.id));
    setTimeout(() => {
      targets.forEach(cam => this.startStream(cam));
    }, 1000);
  },

  /**
   * Start video stream for a camera via go2rtc.
   */
  startStream(camera) {
    if (camera.status !== 'online') return;

    const wrapper = document.getElementById(`video-wrapper-${camera.id}`);
    if (!wrapper) return;

    const streamName = `camera_${camera.id}`;
    const go2rtcPort = App.go2rtcInfo ? App.go2rtcInfo.apiPort : 1984;
    const go2rtcHost = window.location.hostname;

    // Try WebRTC first, then fallback to MSE, then to iframe
    this.tryWebRTC(camera.id, go2rtcHost, go2rtcPort, streamName)
      .catch(() => {
        console.warn(`WebRTC failed for camera ${camera.id}, trying MSE...`);
        return this.tryMSE(camera.id, go2rtcHost, go2rtcPort, streamName);
      })
      .catch(() => {
        console.warn(`MSE failed for camera ${camera.id}, using iframe fallback...`);
        this.useIframeFallback(camera.id, go2rtcHost, go2rtcPort, streamName);
      });
  },

  /**
   * Try WebRTC streaming.
   */
  async tryWebRTC(cameraId, host, port, streamName) {
    const wrapper = document.getElementById(`video-wrapper-${cameraId}`);
    const loading = document.getElementById(`loading-${cameraId}`);

    const video = document.createElement('video');
    video.autoplay = true;
    video.playsInline = true;
    video.muted = true;
    video.id = `video-${cameraId}`;
    video.style.background = '#000';

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });

    pc.ontrack = (event) => {
      video.srcObject = event.streams[0];
      if (loading) loading.style.display = 'none';
      wrapper.appendChild(video);
    };

    pc.addTransceiver('video', { direction: 'recvonly' });
    pc.addTransceiver('audio', { direction: 'recvonly' });

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    const response = await fetch(`http://${host}:${port}/api/webrtc?src=${streamName}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/sdp' },
      body: offer.sdp,
    });

    if (!response.ok) throw new Error('WebRTC handshake failed');

    const answer = await response.text();
    await pc.setRemoteDescription(new RTCSessionDescription({
      type: 'answer',
      sdp: answer,
    }));

    // Store connection for cleanup
    video._pc = pc;
    return pc;
  },

  /**
   * Try MSE streaming.
   */
  async tryMSE(cameraId, host, port, streamName) {
    const wrapper = document.getElementById(`video-wrapper-${cameraId}`);
    const loading = document.getElementById(`loading-${cameraId}`);

    return new Promise((resolve, reject) => {
      const video = document.createElement('video');
      video.autoplay = true;
      video.playsInline = true;
      video.muted = true;
      video.id = `video-${cameraId}`;
      video.style.background = '#000';

      const ws = new WebSocket(`ws://${host}:${port}/api/ws?src=${streamName}`);
      ws.binaryType = 'arraybuffer';

      let mediaSource = null;
      let sourceBuffer = null;
      let queue = [];

      ws.onopen = () => {
        mediaSource = new MediaSource();
        video.src = URL.createObjectURL(mediaSource);

        mediaSource.addEventListener('sourceopen', () => {
          try {
            sourceBuffer = mediaSource.addSourceBuffer('video/mp4; codecs="avc1.640029"');
            sourceBuffer.mode = 'segments';
            sourceBuffer.addEventListener('updateend', () => {
              if (queue.length > 0 && !sourceBuffer.updating) {
                sourceBuffer.appendBuffer(queue.shift());
              }
            });
          } catch (e) {
            reject(e);
          }
        });

        if (loading) loading.style.display = 'none';
        wrapper.appendChild(video);
        resolve();
      };

      ws.onmessage = (event) => {
        if (sourceBuffer && !sourceBuffer.updating) {
          try {
            sourceBuffer.appendBuffer(new Uint8Array(event.data));
          } catch (e) {
            // Buffer full, skip frame
          }
        } else {
          queue.push(new Uint8Array(event.data));
          // Keep queue manageable
          if (queue.length > 10) queue.shift();
        }
      };

      ws.onerror = () => reject(new Error('MSE WebSocket error'));
      ws.onclose = () => {};

      video._ws = ws;

      setTimeout(() => {
        if (!video.parentElement) reject(new Error('MSE timeout'));
      }, 10000);
    });
  },

  /**
   * Use iframe fallback to go2rtc built-in player.
   */
  useIframeFallback(cameraId, host, port, streamName) {
    const wrapper = document.getElementById(`video-wrapper-${cameraId}`);
    const loading = document.getElementById(`loading-${cameraId}`);

    const iframe = document.createElement('iframe');
    iframe.src = `http://${host}:${port}/stream.html?src=${streamName}`;
    iframe.id = `video-${cameraId}`;
    iframe.style.border = 'none';
    iframe.allow = 'autoplay';
    iframe.loading = 'lazy';

    if (loading) loading.style.display = 'none';
    wrapper.appendChild(iframe);
  },

  /**
   * Open fullscreen view for a camera.
   */
  openFullscreen(cameraId) {
    const camera = this.cameras.find(c => c.id === cameraId);
    if (!camera) return;

    const overlay = document.getElementById('fullscreen-overlay');
    const nameEl = document.getElementById('fullscreen-name');
    const videoContainer = document.getElementById('fullscreen-video');

    nameEl.textContent = camera.name;
    videoContainer.innerHTML = '';

    // Clone or create new video element
    const go2rtcPort = App.go2rtcInfo ? App.go2rtcInfo.apiPort : 1984;
    const host = window.location.hostname;
    const streamName = `camera_${camera.id}`;

    const iframe = document.createElement('iframe');
    iframe.src = `http://${host}:${go2rtcPort}/stream.html?src=${streamName}`;
    iframe.style.border = 'none';
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.allow = 'autoplay';
    videoContainer.appendChild(iframe);

    overlay.style.display = 'flex';
  },

  /**
   * Close fullscreen view.
   */
  closeFullscreen() {
    const overlay = document.getElementById('fullscreen-overlay');
    const videoContainer = document.getElementById('fullscreen-video');
    videoContainer.innerHTML = '';
    overlay.style.display = 'none';
  },

  /**
   * Trigger network scan.
   */
  async triggerScan() {
    const btn = document.getElementById('btn-scan');
    btn.classList.add('scanning');

    try {
      await App.api('POST', '/api/cameras/scan');
      App.toast('Network scan started. New cameras will appear shortly.', 'info');

      // Refresh after a delay
      setTimeout(() => this.loadCameras(), 8000);
    } catch (err) {
      App.toast(err.message, 'error');
    } finally {
      setTimeout(() => btn.classList.remove('scanning'), 3000);
    }
  },

  /**
   * Delete a camera.
   */
  async deleteCamera(cameraId) {
    if (!confirm('Are you sure you want to remove this camera?')) return;

    try {
      await App.api('DELETE', `/api/cameras/${cameraId}`);
      App.toast('Camera removed.', 'success');
      this.loadCameras();
    } catch (err) {
      App.toast(err.message, 'error');
    }
  },

  /**
   * Toggle grid layout.
   */
  toggleLayout() {
    this.layoutIndex = (this.layoutIndex + 1) % this.layouts.length;
    const layout = this.layouts[this.layoutIndex];
    const grid = document.getElementById('camera-grid');

    // Remove all layout classes
    this.layouts.forEach(l => {
      if (l !== 'auto') grid.classList.remove(l);
    });

    if (layout !== 'auto') {
      grid.classList.add(layout);
    }

    const labels = { auto: 'Auto', 'layout-1': '1 Column', 'layout-2': '2 Columns', 'layout-3': '3 Columns', 'layout-4': '4 Columns' };
    App.toast(`Layout: ${labels[layout]}`, 'info');
  },

  /**
   * Escape HTML characters.
   */
  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  },
};
