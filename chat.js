const SUPABASE_URL = 'https://gzssjkhjmasanlxzkejt.supabase.co';
const SUPABASE_KEY = 'sb_publishable_X0F7qYsRzfv44vjg_4R3cA_EKqH_z6W';
const STORAGE_BUCKET = 'chat-media';
const MESSAGES_TABLE = 'messages';
const sbClient = window.supabase?.createClient
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY)
    : null;

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const AUDIO_TYPES = ['audio/mpeg', 'audio/mp3', 'audio/ogg', 'audio/wav', 'audio/mp4', 'audio/aac'];

const ROOM_INFO = {
    general: { name: 'الروم العامة', badge: '🌐', img: 'assets/general.png' },
    algeria: { name: 'روم الجزائر', badge: '🇩🇿', img: 'assets/algeria.png' },
    'ahad-friends': { name: 'عهد الأصدقاء', badge: '🤝', img: 'assets/friends.png' },
    'hala-madrid': { name: 'هلا مدريد', badge: '👑', img: 'assets/madrid.png' }
};

const ROLE_BADGES = {
    site_owner:  { icon: '♛', label: 'SITE OWNER',  color: '#fbbf24', bg: 'rgba(18, 18, 22, 0.94)', priority: 110 },
    owner:       { icon: '♔', label: 'OWNER',       color: '#f59e0b', bg: 'rgba(24, 19, 10, 0.92)', priority: 100 },
    super_owner: { icon: '✦', label: 'SUPER OWNER', color: '#fde047', bg: 'rgba(26, 24, 10, 0.92)', priority: 90 },
    super_admin: { icon: '◆', label: 'SUPER ADMIN', color: '#f87171', bg: 'rgba(30, 14, 18, 0.92)', priority: 80 },
    admin:       { icon: '★', label: 'ADMIN',       color: '#fb923c', bg: 'rgba(30, 18, 10, 0.92)', priority: 70 },
    premium:     { icon: '❖', label: 'PREMIUM',     color: '#c084fc', bg: 'rgba(24, 14, 34, 0.92)', priority: 50 },
    member:      { icon: '•', label: 'MEMBER',      color: '#cbd5e1', bg: 'rgba(30, 41, 59, 0.72)', priority: 10 }
};

const renderedMessageIds = new Set();
let remoteProfilesCache = {};
let usersMetaCache = {};
let currentRoomId = 'general';
let currentUser = null;
let syncTimer = null;
let liteModeEnabled = false;
let presenceChannel = null;

function getCurrentUser() {
    const raw = sessionStorage.getItem('mouhUser') || localStorage.getItem('mouhUser');
    if (!raw) return null;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

function getRoleInfo(meta) {
    const key = String(meta?.role || 'member').toLowerCase().replace(/\s+/g, '_');
    const base = ROLE_BADGES[key] || ROLE_BADGES.member;
    return {
        key,
        icon: base.icon,
        label: base.label,
        color: base.color,
        bg: base.bg,
        priority: Number(meta?.rolePriority) || base.priority
    };
}

function createRoleBadgeElement(meta, extraClass = '') {
    const role = getRoleInfo(meta);
    const badge = document.createElement('span');
    badge.className = `role-badge role-${role.key} ${extraClass}`.trim();
    badge.style.color = role.color;
    badge.style.background = role.bg;
    badge.style.borderColor = `${role.color}88`;

    const icon = document.createElement('span');
    icon.className = 'role-icon';
    icon.textContent = role.icon;

    const text = document.createElement('span');
    text.className = 'role-label';
    text.textContent = role.label;

    badge.append(icon, text);
    return badge;
}

function showToast(text) {
    const box = document.getElementById('toastBox');
    if (!box) return;
    box.textContent = text;
    box.hidden = false;
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => {
        box.hidden = true;
    }, 2600);
}

