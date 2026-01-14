// /backend/src/routes/auth.js

const { Router } = require('express');
const router = Router();
const bcrypt = require('bcryptjs'); // Library for password hashing
const jwt = require('jsonwebtoken'); // Library for generating tokens (requires install)
const { getDbPool } = require('../db');

// --- Configuration ---
// NOTE: REPLACE 'YOUR_SECRET_JWT_KEY' with a long, random string 
const JWT_SECRET = process.env.JWT_SECRET || 'YOUR_SECRET_JWT_KEY';
const BCRYPT_SALT_ROUNDS = 10;
const DEFAULT_USER_ROLE_ID = 1; // Assuming '1' is the standard user role

// ==========================================================
// 1. POST /auth/register : Register New User
// ==========================================================
router.post('/register', async (req, res) => {
  try {
    const { email, nickname, password, Fname, Lname, tel } = req.body;
    const dbPool = getDbPool();

    // Check nickname
    const [nickRows] = await dbPool.execute(
      'SELECT id FROM Users WHERE nickname = ? LIMIT 1',
      [nickname]
    );

    if (nickRows.length > 0) {
      return res.status(409).json({
        field: 'nickname',
        message: 'Username already taken.'
      });
    }

    // Check email
    const [emailRows] = await dbPool.execute(
      'SELECT id FROM Users WHERE email = ? LIMIT 1',
      [email]
    );

    if (emailRows.length > 0) {
      return res.status(409).json({
        field: 'email',
        message: 'Email already in use.'
      });
    }

    const [telRows] = await dbPool.execute(
        `SELECT id FROM Users WHERE tel = ? LIMIT 1`,
        [tel]
    )

    if(telRows.length > 0 ){
        return res.status(409).json({
            field: 'tel',
            message: 'Phone number already in use.'
        });
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password, 10);

    // Insert user
    await dbPool.execute(
      `
      INSERT INTO Users 
      (Fname, Lname, email, nickname, password_hash, tel, role_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
      [Fname, Lname, email, nickname, passwordHash, tel, 2] // role_id = Member
    );

    res.status(201).json({ status: 'success' });

  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ message: 'Registration failed.' });
  }
});

// ==========================================================
// 2. POST /auth/login : Authenticate User
// ==========================================================
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    // 1️⃣ Basic validation
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const dbPool = getDbPool();
    if (!dbPool) {
      return res.status(503).json({ error: 'Database service unavailable.' });
    }

    // 2️⃣ Find user
    const [rows] = await dbPool.execute(
      `
      SELECT 
        id,
        email,
        password_hash,
        Fname,
        Lname,
        role_id
      FROM Users
      WHERE email = ?
      LIMIT 1
      `,
      [email]
    );

    if (rows.length === 0) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    const user = rows[0];

    // 3️⃣ Compare password
    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    // 4️⃣ Ensure JWT secret exists
    if (!process.env.JWT_SECRET) {
      console.error('JWT_SECRET is missing');
      return res.status(500).json({ error: 'Server configuration error.' });
    }

    // 5️⃣ Generate token
    const token = jwt.sign(
      {
        userId: user.id,
        roleId: user.role_id,
      },
      process.env.JWT_SECRET,
      { expiresIn: '1d' }
    );

    console.log(`[AUTH] Login successful for: ${email}  id = ${user.id}`);
    console.log(`[AUTH] Generated Token: ${token}`);

    // 6️⃣ Safe display name
    const userName = [user.Fname, user.Lname].filter(Boolean).join(' ') || user.email;

    res.status(200).json({
      status: 'success',
      token,
      user: {
        id: user.id,
        name: userName,
        roleId: user.role_id,
      },
      message: 'Login successful.'
    });

  } catch (error) {
    console.error('Login Error:', error);
    res.status(500).json({ error: 'Login failed due to a server error.' });
  }
});

module.exports = router;