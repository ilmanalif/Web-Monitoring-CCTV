/**
 * WebMonitorCCTV — Settings Module
 * Handles user management, camera management, and settings forms.
 */
const Settings = {
  /**
   * Initialize settings module.
   */
  init() {
    // Change password form
    document.getElementById('form-change-password').addEventListener('submit', (e) => this.handleChangePassword(e));

    // Add user form
    document.getElementById('form-add-user').addEventListener('submit', (e) => this.handleAddUser(e));

    // Add camera form
    document.getElementById('form-add-camera').addEventListener('submit', (e) => this.handleAddCamera(e));

    // Edit camera credentials form
    document.getElementById('form-edit-camera').addEventListener('submit', (e) => this.handleEditCamera(e));

    // Password visibility toggle in edit modal
    document.getElementById('edit-cam-pass-toggle').addEventListener('click', () => {
      const input = document.getElementById('edit-cam-pass');
      const icon = document.querySelector('#edit-cam-pass-toggle .material-icons-round');
      if (input.type === 'password') {
        input.type = 'text';
        icon.textContent = 'visibility_off';
      } else {
        input.type = 'password';
        icon.textContent = 'visibility';
      }
    });
  },

  /**
   * Handle change password.
   */
  async handleChangePassword(e) {
    e.preventDefault();

    const currentPass = document.getElementById('settings-current-pass').value;
    const newPass = document.getElementById('settings-new-pass').value;
    const confirmPass = document.getElementById('settings-confirm-pass').value;

    if (newPass !== confirmPass) {
      App.toast('New passwords do not match.', 'error');
      return;
    }

    if (newPass.length < 4) {
      App.toast('Password must be at least 4 characters.', 'error');
      return;
    }

    try {
      await App.api('PUT', '/api/auth/change-password', {
        currentPassword: currentPass,
        newPassword: newPass,
      });
      App.toast('Password changed successfully.', 'success');
      e.target.reset();
      App.closeModal('modal-settings');
    } catch (err) {
      App.toast(err.message, 'error');
    }
  },

  /**
   * Load and display users list.
   */
  async loadUsers() {
    try {
      const users = await App.api('GET', '/api/auth/users');
      this.renderUsers(users);
    } catch (err) {
      App.toast('Failed to load users.', 'error');
    }
  },

  /**
   * Render users list.
   */
  renderUsers(users) {
    const container = document.getElementById('user-list');
    container.innerHTML = '';

    users.forEach(user => {
      const row = document.createElement('div');
      row.className = 'user-row';
      row.innerHTML = `
        <div class="user-row-info">
          <div class="user-row-avatar">${(user.display_name || user.username)[0].toUpperCase()}</div>
          <div>
            <div class="user-row-name">${user.display_name || user.username}</div>
            <div class="user-row-role">@${user.username}</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px">
          <span class="role-badge ${user.role}">${user.role}</span>
          ${user.id !== App.user.id ? `
            <button class="btn-danger" onclick="Settings.deleteUser(${user.id}, '${user.username}')">
              <span class="material-icons-round" style="font-size:16px">delete</span>
            </button>
          ` : '<span style="color:var(--text-dim);font-size:0.75rem">You</span>'}
        </div>
      `;
      container.appendChild(row);
    });
  },

  /**
   * Handle add user.
   */
  async handleAddUser(e) {
    e.preventDefault();

    const username = document.getElementById('new-user-name').value.trim();
    const password = document.getElementById('new-user-pass').value;
    const role = document.getElementById('new-user-role').value;

    if (!username || !password) {
      App.toast('Username and password are required.', 'error');
      return;
    }

    try {
      await App.api('POST', '/api/auth/register', {
        username,
        password,
        displayName: username,
        role,
      });
      App.toast(`User "${username}" created.`, 'success');
      e.target.reset();
      this.loadUsers();
    } catch (err) {
      App.toast(err.message, 'error');
    }
  },

  /**
   * Delete a user.
   */
  async deleteUser(userId, username) {
    if (!confirm(`Delete user "${username}"?`)) return;

    try {
      await App.api('DELETE', `/api/auth/users/${userId}`);
      App.toast(`User "${username}" deleted.`, 'success');
      this.loadUsers();
    } catch (err) {
      App.toast(err.message, 'error');
    }
  },

  /**
   * Handle add camera.
   */
  async handleAddCamera(e) {
    e.preventDefault();

    const name = document.getElementById('add-cam-name').value.trim();
    const ip = document.getElementById('add-cam-ip').value.trim();
    const port = parseInt(document.getElementById('add-cam-port').value) || 80;
    const username = document.getElementById('add-cam-user').value.trim();
    const password = document.getElementById('add-cam-pass').value;
    const rtspUrl = document.getElementById('add-cam-rtsp').value.trim();

    if (!ip) {
      App.toast('IP address is required.', 'error');
      return;
    }

    try {
      await App.api('POST', '/api/cameras/add', {
        name: name || 'Camera',
        ip,
        port,
        username,
        password,
        rtspUrl,
      });
      App.toast('Camera added successfully.', 'success');
      e.target.reset();
      App.closeModal('modal-add-camera');

      // Restart go2rtc to pick up new stream
      try {
        await App.api('POST', '/api/go2rtc/restart');
      } catch (e) { /* ignore */ }

      Dashboard.loadCameras();
    } catch (err) {
      App.toast(err.message, 'error');
    }
  },

  /**
   * Load detected cameras/NVRs into the Settings credentials list.
   */
  async loadCameraCredentials() {
    const section = document.getElementById('settings-cameras-section');
    const container = document.getElementById('settings-camera-list');
    if (!section || !container) return;

    if (!App.isAdmin()) {
      section.style.display = 'none';
      return;
    }

    section.style.display = '';
    container.innerHTML = '<div style="color:var(--text-muted);font-size:0.85rem">Loading cameras...</div>';

    try {
      const cameras = await App.api('GET', '/api/cameras');
      this.renderCameraCredentials(cameras);
    } catch (err) {
      container.innerHTML = `<div style="color:#fb7185;font-size:0.85rem">${Dashboard.escapeHtml(err.message)}</div>`;
    }
  },

  /**
   * Render camera & NVR credentials list grouped by IP.
   */
  renderCameraCredentials(cameras) {
    const container = document.getElementById('settings-camera-list');
    container.innerHTML = '';

    if (!cameras || cameras.length === 0) {
      container.innerHTML = '<div style="color:var(--text-muted);font-size:0.85rem">Belum ada kamera terdeteksi. Klik ikon Scan terlebih dahulu.</div>';
      return;
    }

    const groups = new Map();
    cameras.forEach(cam => {
      const key = cam.ip || `cam_${cam.id}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(cam);
    });

    groups.forEach((group, ip) => {
      const isNvrGroup = group.length > 1;
      const primary = group[0];
      const allHavePass = group.every(c => Boolean(c.has_password));
      const userLabel = primary.onvif_username || 'admin';
      const title = isNvrGroup
        ? `NVR ${ip} (${group.length} channels)`
        : primary.name;
      const subtitle = isNvrGroup
        ? `User: ${userLabel} • ${group.map(c => c.name).slice(0, 2).join(', ')}${group.length > 2 ? ', ...' : ''}`
        : `${ip} • User: ${userLabel} • ${primary.manufacturer || 'Unknown'}`;

      const row = document.createElement('div');
      row.className = 'user-row';
      row.innerHTML = `
        <div class="user-row-info">
          <div class="user-row-avatar">
            <span class="material-icons-round" style="font-size:18px">${isNvrGroup ? 'dns' : 'videocam'}</span>
          </div>
          <div>
            <div class="user-row-name">${Dashboard.escapeHtml(title)}</div>
            <div class="user-row-role" style="text-transform:none">${Dashboard.escapeHtml(subtitle)}</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px">
          <span class="cred-badge ${allHavePass ? 'ok' : 'missing'}">
            ${allHavePass ? 'Password Set' : 'No Password'}
          </span>
          <button type="button" class="btn-edit-sm" onclick="Settings.openEditCamera(${primary.id}, ${isNvrGroup})">
            <span class="material-icons-round">edit</span>
            Edit
          </button>
        </div>
      `;
      container.appendChild(row);
    });
  },

  /**
   * Open the Edit Camera / Credentials modal.
   */
  async openEditCamera(cameraId, forceApplyIp = null) {
    try {
      const cam = await App.api('GET', `/api/cameras/${cameraId}`);

      document.getElementById('edit-cam-id').value = cam.id;
      document.getElementById('edit-cam-name').value = cam.name || '';
      document.getElementById('edit-cam-ip').value = cam.ip || '';
      document.getElementById('edit-cam-port').value = cam.onvif_port || 80;
      document.getElementById('edit-cam-user').value = cam.onvif_username || '';
      document.getElementById('edit-cam-pass').value = cam.onvif_password || '';
      document.getElementById('edit-cam-pass').type = 'password';
      document.querySelector('#edit-cam-pass-toggle .material-icons-round').textContent = 'visibility';
      document.getElementById('edit-cam-rtsp').value = cam.rtsp_url || '';

      const sameIpCount = Dashboard.cameras.filter(c => c.ip === cam.ip).length;
      const applyGroup = document.getElementById('edit-cam-apply-ip-group');
      const applyCheck = document.getElementById('edit-cam-apply-ip');
      const applyLabel = document.getElementById('edit-cam-apply-ip-label');

      if (sameIpCount > 1) {
        applyGroup.style.display = '';
        applyCheck.checked = forceApplyIp !== null ? forceApplyIp : true;
        applyLabel.textContent = `Terapkan username & password ke semua ${sameIpCount} channel pada IP ${cam.ip}`;
      } else {
        applyGroup.style.display = 'none';
        applyCheck.checked = false;
      }

      App.openModal('modal-edit-camera');
    } catch (err) {
      App.toast(err.message || 'Failed to load camera details.', 'error');
    }
  },

  /**
   * Handle edit camera / credentials form submit.
   */
  async handleEditCamera(e) {
    e.preventDefault();

    const id = parseInt(document.getElementById('edit-cam-id').value);
    const ip = document.getElementById('edit-cam-ip').value.trim();
    const name = document.getElementById('edit-cam-name').value.trim();
    const port = parseInt(document.getElementById('edit-cam-port').value) || 80;
    const username = document.getElementById('edit-cam-user').value.trim();
    const password = document.getElementById('edit-cam-pass').value;
    const rtspUrl = document.getElementById('edit-cam-rtsp').value.trim();
    const applyToSameIp = document.getElementById('edit-cam-apply-ip').checked;

    try {
      const res = await App.api('PUT', `/api/cameras/${id}`, {
        name,
        onvif_port: port,
        onvif_username: username,
        onvif_password: password,
        rtsp_url: rtspUrl,
        applyToSameIp,
      });

      App.toast(res.message || 'Credentials updated.', 'success');
      App.closeModal('modal-edit-camera');

      await Dashboard.loadCameras();
      Dashboard.restartStreamsAfterEdit(id, ip, applyToSameIp);
      if (document.getElementById('modal-settings').style.display !== 'none') {
        this.loadCameraCredentials();
      }
    } catch (err) {
      App.toast(err.message, 'error');
    }
  },
};

// Initialize settings module
document.addEventListener('DOMContentLoaded', () => Settings.init());
