(function () {
    const SWATCHES = ['#b91c1c', '#7c1d4c', '#0284c7', '#16a34a', '#9333ea', '#ea580c'];

    let activeAudio = null;
    let currentEditingUser = null;
    let currentProfileData = {};
    let isViewOnlyMode = false;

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

    async function fetchRemoteProfile(username) {
        try {
            const res = await fetch(`/api/profile/${encodeURIComponent(username)}`, { cache: 'no-store' });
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

    async function uploadSongFromDevice(file, username) {
        const dotIdx = file.name.lastIndexOf('.');
        const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '.mp3';

        const res = await fetch(`/api/upload-song?username=${encodeURIComponent(username)}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/octet-stream',
                'x-username': username,
                'x-file-ext': ext
            },
            body: file
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.songUrl) {
            throw new Error(data.message || 'فشل رفع الأغنية');
        }
        return data.songUrl;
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
                            <button type="button" class="pf-icon-btn" id="pfBannerEditBtn" title="تغيير البانر">✎</button>
                            <button type="button" class="pf-icon-btn" id="pfBannerClearBtn" title="إزالة البانر">✕</button>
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
                                <button type="button" class="pf-icon-btn" id="pfAvatarEditBtn" title="تغيير الأفاتار">✎</button>
                                <button type="button" class="pf-icon-btn" id="pfAvatarClearBtn" title="إزالة الأفاتار">✕</button>
                            </div>
                        </div>
                    </div>
                </div>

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
                                <label>رابط الأفاتار</label>
                                <input type="text" id="pfAvatarUrl" placeholder="https://...">
                            </div>
                            <div class="pf-field">
                                <label>رابط البانر</label>
                                <input type="text" id="pfBannerUrl" placeholder="https://...">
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
        const avatarUrlInput = backdrop.querySelector('#pfAvatarUrl');
        const bannerUrlInput = backdrop.querySelector('#pfBannerUrl');
        const glowCb = backdrop.querySelector('#pfGlow');
        const hideCb = backdrop.querySelector('#pfHideStatus');

        ageSel.value = profile.age || '';
        genderSel.value = profile.gender || '';
        relationSel.value = profile.relation || '';
        countrySel.value = profile.country || '';
        bioTa.value = profile.bio || '';
        avatarUrlInput.value = profile.avatarUrl || '';
        bannerUrlInput.value = profile.bannerUrl || '';
        glowCb.checked = profile.features?.profileGlow !== false;
        hideCb.checked = Boolean(profile.features?.hideStatus);
        setAccent(accent);

        [ageSel, genderSel, relationSel, countrySel, bioTa, avatarUrlInput, bannerUrlInput, glowCb, hideCb].forEach((el) => {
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

            const bUrl = bannerUrlInput.value.trim();
            banner.style.backgroundImage = bUrl ? `url("${bUrl}")` : 'none';

            const aUrl = avatarUrlInput.value.trim();
            if (aUrl) {
                avatarImg.src = aUrl;
                avatarBox.classList.add('has-avatar');
            } else {
                avatarImg.removeAttribute('src');
                avatarBox.classList.remove('has-avatar');
            }
        };
        syncPreview();

        avatarUrlInput.oninput = syncPreview;
        bannerUrlInput.oninput = syncPreview;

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

        backdrop.querySelector('#pfBannerEditBtn').onclick = () => {
            const val = prompt('رابط البانر:', bannerUrlInput.value.trim());
            if (val !== null) {
                bannerUrlInput.value = val.trim();
                syncPreview();
            }
        };
        backdrop.querySelector('#pfBannerClearBtn').onclick = () => {
            bannerUrlInput.value = '';
            syncPreview();
        };

        backdrop.querySelector('#pfAvatarEditBtn').onclick = () => {
            const val = prompt('رابط الأفاتار:', avatarUrlInput.value.trim());
            if (val !== null) {
                avatarUrlInput.value = val.trim();
                syncPreview();
            }
        };
        backdrop.querySelector('#pfAvatarClearBtn').onclick = () => {
            avatarUrlInput.value = '';
            syncPreview();
        };

        const songFileInput = backdrop.querySelector('#pfSongFile');
        backdrop.querySelector('#pfSongPickBtn').onclick = () => songFileInput.click();
        songFileInput.onchange = async () => {
            const file = songFileInput.files?.[0];
            if (!file) return;
            backdrop.querySelector('#pfSongLabel').textContent = '♪ جاري الرفع...';
            try {
                const url = await uploadSongFromDevice(file, target);
                currentProfileData.songUrl = url;
                syncPreview();
                playProfileAudioAuto(url, modal);
            } catch {
                backdrop.querySelector('#pfSongLabel').textContent = '♪ فشل الرفع';
            }
        };

        backdrop.querySelector('#pfSongClearBtn').onclick = () => {
            currentProfileData.songUrl = '';
            stopProfileAudio();
            syncPreview();
        };

        backdrop.querySelector('#pfSaveBtn').onclick = async () => {
            if (isViewOnlyMode) return;
            const updated = {
                ...currentProfileData,
                age: ageSel.value,
                gender: genderSel.value,
                relation: relationSel.value,
                country: countrySel.value,
                bio: bioTa.value.trim(),
                avatarUrl: avatarUrlInput.value.trim(),
                bannerUrl: bannerUrlInput.value.trim(),
                accentColor: accent,
                features: {
                    ...(currentProfileData.features || {}),
                    profileGlow: glowCb.checked,
                    hideStatus: hideCb.checked
                }
            };
            await saveProfileEverywhere(target, updated);
            stopProfileAudio();
            backdrop.classList.add('hidden');
        };

        backdrop.classList.remove('hidden');
        playProfileAudioAuto(profile.songUrl, modal);
    }

    window.openProfileModal = () => openProfileByUsername(null, false);
    window.openUserProfileCard = (username) => openProfileByUsername(username, true);
})();