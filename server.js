const express = require('express');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

const app = express();
const PORT = 3000;
const DATA_FILE = path.join(__dirname, 'data.json');
const SONGS_DIR = path.join(__dirname, 'uploads', 'songs');

fs.mkdirSync(SONGS_DIR, { recursive: true });

app.use(express.json({ limit: '5mb' }));
app.use(express.static(__dirname));

const SITE_OWNER_MEMBER_NUMBER = 1;

const ROLES_CONFIG = {
    site_owner:  { label: 'SITE OWNER',  ar: 'صاحب الموقع', color: '#fbbf24', priority: 110 },
    owner:       { label: 'OWNER',       ar: 'أونر',         color: '#f59e0b', priority: 100 },
    super_owner: { label: 'SUPER OWNER', ar: 'سوبر أونر',   color: '#eab308', priority: 90 },
    super_admin: { label: 'SUPER ADMIN', ar: 'سوبر أدمن',   color: '#ef4444', priority: 80 },
    admin:       { label: 'ADMIN',       ar: 'أدمن',         color: '#f97316', priority: 70 },
    premium:     { label: 'PREMIUM',     ar: 'بروميوم',      color: '#a855f7', priority: 50 },
    member:      { label: 'MEMBER',      ar: 'عضو',          color: '#94a3b8', priority: 10 }
};

let profilesCache = null;

function normalizeKey(username) {
    return String(username || '').trim().toLowerCase();
}

function normalizeRole(role) {
    const key = String(role || 'member').trim().toLowerCase().replace(/\s+/g, '_');
    return ROLES_CONFIG[key] ? key : 'member';
}

function getRoleMeta(role) {
    const key = normalizeRole(role);
    return { key, ...ROLES_CONFIG[key] };
}

function ensureSiteOwner(data) {
    if (!Array.isArray(data.users) || !data.users.length) return false;
    let changed = false;

    data.users.forEach((u, idx) => {
        const num = Number(u.memberNumber) || idx + 1;
        if (num === SITE_OWNER_MEMBER_NUMBER && u.role !== 'site_owner') {
            u.role = 'site_owner';
            changed = true;
        }
    });

    return changed;
}

function ensureDataFile() {
    if (!fs.existsSync(DATA_FILE)) {
        fs.writeFileSync(
            DATA_FILE,
            JSON.stringify({ users: [], messages: [], profiles: {}, moderation: {} }, null, 2),
            'utf-8'
        );
    }
}

function readData() {
    ensureDataFile();
    const raw = fs.readFileSync(DATA_FILE, 'utf-8').trim();
    if (!raw) return { users: [], messages: [], profiles: {}, moderation: {} };
    const parsed = JSON.parse(raw);
    const data = {
        users: Array.isArray(parsed.users) ? parsed.users : [],
        messages: Array.isArray(parsed.messages) ? parsed.messages : [],
        profiles: parsed.profiles && typeof parsed.profiles === 'object' ? parsed.profiles : {},
        moderation: parsed.moderation && typeof parsed.moderation === 'object' ? parsed.moderation : {}
    };
    if (ensureSiteOwner(data)) {
        writeData(data);
    }
    return data;
}

function writeData(data) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
    if (data.profiles && typeof data.profiles === 'object') {
        profilesCache = data.profiles;
    }
}

function getProfilesMap() {
    if (profilesCache) return profilesCache;
    const data = readData();
    profilesCache = data.profiles;
    return profilesCache;
}

function getUserModeration(data, username) {
    const key = normalizeKey(username);
    data.moderation = data.moderation && typeof data.moderation === 'object' ? data.moderation : {};
    const current = data.moderation[key] || {};
    const kickedUntilTs = Number(current.kickedUntil) || 0;
    const isKicked = kickedUntilTs > Date.now();
    return {
        banned: Boolean(current.banned),
        muted: Boolean(current.muted),
        kickedUntil: isKicked ? kickedUntilTs : 0,
        reason: String(current.reason || ''),
        updatedAt: current.updatedAt || null
    };
}

