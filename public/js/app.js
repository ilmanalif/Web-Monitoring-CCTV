/**
 * WebMonitorCCTV — Core Application Module
 * Handles routing, API calls, auth state, and utility functions.
 */
const App = {
  // API base URL
  apiUrl: '',

  // Current user state
  user: null,
  token: null,

  // go2rtc info
  go2rtcInfo: null,

  /**
   * Initialize the application.
   */
  init() {
    this.apiUrl = window.location.origin;
    this.token = localStorage.getItem('wmc_token');

    if (this.token) {
      this.validateToken();
    } else {
      this.showPage('login');
    }

    // Setup modal close buttons
    document.querySelectorAll('.modal-close').forEach(btn => {
      btn.addEventListener('click', () => {
        const modalId = btn.dataset.close;
        if (modalId) this.closeModal(modalId);
      });
    });

    // Close modals on overlay click
    document.querySelectorAll('.modal-overlay').forEach(overlay => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.style.display = 'none';
      });
    });
  },

  /**
   * Validate stored token.
   */
  async validateToken() {
    try {
      const data = await this.api('GET', '/api/auth/me');
      this.user = data;
      this.onLoginSuccess();
    } catch (err) {
      this.logout();
    }
  },

  /**
   * Handle successful login.
   */
  onLoginSuccess() {
    this.showPage('dashboard');
    this.updateUserUI();
    this.fetchGo2rtcInfo();
    Dashboard.init();
  },

  /**
   * Update user info in the UI.
   */
  updateUserUI() {
    if (!this.user) return;

    const avatar = this.user.displayName ? this.user.displayName[0].toUpperCase() : 'U';
    document.getElementById('user-avatar').textContent = avatar;
    document.getElementById('user-name').textContent = this.user.displayName || this.user.username;
    document.getElementById('dropdown-role').textContent =
      this.user.role === 'admin' ? 'Administrator' : 'Viewer';

    // Show/hide admin-only items
    const isAdmin = this.user.role === 'admin';
    document.getElementById('btn-users').style.display = isAdmin ? '' : 'none';
    document.getElementById('btn-add-camera').style.display = isAdmin ? '' : 'none';
  },

  /**
   * Fetch go2rtc connection info.
   */
  async fetchGo2rtcInfo() {
    try {
      this.go2rtcInfo = await this.api('GET', '/api/go2rtc/info');
      this.checkGo2rtcHealth();
    } catch (err) {
      console.warn('Could not fetch go2rtc info');
    }
  },

  /**
   * Check go2rtc health and update status indicator.
   */
  async checkGo2rtcHealth() {
    try {
      const data = await this.api('GET', '/api/go2rtc/health');
      const statusEl = document.getElementById('go2rtc-status');
      const dot = statusEl.querySelector('.status-dot');
      dot.className = 'status-dot ' + (data.healthy ? 'online' : 'offline');
    } catch (err) {
      // ignore
    }
  },

  /**
   * Show a specific page.
   */
  showPage(pageName) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    const page = document.getElementById(`page-${pageName}`);
    if (page) page.classList.add('active');
  },

  /**
   * Make an API call.
   */
  async api(method, endpoint, body = null) {
    const options = {
      method,
      headers: {
        'Content-Type': 'application/json',
      },
    };

    if (this.token) {
      options.headers['Authorization'] = `Bearer ${this.token}`;
    }

    if (body) {
      options.body = JSON.stringify(body);
    }

    const response = await fetch(`${this.apiUrl}${endpoint}`, options);
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'API request failed');
    }

    return data;
  },

  /**
   * Logout user.
   */
  logout() {
    this.token = null;
    this.user = null;
    localStorage.removeItem('wmc_token');
    this.showPage('login');
    Dashboard.cleanup();
  },

  /**
   * Open a modal.
   */
  openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.style.display = 'flex';
  },

  /**
   * Close a modal.
   */
  closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.style.display = 'none';
  },

  /**
   * Show toast notification.
   */
  toast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const icons = {
      success: 'check_circle',
      error: 'error',
      info: 'info',
      warning: 'warning',
    };

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `
      <span class="material-icons-round">${icons[type] || 'info'}</span>
      <span>${message}</span>
    `;

    container.appendChild(toast);

    // Auto-remove after 4 seconds
    setTimeout(() => {
      toast.classList.add('toast-removing');
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  },

  /**
   * Check if current user is admin.
   */
  isAdmin() {
    return this.user && this.user.role === 'admin';
  },
};

// Initialize when DOM is ready
document.addEventListener('DOMContentLoaded', () => App.init());