function validateMediaFile(file, kind = 'any') {
    if (!file) throw new Error('لم يتم اختيار ملف.');
    const isImg = IMAGE_TYPES.includes(file.type);
    const isAud = AUDIO_TYPES.includes(file.type);

    if (kind === 'image' && !isImg) throw new Error('اختر صورة فقط (JPG, PNG, WEBP, GIF).');
    if (kind === 'audio' && !isAud) throw new Error('اختر ملف صوتي فقط (MP3, OGG, WAV, AAC).');
    if (kind === 'any' && !isImg && !isAud) throw new Error('نوع الملف غير مدعوم.');

    const maxBytes = isAud ? 20 * 1024 * 1024 : 8 * 1024 * 1024;
    if (file.size > maxBytes) {
        throw new Error(isAud ? 'الحد الأقصى للأغنية 20MB.' : 'الحد الأقصى للصورة 8MB.');
    }
    return { isImg, isAud };
}

async function uploadFileToSupabase(file, folder = 'uploads', kind = 'any') {
    if (!sbClient) throw new Error('عميل Supabase غير جاهز.');
    const { isAud } = validateMediaFile(file, kind);
    const ext = file.name.split('.').pop()?.toLowerCase() || (isAud ? 'mp3' : 'jpg');
    const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const filePath = `${folder}/${safeName}`;

    const { error } = await sbClient.storage
        .from(STORAGE_BUCKET)
        .upload(filePath, file, { cacheControl: '3600', upsert: false });

    if (error) throw error;

    const { data } = sbClient.storage.from(STORAGE_BUCKET).getPublicUrl(filePath);
    return {
        url: data.publicUrl,
        mediaType: isAud ? 'audio' : 'image',
        path: filePath
    };
}

function getLocalProfileForUser(username) {
    const uname = String(username || 'guest').toLowerCase();
    try {
        const raw = localStorage.getItem(`mouhProfile_${uname}`);
        return raw ? JSON.parse(raw) : {};
    } catch {
        return {};
    }
}

function getSavedProfileForUser(username) {
    const uname = String(username || 'guest').toLowerCase();
    const localProfile = getLocalProfileForUser(uname);
    const remoteProfile = remoteProfilesCache[uname] || {};
    return {
        ...localProfile,
        ...remoteProfile,
        features: {
            ...(localProfile.features || {}),
            ...(remoteProfile.features || {})
        }
    };
}

function getEffectiveName(username) {
    const cleanUser = String(username || 'guest');
    const profile = getSavedProfileForUser(cleanUser);
    const sessionUser = getCurrentUser();
    const sessionDisplay =
        sessionUser && String(sessionUser.username || '').toLowerCase() === cleanUser.toLowerCase()
            ? String(sessionUser.displayName || '').trim()
            : '';

    return String(profile.displayName || '').trim() || sessionDisplay || cleanUser;
}

function getRoomId() {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('room') || 'general';
    return ROOM_INFO[id] ? id : 'general';
}

function getLiteStorageKey() {
    const uname = String(currentUser?.username || 'guest').toLowerCase();
    return `mouhLiteMode_${uname}`;
}

function restartSyncInterval() {
    clearInterval(syncTimer);
    const delay = liteModeEnabled ? 9000 : 3500;
    syncTimer = setInterval(syncAll, delay);
}

function renderRoomHeader(roomId, user) {
    const info = ROOM_INFO[roomId];
    const titleEl = document.getElementById('roomTitle');
    const subEl = document.getElementById('roomSub');
    const badgeBox = document.getElementById('roomBadgeBox');

    if (titleEl) titleEl.textContent = info.name;
    document.title = `MOUH CHAT | ${info.name}`;

    if (subEl) {
        const profile = getSavedProfileForUser(user.username || 'guest');
        const shownName = getEffectiveName(user.username || 'guest');
        const roleInfo = getRoleInfo(usersMetaCache[String(user.username || '').toLowerCase()]);
        const statusText = profile?.features?.hideStatus ? 'مخفي' : 'متصل';
        subEl.textContent = `${statusText} • ${shownName} • ${roleInfo.label}`;
    }

    if (badgeBox && badgeBox.dataset.renderedRoom !== roomId) {
        badgeBox.dataset.renderedRoom = roomId;
        badgeBox.textContent = info.badge;
        const img = document.createElement('img');
        img.src = info.img;
        img.alt = info.name;
        img.onload = () => {
            badgeBox.textContent = '';
            badgeBox.appendChild(img);
        };
        img.onerror = () => {
            img.remove();
            badgeBox.textContent = info.badge;
        };
    }
}