function isValidUsername(username) {
    return /^[a-zA-Z0-9._@-]{3,32}$/.test(username);
}

const PRESENCE_TTL_MS = 25000;
const roomPresence = new Map();

function cleanupAndGetRoomUsers(roomId) {
    const now = Date.now();
    const map = roomPresence.get(roomId);
    if (!map) return [];

    const active = [];
    for (const [key, entry] of map.entries()) {
        if (now - entry.lastSeen > PRESENCE_TTL_MS) {
            map.delete(key);
        } else if (!entry.hidden) {
            active.push(entry.username);
        }
    }
    return active;
}

app.post('/api/register', async (req, res) => {
    try {
        const username = String(req.body?.username || '').trim();
        const password = String(req.body?.password || '');

        if (!isValidUsername(username)) {
            return res.status(400).json({
                success: false,
                message: 'Username must be 3-32 characters (letters, numbers, ., _, @, -).'
            });
        }

        if (password.length < 6) {
            return res.status(400).json({
                success: false,
                message: 'Password must be at least 6 characters.'
            });
        }

        const data = readData();
        const exists = data.users.some(
            (u) => normalizeKey(u.username) === normalizeKey(username)
        );

        if (exists) {
            return res.status(409).json({
                success: false,
                message: 'Username is already taken.'
            });
        }

        const maxNum = data.users.reduce(
            (max, u) => Math.max(max, Number(u.memberNumber) || 0),
            0
        );
        const memberNumber = maxNum + 1;
        const joinedAt = new Date().toISOString();
        const passwordHash = await bcrypt.hash(password, 10);
        const initialRole = memberNumber === SITE_OWNER_MEMBER_NUMBER ? 'site_owner' : 'member';

        const newUser = {
            username,
            passwordHash,
            role: initialRole,
            memberNumber,
            joinedAt,
            lastSeenAt: joinedAt,
            lastRoom: 'general',
            createdAt: joinedAt
        };

        data.users.push(newUser);
        writeData(data);

        return res.status(201).json({
            success: true,
            user: {
                username: newUser.username,
                role: newUser.role,
                memberNumber: newUser.memberNumber
            }
        });
    } catch {
        return res.status(500).json({ success: false, message: 'Server error.' });
    }
});

app.post('/api/login', async (req, res) => {
    try {
        const username = String(req.body?.username || '').trim();
        const password = String(req.body?.password || '');

        if (!username || !password) {
            return res.status(400).json({
                success: false,
                message: 'Username and password are required.'
            });
        }

        const data = readData();
        const userIndex = data.users.findIndex(
            (u) => normalizeKey(u.username) === normalizeKey(username)
        );

        if (userIndex === -1) {
            return res.status(401).json({
                success: false,
                message: 'Invalid username or password.'
            });
        }

        const user = data.users[userIndex];
        let valid = false;

        if (user.passwordHash) {
            valid = await bcrypt.compare(password, user.passwordHash);
        } else if (typeof user.password === 'string') {
            valid = user.password === password;
            if (valid) {
                user.passwordHash = await bcrypt.hash(password, 10);
                delete user.password;
            }
        }

        if (!valid) {
            return res.status(401).json({
                success: false,
                message: 'Invalid username or password.'
            });
        }

        let changed = false;
        if (!user.memberNumber) {
            const maxNum = data.users.reduce(
                (max, u) => Math.max(max, Number(u.memberNumber) || 0),
                0
            );
            user.memberNumber = maxNum + 1;
            changed = true;
        }
        if (!user.joinedAt) {
            user.joinedAt = user.createdAt || new Date().toISOString();
            changed = true;
        }
        if (Number(user.memberNumber) === SITE_OWNER_MEMBER_NUMBER && user.role !== 'site_owner') {
            user.role = 'site_owner';
            changed = true;
        }
        if (changed) writeData(data);

        return res.json({
            success: true,
            user: {
                username: user.username,
                role: user.role || 'member',
                memberNumber: user.memberNumber
            }
        });
    } catch {
        return res.status(500).json({ success: false, message: 'Server error.' });
    }
});

