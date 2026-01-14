const cron = require("node-cron");
const { getDbPool}= require("../db");
// Run every minute
cron.schedule("* * * * *", async () => {
    const db = getDbPool();
    console.log("📡 Scanning for upcoming transmissions...");

  try {
    // --- TASK 1: 1-DAY BEFORE NOTICE ---
    const [dayTargets] = await db.execute(`
        SELECT ap.activity_id, u.email, a.ActiName, a.Start
        FROM Activity_Participants ap
        JOIN Activities a ON ap.activity_id = a.id
        JOIN Users u ON ap.user_id = u.id
        WHERE ap.wants_notification = 1 
        AND ap.notified_1day = 0
        AND a.Start <= DATE_ADD(NOW(), INTERVAL 1 DAY)
        AND a.Start > NOW()
    `);

    for (const user of dayTargets) {
      await sendNotice(
        user.email,
        `Transmission Incoming: ${user.ActiName} starts in 24 hours!`
      );
      await db.execute(
        "UPDATE Activity_Participants SET notified_1day = 1 WHERE id = ?",
        [user.id]
      );
    }

    // --- TASK 2: 1-HOUR BEFORE NOTICE ---
    const [hourTargets] = await db.execute(`
      SELECT ap.activity_id, u.email, a.ActiName, a.Start
      FROM Activity_Participants ap
      JOIN Activities a ON ap.activity_id = a.id
      JOIN Users u ON ap.user_id = u.id
      WHERE ap.wants_notification = 1 
        AND ap.notified_1hour = 0
        AND a.Start <= DATE_ADD(NOW(), INTERVAL 1 HOUR)
        AND a.Start > NOW()
    `);

    for (const user of hourTargets) {
      await sendNotice(
        user.email,
        `URGENT: ${user.ActiName} starts in 60 minutes. Prepare for entry!`
      );
      await db.execute(
        "UPDATE Activity_Participants SET notified_1hour = 1 WHERE id = ?",
        [user.id]
      );
    }
  } catch (err) {
    console.error("CRON ERROR:", err);
  }
});

// Mock function - Replace with your actual Email or Socket.io logic
async function sendNotice(email, message) {
  console.log(`[ALERTS] Sending to ${email}: ${message}`);
  
}