function buildAvatarElement(displayName, profile, meta) {
    const role = getRoleInfo(meta);
    const avatar = document.createElement('div');
    avatar.className = 'msg-avatar';

    const avatarUrl = String(profile?.avatarUrl || '').trim();
    const accentColor = String(profile?.accentColor || '').trim() || role.color;

    avatar.style.borderColor = accentColor;
    avatar.style.background = profile?.accentColor || '#1e293b';

    if (avatarUrl) {
        const img = document.createElement('img');
        img.src = avatarUrl;
        img.alt = displayName;
        img.onerror = () => {
            img.remove();
            avatar.textContent = displayName.slice(0, 1).toUpperCase();
        };
        avatar.appendChild(img);
    } else {
        avatar.textContent = displayName.slice(0, 1).toUpperCase();
    }

    return avatar;
}

function appendMessage(username, text, customTime = null, msgId = null, media = null) {
    const feed = document.getElementById('messagesFeed');
    if (!feed) return;

    const dedupeKey = msgId || `${username}|${customTime || ''}|${text}|${media?.url || ''}`;
    if (renderedMessageIds.has(dedupeKey)) return;
    renderedMessageIds.add(dedupeKey);

    const cleanUser = username || 'guest';
    const key = cleanUser.toLowerCase();
    const profile = getSavedProfileForUser(cleanUser);
    const meta = usersMetaCache[key] || {};
    const role = getRoleInfo(meta);
    const displayName = getEffectiveName(cleanUser);
    const accentColor = String(profile.accentColor || '').trim();

    const row = document.createElement('div');
    row.className = `msg-row role-row-${role.key}`;
    row.dataset.username = key;
    row.style.borderRight = `3px solid ${accentColor || role.color}`;

    const avatar = buildAvatarElement(displayName, profile, meta);
    const content = document.createElement('div');
    content.className = 'msg-content';

    const time = customTime || new Date().toLocaleTimeString('ar-DZ', {
        hour: '2-digit',
        minute: '2-digit'
    });

    const headerStack = document.createElement('div');
    headerStack.className = 'msg-header-stack';

    const badge = createRoleBadgeElement(meta, 'msg-role-tag');
    const authorEl = document.createElement('span');
    authorEl.className = 'msg-author';
    authorEl.textContent = displayName;

    const timeEl = document.createElement('span');
    timeEl.className = 'msg-time';
    timeEl.textContent = time;

    headerStack.append(badge, authorEl, timeEl);

    const bodyEl = document.createElement('div');
    bodyEl.className = 'msg-text';
    bodyEl.textContent = text || '';

    content.append(headerStack, bodyEl);

    if (media?.url) {
        if (media.type === 'audio') {
            const audio = document.createElement('audio');
            audio.controls = true;
            audio.src = media.url;
            content.appendChild(audio);
        } else {
            const img = document.createElement('img');
            img.className = 'msg-image';
            img.src = media.url;
            img.alt = 'مرفق';
            content.appendChild(img);
        }
    }

    row.append(avatar, content);
    feed.appendChild(row);
    feed.scrollTop = feed.scrollHeight;
}

function renderUsersList(usernames = []) {
    const list = document.getElementById('usersList');
    if (!list) return;
    const unique = [...new Set(usernames.map((u) => String(u || '').trim()).filter(Boolean))];
    list.innerHTML = '';

    unique.forEach((uname) => {
        const key = uname.toLowerCase();
        const profile = getSavedProfileForUser(key);
        const meta = usersMetaCache[key] || {};
        const displayName = getEffectiveName(uname);

        const li = document.createElement('li');
        li.className = 'user-item';
        li.style.display = 'flex';
        li.style.alignItems = 'center';
        li.style.gap = '8px';

        const avatar = buildAvatarElement(displayName, profile, meta);
        avatar.style.width = '28px';
        avatar.style.height = '28px';
        avatar.style.flexShrink = '0';

        const label = document.createElement('span');
        label.textContent = `${displayName} • متصل`;

        li.append(avatar, label);
        list.appendChild(li);
    });
}