app.get('/api/users-meta', (req, res) => {
    const data = readData();
    const meta = {};
    data.users.forEach((u, idx) => {
        const key = normalizeKey(u.username);
        if (!key) return;
        const memberNumber = Number(u.memberNumber) || idx + 1;
        const roleKey = memberNumber === SITE_OWNER_MEMBER_NUMBER ? 'site_owner' : u.role;
        const roleInfo = getRoleMeta(roleKey);
        meta[key] = {
            username: u.username,
            role: roleInfo.key,
            roleLabel: roleInfo.label,
            roleAr: roleInfo.ar,
            roleColor: roleInfo.color,
            rolePriority: roleInfo.priority,
            memberNumber,
            joinedAt: u.joinedAt || u.createdAt || null,
            lastSeenAt: u.lastSeenAt || null,
            lastRoom: u.lastRoom || 'general'
        };
    });
    res.json(meta);
});

app.post('/api/owner/sync-member-one', (req, res) => {
    const data = readData();
    const changed = ensureSiteOwner(data);
    if (changed) writeData(data);

    const ownerUser = data.users.find(
        (u, idx) => (Number(u.memberNumber) || idx + 1) === SITE_OWNER_MEMBER_NUMBER
    );
    const roleInfo = getRoleMeta(ownerUser?.role || 'site_owner');

    return res.json({
        success: true,
        memberNumber: SITE_OWNER_MEMBER_NUMBER,
        username: ownerUser?.username || null,
        role: roleInfo.key,
        roleLabel: roleInfo.label,
        roleAr: roleInfo.ar,
        roleColor: roleInfo.color
    });
});

