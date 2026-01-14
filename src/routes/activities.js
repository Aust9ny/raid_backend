const { Router } = require('express');
const { getDbPool } = require('../db');
const authMiddleware = require('../middleware/verifyToken');
const multer = require('multer');
const { Server } = require('socket.io')
const upload = multer({ dest: 'uploads/' });
const router = Router();

/* =========================================================
   GLOBAL AUTH
========================================================= */
router.use(authMiddleware);

/* =========================================================
   GET /api/v1/activities (Main Feed)
========================================================= */
router.get('/', async (req, res) => {
  try {
    const db = getDbPool();
    const userId = req.user.userId;

    const page  = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Number(req.query.limit) || 10, 50);
    const offset = (page - 1) * limit;

    const { search, filter } = req.query;

let sql = `
      SELECT
        a.id,
        a.owner_id,
        a.ActiName AS ArticleTitle,
        a.Detail AS ArticleContent,
        a.Start AS DateTime,
        a.location_name AS Location,
        a.created_at AS CreatedAt,
        a.Activity_img,
        u.nickname AS Name,
        u.avatar_url,

        COUNT(DISTINCT ap.user_id) AS AttendingCount,
        COUNT(DISTINCT c.id) AS CommentCount,

        -- 1. Check if user joined
        MAX(ap_me.user_id IS NOT NULL) AS UserHasJoined,
        
        -- 2. Check if user wants a notice (The Bell Icon state)
        -- We use MAX to handle the GROUP BY requirement
        IFNULL(MAX(ap_me.wants_notification), 0) AS UserWantsNotice

      FROM Activities a
      JOIN Users u ON u.id = a.owner_id

      LEFT JOIN Activity_Participants ap
        ON ap.activity_id = a.id

      -- This join finds specifically the LOGGED-IN user's participation row
      LEFT JOIN Activity_Participants ap_me
        ON ap_me.activity_id = a.id
       AND ap_me.user_id = ?

      LEFT JOIN Comments c
        ON c.activity_id = a.id

      WHERE 1 = 1
    `;

    const params = [userId];

    if (search) {
      sql += ` AND (a.ActiName LIKE ? OR a.Detail LIKE ?)`;
      params.push(`%${search}%`, `%${search}%`);
    }

    if (filter === 'joined') {
      sql += ` AND ap_me.user_id IS NOT NULL`;
    }

    if (filter === 'not_joined') {
      sql += ` AND ap_me.user_id IS NULL`;
    }

    sql += `
      GROUP BY a.id
      ORDER BY a.created_at DESC
      LIMIT ${limit + 1} OFFSET ${offset}
    `;

    const [rows] = await db.execute(sql, params);

    const hasMore = rows.length > limit;
    if (hasMore) rows.pop();

    res.json({
      data: rows,
      page,
      limit,
      hasMore,
    });
  } catch (err) {
    console.error("ACTIVITIES QUERY ERROR:", err);
    res.status(500).json({ error: 'Failed to load activities' });
  }
});

/* =========================================================
   GET /api/v1/activities/:activityId/attendees
========================================================= */
router.get('/:activityId/attendees', async (req, res) => {
  console.log("Received activity ID:", req.params.activityId);
  try {
    const db = getDbPool();
    const { activityId } = req.params;

    const [rows] = await db.execute(
      `
      SELECT u.id AS user_id, u.Fname, u.Lname, u.avatar_url
      FROM Activity_Participants ap
      JOIN Users u ON ap.user_id = u.id
      WHERE ap.activity_id = ?
      `,
      [activityId]
    );

    res.json(rows);
  } catch {
    res.status(500).json({ error: 'Failed to fetch attendees' });
  }
});

/* =========================================================
   COMMENTS
========================================================= */

/* GET comments */
router.get('/:activityId/comments', async (req, res) => {
  try {
    const db = getDbPool();
    const userId = req.user.userId;
    const { activityId } = req.params;

    const page  = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Number(req.query.limit) || 50, 50);
    const offset = (page - 1) * limit;

    const sql = `
      SELECT 
        c.id,
        c.content,
        c.parent_id,
        c.created_at,
        c.user_id AS comment_owner_id,
        u.nickname AS user,
        u.avatar_url,
        CASE 
          WHEN uhc.comment_id IS NOT NULL THEN 1
          ELSE 0
        END AS is_hidden_by_me
      FROM Comments c
      JOIN Users u ON c.user_id = u.id
      LEFT JOIN User_Hidden_Comments uhc
        ON uhc.comment_id = c.id
       AND uhc.user_id = ?
      WHERE c.activity_id = ?
        AND c.is_globally_hidden = 0
      ORDER BY COALESCE(c.parent_id, c.id), c.created_at
      LIMIT ${limit + 1} OFFSET ${offset}
    `;

    // ⚠️ ONLY 2 PARAMS NOW
    const [rows] = await db.execute(sql, [userId, activityId]);

    const hasMore = rows.length > limit;
    if (hasMore) rows.pop();

    res.json({
      data: rows,
      page,
      limit,
      hasMore,
    });
  } catch (err) {
    console.error("COMMENTS QUERY ERROR:", err);
    res.status(500).json({ error: "Failed to fetch comments" });
  }
});

