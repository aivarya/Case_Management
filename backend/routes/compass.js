const express = require('express');
const { requireAdmin } = require('../middleware/auth');
const { syncCompass, BASE } = require('../lib/compass');
const router = express.Router();

// GET /api/compass: outstanding CW Compass tickets plus the last sync
router.get('/', requireAdmin, async (req, res) => {
  try {
    const [tickets, lastSync, lastOk] = await Promise.all([
      req.prisma.compassTicket.findMany({ where: { open: true } }),
      req.prisma.compassSync.findFirst({ orderBy: { startedAt: 'desc' } }),
      req.prisma.compassSync.findFirst({ where: { ok: true }, orderBy: { startedAt: 'desc' } }),
    ]);
    const total = await req.prisma.compassTicket.count();
    res.json({ tickets, total, lastSync, lastOk, portalUrl: BASE });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/compass/sync: pull from Compass now (one login, about 45 requests)
router.post('/sync', requireAdmin, async (req, res) => {
  try {
    const result = await syncCompass(req.prisma);
    res.json(result);
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

module.exports = router;