app.post('/api/admin/set-role', (req, res) => {
    const actorKey = normalizeKey(req.body?.actorUsername);
    const targetKey = normalizeKey(req.body?.targetUsername);
    const newRole = normalizeRole(req.body?.role);

    if (!actorKey || !targetKey) {
        return res.status(400).json({ success: false, message: 'Missing actor or target username.' });
    }

    const data = readData();
    const actor = data.users.find((u) => normalizeKey(u.username) === actorKey);
    const target = data.users.find((u) => normalizeKey(u.username) === targetKey);

    if (!actor || !target) {
        return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const actorNum = Number(actor.memberNumber) || 0;
    const actorRole = getRoleMeta(actorNum === SITE_OWNER_MEMBER_NUMBER ? 'site_owner' : actor.role);
    if (actorRole.key !== 'site_owner') {
        return res.status(403).json({ success: false, message: 'Only site_owner can change roles.' });
    }

    const targetNum = Number(target.memberNumber) || 0;
    if (targetNum === SITE_OWNER_MEMBER_NUMBER && actorKey !== targetKey) {
        return res.status(403).json({ success: false, message: 'Cannot modify site_owner.' });
    }

    target.role = targetNum === SITE_OWNER_MEMBER_NUMBER ? 'site_owner' : newRole;
    writeData(data);

    const roleInfo = getRoleMeta(target.role);
    return res.json({
        success: true,
        target: target.username,
        role: roleInfo.key,
        roleLabel: roleInfo.label,
        roleAr: roleInfo.ar,
        roleColor: roleInfo.color
    });
});

app.get('/api/moderation/status/:username', (req, res) => {
    const data = readData();
    const status = getUserModeration(data, req.params.username);
    return res.json({ success: true, moderation: status });
});

app.post('/api/admin/moderate', (req, res) => {
    const actorKey = normalizeKey(req.body?.actorUsername);
    const targetKey = normalizeKey(req.body?.targetUsername);
    const action = String(req.body?.action || '').trim().toLowerCase();
    const roomId = String(req.body?.room || '').trim();

    if (!actorKey || !targetKey || !action) {
        return res.status(400).json({ success: false, message: 'Missing moderation parameters.' });
    }

    const data = readData();
    const actor = data.users.find((u) => normalizeKey(u.username) === actorKey);
    const target = data.users.find((u) => normalizeKey(u.username) === targetKey);

    if (!actor || !target) {
        return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const actorNum = Number(actor.memberNumber) || 0;
    const actorRole = getRoleMeta(actorNum === SITE_OWNER_MEMBER_NUMBER ? 'site_owner' : actor.role);
    if (actorRole.key !== 'site_owner') {
        return res.status(403).json({ success: false, message: 'Only site_owner can use moderation commands.' });
    }

    const targetNum = Number(target.memberNumber) || 0;
    if (targetNum === SITE_OWNER_MEMBER_NUMBER && actorKey !== targetKey) {
        return res.status(403).json({ success: false, message: 'Cannot moderate site_owner.' });
    }

    data.moderation = data.moderation && typeof data.moderation === 'object' ? data.moderation : {};
    const current = getUserModeration(data, targetKey);

    if (action === 'ban') {
        current.banned = true;
    } else if (action === 'unban') {
        current.banned = false;
    } else if (action === 'mute') {
        current.muted = true;
    } else if (action === 'unmute') {
        current.muted = false;
    } else if (action === 'kick') {
        current.kickedUntil = Date.now() + 25000;
        if (roomId && roomPresence.has(roomId)) {
            roomPresence.get(roomId).delete(targetKey);
        }
    } else if (action === 'unkick') {
        current.kickedUntil = 0;
    } else {
        return res.status(400).json({ success: false, message: 'Unknown action.' });
    }

    current.updatedAt = new Date().toISOString();
    data.moderation[targetKey] = current;
    writeData(data);

    return res.json({ success: true, action, target: target.username, moderation: current });
});

app.get('/api/profiles', (req, res) => {
    res.json(getProfilesMap());
});

app.get('/api/profile/:username', (req, res) => {
    const key = normalizeKey(req.params.username);
    const profiles = getProfilesMap();
    res.json({ profile: profiles[key] || null });
});

app.put('/api/profile/:username', (req, res) => {
    const key = normalizeKey(req.params.username);
    if (!key) {
        return res.status(400).json({ success: false, message: 'Missing username.' });
    }

    const incoming = req.body?.profile;
    if (!incoming || typeof incoming !== 'object') {
        return res.status(400).json({ success: false, message: 'Invalid profile payload.' });
    }

    const data = readData();
    const current = data.profiles[key] || {};

    const merged = {
        ...current,
        ...incoming,
        features: {
            ...(current.features || {}),
            ...(incoming.features || {})
        },
        updatedAt: new Date().toISOString()
    };

    data.profiles[key] = merged;
    writeData(data);

    return res.json({ success: true, profile: merged });
});

app.post('/api/upload-song', (req, res) => {
    try {
        const username = normalizeKey(req.headers['x-username'] || req.query?.username || '')
            .replace(/[^a-z0-9._@-]/g, '');

        if (!username) {
            return res.status(400).json({ success: false, message: 'Missing username.' });
        }

        const rawExt = String(req.headers['x-file-ext'] || '.mp3').toLowerCase();
        const allowedExts = new Set(['.mp3', '.ogg', '.wav', '.m4a', '.webm']);
        const ext = allowedExts.has(rawExt) ? rawExt : '.mp3';

        const chunks = [];
        let totalBytes = 0;
        let aborted = false;
        const maxBytes = 8 * 1024 * 1024;

        req.on('data', (chunk) => {
            totalBytes += chunk.length;
            if (totalBytes > maxBytes) {
                aborted = true;
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });

        req.on('end', () => {
            if (aborted || totalBytes > maxBytes) {
                return res.status(413).json({ success: false, message: 'Song too large (max 8MB).' });
            }
            if (!chunks.length) {
                return res.status(400).json({ success: false, message: 'Empty audio file.' });
            }

            fs.readdirSync(SONGS_DIR).forEach((f) => {
                if (f.startsWith(`${username}.`)) {
                    try {
                        fs.unlinkSync(path.join(SONGS_DIR, f));
                    } catch {}
                }
            });

            const fileName = `${username}${ext}`;
            const filePath = path.join(SONGS_DIR, fileName);
            fs.writeFileSync(filePath, Buffer.concat(chunks));

            const songUrl = `/uploads/songs/${fileName}?v=${Date.now()}`;
            const data = readData();
            const current = data.profiles[username] || {};
            data.profiles[username] = {
                ...current,
                songUrl,
                features: {
                    ...(current.features || {}),
                    showSongAuto: true
                },
                updatedAt: new Date().toISOString()
            };
            writeData(data);

            return res.json({ success: true, songUrl });
        });
    } catch {
        return res.status(500).json({ success: false, message: 'Upload failed.' });
    }
});

app.post('/api/presence', (req, res) => {
    const roomId = String(req.body?.room || 'general').trim() || 'general';
    const username = String(req.body?.username || '').trim();
    const hidden = Boolean(req.body?.hidden);

    if (!username) {
        return res.status(400).json({ error: 'Missing username' });
    }

    const key = normalizeKey(username);
    const now = Date.now();
    const data = readData();

    const modStatus = getUserModeration(data, key);
    if (modStatus.banned) {
        return res.status(403).json({ success: false, banned: true, moderation: modStatus });
    }
    if (modStatus.kickedUntil > Date.now()) {
        return res.status(403).json({ success: false, kicked: true, moderation: modStatus });
    }

    if (!roomPresence.has(roomId)) {
        roomPresence.set(roomId, new Map());
    }

    roomPresence.get(roomId).set(key, {
        username,
        roomId,
        hidden,
        lastSeen: now
    });

    const uIdx = data.users.findIndex((u) => normalizeKey(u.username) === key);
    if (uIdx !== -1) {
        data.users[uIdx].lastSeenAt = new Date(now).toISOString();
        data.users[uIdx].lastRoom = roomId;
        if (!data.users[uIdx].memberNumber) {
            const maxNum = data.users.reduce(
                (max, u) => Math.max(max, Number(u.memberNumber) || 0),
                0
            );
            data.users[uIdx].memberNumber = maxNum + 1;
        }
        if (Number(data.users[uIdx].memberNumber) === SITE_OWNER_MEMBER_NUMBER) {
            data.users[uIdx].role = 'site_owner';
        }
        if (!data.users[uIdx].joinedAt) {
            data.users[uIdx].joinedAt = data.users[uIdx].createdAt || new Date(now).toISOString();
        }
        writeData(data);
    }

    const users = cleanupAndGetRoomUsers(roomId);
    return res.json({ success: true, users });
});

app.post('/api/presence/leave', (req, res) => {
    const roomId = String(req.body?.room || 'general').trim() || 'general';
    const username = normalizeKey(req.body?.username);
    if (username && roomPresence.has(roomId)) {
        roomPresence.get(roomId).delete(username);
    }
    return res.json({ success: true });
});

app.get('/api/messages', (req, res) => {
    const roomId = String(req.query?.room || '').trim();
    const data = readData();
    const messages = roomId
        ? data.messages.filter((m) => (m.room || 'general') === roomId)
        : data.messages;
    res.json(messages);
});

app.post('/api/messages', (req, res) => {
    const sender = String(req.body?.sender || '').trim();
    const text = String(req.body?.text || '').trim();
    const room = String(req.body?.room || 'general').trim() || 'general';

    if (!sender || !text) {
        return res.status(400).json({ error: 'Missing sender or text' });
    }

    const data = readData();
    const modStatus = getUserModeration(data, sender);
    if (modStatus.banned) {
        return res.status(403).json({ error: 'Banned', banned: true });
    }
    if (modStatus.muted) {
        return res.status(403).json({ error: 'Muted', muted: true });
    }

    const newMessage = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        room,
        sender,
        text,
        time: new Date().toLocaleTimeString('ar-DZ', { hour: '2-digit', minute: '2-digit' })
    };

    data.messages.push(newMessage);
    writeData(data);

    res.json({ success: true, message: newMessage });
});

app.listen(PORT, () => {
    console.log(`MOUH CHAT server running at http://localhost:${PORT}`);
});