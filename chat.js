import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://gzssjkhjmasanlxzkejt.supabase.co';
const SUPABASE_KEY = 'sb_publishable_X0F7qYsRzfv44vjg_4R3cA_EKqH_z6W';
const STORAGE_BUCKET = 'chat-media';
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const AUDIO_TYPES = ['audio/mpeg', 'audio/mp3', 'audio/ogg', 'audio/wav', 'audio/mp4', 'audio/aac'];

const ROOM_INFO = {
    general: { name: 'الروم العامة', badge: '🌐', img: '/assets/general.png' },
    algeria: { name: 'روم الجزائر', badge: '🇩🇿', img: '/assets/algeria.png' },
    'ahad-friends': { name: 'عهد الأصدقاء', badge: '🤝', img: '/assets/friends.png' },
    'hala-madrid': { name: 'هلا مدريد', badge: '👑', img: '/assets/madrid.png' }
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
let metaSyncCounter = 0;
let currentModerationState = { banned: false, muted: false, kickedUntil: 0 };
let selectedChatMediaFile = null;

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

function isCurrentUserSiteOwner() {
    const uname = String(currentUser?.username || '').trim().toLowerCase();
    if (!uname) return false;

    const meta = usersMetaCache[uname];
    if (meta) {
        return meta.role === 'site_owner' || Number(meta.memberNumber) === 1;
    }

    return currentUser?.role === 'site_owner' || Number(currentUser?.memberNumber) === 1;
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
    }, 2400);
}

/* =========================================================
   رفع الملفات من الجهاز إلى Supabase Storage (بدون روابط)
   ========================================================= */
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
    const { isAud } = validateMediaFile(file, kind);
    const ext = file.name.split('.').pop()?.toLowerCase() || (isAud ? 'mp3' : 'jpg');
    const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const filePath = `${folder}/${safeName}`;

    const { error } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(filePath, file, { cacheControl: '3600', upsert: false });

    if (error) throw error;

    const { data } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(filePath);
    return {
        url: data.publicUrl,
        mediaType: isAud ? 'audio' : 'image',
        path: filePath
    };
}

function pickLocalFile(accept, kind) {
    return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = accept;
        input.hidden = true;
        document.body.appendChild(input);

        input.addEventListener('change', () => {
            const file = input.files?.[0] || null;
            input.remove();
            if (!file) return resolve(null);
            try {
                validateMediaFile(file, kind);
                resolve(file);
            } catch (err) {
                showToast(err.message);
                resolve(null);
            }
        });

        input.click();
    });
}

async function saveProfilePatch(username, patch) {
    const key = String(username || '').toLowerCase();
    const current = getSavedProfileForUser(key);
    const merged = {
        ...current,
        ...patch,
        features: {
            ...(current.features || {}),
            ...(patch.features || {})
        }
    };

    try {
        localStorage.setItem(`mouhProfile_${key}`, JSON.stringify(merged));
    } catch {}
    remoteProfilesCache[key] = merged;

    // محاولة حفظ في Supabase profiles إذا كان الجدول متاحاً
    try {
        await supabase.from('profiles').upsert({
            username: key,
            avatar_url: merged.avatarUrl || null,
            banner_url: merged.bannerUrl || null,
            song_url: merged.songUrl || null
        }, { onConflict: 'username' });
    } catch {}

    // إبقاء التوافق مع السيرفر المحلي إن وجد
    try {
        await fetch('/api/profiles', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: key, profile: merged })
        });
    } catch {}

    return merged;
}

function ensureBanScreen() {
    let el = document.getElementById('siteBanScreen');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'siteBanScreen';
    el.className = 'site-ban-screen hidden';
    el.innerHTML = `
        <div class="site-ban-box">
            <h2>تم حظرك من الموقع</h2>
            <p>انتظر حتى يتم إلغاء الحظر.</p>
        </div>
    `;
    document.body.appendChild(el);
    return el;
}