async function fetchRoomMessages() {
    if (!sbClient) return;
    const { data, error } = await sbClient
        .from(MESSAGES_TABLE)
        .select('*')
        .eq('room', currentRoomId)
        .order('created_at', { ascending: true })
        .limit(100);

    if (error) {
        console.error('fetchRoomMessages error:', error);
        return;
    }

    (data || []).forEach((row) => {
        appendMessage(
            row.username || 'guest',
            row.text || '',
            row.created_at
                ? new Date(row.created_at).toLocaleTimeString('ar-DZ', { hour: '2-digit', minute: '2-digit' })
                : null,
            row.id,
            row.media_url ? { url: row.media_url, type: row.media_type } : null
        );
    });
}

async function sendChatMessage(text, media = null) {
    const cleanText = String(text || '').trim();
    if (!cleanText && !media) return;
    if (!currentUser?.username) return;
    if (!sbClient) {
        showToast('عميل Supabase غير جاهز');
        return;
    }

    const payload = {
        room: currentRoomId,
        username: currentUser.username,
        text: cleanText,
        media_url: media?.url || null,
        media_type: media?.mediaType || media?.type || null
    };

    const { data, error } = await sbClient
        .from(MESSAGES_TABLE)
        .insert(payload)
        .select()
        .single();

    if (error) {
        console.error('sendChatMessage error:', error);
        showToast(`فشل الإرسال: ${error.message || 'تحقق من RLS/الجدول'}`);
        return;
    }

    appendMessage(
        data.username,
        data.text,
        new Date(data.created_at || Date.now()).toLocaleTimeString('ar-DZ', { hour: '2-digit', minute: '2-digit' }),
        data.id,
        data.media_url ? { url: data.media_url, type: data.media_type } : null
    );
}

function setupRealtimeAndPresence() {
    if (!sbClient || !currentUser?.username) return;
    if (presenceChannel) {
        sbClient.removeChannel(presenceChannel);
    }

    presenceChannel = sbClient.channel(`room:${currentRoomId}`, {
        config: { presence: { key: String(currentUser.username).toLowerCase() } }
    });

    presenceChannel
        .on('presence', { event: 'sync' }, () => {
            const state = presenceChannel.presenceState();
            const onlineUsers = Object.keys(state);
            renderUsersList(onlineUsers.length ? onlineUsers : [currentUser.username]);
        })
        .on(
            'postgres_changes',
            { event: 'INSERT', schema: 'public', table: MESSAGES_TABLE, filter: `room=eq.${currentRoomId}` },
            (payload) => {
                const row = payload.new;
                if (!row) return;
                appendMessage(
                    row.username,
                    row.text,
                    row.created_at
                        ? new Date(row.created_at).toLocaleTimeString('ar-DZ', { hour: '2-digit', minute: '2-digit' })
                        : null,
                    row.id,
                    row.media_url ? { url: row.media_url, type: row.media_type } : null
                );
            }
        )
        .subscribe(async (status) => {
            if (status === 'SUBSCRIBED') {
                await presenceChannel.track({
                    username: currentUser.username,
                    online_at: new Date().toISOString()
                });
                renderRoomHeader(currentRoomId, currentUser);
            }
        });
}

async function syncAll() {
    await fetchRoomMessages();
}

