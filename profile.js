(function () {
    const SWATCHES = ['#b91c1c', '#7c1d4c', '#0284c7', '#16a34a', '#9333ea', '#ea580c'];

    const SUPABASE_URL = 'https://gzssjkhjmasanlxzkejt.supabase.co';
    const SUPABASE_KEY = 'sb_publishable_X0F7qYsRzfv44vjg_4R3cA_EKqH_z6W';
    const STORAGE_BUCKET = 'chat-media';
    const REST_HEADERS = {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`
    };

    const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    const AUDIO_TYPES = ['audio/mpeg', 'audio/mp3', 'audio/ogg', 'audio/wav', 'audio/mp4', 'audio/aac'];

    let activeAudio = null;
    let currentEditingUser = null;
    let currentProfileData = {};
    let isViewOnlyMode = false;
    let pendingAvatarFile = null;
    let pendingBannerFile = null;
    let pendingAvatarPreviewUrl = '';
    let pendingBannerPreviewUrl = '';

    function getSessionUser() {
        const raw = sessionStorage.getItem('mouhUser') || localStorage.getItem('mouhUser');
        if (!raw) return null;
        try {
            return JSON.parse(raw);
        } catch {
            return null;
        }
    }

    function getStorageKey(username) {
        return `mouhProfile_${String(username || 'guest').toLowerCase()}`;
    }

    function readLocalProfile(username) {
        try {
            const raw = localStorage.getItem(getStorageKey(username));
            return raw ? JSON.parse(raw) : {};
        } catch {
            return {};
        }
    }

    function revokeTempPreviews() {
        if (pendingAvatarPreviewUrl) {
            URL.revokeObjectURL(pendingAvatarPreviewUrl);
            pendingAvatarPreviewUrl = '';
        }
        if (pendingBannerPreviewUrl) {
            URL.revokeObjectURL(pendingBannerPreviewUrl);
            pendingBannerPreviewUrl = '';
        }
        pendingAvatarFile = null;
        pendingBannerFile = null;
    }

    function validateMediaFile(file, kind) {
        if (!file) throw new Error('لم يتم اختيار ملف.');
        const isImg = IMAGE_TYPES.includes(file.type);
        const isAud = AUDIO_TYPES.includes(file.type);

        if (kind === 'image' && !isImg) throw new Error('اختر صورة فقط (JPG, PNG, WEBP, GIF).');
        if (kind === 'audio' && !isAud) throw new Error('اختر ملفاً صوتياً فقط (MP3, OGG, WAV, AAC).');

        const maxBytes = kind === 'audio' ? 20 * 1024 * 1024 : 8 * 1024 * 1024;
        if (file.size > maxBytes) {
            throw new Error(kind === 'audio' ? 'الحد الأقصى للأغنية 20MB.' : 'الحد الأقصى للصورة 8MB.');
        }
    }

    async function uploadToSupabaseStorage(file, folder, username) {
        const cleanUser = String(username || 'guest').toLowerCase().replace(/[^a-z0-9_-]/g, '');
        const extMatch = file.name.toLowerCase().match(/\.[a-z0-9]+$/);
        const ext = extMatch ? extMatch[0] : (file.type.startsWith('audio/') ? '.mp3' : '.png');
        const path = `${folder}/${cleanUser}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;

        const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${STORAGE_BUCKET}/${path}`, {
            method: 'POST',
            headers: {
                ...REST_HEADERS,
                'Content-Type': file.type || 'application/octet-stream',
                'x-upsert': 'true'
            },
            body: file
        });

        if (!res.ok) {
            const errText = await res.text().catch(() => '');
            throw new Error(errText || 'فشل رفع الملف إلى Supabase Storage');
        }

        return `${SUPABASE_URL}/storage/v1/object/public/${STORAGE_BUCKET}/${path}`;
    }

    async function fetchRemoteProfile(username) {
        const key = String(username || '').toLowerCase();
        try {
            const res = await fetch(
                `${SUPABASE_URL}/rest/v1/profiles?username=eq.${encodeURIComponent(key)}&select=*`,
                { headers: REST_HEADERS, cache: 'no-store' }
            );
            if (res.ok) {
                const rows = await res.json();
                const row = Array.isArray(rows) ? rows[0] : null;
                if (row) {
                    return {
                        displayName: row.display_name || '',
                        subtitle: row.subtitle || '',
                        age: row.age || '',
                        gender: row.gender || '',
                        relation: row.relation || '',
                        country: row.country || '',
                        bio: row.bio || '',
                        avatarUrl: row.avatar_url || '',
                        bannerUrl: row.banner_url || '',
                        songUrl: row.song_url || '',
                        accentColor: row.accent_color || '#b91c1c',
                        features: row.features || {}
                    };
                }
            }
        } catch {}

        try {
            const res = await fetch(`/api/profile/${encodeURIComponent(key)}`, { cache: 'no-store' });
            if (!res.ok) return null;
            const data = await res.json();
            return data?.profile || null;
        } catch {
            return null;
        }
    }

    async function saveProfileEverywhere(username, profile) {
        const key = String(username || 'guest').toLowerCase();
        try {
            localStorage.setItem(getStorageKey(key), JSON.stringify(profile));
        } catch {}

        try {
            await fetch(`${SUPABASE_URL}/rest/v1/profiles?on_conflict=username`, {
                method: 'POST',
                headers: {
                    ...REST_HEADERS,
                    'Content-Type': 'application/json',
                    Prefer: 'resolution=merge-duplicates,return=minimal'
                },
                body: JSON.stringify({
                    username: key,
                    display_name: profile.displayName || null,
                    subtitle: profile.subtitle || null,
                    age: profile.age || null,
                    gender: profile.gender || null,
                    relation: profile.relation || null,
                    country: profile.country || null,
                    bio: profile.bio || null,
                    avatar_url: profile.avatarUrl || null,
                    banner_url: profile.bannerUrl || null,
                    song_url: profile.songUrl || null,
                    accent_color: profile.accentColor || '#b91c1c',
                    features: profile.features || {}
                })
            });
        } catch {}

        try {
            await fetch(`/api/profile/${encodeURIComponent(key)}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ profile })
            });
        } catch {}

        if (typeof window.refreshChatMessagesProfile === 'function') {
            window.refreshChatMessagesProfile();
        }
    }

    function stopProfileAudio() {
        if (!activeAudio) return;
        activeAudio.pause();
        activeAudio.removeAttribute('src');
        activeAudio.load();
    }

    function playProfileAudioAuto(songUrl, modal) {
        stopProfileAudio();
        const url = String(songUrl || '').trim();
        if (!url || !activeAudio) return;

        activeAudio.src = url;
        activeAudio.loop = true;
        activeAudio.volume = 0.65;
        activeAudio.play().catch(() => {
            const unlock = () => {
                if (activeAudio && activeAudio.src) {
                    activeAudio.play().catch(() => {});
                }
            };
            modal?.addEventListener('pointerdown', unlock, { once: true });
        });
    }

    function ensureModal() {
        let backdrop = document.getElementById('profileModalBackdrop');
        if (backdrop) return backdrop;

        backdrop = document.createElement('div');
        backdrop.id = 'profileModalBackdrop';
        backdrop.className = 'profile-backdrop hidden';
        backdrop.innerHTML = `
            <div class="profile-modal" id="profileModalBox" role="dialog" aria-modal="true">
                <div class="profile-banner" id="pfBanner">
                    <div class="banner-controls">
                        <div class="banner-actions edit-only">
                            <button type="button" class="pf-icon-btn" id="pfBannerEditBtn" title="اختيار خلفية من الجهاز">✎</button>
                            <button type="button" class="pf-icon-btn" id="pfBannerClearBtn" title="إزالة الخلفية">✕</button>
                        </div>
                        <button type="button" class="pf-icon-btn" id="pfCloseBtn" title="إغلاق">×</button>
                    </div>
                    <div class="profile-identity-row">
                        <div class="profile-names">
                            <div class="name-edit-line">
                                <span class="profile-display-name" id="pfDisplayNamePreview"></span>
                                <button type="button" class="pf-icon-btn edit-only" id="pfNameEditBtn" title="تعديل الاسم">✎</button>
                            </div>
                            <div class="profile-sub-title">
                                <span id="pfSubtitlePreview"></span>
                                <button type="button" class="pf-icon-btn edit-only" id="pfSubEditBtn" title="تعديل الحالة">✎</button>
                            </div>
                            <div class="profile-song-row">
                                <span class="song-pill" id="pfSongLabel">♪ بدون أغنية</span>
                                <button type="button" class="pf-icon-btn edit-only" id="pfSongPickBtn" title="اختيار أغنية من الجهاز">♪</button>
                                <button type="button" class="pf-icon-btn edit-only" id="pfSongClearBtn" title="حذف الأغنية">✕</button>
                                <input type="file" id="pfSongFile" accept="audio/*" hidden>
                            </div>
                        </div>
                        <div class="avatar-box" id="pfAvatarBox">
                            <img id="pfAvatarImg" alt="">
                            <span class="avatar-empty">👤</span>
                            <div class="avatar-actions edit-only">
                                <button type="button" class="pf-icon-btn" id="pfAvatarEditBtn" title="اختيار صورة من الجهاز">✎</button>
                                <button type="button" class="pf-icon-btn" id="pfAvatarClearBtn" title="إزالة الصورة">✕</button>
                            </div>
                        </div>
                    </div>
                </div>

                <input type="file" id="pfAvatarFile" accept="image/*" hidden>
                <input type="file" id="pfBannerFile" accept="image/*" hidden>

                <div class="profile-tabs">
                    <button type="button" class="profile-tab active" data-pftab="info">معلوماتي</button>
                    <button type="button" class="profile-tab" data-pftab="friends">الأصدقاء</button>
                    <button type="button" class="profile-tab" data-pftab="ignore">تجاهل</button>
                    <button type="button" class="profile-tab" data-pftab="options">خيارات</button>
                    <button type="button" class="profile-tab" data-pftab="features">المميزات</button>
                    <button type="button" class="profile-tab" data-pftab="account">الحساب</button>
                </div>

                <div class="profile-body">
                    <div class="tab-pane active" data-pfpane="info">
                        <div class="form-grid-2">
                            <div class="pf-field">
                                <label>العمر</label>
                                <select id="pfAge">
                                    <option value="">عدم إظهار</option>
                                    <option value="16">16</option>
                                    <option value="17">17</option>
                                    <option value="18-24">18-24</option>
                                    <option value="25+">25+</option>
                                </select>
                            </div>
                            <div class="pf-field">
                                <label>الجنس</label>
                                <select id="pfGender">
                                    <option value="">عدم إظهار</option>
                                    <option value="male">ذكر</option>
                                    <option value="female">أنثى</option>
                                </select>
                            </div>
                            <div class="pf-field">
                                <label>العلاقة</label>
                                <select id="pfRelation">
                                    <option value="">عدم إظهار</option>
                                    <option value="single">أعزب</option>
                                    <option value="taken">مرتبط</option>
                                </select>
                            </div>
                            <div class="pf-field">
                                <label>البلد</label>
                                <select id="pfCountry">
                                    <option value="">عدم إظهار</option>
                                    <option value="الجزائر">الجزائر</option>
                                    <option value="المغرب">المغرب</option>
                                    <option value="تونس">تونس</option>
                                    <option value="مصر">مصر</option>
                                </select>
                            </div>
                        </div>
                        <div class="pf-field">
                            <label>معلوماتي</label>
                            <textarea id="pfBio" maxlength="300"></textarea>
                        </div>
                    </div>

                    <div class="tab-pane" data-pfpane="friends">قائمة الأصدقاء فارغة حالياً.</div>
                    <div class="tab-pane" data-pfpane="ignore">قائمة التجاهل فارغة حالياً.</div>

                    <div class="tab-pane" data-pfpane="options">
                        <div class="form-grid-2">
                            <div class="pf-field">
                                <label>صورة الحساب</label>
                                <button type="button" class="pf-upload-btn edit-only" id="pfAvatarUploadBtn">اختيار صورة من الجهاز</button>
                                <small class="pf-file-status" id="pfAvatarStatus">لم يتم اختيار ملف</small>
                            </div>
                            <div class="pf-field">
                                <label>خلفية البروفايل</label>
                                <button type="button" class="pf-upload-btn edit-only" id="pfBannerUploadBtn">اختيار خلفية من الجهاز</button>
                                <small class="pf-file-status" id="pfBannerStatus">لم يتم اختيار ملف</small>
                            </div>
                        </div>
                        <div class="pf-field">
                            <label>لون البروفايل</label>
                            <div class="color-swatches" id="pfSwatches"></div>
                        </div>
                    </div>

                    <div class="tab-pane" data-pfpane="features">
                        <div class="feature-toggles">
                            <label class="toggle-card">
                                <span>توهج البروفايل</span>
                                <input type="checkbox" id="pfGlow">
                            </label>
                            <label class="toggle-card">
                                <span>إخفاء حالة الاتصال</span>
                                <input type="checkbox" id="pfHideStatus">
                            </label>
                        </div>
                    </div>

                    <div class="tab-pane" data-pfpane="account">
                        <div class="form-grid-2">
                            <div class="pf-field">
                                <label>اسم المستخدم</label>
                                <input type="text" id="pfUsernameDisplay" disabled>
                            </div>
                            <div class="pf-field">
                                <label>رقم العضوية</label>
                                <input type="text" id="pfMemberNumDisplay" disabled>
                            </div>
                        </div>
                    </div>
                </div>

                <div class="profile-footer">
                    <button type="button" class="pf-cancel-btn" id="pfCancelBtn">إغلاق</button>
                    <button type="button" class="pf-save-btn edit-only" id="pfSaveBtn">حفظ التعديلات</button>
                </div>
                <audio id="pfAudioPlayer" preload="auto" autoplay loop></audio>
            </div>
        `;
        document.body.appendChild(backdrop);

        activeAudio = backdrop.querySelector('#pfAudioPlayer');
        const modal = backdrop.querySelector('#profileModalBox');
        let closing = false;

        const enforcePlay = () => {
            if (!closing && !backdrop.classList.contains('hidden') && activeAudio.src && activeAudio.paused) {
                activeAudio.play().catch(() => {});
            }
        };
        activeAudio.addEventListener('pause', enforcePlay);
        modal.addEventListener('pointerdown', enforcePlay);

        const close = () => {
            closing = true;
            stopProfileAudio();
            revokeTempPreviews();
            backdrop.classList.add('hidden');
            closing = false;
        };

        backdrop.querySelector('#pfCloseBtn').addEventListener('click', close);
        backdrop.querySelector('#pfCancelBtn').addEventListener('click', close);
        backdrop.addEventListener('click', (e) => {
            if (e.target === backdrop) close();
        });

        backdrop.querySelectorAll('.profile-tab').forEach((tab) => {
            tab.addEventListener('click', () => {
                backdrop.querySelectorAll('.profile-tab').forEach((t) => t.classList.remove('active'));
                backdrop.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'));
                tab.classList.add('active');
                backdrop.querySelector(`[data-pfpane="${tab.dataset.pftab}"]`)?.classList.add('active');
            });
        });

        return backdrop;
    }

    async function openProfileByUsername(targetUsername, forceViewOnly = false) {
        const session = getSessionUser();
        const target = String(targetUsername || session?.username || '').trim();
        if (!target) return;

        revokeTempPreviews();

        const isOwner = session && String(session.username || '').toLowerCase() === target.toLowerCase();
        isViewOnlyMode = forceViewOnly || !isOwner;
        currentEditingUser = target;

        const local = readLocalProfile(target);
        const remote = await fetchRemoteProfile(target);
        const profile = {
            ...local,
            ...(remote || {}),
            features: {
                ...(local.features || {}),
                ...((remote && remote.features) || {})
            }
        };
        currentProfileData = profile;

        const backdrop = ensureModal();
        const modal = backdrop.querySelector('#profileModalBox');
        modal.classList.toggle('view-only', isViewOnlyMode);

        const banner = backdrop.querySelector('#pfBanner');
        const avatarBox = backdrop.querySelector('#pfAvatarBox');
        const avatarImg = backdrop.querySelector('#pfAvatarImg');
        const swatchesWrap = backdrop.querySelector('#pfSwatches');

        let accent = String(profile.accentColor || '#b91c1c');
        const setAccent = (color) => {
            accent = color;
            modal.style.setProperty('--profile-accent', accent);
            swatchesWrap.querySelectorAll('.swatch-btn').forEach((b) => {
                b.classList.toggle('selected', b.dataset.color.toLowerCase() === accent.toLowerCase());
            });
        };

        swatchesWrap.innerHTML = '';
        SWATCHES.forEach((c) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'swatch-btn';
            btn.dataset.color = c;
            btn.style.background = c;
            btn.disabled = isViewOnlyMode;
            btn.addEventListener('click', () => setAccent(c));
            swatchesWrap.appendChild(btn);
        });

        const ageSel = backdrop.querySelector('#pfAge');
        const genderSel = backdrop.querySelector('#pfGender');
        const relationSel = backdrop.querySelector('#pfRelation');
        const countrySel = backdrop.querySelector('#pfCountry');
        const bioTa = backdrop.querySelector('#pfBio');
        const glowCb = backdrop.querySelector('#pfGlow');
        const hideCb = backdrop.querySelector('#pfHideStatus');

        const avatarFileInput = backdrop.querySelector('#pfAvatarFile');
        const bannerFileInput = backdrop.querySelector('#pfBannerFile');
        const avatarStatus = backdrop.querySelector('#pfAvatarStatus');
        const bannerStatus = backdrop.querySelector('#pfBannerStatus');

        ageSel.value = profile.age || '';
        genderSel.value = profile.gender || '';
        relationSel.value = profile.relation || '';
        countrySel.value = profile.country || '';
        bioTa.value = profile.bio || '';
        glowCb.checked = profile.features?.profileGlow !== false;
        hideCb.checked = Boolean(profile.features?.hideStatus);
        setAccent(accent);

        [ageSel, genderSel, relationSel, countrySel, bioTa, glowCb, hideCb].forEach((el) => {
            el.disabled = isViewOnlyMode;
        });

        const meta = window.mouhUsersMetaCache?.[target.toLowerCase()] || {};
        backdrop.querySelector('#pfUsernameDisplay').value = target;
        backdrop.querySelector('#pfMemberNumDisplay').value = `#${meta.memberNumber || 1}`;

        const syncPreview = () => {
            const shownName = currentProfileData.displayName || target;
            backdrop.querySelector('#pfDisplayNamePreview').textContent = shownName;
            backdrop.querySelector('#pfSubtitlePreview').textContent = currentProfileData.subtitle || `@${target}`;
            backdrop.querySelector('#pfSongLabel').textContent = currentProfileData.songUrl ? '♪ أغنية مفعلة' : '♪ بدون أغنية';

            const bUrl = pendingBannerPreviewUrl || String(currentProfileData.bannerUrl || '').trim();
            banner.style.backgroundImage = bUrl ? `url("${bUrl}")` : 'none';
            bannerStatus.textContent = pendingBannerFile
                ? `مختار: ${pendingBannerFile.name}`
                : (bUrl ? 'خلفية محفوظة' : 'لم يتم اختيار ملف');

            const aUrl = pendingAvatarPreviewUrl || String(currentProfileData.avatarUrl || '').trim();
            if (aUrl) {
                avatarImg.src = aUrl;
                avatarBox.classList.add('has-avatar');
                avatarStatus.textContent = pendingAvatarFile ? `مختار: ${pendingAvatarFile.name}` : 'صورة محفوظة';
            } else {
                avatarImg.removeAttribute('src');
                avatarBox.classList.remove('has-avatar');
                avatarStatus.textContent = 'لم يتم اختيار ملف';
            }
        };
        syncPreview();

        const handlePickAvatar = () => {
            if (!isViewOnlyMode) avatarFileInput.click();
        };
        const handlePickBanner = () => {
            if (!isViewOnlyMode) bannerFileInput.click();
        };

        backdrop.querySelector('#pfAvatarEditBtn').onclick = handlePickAvatar;
        backdrop.querySelector('#pfAvatarUploadBtn').onclick = handlePickAvatar;

        avatarFileInput.onchange = () => {
            const file = avatarFileInput.files?.[0];
            if (!file) return;
            try {
                validateMediaFile(file, 'image');
                if (pendingAvatarPreviewUrl) URL.revokeObjectURL(pendingAvatarPreviewUrl);
                pendingAvatarFile = file;
                pendingAvatarPreviewUrl = URL.createObjectURL(file);
                syncPreview();
            } catch (err) {
                alert(err.message);
            } finally {
                avatarFileInput.value = '';
            }
        };

        backdrop.querySelector('#pfAvatarClearBtn').onclick = () => {
            if (pendingAvatarPreviewUrl) URL.revokeObjectURL(pendingAvatarPreviewUrl);
            pendingAvatarPreviewUrl = '';
            pendingAvatarFile = null;
            currentProfileData.avatarUrl = '';
            syncPreview();
        };

        backdrop.querySelector('#pfBannerEditBtn').onclick = handlePickBanner;
        backdrop.querySelector('#pfBannerUploadBtn').onclick = handlePickBanner;

        bannerFileInput.onchange = () => {
            const file = bannerFileInput.files?.[0];
            if (!file) return;
            try {
                validateMediaFile(file, 'image');
                if (pendingBannerPreviewUrl) URL.revokeObjectURL(pendingBannerPreviewUrl);
                pendingBannerFile = file;
                pendingBannerPreviewUrl = URL.createObjectURL(file);
                syncPreview();
            } catch (err) {
                alert(err.message);
            } finally {
                bannerFileInput.value = '';
            }
        };

        backdrop.querySelector('#pfBannerClearBtn').onclick = () => {
            if (pendingBannerPreviewUrl) URL.revokeObjectURL(pendingBannerPreviewUrl);
            pendingBannerPreviewUrl = '';
            pendingBannerFile = null;
            currentProfileData.bannerUrl = '';
            syncPreview();
        };

        backdrop.querySelector('#pfNameEditBtn').onclick = () => {
            const val = prompt('الاسم الظاهر:', currentProfileData.displayName || target);
            if (val !== null) {
                currentProfileData.displayName = val.trim();
                syncPreview();
            }
        };

        backdrop.querySelector('#pfSubEditBtn').onclick = () => {
            const val = prompt('الحالة / العنوان الفرعي:', currentProfileData.subtitle || '');
            if (val !== null) {
                currentProfileData.subtitle = val.trim();
                syncPreview();
            }
        };

        const songFileInput = backdrop.querySelector('#pfSongFile');
        backdrop.querySelector('#pfSongPickBtn').onclick = () => songFileInput.click();
        songFileInput.onchange = async () => {
            const file = songFileInput.files?.[0];
            if (!file) return;
            backdrop.querySelector('#pfSongLabel').textContent = '♪ جاري الرفع...';
            try {
                validateMediaFile(file, 'audio');
                const url = await uploadToSupabaseStorage(file, 'songs', target);
                currentProfileData.songUrl = url;
                syncPreview();
                playProfileAudioAuto(url, modal);
            } catch (err) {
                backdrop.querySelector('#pfSongLabel').textContent = '♪ فشل الرفع';
                alert(err.message || 'فشل رفع الأغنية');
            } finally {
                songFileInput.value = '';
            }
        };

        backdrop.querySelector('#pfSongClearBtn').onclick = () => {
            currentProfileData.songUrl = '';
            stopProfileAudio();
            syncPreview();
        };

        const saveBtn = backdrop.querySelector('#pfSaveBtn');
        saveBtn.onclick = async () => {
            if (isViewOnlyMode) return;
            saveBtn.disabled = true;
            saveBtn.textContent = 'جاري الرفع والحفظ...';

            try {
                let avatarUrl = currentProfileData.avatarUrl || '';
                let bannerUrl = currentProfileData.bannerUrl || '';

                if (pendingAvatarFile) {
                    avatarUrl = await uploadToSupabaseStorage(pendingAvatarFile, 'avatars', target);
                }
                if (pendingBannerFile) {
                    bannerUrl = await uploadToSupabaseStorage(pendingBannerFile, 'banners', target);
                }

                const updated = {
                    ...currentProfileData,
                    age: ageSel.value,
                    gender: genderSel.value,
                    relation: relationSel.value,
                    country: countrySel.value,
                    bio: bioTa.value.trim(),
                    avatarUrl,
                    bannerUrl,
                    accentColor: accent,
                    features: {
                        ...(currentProfileData.features || {}),
                        profileGlow: glowCb.checked,
                        hideStatus: hideCb.checked
                    }
                };

                await saveProfileEverywhere(target, updated);
                revokeTempPreviews();
                stopProfileAudio();
                backdrop.classList.add('hidden');
            } catch (err) {
                alert(err.message || 'تعذر حفظ التعديلات');
            } finally {
                saveBtn.disabled = false;
                saveBtn.textContent = 'حفظ التعديلات';
            }
        };

        backdrop.classList.remove('hidden');
        playProfileAudioAuto(profile.songUrl, modal);
    }

    window.openProfileModal = () => openProfileByUsername(null, false);
    window.openUserProfileCard = (username) => openProfileByUsername(username, true);
})();
