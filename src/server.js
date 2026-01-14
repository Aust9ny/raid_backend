// backend/src/server.js
const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const path = require('path');
const { initializeDbPool } = require('./db');
const activitiesRouter = require('./routes/activities');


dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const app = express();
const port = process.env.API_PORT || 3001;

app.use(cors());
app.use(express.json());
app.use('/api/v1/activities', activitiesRouter);
app.use('/api/v1/auth' , require('./routes/auth'));
// This allows the browser to see the images in the uploads folder
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));
app.use('/api/v1/users', require('./routes/users'));
require('./tasks/cron');

async function startServer() {
  try {
    await initializeDbPool();

    app.listen(port, () => {
      console.log(`Express server running on port ${port}`);
    });
  } catch (err) {
    console.error('Server failed to start:', err);
    process.exit(1);
  }
}

startServer();