function openProfileEditorModal() {
    const key = String(currentUser?.username || 'guest').toLowerCase();
    const current = getSavedProfileForUser(key);

    let modal = document.getElementById('quickProfileModal');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'quickProfileModal';
        modal.style.cssText =
            'position:fixed;inset:0;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px;';
        modal.innerHTML = `
            <div style="background:#111827;color:#f8fafc;border:1px solid #334155;border-radius:14px;width:100%;max-width:400px;padding:18px;display:grid;gap:10px;">
                <h3 style="margin:0;font-size:17px;">تعديل البروفايل</h3>
                <label style="font-size:13px;">الاسم الظاهر</label>
                <input id="qpDisplayName" type="text" style="padding:8px 10px;border-radius:8px;border:1px solid #475569;background:#0f172a;color:#fff;">
                <label style="font-size:13px;">لون التمييز</label>
                <input id="qpAccent" type="color" style="width:100%;height:38px;border:none;background:transparent;">
                <label style="font-size:13px;">صورة الحساب من الجهاز</label>
                <input id="qpAvatarFile" type="file" accept="image/*">
                <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:6px;">
                    <button type="button" id="qpCancelBtn" style="padding:8px 14px;border-radius:8px;border:1px solid #475569;background:#1e293b;color:#fff;cursor:pointer;">إلغاء</button>
                    <button type="button" id="qpSaveBtn" style="padding:8px 14px;border-radius:8px;border:none;background:#2563eb;color:#fff;cursor:pointer;">حفظ</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);

        modal.querySelector('#qpCancelBtn').addEventListener('click', () => modal.remove());
        modal.addEventListener('click', (e) => {
            if (e.target === modal) modal.remove();
        });
    }

    modal.querySelector('#qpDisplayName').value = current.displayName || '';
    modal.querySelector('#qpAccent').value = current.accentColor || '#7c1d4c';

    const saveBtn = modal.querySelector('#qpSaveBtn');
    saveBtn.onclick = async () => {
        saveBtn.disabled = true;
        saveBtn.textContent = 'جاري الحفظ...';
        try {
            const displayName = modal.querySelector('#qpDisplayName').value.trim();
            const accentColor = modal.querySelector('#qpAccent').value;
            const file = modal.querySelector('#qpAvatarFile').files?.[0] || null;

            let avatarUrl = current.avatarUrl || '';
            if (file) {
                const uploaded = await uploadFileToSupabase(file, `avatars/${key}`, 'image');
                avatarUrl = uploaded.url;
            }

            const merged = { ...current, displayName, accentColor, avatarUrl };
            localStorage.setItem(`mouhProfile_${key}`, JSON.stringify(merged));
            remoteProfilesCache[key] = merged;

            renderRoomHeader(currentRoomId, currentUser);
            renderUsersList([currentUser.username]);
            setupRealtimeAndPresence();
            showToast('تم حفظ البروفايل');
            modal.remove();
        } catch (err) {
            showToast(err.message || 'تعذر حفظ البروفايل');
        } finally {
            saveBtn.disabled = false;
            saveBtn.textContent = 'حفظ';
        }
    };
}

function bindTopControls() {
    const settingsBtn = document.getElementById('settingsBtn');
    const settingsMenu = document.getElementById('settingsMenu');
    settingsBtn?.addEventListener('click', () => {
        const isOpen = settingsMenu?.classList.toggle('open');
        settingsBtn.setAttribute('aria-expanded', String(Boolean(isOpen)));
    });

    document.getElementById('editProfileBtn')?.addEventListener('click', () => {
        settingsMenu?.classList.remove('open');
        openProfileEditorModal();
    });

    document.getElementById('chatLogoutBtn')?.addEventListener('click', () => {
        sessionStorage.removeItem('mouhUser');
        localStorage.removeItem('mouhUser');
        window.location.href = 'index.html';
    });

    document.getElementById('closeDrawerBtn')?.addEventListener('click', () => {
        document.getElementById('sideDrawer')?.classList.add('hidden');
    });

    document.querySelectorAll('.top-action-btn[data-panel]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const drawer = document.getElementById('sideDrawer');
            const title = document.getElementById('drawerTitle');
            const body = document.getElementById('drawerBody');
            if (!drawer || !title || !body) return;
            title.textContent = btn.textContent.trim();
            body.textContent = 'هذه اللوحة قيد التطوير.';
            drawer.classList.remove('hidden');
        });
    });
}

document.addEventListener('DOMContentLoaded', async () => {
    currentUser = getCurrentUser();
    if (!currentUser) {
        window.location.href = 'index.html';
        return;
    }

    currentRoomId = getRoomId();
    liteModeEnabled = localStorage.getItem(getLiteStorageKey()) === '1';

    renderRoomHeader(currentRoomId, currentUser);
    renderUsersList([currentUser.username]);
    bindTopControls();

    const form = document.getElementById('chatForm');
    const input = document.getElementById('messageInput');
    form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const val = input?.value || '';
        if (!val.trim()) return;
        input.value = '';
        await sendChatMessage(val);
    });

    setupRealtimeAndPresence();
    await fetchRoomMessages();
    restartSyncInterval();
});
