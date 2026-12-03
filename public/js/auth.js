/**
 * WebMonitorCCTV — Authentication Module
 */
const Auth = {
  init() {
    const form = document.getElementById('login-form');
    form.addEventListener('submit', (e) => this.handleLogin(e));
  },

  async handleLogin(e) {
    e.preventDefault();

    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value;
    const errorEl = document.getElementById('login-error');
    const btn = document.getElementById('login-btn');
    const btnText = btn.querySelector('.btn-text');
    const btnLoader = btn.querySelector('.btn-loader');

    if (!username || !password) {
      errorEl.textContent = 'Please enter username and password.';
      errorEl.classList.remove('hidden');
      return;
    }

    // Show loading
    btnText.classList.add('hidden');
    btnLoader.classList.remove('hidden');
    btn.disabled = true;
    errorEl.classList.add('hidden');

    try {
      const data = await App.api('POST', '/api/auth/login', { username, password });
      App.token = data.token;
      App.user = data.user;
      localStorage.setItem('wmc_token', data.token);

      // Animate success
      const card = document.getElementById('login-card');
      card.style.transform = 'scale(0.95)';
      card.style.opacity = '0.5';

      setTimeout(() => {
        App.onLoginSuccess();
        // Reset form
        card.style.transform = '';
        card.style.opacity = '';
        document.getElementById('login-form').reset();
      }, 300);
    } catch (err) {
      errorEl.textContent = err.message || 'Login failed. Please try again.';
      errorEl.classList.remove('hidden');
    } finally {
      btnText.classList.remove('hidden');
      btnLoader.classList.add('hidden');
      btn.disabled = false;
    }
  },
};

// Initialize auth module
document.addEventListener('DOMContentLoaded', () => Auth.init());