/* =========================================================
   GET /api/v1/activities/:activityId for single activity details
========================================================= */
router.get('/:activityId', async (req, res) => {
  try {
    const db = getDbPool();
    const userId = req.user.userId;
    const { activityId } = req.params;

    const sql = `
      SELECT 
        a.id,
        a.owner_id,
        a.ActiName AS ArticleTitle,
        a.Detail AS ArticleContent,
        a.Start AS DateTime,
        a.location_name AS Location,
        a.created_at AS CreatedAt,
        a.Activity_img,
        u.nickname AS Name,
        u.avatar_url,
        (SELECT COUNT(*) FROM Activity_Participants WHERE activity_id = a.id) AS AttendingCount,
        (SELECT COUNT(*) FROM Comments WHERE activity_id = a.id) AS CommentCount,
        EXISTS(
          SELECT 1 FROM Activity_Participants 
          WHERE activity_id = a.id AND user_id = ?
        ) AS UserHasJoined
      FROM Activities a
      JOIN Users u ON a.owner_id = u.id
      WHERE a.id = ?
    `;

    const [rows] = await db.execute(sql, [userId, activityId]);
    res.json(rows[0]);
  } catch {
    res.status(500).json({ error: 'Failed to load activity' });
  }
});

// UPDATE turn on/off notifications for this activity
router.patch('/:activityId/notification', async (req, res) => {
  try {
      const db = getDbPool(); // <--- Initialize this
      const { wants_notification } = req.body; 
      const sql = `
        UPDATE Activity_Participants 
        SET wants_notification = ? 
        WHERE activity_id = ? AND user_id = ?
      `;
      await db.execute(sql, [wants_notification ? 1 : 0, req.params.activityId, req.user.userId]);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: "Update failed" });
    }
});

/* =========================================================
   NOTIFICATIONS (The "Facebook Bell" List)
========================================================= */
router.get('/notification/list', async (req, res) => {
  try {
    const db = getDbPool();
    const userId = req.user.userId;

    const sql = `
      SELECT 
        n.*, 
        u.nickname AS ActorName, 
        u.avatar_url AS ActorAvatar, 
        a.ActiName AS ActivityTitle
      FROM Notifications n
      LEFT JOIN Users u ON n.actor_id = u.id
      LEFT JOIN Activities a ON n.activity_id = a.id
      WHERE n.user_id = ? 
      ORDER BY n.created_at DESC 
      LIMIT 15
    `;

    const [rows] = await db.execute(sql, [userId]);
    
    // Get unread count for the red badge
    const [[{ unreadCount }]] = await db.execute(
      "SELECT COUNT(*) as unreadCount FROM Notifications WHERE user_id = ? AND is_read = 0", 
      [userId]
    );

    res.json({ data: rows, unreadCount });
  } catch (err) {
    console.error("NOTIF FETCH ERROR:", err);
    res.status(500).json({ error: "Failed to load notifications" });
  }
});

/* MARK ALL AS READ */
router.patch('/notification/read-all', async (req, res) => {
  try {
    const db = getDbPool();
    await db.execute(
      "UPDATE Notifications SET is_read = 1 WHERE user_id = ?", 
      [req.user.userId]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: "Failed to clear notifications" });
  }
});


// UNHIDE comment
router.delete('/comments/:commentId/hide', async (req, res) => {
  try {
    const db = getDbPool();
    const userId = req.user.userId;
    const { commentId } = req.params;

    await db.execute(
      `DELETE FROM User_Hidden_Comments WHERE user_id = ? AND comment_id = ?`,
      [userId, commentId]
    );

    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to unhide comment' });
  }
});

/* POST comment */
router.post('/:activityId/comments', async (req, res) => {
  const { content } = req.body;
  if (!content?.trim()) return res.status(400).json({ error: 'Comment required' });

  try {
    const db = getDbPool();
    const userId = req.user.userId;
    const { activityId } = req.params;

    // 1. Insert the comment
    const [result] = await db.execute(
      'INSERT INTO Comments (user_id, activity_id, content) VALUES (?, ?, ?)',
      [userId, activityId, content]
    );

    // 2. TRIGGER NOTIFICATIONS (The "Fan-out" logic)
    // We notify:
    // A) The Owner of the activity
    // B) Anyone else who has commented on this activity
    // We use "INSERT IGNORE" or a specific SELECT to ensure we don't notify the same person twice
    
    const notifySql = `
      INSERT INTO Notifications (user_id, actor_id, activity_id, type)
      SELECT DISTINCT user_id, ?, ?, 'COMMENT'
      FROM (
        -- Get the owner
        SELECT owner_id AS user_id FROM Activities WHERE id = ?
        UNION
        -- Get everyone who commented
        SELECT user_id FROM Comments WHERE activity_id = ?
      ) AS participants
      WHERE user_id != ?; -- Don't notify the person who just commented
    `;

    await db.execute(notifySql, [userId, activityId, activityId, activityId, userId]);

    res.json({ success: true, commentId: result.insertId });
  } catch (err) {
    console.error("COMMENT TRIGGER ERROR:", err);
    res.status(500).json({ error: 'Failed to post comment' });
  }
});

