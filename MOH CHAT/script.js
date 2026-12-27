const loginForm = document.getElementById('loginForm');
const signupForm = document.getElementById('signupForm');
const showSignup = document.getElementById('showSignup');
const showLogin = document.getElementById('showLogin');
const authSubtitle = document.getElementById('authSubtitle');
const authMessage = document.getElementById('authMessage');
const forgotLink = document.getElementById('forgotLink');

function showMessage(text, type = 'error') {
    authMessage.textContent = text;
    authMessage.className = `auth-message ${type}`;
    authMessage.hidden = false;
}

function clearMessage() {
    authMessage.textContent = '';
    authMessage.hidden = true;
}

function switchMode(mode) {
    clearMessage();
    if (mode === 'signup') {
        loginForm.hidden = true;
        signupForm.hidden = false;
        authSubtitle.textContent = 'Create your account to enter MOUH CHAT.';
    } else {
        signupForm.hidden = true;
        loginForm.hidden = false;
        authSubtitle.textContent = 'Connect in silence. Real-time private messaging.';
    }
}

showSignup.addEventListener('click', (e) => {
    e.preventDefault();
    switchMode('signup');
});

showLogin.addEventListener('click', (e) => {
    e.preventDefault();
    switchMode('login');
});

forgotLink.addEventListener('click', (e) => {
    e.preventDefault();
    showMessage('Password reset is not enabled yet in local mode.', 'error');
});

document.querySelectorAll('.eye-icon').forEach((icon) => {
    icon.addEventListener('click', () => {
        const input = document.getElementById(icon.dataset.target);
        if (!input) return;
        const isPassword = input.type === 'password';
        input.type = isPassword ? 'text' : 'password';
        icon.classList.toggle('fa-eye', !isPassword);
        icon.classList.toggle('fa-eye-slash', isPassword);
    });
});

async function submitAuth(url, payload, button) {
    const originalText = button.textContent;
    button.disabled = true;
    button.textContent = 'Please wait...';
    clearMessage();

    try {
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        const data = await res.json();

        if (!res.ok || !data.success) {
            showMessage(data.message || 'Authentication failed.', 'error');
            button.disabled = false;
            button.textContent = originalText;
            return;
        }

        const storage = document.getElementById('rememberMe')?.checked ? localStorage : sessionStorage;
        storage.setItem('mouhUser', JSON.stringify(data.user));

        showMessage('Success! Redirecting to room...', 'success');
        setTimeout(() => {
            window.location.href = '/room.html';
        }, 400);
    } catch {
        showMessage('Cannot reach server. Make sure npm start is running.', 'error');
        button.disabled = false;
        button.textContent = originalText;
    }
}

loginForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const username = document.getElementById('loginUsername').value.trim();
    const password = document.getElementById('loginPassword').value;
    const btn = loginForm.querySelector('.submit-btn');
    submitAuth('/api/login', { username, password }, btn);
});

signupForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const username = document.getElementById('signupUsername').value.trim();
    const password = document.getElementById('signupPassword').value;
    const confirmPassword = document.getElementById('signupConfirmPassword').value;

    if (password !== confirmPassword) {
        showMessage('Passwords do not match.', 'error');
        return;
    }

    const btn = signupForm.querySelector('.submit-btn');
    submitAuth('/api/register', { username, password }, btn);
});