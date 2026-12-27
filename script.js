import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://gzssjkhjmasanlxzkejt.supabase.co';
const SUPABASE_KEY = 'sb_publishable_X0F7qYsRzfv44vjg_4R3cA_EKqH_z6W';
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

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
    showMessage('Password reset is not enabled yet.', 'error');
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

// تحويل اسم المستخدم إلى إيميل داخلي مخفي بصيغة مقبولة في Supabase Auth
function normalizeUsername(username) {
    return username.toLowerCase().replace(/[^a-z0-9._-]/g, '');
}

function usernameToEmail(username) {
    const clean = normalizeUsername(username);
    return clean ? `${clean}@mouhchat.com` : '';
}

// تسجيل الدخول
loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawUsername = document.getElementById('loginUsername').value.trim();
    const email = usernameToEmail(rawUsername);
    const password = document.getElementById('loginPassword').value;
    const btn = loginForm.querySelector('.submit-btn');
    const originalText = btn.textContent;

    if (!email) {
        showMessage('Use English letters, numbers, dots, or underscores in username.', 'error');
        return;
    }

    btn.disabled = true;
    btn.textContent = 'Please wait...';
    clearMessage();

    const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password
    });

    if (error || !data.user) {
        showMessage(error?.message || 'Invalid username or password.', 'error');
        btn.disabled = false;
        btn.textContent = originalText;
        return;
    }

    const userObj = { id: data.user.id, username: rawUsername };
    const storage = document.getElementById('rememberMe')?.checked ? localStorage : sessionStorage;
    storage.setItem('mouhUser', JSON.stringify(userObj));

    showMessage('Success! Redirecting to room...', 'success');
    setTimeout(() => {
        window.location.href = 'room.html';
    }, 400);
});

// إنشاء حساب جديد
signupForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawUsername = document.getElementById('signupUsername').value.trim();
    const email = usernameToEmail(rawUsername);
    const password = document.getElementById('signupPassword').value;
    const confirmPassword = document.getElementById('signupConfirmPassword').value;

    if (!email || email.length < 15) {
        showMessage('Username must contain at least 3 English characters or numbers.', 'error');
        return;
    }

    if (password.length < 6) {
        showMessage('Password must be at least 6 characters.', 'error');
        return;
    }

    if (password !== confirmPassword) {
        showMessage('Passwords do not match.', 'error');
        return;
    }

    const btn = signupForm.querySelector('.submit-btn');
    const originalText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Please wait...';
    clearMessage();

    const { data, error } = await supabase.auth.signUp({
        email,
        password
    });

    if (error) {
        showMessage(error.message || 'Could not create account.', 'error');
        btn.disabled = false;
        btn.textContent = originalText;
        return;
    }

    if (data.user) {
        const { error: profileError } = await supabase.from('profiles').insert({
            id: data.user.id,
            username: rawUsername
        });

        if (profileError) {
            console.error('Profile insert error:', profileError);
        }

        const userObj = { id: data.user.id, username: rawUsername };
        const storage = document.getElementById('rememberMe')?.checked ? localStorage : sessionStorage;
        storage.setItem('mouhUser', JSON.stringify(userObj));
    }

    showMessage('Account created! Redirecting to room...', 'success');
    setTimeout(() => {
        window.location.href = 'room.html';
    }, 400);
});
