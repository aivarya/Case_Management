require('dotenv').config();
const express = require('express');
const session = require('express-session');
const cors = require('cors');
const { PrismaClient } = require('@prisma/client');

const authRoutes = require('./routes/auth');
const ticketRoutes = require('./routes/tickets');
const userRoutes = require('./routes/users');
const commentRoutes = require('./routes/comments');
const aiRoutes = require('./routes/ai');
const supplierRoutes = require('./routes/suppliers');
const invoiceRoutes = require('./routes/invoices');
const compassRoutes = require('./routes/compass');
const timerRoutes = require('./routes/timer');
const checkRoutes = require('./routes/checks');
const reportRoutes = require('./routes/reports');
const departmentRoutes = require('./routes/departments');
const portalRoutes = require('./routes/portal');
const pcHealthRoutes = require('./routes/pchealth');
const { startCompassSchedule } = require('./lib/compass');
const { startCheckSchedule } = require('./lib/checks');
const rotationRoutes = require('./routes/rotation');
const { startRotationSchedule } = require('./lib/rotation');

const prisma = new PrismaClient();
const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors({
  origin: 'http://localhost:5173',
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type'],
}));

app.use(express.json());
// A body that is not valid JSON gets a plain 400, not Express's error page with a stack trace.
app.use((err, _req, res, next) => {
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid request body' });
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'Request too large' });
  next(err);
});

app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret-change-in-production',
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: false, // set to true in production with HTTPS
    httpOnly: true,
    maxAge: 1000 * 60 * 60 * 24 * 7, // 7 days
  },
}));

// Make prisma available on req
app.use((req, _res, next) => {
  req.prisma = prisma;
  next();
});

app.use('/api/auth', authRoutes);
app.use('/api/tickets', ticketRoutes);
app.use('/api/users', userRoutes);
app.use('/api/tickets', commentRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api/invoices', invoiceRoutes);
app.use('/api/compass', compassRoutes);
app.use('/api/tickets', timerRoutes);
app.use('/api/checks', checkRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/departments', departmentRoutes);
app.use('/api/portal', portalRoutes);
app.use('/api/pchealth', pcHealthRoutes);
app.use('/api/rotation', rotationRoutes);

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

app.listen(PORT, () => {
  console.log(`IT Case Manager API running on http://localhost:${PORT}`);
  startCompassSchedule(prisma);
  startCheckSchedule(prisma);
  startRotationSchedule(prisma);
});
