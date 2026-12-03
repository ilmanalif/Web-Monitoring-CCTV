const express = require('express');
const { getPool } = require('../database/init');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { scanNetwork } = require('../services/onvif-discovery');
const go2rtcManager = require('../services/go2rtc-manager');
const ptzController = require('../services/ptz-controller');

/**
 * Rebuild an RTSP URL with updated username/password credentials.
 */
function injectRtspCredentials(rtspUrl, username, password) {
  if (!rtspUrl) return '';
  const creds = (username && password)
    ? `${encodeURIComponent(username)}:${encodeURIComponent(password)}@`
    : (username ? `${encodeURIComponent(username)}:@` : '');
  return rtspUrl.replace(/^(rtsp:\/\/)([^@]*@)?/i, `$1${creds}`);
}

const router = express.Router();

/**
 * GET /api/cameras
 * List all cameras.
 */
router.get('/', authenticate, async (req, res) => {
  try {
    const pool = getPool();
    const [rows] = await pool.query(
      "SELECT id, name, ip, onvif_port, onvif_username, (onvif_password IS NOT NULL AND onvif_password != '') AS has_password, manufacturer, model, ptz_supported, status, discovered_at FROM cameras ORDER BY discovered_at DESC"
    );
    res.json(rows);
  } catch (err) {
    console.error('List cameras error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

/**
 * GET /api/cameras/:id
 * Get camera details.
 */
router.get('/:id', authenticate, async (req, res) => {
  try {
    const pool = getPool();
    const [rows] = await pool.query('SELECT * FROM cameras WHERE id = ?', [req.params.id]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Camera not found.' });
    }
    const camera = rows[0];
    if (req.user.role !== 'admin') {
      delete camera.onvif_password;
      delete camera.rtsp_url;
    }
    res.json(camera);
  } catch (err) {
    console.error('Get camera error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

/**
 * POST /api/cameras/scan
 * Trigger manual ONVIF network scan.
 */
router.post('/scan', authenticate, requireAdmin, async (req, res) => {
  try {
    res.json({ message: 'Scan started. Results will appear shortly.' });
    // Run scan in background
    scanNetwork();
  } catch (err) {
    console.error('Scan error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

/**
 * POST /api/cameras/add
 * Manually add a camera by IP.
 */
router.post('/add', authenticate, requireAdmin, async (req, res) => {
  try {
    const { name, ip, port, username, password, rtspUrl } = req.body;
    if (!ip) {
      return res.status(400).json({ error: 'IP address is required.' });
    }

    const pool = getPool();

    // Check if camera already exists
    const [existing] = await pool.query(
      'SELECT id FROM cameras WHERE ip = ? AND onvif_port = ?',
      [ip, port || 80]
    );
    if (existing.length > 0) {
      return res.status(409).json({ error: 'Camera with this IP already exists.' });
    }

    const [result] = await pool.query(
      `INSERT INTO cameras (name, ip, onvif_port, onvif_username, onvif_password, rtsp_url, status) 
       VALUES (?, ?, ?, ?, ?, ?, 'online')`,
      [name || 'Manual Camera', ip, port || 80, username || '', password || '', rtspUrl || '']
    );

    res.status(201).json({ id: result.insertId, message: 'Camera added successfully.' });
  } catch (err) {
    console.error('Add camera error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

/**
 * PUT /api/cameras/:id
 * Update camera info & credentials (optionally across all channels sharing the same IP).
 */
router.put('/:id', authenticate, requireAdmin, async (req, res) => {
  try {
    const { name, onvif_port, onvif_username, onvif_password, rtsp_url, applyToSameIp } = req.body;
    const pool = getPool();

    const [existingRows] = await pool.query('SELECT * FROM cameras WHERE id = ?', [req.params.id]);
    if (existingRows.length === 0) {
      return res.status(404).json({ error: 'Camera not found.' });
    }
    const existing = existingRows[0];

    const nextUser = onvif_username !== undefined ? onvif_username : (existing.onvif_username || '');
    const nextPass = onvif_password !== undefined ? onvif_password : (existing.onvif_password || '');
    const credsChanged = onvif_username !== undefined || onvif_password !== undefined;

    const updates = [];
    const values = [];

    if (name !== undefined) { updates.push('name = ?'); values.push(name); }
    if (onvif_port !== undefined && !isNaN(parseInt(onvif_port))) {
      updates.push('onvif_port = ?');
      values.push(parseInt(onvif_port));
    }
    if (onvif_username !== undefined) { updates.push('onvif_username = ?'); values.push(onvif_username); }
    if (onvif_password !== undefined) { updates.push('onvif_password = ?'); values.push(onvif_password); }

    let targetRtsp = rtsp_url;
    if (rtsp_url === undefined || (rtsp_url === existing.rtsp_url && credsChanged)) {
      if (existing.rtsp_url) {
        targetRtsp = injectRtspCredentials(existing.rtsp_url, nextUser, nextPass);
      }
    }
    if (targetRtsp !== undefined) {
      updates.push('rtsp_url = ?');
      values.push(targetRtsp);
    }

    if (updates.length === 0 && !applyToSameIp) {
      return res.status(400).json({ error: 'No fields to update.' });
    }

    if (updates.length > 0) {
      values.push(req.params.id);
      await pool.query(`UPDATE cameras SET ${updates.join(', ')}, updated_at = NOW() WHERE id = ?`, values);
    }

    let updatedCount = 1;
    if (applyToSameIp && existing.ip) {
      const [siblings] = await pool.query(
        'SELECT id, rtsp_url FROM cameras WHERE ip = ? AND id != ?',
        [existing.ip, req.params.id]
      );
      for (const sib of siblings) {
        const sibRtsp = injectRtspCredentials(sib.rtsp_url, nextUser, nextPass);
        await pool.query(
          'UPDATE cameras SET onvif_username = ?, onvif_password = ?, rtsp_url = ?, updated_at = NOW() WHERE id = ?',
          [nextUser, nextPass, sibRtsp, sib.id]
        );
        updatedCount++;
      }
    }

    try {
      await go2rtcManager.restart();
    } catch (restartErr) {
      console.warn('⚠️ Failed to restart go2rtc after camera update:', restartErr.message);
    }

    res.json({
      message: applyToSameIp && updatedCount > 1
        ? `Updated credentials for ${updatedCount} channels on ${existing.ip}.`
        : 'Camera updated successfully.',
      updatedCount,
    });
  } catch (err) {
    console.error('Update camera error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

/**
 * DELETE /api/cameras/:id
 * Delete a camera.
 */
router.delete('/:id', authenticate, requireAdmin, async (req, res) => {
  try {
    const pool = getPool();
    const [result] = await pool.query('DELETE FROM cameras WHERE id = ?', [req.params.id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Camera not found.' });
    }
    res.json({ message: 'Camera deleted successfully.' });
  } catch (err) {
    console.error('Delete camera error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  }
});

/**
 * POST /api/cameras/:id/ptz
 * PTZ control (admin only).
 * Body: { action: 'move'|'stop'|'home', x, y, zoom }
 */
router.post('/:id/ptz', authenticate, requireAdmin, async (req, res) => {
  try {
    const pool = getPool();
    const [rows] = await pool.query('SELECT * FROM cameras WHERE id = ?', [req.params.id]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Camera not found.' });
    }

    const camera = rows[0];
    if (!camera.ptz_supported) {
      return res.status(400).json({ error: 'This camera does not support PTZ.' });
    }

    const { action, x = 0, y = 0, zoom = 0 } = req.body;

    let result;
    switch (action) {
      case 'move':
        result = await ptzController.continuousMove(camera, x, y, zoom);
        break;
      case 'stop':
        result = await ptzController.stop(camera);
        break;
      case 'home':
        result = await ptzController.gotoHome(camera);
        break;
      case 'absolute':
        result = await ptzController.absoluteMove(camera, x, y, zoom);
        break;
      case 'relative':
        result = await ptzController.relativeMove(camera, x, y, zoom);
        break;
      default:
        return res.status(400).json({ error: 'Invalid PTZ action.' });
    }

    res.json(result);
  } catch (err) {
    console.error('PTZ error:', err);
    res.status(500).json({ error: `PTZ error: ${err.message}` });
  }
});

/**
 * GET /api/cameras/:id/presets
 * Get PTZ presets (admin only).
 */
router.get('/:id/presets', authenticate, requireAdmin, async (req, res) => {
  try {
    const pool = getPool();
    const [rows] = await pool.query('SELECT * FROM cameras WHERE id = ?', [req.params.id]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Camera not found.' });
    }

    const camera = rows[0];
    if (!camera.ptz_supported) {
      return res.status(400).json({ error: 'This camera does not support PTZ.' });
    }

    const presets = await ptzController.getPresets(camera);
    res.json(presets);
  } catch (err) {
    console.error('Get presets error:', err);
    res.status(500).json({ error: `Error: ${err.message}` });
  }
});

/**
 * POST /api/cameras/:id/presets/goto
 * Go to a PTZ preset (admin only).
 */
router.post('/:id/presets/goto', authenticate, requireAdmin, async (req, res) => {
  try {
    const pool = getPool();
    const [rows] = await pool.query('SELECT * FROM cameras WHERE id = ?', [req.params.id]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Camera not found.' });
    }

    const { presetToken } = req.body;
    const result = await ptzController.gotoPreset(rows[0], presetToken);
    res.json(result);
  } catch (err) {
    console.error('Goto preset error:', err);
    res.status(500).json({ error: `Error: ${err.message}` });
  }
});

module.exports = router;
