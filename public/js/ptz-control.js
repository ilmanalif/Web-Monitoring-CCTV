/**
 * WebMonitorCCTV — PTZ Control Module
 * Handles PTZ joystick, zoom, and preset controls.
 */
const PTZControl = {
  currentCameraId: null,
  isMoving: false,
  moveTimeout: null,

  /**
   * Open PTZ controls for a camera.
   */
  open(cameraId, cameraName) {
    if (!App.isAdmin()) {
      App.toast('PTZ control requires admin access.', 'warning');
      return;
    }

    this.currentCameraId = cameraId;
    document.getElementById('ptz-cam-name').textContent = cameraName;
    document.getElementById('ptz-overlay').style.display = 'block';

    this.setupControls();
    this.loadPresets();
  },

  /**
   * Close PTZ controls.
   */
  close() {
    this.stop();
    this.currentCameraId = null;
    document.getElementById('ptz-overlay').style.display = 'none';
  },

  /**
   * Setup all PTZ control event listeners.
   */
  setupControls() {
    // Close button
    document.getElementById('ptz-close').onclick = () => this.close();

    // Direction buttons
    document.querySelectorAll('.ptz-dir').forEach(btn => {
      const dir = btn.dataset.dir;

      // Mouse events
      btn.onmousedown = (e) => {
        e.preventDefault();
        this.startMove(dir);
      };
      btn.onmouseup = () => this.stop();
      btn.onmouseleave = () => this.stop();

      // Touch events
      btn.ontouchstart = (e) => {
        e.preventDefault();
        this.startMove(dir);
      };
      btn.ontouchend = () => this.stop();
    });

    // Zoom buttons
    document.getElementById('ptz-zoom-in').onmousedown = () => this.startZoom(0.5);
    document.getElementById('ptz-zoom-in').onmouseup = () => this.stop();
    document.getElementById('ptz-zoom-in').onmouseleave = () => this.stop();
    document.getElementById('ptz-zoom-in').ontouchstart = (e) => { e.preventDefault(); this.startZoom(0.5); };
    document.getElementById('ptz-zoom-in').ontouchend = () => this.stop();

    document.getElementById('ptz-zoom-out').onmousedown = () => this.startZoom(-0.5);
    document.getElementById('ptz-zoom-out').onmouseup = () => this.stop();
    document.getElementById('ptz-zoom-out').onmouseleave = () => this.stop();
    document.getElementById('ptz-zoom-out').ontouchstart = (e) => { e.preventDefault(); this.startZoom(-0.5); };
    document.getElementById('ptz-zoom-out').ontouchend = () => this.stop();

    // Zoom slider
    const slider = document.getElementById('ptz-zoom-slider');
    slider.oninput = () => {
      const val = parseFloat(slider.value);
      if (Math.abs(val) > 0.05) {
        this.sendMove(0, 0, val);
      } else {
        this.stop();
      }
    };
    slider.onchange = () => {
      slider.value = 0;
      this.stop();
    };

    // Home button
    document.getElementById('ptz-home').onclick = () => this.gotoHome();

    // Make joystick knob draggable
    this.setupJoystickDrag();
  },

  /**
   * Setup joystick knob drag behavior.
   */
  setupJoystickDrag() {
    const knob = document.getElementById('joystick-knob');
    const joystick = document.getElementById('ptz-joystick');
    let isDragging = false;
    const maxDistance = 50;

    const handleMove = (clientX, clientY) => {
      if (!isDragging) return;

      const rect = joystick.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;

      let dx = clientX - centerX;
      let dy = clientY - centerY;

      // Clamp to max distance
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > maxDistance) {
        dx = (dx / dist) * maxDistance;
        dy = (dy / dist) * maxDistance;
      }

      knob.style.transform = `translate(${dx}px, ${dy}px)`;

      // Normalize to -1...1
      const nx = dx / maxDistance;
      const ny = -dy / maxDistance; // Invert Y

      if (dist > 10) {
        this.sendMove(nx, ny, 0);
      }
    };

    const handleEnd = () => {
      isDragging = false;
      knob.style.transform = '';
      this.stop();
    };

    // Mouse events
    knob.addEventListener('mousedown', (e) => {
      e.preventDefault();
      isDragging = true;
    });
    document.addEventListener('mousemove', (e) => handleMove(e.clientX, e.clientY));
    document.addEventListener('mouseup', handleEnd);

    // Touch events
    knob.addEventListener('touchstart', (e) => {
      e.preventDefault();
      isDragging = true;
    });
    document.addEventListener('touchmove', (e) => {
      if (isDragging && e.touches.length > 0) {
        handleMove(e.touches[0].clientX, e.touches[0].clientY);
      }
    });
    document.addEventListener('touchend', handleEnd);
  },

  /**
   * Start continuous move in a direction.
   */
  startMove(direction) {
    const speeds = {
      up: { x: 0, y: 0.5 },
      down: { x: 0, y: -0.5 },
      left: { x: -0.5, y: 0 },
      right: { x: 0.5, y: 0 },
    };

    const speed = speeds[direction];
    if (speed) {
      this.sendMove(speed.x, speed.y, 0);
    }
  },

  /**
   * Start zoom.
   */
  startZoom(zoomSpeed) {
    this.sendMove(0, 0, zoomSpeed);
  },

  /**
   * Send PTZ move command.
   */
  async sendMove(x, y, zoom) {
    if (!this.currentCameraId) return;

    // Throttle: don't send more than 5 commands per second
    if (this.moveTimeout) return;
    this.moveTimeout = setTimeout(() => { this.moveTimeout = null; }, 200);

    try {
      await App.api('POST', `/api/cameras/${this.currentCameraId}/ptz`, {
        action: 'move',
        x, y, zoom,
      });
      this.isMoving = true;
    } catch (err) {
      console.error('PTZ move error:', err);
    }
  },

  /**
   * Stop PTZ movement.
   */
  async stop() {
    if (!this.currentCameraId || !this.isMoving) return;

    try {
      await App.api('POST', `/api/cameras/${this.currentCameraId}/ptz`, {
        action: 'stop',
      });
      this.isMoving = false;
    } catch (err) {
      console.error('PTZ stop error:', err);
    }
  },

  /**
   * Go to home position.
   */
  async gotoHome() {
    if (!this.currentCameraId) return;

    try {
      await App.api('POST', `/api/cameras/${this.currentCameraId}/ptz`, {
        action: 'home',
      });
      App.toast('PTZ moved to home position.', 'success');
    } catch (err) {
      App.toast(`PTZ error: ${err.message}`, 'error');
    }
  },

  /**
   * Load PTZ presets.
   */
  async loadPresets() {
    if (!this.currentCameraId) return;

    try {
      const presets = await App.api('GET', `/api/cameras/${this.currentCameraId}/presets`);
      this.renderPresets(presets);
    } catch (err) {
      // Camera may not support presets
      console.warn('Could not load presets:', err.message);
    }
  },

  /**
   * Render preset buttons.
   */
  renderPresets(presets) {
    const container = document.getElementById('ptz-presets');
    // Keep the home button
    container.innerHTML = `
      <button class="ptz-preset-btn" id="ptz-home" onclick="PTZControl.gotoHome()">
        <span class="material-icons-round">home</span>
        Home
      </button>
    `;

    if (Array.isArray(presets)) {
      presets.forEach(preset => {
        const token = preset.token || preset.$?.token || '';
        const name = preset.name || preset.$?.Name || `Preset ${token}`;
        const btn = document.createElement('button');
        btn.className = 'ptz-preset-btn';
        btn.innerHTML = `<span class="material-icons-round">bookmark</span> ${name}`;
        btn.onclick = () => this.gotoPreset(token);
        container.appendChild(btn);
      });
    }
  },

  /**
   * Go to a specific preset.
   */
  async gotoPreset(presetToken) {
    if (!this.currentCameraId) return;

    try {
      await App.api('POST', `/api/cameras/${this.currentCameraId}/presets/goto`, {
        presetToken,
      });
      App.toast('Moved to preset.', 'success');
    } catch (err) {
      App.toast(`Error: ${err.message}`, 'error');
    }
  },
};
