const DEFAULT_ROOMS = [
    {
        id: 'general',
        name: 'الروم العامة',
        desc: 'المساحة الرئيسية للجميع للنقاش والسوالف اليومية.',
        badge: '🌐',
        img: 'assets/general.png'
    },
    {
        id: 'algeria',
        name: 'روم الجزائر',
        desc: 'ركن خاص بأعضاء الجزائر وأخبارهم.',
        badge: '🇩🇿',
        img: 'assets/algeria.png'
    },
    {
        id: 'ahad-friends',
        name: 'عهد الأصدقاء',
        desc: 'دائرة خاصة للأصدقاء المقرّبين.',
        badge: '🤝',
        img: 'assets/friends.png'
    },
    {
        id: 'hala-madrid',
        name: 'هلا مدريد',
        desc: 'تجمع مشجعي الريال وتحليل المباريات.',
        badge: '👑',
        img: 'assets/madrid.png'
    }
];

function getSessionUser() {
    const raw = sessionStorage.getItem('mouhUser') || localStorage.getItem('mouhUser');
    if (!raw) return null;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

function createRoomCard(room) {
    const card = document.createElement('div');
    card.className = 'room-card';

    const top = document.createElement('div');
    top.className = 'room-top';

    const picBox = document.createElement('div');
    picBox.className = 'room-pic';
    picBox.dataset.room = room.id;

    const img = document.createElement('img');
    img.alt = room.name;
    img.src = room.img;
    img.onerror = () => {
        img.remove();
        picBox.textContent = room.badge || '💬';
    };
    picBox.appendChild(img);

    const info = document.createElement('div');
    info.innerHTML = `
        <div class="room-name">${room.name}</div>
        <div class="room-status"><i class="fa-solid fa-check-circle"></i> منضم تلقائياً</div>
    `;

    top.append(picBox, info);

    const desc = document.createElement('p');
    desc.className = 'room-desc';
    desc.textContent = room.desc;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'enter-btn';
    btn.textContent = 'دخول الروم';
    btn.addEventListener('click', () => {
        window.location.href = `chat.html?room=${encodeURIComponent(room.id)}`;
    });

    card.append(top, desc, btn);
    return card;
}

function renderRoomsGrid() {
    const grid = document.getElementById('roomsGrid');
    if (!grid) return;
    grid.innerHTML = '';
    DEFAULT_ROOMS.forEach((room) => grid.appendChild(createRoomCard(room)));
}

function initRoomsPage() {
    const user = getSessionUser();
    if (!user) {
        window.location.href = 'index.html';
        return;
    }

    const userLabel = document.getElementById('userLabel');
    if (userLabel) {
        userLabel.textContent = `مرحباً @${user.username || 'guest'} • منضم لجميع الرومات`;
    }

    renderRoomsGrid();

    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', () => {
            sessionStorage.removeItem('mouhUser');
            localStorage.removeItem('mouhUser');
            window.location.href = 'index.html';
        });
    }
}

document.addEventListener('DOMContentLoaded', initRoomsPage);
