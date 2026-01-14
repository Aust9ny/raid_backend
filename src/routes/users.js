const { Router } = require('express');
const { getDbPool } = require('../db');

const router = Router();

const authMiddleware = require('../middleware/verifyToken');
router.get('/me', authMiddleware, async (req, res) => {
  const db = getDbPool()
  const userId = req.user.userId

  const [rows] = await db.execute(`
    SELECT 
    id, Fname, Lname, nickname, email, tel, bio, location, avatar_url, created_at
    FROM Users
    WHERE id = ?
  `, [userId])

  res.json(rows[0])
})

router.put('/me', authMiddleware, async (req, res) => {
  try {
    const { Fname, Lname, nickname, bio, location } = req.body
    const db = getDbPool()

    await db.execute(`
      UPDATE Users
      SET Fname=?, Lname=?, nickname=?, bio=?, location=?
      WHERE id=?
    `, [Fname, Lname, nickname, bio, location, req.user.userId])

    res.json({ success: true })
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ message: 'Nickname is already taken' })
    }
    res.status(500).json({ message: 'Server error' })
  }
})

router.put('/me/password', authMiddleware, async (req, res) => {
  const { currentPassword, newPassword } = req.body
  const db = getDbPool()

  const [[user]] = await db.execute(
    'SELECT password_hash FROM Users WHERE id=?',
    [req.user.userId]
  )

  const ok = await bcrypt.compare(currentPassword, user.password_hash)
  if (!ok) return res.status(400).json({ message: 'Incorrect password' })

  const hash = await bcrypt.hash(newPassword, 10)

  await db.execute(
    'UPDATE Users SET password_hash=? WHERE id=?',
    [hash, req.user.userId]
  )

  res.json({ success: true })
})

const multer = require('multer')
const upload = multer({ dest: 'uploads/' })

router.post('/me/avatar', authMiddleware, upload.single('avatar'), async (req, res) => {
  const avatarUrl = `/uploads/${req.file.filename}`
  const db = getDbPool()

  await db.execute(
    'UPDATE Users SET avatar_url=? WHERE id=?',
    [avatarUrl, req.user.userId]
  )

  res.json({ avatarUrl })
})

/* =========================================================
   DELETE /api/v1/activities/:id/join (Leave Activity)
========================================================= */
router.delete('/:id/join', async (req, res) => {
  const db = getDbPool();
  const userId = req.user.userId;
  const activityId = req.params.id;

  try {
    await db.execute(
      'DELETE FROM Activity_Participants WHERE user_id = ? AND activity_id = ?',
      [userId, activityId]
    );
    res.json({ status: 'success', message: 'Left activity' });
  } catch (err) {
    res.status(500).json({ error: 'Database error' });
  }
});

/* =========================================================
   DELETE /api/v1/activities/:id (Delete Activity)
========================================================= */
router.delete('/:id', async (req, res) => {
  const db = getDbPool();
  const userId = req.user.userId;

  try {
    // We check owner_id to ensure only the host can delete
    const [result] = await db.execute(
      'DELETE FROM Activities WHERE id = ? AND owner_id = ?',
      [req.params.id, userId]
    );

    if (result.affectedRows === 0) {
      return res.status(403).json({ error: 'Unauthorized or not found' });
    }
    res.json({ status: 'success' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete' });
  }
});

module.exports = router