/* DELETE comment */
router.delete('/comments/:commentId', async (req, res) => {
  try {
    const db = getDbPool();
    const requesterId = req.user.userId;
    const { commentId } = req.params;

    const [result] = await db.execute(
      `
      DELETE c FROM Comments c
      JOIN Activities a ON c.activity_id = a.id
      WHERE c.id = ? AND (c.user_id = ? OR a.owner_id = ?)
      `,
      [commentId, requesterId, requesterId]
    );

    if (!result.affectedRows) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    res.json({ success: true });
  } catch {
    res.status(500).json({ error: 'Delete failed' });
  }
});

/* =========================================================
   JOIN / UNJOIN
========================================================= */
router.post('/:activityId/join', async (req, res) => {
  try {
    const db = getDbPool();
    const { activityId } = req.params;
    const userId = req.user.userId;

    await db.execute(
      'INSERT INTO Activity_Participants (user_id, activity_id) VALUES (?, ?)',
      [userId, activityId]
    );

    // --- TRIGGER NOTIFICATION ---
    // We notify the owner that someone joined
    await db.execute(
      `INSERT INTO Notifications (user_id, actor_id, activity_id, type) 
       VALUES ((SELECT owner_id FROM Activities WHERE id = ?), ?, ?, 'JOIN')`,
      [activityId, userId, activityId]
    );

    res.json({ success: true });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return res.json({ success: true });
    res.status(500).json({ error: 'Join failed' });
  }
});

router.delete('/:activityId/join', async (req, res) => {
  try {
    const db = getDbPool();
    const [result] = await db.execute(
      'DELETE FROM Activity_Participants WHERE user_id = ? AND activity_id = ?',
      [req.user.userId, req.params.activityId]
    );

    if (!result.affectedRows) {
      return res.status(404).json({ error: 'Not joined' });
    }

    res.json({ success: true });
  } catch {
    res.status(500).json({ error: 'Unjoin failed' });
  }
});

/* =========================================================
   CREATE / UPDATE ACTIVITY
========================================================= */
router.post('/', upload.single('Activity_img'), async (req, res) => {
  try {
    const db = getDbPool();
    const { ArticleTitle, ArticleContent, DateTime, Location } = req.body;
    const img = req.file ? `/uploads/${req.file.filename}` : null;
    const userId = req.user.userId;

    const [result] = await db.execute(
      `
      INSERT INTO Activities
      (ActiName, Detail, Start, location_name, owner_id, status_id, Activity_img)
      VALUES (?, ?, ?, ?, ?, 1, ?)
      `,
      [ArticleTitle, ArticleContent, DateTime, Location, userId, img]
    );


    res.status(201).json({ success: true, activityId: result.insertId });
  } catch {
    res.status(500).json({ error: 'Create failed' });
  }
});

// HIDE comment (for me only)
router.post('/comments/:commentId/hide', async (req, res) => {
  try {
    const db = getDbPool();
    const userId = req.user.userId;
    const { commentId } = req.params;
    console.log("HIDE:", { userId, commentId });

    await db.execute(
      `
      INSERT IGNORE INTO User_Hidden_Comments (user_id, comment_id)
      VALUES (?, ?)
      `,
      [userId, commentId]
    );

    res.json({ success: true });
  } catch (err) {
    console.error("HIDE COMMENT ERROR:", err);
    res.status(500).json({ error: 'Failed to hide comment' });
  }
});


router.put('/:activityId', async (req, res) => {
  try {
    const db = getDbPool();
    const { ArticleTitle, ArticleContent, Location, DateTime } = req.body;

    const [result] = await db.execute(
      `
      UPDATE Activities
      SET ActiName = ?, Detail = ?, location_name = ?, Start = ?
      WHERE id = ? AND owner_id = ?
      `,
      [
        ArticleTitle,
        ArticleContent,
        Location,
        DateTime,
        req.params.activityId,
        req.user.userId,
      ]
    );

    if (!result.affectedRows) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    res.json({ success: true });
  } catch {
    res.status(500).json({ error: 'Update failed' });
  }
});

module.exports = router;
