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

// تحويل اسم المستخدم إلى إيميل داخلي مخفي حتى لا نطلب إيميل من المستخدم
function usernameToEmail(username) {
    return `${username.toLowerCase().replace(/[^a-z0-9._-]/g, '')}@mouhchat.local`;
}

// تسجيل الدخول
loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('loginUsername').value.trim();
    const password = document.getElementById('loginPassword').value;
    const btn = loginForm.querySelector('.submit-btn');
    const originalText = btn.textContent;

    btn.disabled = true;
    btn.textContent = 'Please wait...';
    clearMessage();

    const { data, error } = await supabase.auth.signInWithPassword({
        email: usernameToEmail(username),
        password
    });

    if (error) {
        showMessage('Invalid username or password.', 'error');
        btn.disabled = false;
        btn.textContent = originalText;
        return;
    }

    const userObj = { id: data.user.id, username };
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
    const username = document.getElementById('signupUsername').value.trim();
    const password = document.getElementById('signupPassword').value;
    const confirmPassword = document.getElementById('signupConfirmPassword').value;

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
        email: usernameToEmail(username),
        password
    });

    if (error) {
        showMessage(error.message || 'Could not create account.', 'error');
        btn.disabled = false;
        btn.textContent = originalText;
        return;
    }

    if (data.user) {
        await supabase.from('profiles').insert({
            id: data.user.id,
            username
        });
    }

    const userObj = { id: data.user.id, username };
    const storage = document.getElementById('rememberMe')?.checked ? localStorage : sessionStorage;
    storage.setItem('mouhUser', JSON.stringify(userObj));

    showMessage('Account created! Redirecting to room...', 'success');
    setTimeout(() => {
        window.location.href = 'room.html';
    }, 400);
});
