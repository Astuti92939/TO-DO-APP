const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8000;

app.use(express.json());
app.use(express.static(path.join(__dirname)));

const DATA_DIR = path.join(__dirname, 'data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const TASKS_FILE = path.join(DATA_DIR, 'tasks.json');

// Ensure data directories and persistent stores exist
if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR);
}
if (!fs.existsSync(USERS_FILE)) {
    fs.writeFileSync(USERS_FILE, JSON.stringify({}, null, 2), 'utf8');
}
if (!fs.existsSync(TASKS_FILE)) {
    fs.writeFileSync(TASKS_FILE, JSON.stringify({}, null, 2), 'utf8');
}

// Helper utility to read JSON records
function readJSONFile(filePath) {
    try {
        const data = fs.readFileSync(filePath, 'utf8');
        return JSON.parse(data);
    } catch (e) {
        console.error(`Error reading database file: ${filePath}`, e);
        return {};
    }
}

// Helper utility to write JSON records
function writeJSONFile(filePath, data) {
    try {
        fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
    } catch (e) {
        console.error(`Error writing database file: ${filePath}`, e);
    }
}

// ==========================================================================
// BACKEND API ENDPOINTS
// ==========================================================================

// 1. User Profile Setup / Verification
app.post('/api/login', (req, res) => {
    const { username, avatar } = req.body;
    if (!username) {
        return res.status(400).json({ success: false, error: 'Username is required' });
    }

    const users = readJSONFile(USERS_FILE);
    const userKey = username.toLowerCase().trim();
    
    // Save or update user profile parameters
    users[userKey] = {
        username: username,
        avatar: avatar || '🚀',
        lastLogin: new Date().toISOString()
    };
    
    writeJSONFile(USERS_FILE, users);
    console.log(`[Backend Log] User logged in: "${username}" with avatar: ${avatar}`);
    
    res.json({ 
        success: true, 
        message: 'Backend sign-in authenticated.',
        profile: users[userKey]
    });
});

// 2. Load User Tasks
app.get('/api/tasks', (req, res) => {
    const { username } = req.query;
    if (!username) {
        return res.status(400).json({ success: false, error: 'Username query parameter is required' });
    }

    const allTasks = readJSONFile(TASKS_FILE);
    const userKey = username.toLowerCase().trim();
    const userTasks = allTasks[userKey] || null;
    
    console.log(`[Backend Log] Fetched ${userTasks ? userTasks.length : 0} tasks for user: "${username}"`);
    
    res.json({
        success: true,
        tasks: userTasks
    });
});

// 3. Synchronize / Save User Tasks
app.post('/api/tasks', (req, res) => {
    const { username, tasks } = req.body;
    if (!username) {
        return res.status(400).json({ success: false, error: 'Username is required' });
    }
    if (!Array.isArray(tasks)) {
        return res.status(400).json({ success: false, error: 'Tasks field must be an array' });
    }

    const allTasks = readJSONFile(TASKS_FILE);
    const userKey = username.toLowerCase().trim();
    allTasks[userKey] = tasks;
    
    writeJSONFile(TASKS_FILE, allTasks);
    console.log(`[Backend Log] Synchronized ${tasks.length} tasks for user: "${username}"`);

    res.json({
        success: true,
        message: 'Tasks successfully synchronized with database server.'
    });
});

app.listen(PORT, () => {
    console.log(`\n=============================================================`);
    console.log(`AetherTask Full-Stack Server Online!`);
    console.log(`Local Access URL: http://localhost:${PORT}`);
    console.log(`=============================================================\n`);
});