function applyModerationUI(mod) {
    currentModerationState = mod || { banned: false, muted: false, kickedUntil: 0 };
    const banScreen = ensureBanScreen();
    const input = document.getElementById('messageInput');
    const sendBtn = document.querySelector('.send-btn');

    if (currentModerationState.banned) {
        banScreen.classList.remove('hidden');
        if (input) input.disabled = true;
        if (sendBtn) sendBtn.disabled = true;
        return;
    }

    banScreen.classList.add('hidden');

    if (currentModerationState.kickedUntil > Date.now()) {
        showToast('تم طردك من الروم');
        window.location.href = '/';
        return;
    }

    if (input) {
        input.disabled = Boolean(currentModerationState.muted);
        input.placeholder = currentModerationState.muted
            ? 'أنت مكتوم حالياً في هذه الروم...'
            : 'اكتب رسالتك هنا...';
    }
    if (sendBtn) sendBtn.disabled = Boolean(currentModerationState.muted);
}

async function checkMyModerationStatus() {
    if (!currentUser?.username) return;
    try {
        const res = await fetch(`/api/moderation/status/${encodeURIComponent(currentUser.username)}`, {
            cache: 'no-store'
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.moderation) applyModerationUI(data.moderation);
    } catch {}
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

function applyLiteMode(enabled, notify = false) {
    liteModeEnabled = Boolean(enabled);
    document.body.classList.toggle('lite-mode', liteModeEnabled);

    try {
        localStorage.setItem(getLiteStorageKey(), liteModeEnabled ? '1' : '0');
    } catch {}

    const btn = document.getElementById('liteModeBtn');
    if (btn) {
        btn.textContent = liteModeEnabled ? 'الوضع الخفيف: مفعّل' : 'الوضع الخفيف';
        btn.setAttribute('aria-pressed', String(liteModeEnabled));
    }

    restartSyncInterval();
    if (notify) {
        showToast(liteModeEnabled ? 'تم تفعيل الوضع الخفيف لك فقط' : 'تم إيقاف الوضع الخفيف');
    }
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

async function loadAllProfilesFromServer() {
    try {
        const res = await fetch('/api/profiles', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (!data || typeof data !== 'object') return;

        const normalized = {};
        Object.entries(data).forEach(([key, value]) => {
            if (value && typeof value === 'object') {
                normalized[String(key).toLowerCase()] = value;
            }
        });
        remoteProfilesCache = { ...remoteProfilesCache, ...normalized };
    } catch {}
}

async function loadUsersMetaFromServer() {
    try {
        const res = await fetch('/api/users-meta', { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        if (data && typeof data === 'object') {
            usersMetaCache = data;
            window.mouhUsersMetaCache = usersMetaCache;
        }
    } catch {}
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

function formatDateYMD(isoStr) {
    if (!isoStr) return 'غير معروف';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return 'غير معروف';
    return d.toISOString().slice(0, 10);
}

function formatLastSeen(meta) {
    if (!meta?.lastSeenAt) return 'غير متاح';
    const d = new Date(meta.lastSeenAt);
    if (Number.isNaN(d.getTime())) return 'غير متاح';
    const roomName = ROOM_INFO[meta.lastRoom]?.name || meta.lastRoom || 'عامة';
    const time = d.toLocaleTimeString('ar-DZ', { hour: '2-digit', minute: '2-digit' });
    return `${time} / ${roomName}`;
}

function renderCardCommandsPane(backdrop, targetUsername) {
    const pane = backdrop.querySelector('[data-ucpane="cmd"]');
    if (!pane) return;

    if (!isCurrentUserSiteOwner()) {
        pane.textContent = 'الأوامر متاحة لصاحب الموقع فقط.';
        return;
    }

    const key = String(targetUsername || '').toLowerCase();
    pane.innerHTML = `
        <div class="uc-cmd-grid">
            <button type="button" class="uc-cmd-btn ban" data-mod="ban">حظر</button>
            <button type="button" class="uc-cmd-btn kick" data-mod="kick">طرد</button>
            <button type="button" class="uc-cmd-btn mute" data-mod="mute">كتم</button>
            <button type="button" class="uc-cmd-btn unmute" data-mod="unmute">فك الكتم</button>
            <button type="button" class="uc-cmd-btn unkick" data-mod="unkick">فك الطرد</button>
            <button type="button" class="uc-cmd-btn unban" data-mod="unban">فك الحظر</button>
        </div>
        <div class="uc-cmd-status" id="ucCmdStatus">جاري جلب الحالة...</div>
    `;

    const statusEl = pane.querySelector('#ucCmdStatus');
    fetch(`/api/moderation/status/${encodeURIComponent(key)}`, { cache: 'no-store' })
        .then((r) => r.json())
        .then((d) => {
            const m = d?.moderation || {};
            statusEl.textContent = `الحالة: ${m.banned ? 'محظور' : 'غير محظور'} • ${m.muted ? 'مكتوم' : 'غير مكتوم'}`;
        })
        .catch(() => {
            statusEl.textContent = 'تعذر جلب الحالة.';
        });

    pane.querySelectorAll('.uc-cmd-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const action = btn.dataset.mod;
            const res = await fetch('/api/admin/moderate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    actorUsername: currentUser.username,
                    targetUsername,
                    action,
                    room: currentRoomId
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                showToast(data.message || 'تعذر تنفيذ الأمر');
                return;
            }
            showToast(`تم تنفيذ: ${btn.textContent}`);
            renderCardCommandsPane(backdrop, targetUsername);
            await sendPresenceHeartbeat();
        });
    });
}

function ensureUserCardModal() {
    let backdrop = document.getElementById('userCardBackdrop');
    if (backdrop) return backdrop;

    backdrop = document.createElement('div');
    backdrop.id = 'userCardBackdrop';
    backdrop.className = 'user-card-backdrop hidden';
    backdrop.innerHTML = `
        <div class="user-card-modal" id="userCardModal" role="dialog" aria-modal="true">
            <button type="button" class="uc-close" id="ucCloseBtn" aria-label="إغلاق">×</button>
            <div class="uc-banner" id="ucBanner"></div>
            <div class="uc-top">
                <div class="uc-avatar" id="ucAvatar"></div>
                <div class="uc-head-info">
                    <div class="uc-role-row">
                        <span class="role-badge" id="ucRoleBadge"></span>
                        <span class="uc-dot" id="ucDot"></span>
                    </div>
                    <div class="uc-name" id="ucName"></div>
                    <div class="uc-sub" id="ucSub"></div>
                    <div class="uc-actions">
                        <button type="button" class="uc-btn blue" id="ucDmBtn">محادثة خاصة</button>
                        <button type="button" class="uc-btn green" id="ucFriendBtn">إضافة صديق</button>
                        <button type="button" class="uc-btn red" id="ucIgnoreBtn">تجاهل</button>
                        <button type="button" class="uc-btn dark" id="ucReportBtn">إبلاغ</button>
                        <button type="button" class="uc-btn gold hidden" id="ucEditRoleBtn">تعديل</button>
                    </div>
                    <div class="uc-media-picker hidden" id="ucMediaPicker">
                        <button type="button" class="uc-btn blue" id="ucPickAvatarBtn">اختيار صورة من الجهاز</button>
                        <button type="button" class="uc-btn dark" id="ucPickBannerBtn">اختيار خلفية من الجهاز</button>
                        <button type="button" class="uc-btn dark" id="ucPickSongBtn">اختيار أغنية من الجهاز</button>
                    </div>
                    <div class="uc-role-editor hidden" id="ucRoleEditor">
                        <select class="uc-role-select" id="ucRoleSelect">
                            <option value="site_owner">♛ SITE OWNER</option>
                            <option value="owner">♔ OWNER</option>
                            <option value="super_owner">✦ SUPER OWNER</option>
                            <option value="super_admin">◆ SUPER ADMIN</option>
                            <option value="admin">★ ADMIN</option>
                            <option value="premium">❖ PREMIUM</option>
                            <option value="member">• MEMBER</option>
                        </select>
                        <button type="button" class="uc-role-save" id="ucRoleSaveBtn">حفظ الرتبة</button>
                    </div>
                </div>
            </div>
            ...
        </div>
    `;
    document.body.appendChild(backdrop);

    const audio = backdrop.querySelector('#ucAudioPlayer');
    const modal = backdrop.querySelector('#userCardModal');
    const editor = backdrop.querySelector('#ucRoleEditor');
    const mediaPicker = backdrop.querySelector('#ucMediaPicker');
    const editBtn = backdrop.querySelector('#ucEditRoleBtn');
    const roleSelect = backdrop.querySelector('#ucRoleSelect');
    const saveRoleBtn = backdrop.querySelector('#ucRoleSaveBtn');
    let closing = false;

    const enforcePlay = () => {
        if (!closing && !backdrop.classList.contains('hidden') && audio?.src && audio.paused) {
            audio.play().catch(() => {});
        }
    };

    audio?.addEventListener('pause', enforcePlay);
    modal.addEventListener('pointerdown', enforcePlay);

    const closeCard = () => {
        closing = true;
        editor?.classList.add('hidden');
        mediaPicker?.classList.add('hidden');
        audio?.pause();
        audio?.removeAttribute('src');
        backdrop.classList.add('hidden');
        closing = false;
    };

    backdrop.querySelector('#ucCloseBtn').addEventListener('click', closeCard);
    backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeCard();
    });

    // أزرار اختيار الملفات من الجهاز لصاحب الحساب فقط (بدون روابط)
    backdrop.querySelector('#ucPickAvatarBtn')?.addEventListener('click', async () => {
        const target = modal.dataset.targetUsername;
        if (!target || String(target).toLowerCase() !== String(currentUser?.username || '').toLowerCase()) return;
        const file = await pickLocalFile('image/*', 'image');
        if (!file) return;
        showToast('جاري رفع الصورة...');
        const up = await uploadFileToSupabase(file, `avatars/${target.toLowerCase()}`, 'image');
        await saveProfilePatch(target, { avatarUrl: up.url });
        openUserViewCard(target);
        if (typeof window.refreshChatMessagesProfile === 'function') await window.refreshChatMessagesProfile();
        showToast('تم تحديث صورة الحساب');
    });

    backdrop.querySelector('#ucPickBannerBtn')?.addEventListener('click', async () => {
        const target = modal.dataset.targetUsername;
        if (!target || String(target).toLowerCase() !== String(currentUser?.username || '').toLowerCase()) return;
        const file = await pickLocalFile('image/*', 'image');
        if (!file) return;
        showToast('جاري رفع الخلفية...');
        const up = await uploadFileToSupabase(file, `banners/${target.toLowerCase()}`, 'image');
        await saveProfilePatch(target, { bannerUrl: up.url });
        openUserViewCard(target);
        showToast('تم تحديث خلفية البطاقة');
    });

    backdrop.querySelector('#ucPickSongBtn')?.addEventListener('click', async () => {
        const target = modal.dataset.targetUsername;
        if (!target || String(target).toLowerCase() !== String(currentUser?.username || '').toLowerCase()) return;
        const file = await pickLocalFile('audio/*', 'audio');
        if (!file) return;
        showToast('جاري رفع الأغنية...');
        const up = await uploadFileToSupabase(file, `songs/${target.toLowerCase()}`, 'audio');
        await saveProfilePatch(target, { songUrl: up.url });
        openUserViewCard(target);
        showToast('تم تحديث أغنية البطاقة');
    });

    editBtn?.addEventListener('click', () => {
        if (!isCurrentUserSiteOwner()) return;
        editor?.classList.toggle('hidden');
    });

    saveRoleBtn?.addEventListener('click', async () => {
        const targetUsername = modal.dataset.targetUsername;
        if (!targetUsername || !isCurrentUserSiteOwner()) return;

        const chosenRole = roleSelect.value;
        saveRoleBtn.disabled = true;
        saveRoleBtn.textContent = 'جاري الحفظ...';

        try {
            const res = await fetch('/api/admin/set-role', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    actorUsername: currentUser.username,
                    targetUsername,
                    role: chosenRole
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                showToast(data.message || 'تعذر تغيير الرتبة');
                return;
            }

            await loadUsersMetaFromServer();
            if (typeof window.refreshChatMessagesProfile === 'function') {
                await window.refreshChatMessagesProfile();
            }
            openUserViewCard(targetUsername);
            editor.classList.add('hidden');
            showToast(`تم إعطاء رتبة ${data.roleLabel || chosenRole}`);
        } catch {
            showToast('حدث خطأ أثناء الاتصال بالسيرفر');
        } finally {
            saveRoleBtn.disabled = false;
            saveRoleBtn.textContent = 'حفظ الرتبة';
        }
    });

    backdrop.querySelectorAll('.uc-tab').forEach((tab) => {
        tab.addEventListener('click', () => {
            backdrop.querySelectorAll('.uc-tab').forEach((t) => t.classList.remove('active'));
            backdrop.querySelectorAll('.uc-pane').forEach((p) => p.classList.remove('active'));
            tab.classList.add('active');
            backdrop.querySelector(`[data-ucpane="${tab.dataset.uctab}"]`)?.classList.add('active');
        });
    });

    backdrop.querySelector('#ucDmBtn')?.addEventListener('click', () => showToast('المحادثة الخاصة قيد التطوير'));
    backdrop.querySelector('#ucFriendBtn')?.addEventListener('click', () => showToast('تم إرسال طلب الصداقة'));
    backdrop.querySelector('#ucIgnoreBtn')?.addEventListener('click', () => showToast('تمت الإضافة لقائمة التجاهل'));
    backdrop.querySelector('#ucReportBtn')?.addEventListener('click', () => showToast('تم تسجيل البلاغ'));

    return backdrop;
}

function openUserViewCard(username) {
    const key = String(username || '').toLowerCase();
    const profile = getSavedProfileForUser(key);
    const meta = usersMetaCache[key] || {};
    const roleInfo = getRoleInfo(meta);
    const displayName = getEffectiveName(key);
    const accent = String(profile.accentColor || '#7c1d4c');
    const memberNum = Number(meta.memberNumber) || 1;

    const backdrop = ensureUserCardModal();
    const modal = backdrop.querySelector('#userCardModal');
    const banner = backdrop.querySelector('#ucBanner');
    const avatar = backdrop.querySelector('#ucAvatar');
    const audio = backdrop.querySelector('#ucAudioPlayer');
    const editBtn = backdrop.querySelector('#ucEditRoleBtn');
    const editor = backdrop.querySelector('#ucRoleEditor');
    const mediaPicker = backdrop.querySelector('#ucMediaPicker');
    const roleSelect = backdrop.querySelector('#ucRoleSelect');

    modal.dataset.targetUsername = username;
    modal.style.setProperty('--uc-accent', accent);
    const allowGlow = !liteModeEnabled && profile?.features?.profileGlow !== false;
    modal.style.boxShadow = allowGlow
        ? `0 0 36px ${accent}66, 0 24px 60px rgba(0, 0, 0, 0.85)`
        : '0 24px 60px rgba(0, 0, 0, 0.85)';

    if (banner) {
        banner.style.backgroundImage = profile.bannerUrl ? `url("${profile.bannerUrl}")` : 'none';
        banner.style.backgroundColor = accent;
    }

    if (avatar) {
        avatar.innerHTML = '';
        avatar.style.background = accent;
        if (profile.avatarUrl) {
            const img = document.createElement('img');
            img.src = profile.avatarUrl;
            img.alt = displayName;
            avatar.appendChild(img);
        } else {
            avatar.textContent = displayName.slice(0, 1).toUpperCase();
        }
    }

    const isSelf = String(currentUser?.username || '').toLowerCase() === key;
    mediaPicker?.classList.toggle('hidden', !isSelf);

    const hidden = Boolean(profile?.features?.hideStatus);
    const oldRoleBadge = backdrop.querySelector('#ucRoleBadge');
    const newRoleBadge = createRoleBadgeElement(meta);
    newRoleBadge.id = 'ucRoleBadge';
    oldRoleBadge?.replaceWith(newRoleBadge);

    if (isCurrentUserSiteOwner()) {
        editBtn?.classList.remove('hidden');
        if (roleSelect) roleSelect.value = ROLE_BADGES[roleInfo.key] ? roleInfo.key : 'member';
    } else {
        editBtn?.classList.add('hidden');
        editor?.classList.add('hidden');
    }

    renderCardCommandsPane(backdrop, username);

    const dot = backdrop.querySelector('#ucDot');
    if (dot) dot.style.background = hidden ? '#64748b' : '#22c55e';
    const nameEl = backdrop.querySelector('#ucName');
    if (nameEl) nameEl.textContent = displayName;
    const subEl = backdrop.querySelector('#ucSub');
    if (subEl) subEl.textContent = profile.subtitle || `@${username}`;

    const profileUrl = `${window.location.origin}/chat.html?room=${encodeURIComponent(currentRoomId)}#id${memberNum}`;
    const linkEl = backdrop.querySelector('#ucLink');
    if (linkEl) {
        linkEl.textContent = profileUrl;
        linkEl.href = profileUrl;
    }

    const setText = (sel, val) => {
        const el = backdrop.querySelector(sel);
        if (el) el.textContent = val;
    };
    setText('#ucAge', profile.age || 'غير محدد');
    setText('#ucGender', profile.gender === 'male' ? 'ذكر' : profile.gender === 'female' ? 'أنثى' : 'غير محدد');
    setText('#ucJoined', formatDateYMD(meta.joinedAt));
    setText('#ucCountry', profile.country || 'غير محدد');
    setText('#ucLastSeen', formatLastSeen(meta));
    setText('#ucBio', profile.bio || 'لا توجد نبذة.');
    setText('#ucAboutText', `الحساب رقم #${memberNum} (${username})`);

    const cleanSongUrl = String(profile.songUrl || '').trim();
    if (audio) {
        if (cleanSongUrl) {
            audio.src = cleanSongUrl;
            audio.loop = true;
            audio.volume = 0.65;
            audio.play().catch(() => {});
        } else {
            audio.pause();
            audio.removeAttribute('src');
        }
    }

    backdrop.classList.remove('hidden');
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
    avatar.style.cursor = 'pointer';
    avatar.addEventListener('click', () => openUserViewCard(cleanUser));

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
    authorEl.style.color = role.priority >= 70 ? role.color : '#f8fafc';
    authorEl.style.cursor = 'pointer';
    authorEl.addEventListener('click', () => openUserViewCard(cleanUser));

    headerStack.append(badge, authorEl);

    const bodyLine = document.createElement('div');
    bodyLine.className = 'msg-body-line';

    if (text) {
        const textEl = document.createElement('span');
        textEl.className = 'msg-text';
        textEl.textContent = text;
        bodyLine.appendChild(textEl);
    }

    if (media?.url && media?.type === 'image') {
        const img = document.createElement('img');
        img.src = media.url;
        img.alt = 'مرفق';
        img.className = 'msg-media-image';
        bodyLine.appendChild(img);
    } else if (media?.url && media?.type === 'audio') {
        const aud = document.createElement('audio');
        aud.controls = true;
        aud.preload = 'metadata';
        aud.src = media.url;
        aud.className = 'msg-media-audio';
        bodyLine.appendChild(aud);
    }

    const timeEl = document.createElement('span');
    timeEl.className = 'msg-time';
    timeEl.textContent = time;

    bodyLine.appendChild(timeEl);
    content.append(headerStack, bodyLine);

    row.append(avatar, content);
    feed.appendChild(row);
    feed.scrollTop = feed.scrollHeight;
}

async function sendRoomMessageWithMedia(text) {
    if (!currentUser?.username) return;
    if (currentModerationState.banned || currentModerationState.muted) return;

    let uploaded = null;
    if (selectedChatMediaFile) {
        showToast('جاري رفع الملف...');
        uploaded = await uploadFileToSupabase(
            selectedChatMediaFile,
            `rooms/${currentRoomId}`,
            'any'
        );
    }

    const payload = {
        room: currentRoomId,
        sender: currentUser.username,
        text: String(text || '').trim(),
        media_url: uploaded?.url || null,
        media_type: uploaded?.mediaType || null
    };

    try {
        await fetch('/api/messages', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
    } catch {}

    try {
        await supabase.from('messages').insert({
            room_id: currentRoomId,
            content: payload.text,
            media_url: payload.media_url,
            media_type: payload.media_type
        });
    } catch {}

    appendMessage(
        currentUser.username,
        payload.text,
        null,
        null,
        uploaded ? { url: uploaded.url, type: uploaded.mediaType } : null
    );

    selectedChatMediaFile = null;
    const preview = document.getElementById('mediaPreview');
    if (preview) preview.textContent = '';
}

function renderUsersList(usernames = []) {
    const usersList = document.getElementById('usersList');
    if (!usersList) return;
    usersList.innerHTML = '';

    const unique = [];
    const seen = new Set();
    usernames.forEach((name) => {
        const clean = String(name || '').trim();
        if (!clean) return;
        const key = clean.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        unique.push(clean);
    });

    unique.sort((a, b) => {
        const pa = getRoleInfo(usersMetaCache[a.toLowerCase()]).priority;
        const pb = getRoleInfo(usersMetaCache[b.toLowerCase()]).priority;
        return pb - pa;
    });

    unique.forEach((name) => {
        const key = name.toLowerCase();
        const profile = getSavedProfileForUser(name);
        const meta = usersMetaCache[key] || {};
        const role = getRoleInfo(meta);
        const displayName = getEffectiveName(name);
        const accentColor = String(profile.accentColor || '').trim() || role.color;

        const li = document.createElement('li');
        li.className = `user-item role-item-${role.key}`;
        li.style.cursor = 'pointer';
        li.addEventListener('click', () => openUserViewCard(name));

        const avatarWrap = document.createElement('div');
        avatarWrap.className = 'user-avatar-wrap';

        const avatar = document.createElement('div');
        avatar.className = 'user-avatar';
        avatar.style.borderColor = accentColor;
        if (profile.accentColor) avatar.style.background = profile.accentColor;

        const avatarUrl = String(profile.avatarUrl || '').trim();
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

        const dot = document.createElement('span');
        dot.className = 'dot-online';
        avatarWrap.append(avatar, dot);

        const textWrap = document.createElement('div');
        textWrap.className = 'user-text-wrap';

        const label = document.createElement('span');
        label.className = 'user-name';
        label.textContent = displayName;
        label.style.color = role.priority >= 70 ? role.color : '#f8fafc';

        const badge = createRoleBadgeElement(meta, 'user-role-tag');

        textWrap.append(label, badge);
        li.append(avatarWrap, textWrap);
        usersList.appendChild(li);
    });
}

async function loadRoomMessages() {
    try {
        const res = await fetch(`/api/messages?room=${encodeURIComponent(currentRoomId)}`, {
            cache: 'no-store'
        });
        if (!res.ok) return;
        const list = await res.json();
        if (!Array.isArray(list)) return;

        list.forEach((m) => {
            const media = m.media_url ? { url: m.media_url, type: m.media_type || 'image' } : null;
            appendMessage(m.sender, m.text, m.time, m.id || null, media);
        });
    } catch {}
}

async function sendPresenceHeartbeat() {
    if (!currentUser?.username) return;
    const profile = getSavedProfileForUser(currentUser.username);
    const hidden = Boolean(profile?.features?.hideStatus);

    try {
        const res = await fetch('/api/presence', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                room: currentRoomId,
                username: currentUser.username,
                hidden
            })
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 403) {
            if (data?.banned) {
                applyModerationUI({ banned: true, muted: false, kickedUntil: 0 });
                return;
            }
            if (data?.kicked) {
                applyModerationUI({ banned: false, muted: false, kickedUntil: Date.now() + 25000 });
                return;
            }
        }
        if (!res.ok) return;
        if (Array.isArray(data?.users)) {
            renderUsersList(data.users);
        }
    } catch {
        renderUsersList([currentUser.username]);
    }
}

function leavePresenceBeacon() {
    if (!currentUser?.username || !navigator.sendBeacon) return;
    const payload = JSON.stringify({
        room: currentRoomId,
        username: currentUser.username,
        leave: true
    });
    navigator.sendBeacon('/api/presence', new Blob([payload], { type: 'application/json' }));
}

async function syncAll() {
    metaSyncCounter += 1;
    await checkMyModerationStatus();
    if (metaSyncCounter % 2 === 1) {
        await loadUsersMetaFromServer();
        await loadAllProfilesFromServer();
    }
    await loadRoomMessages();
    await sendPresenceHeartbeat();
}

window.addEventListener('beforeunload', leavePresenceBeacon);
window.refreshChatMessagesProfile = async () => {
    renderedMessageIds.clear();
    const feed = document.getElementById('messagesFeed');
    if (feed) feed.innerHTML = '';
    await loadRoomMessages();
};
window.sendRoomMessageWithMedia = sendRoomMessageWithMedia;
window.setSelectedChatMediaFile = (file) => {
    selectedChatMediaFile = file;
};
