import { auth, db } from './firebase-config.js';
import { signInWithEmailAndPassword, createUserWithEmailAndPassword } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js";
import { doc, setDoc } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js";

document.addEventListener('DOMContentLoaded', () => {
    const authModal = document.getElementById('authModal');
    const modalTitle = document.getElementById('modalTitle');
    const nameField = document.getElementById('nameField');
    const submitBtn = document.getElementById('submitBtn');
    const loginForm = document.getElementById('loginForm');
    const closeBtn = document.querySelector('.close-modal');
    const toggleAuth = document.getElementById('toggleAuth');
    const authErrorBox = document.getElementById('authErrorBox');

    const openLoginBtn = document.getElementById('openLogin');
    const createAccountBtn = document.getElementById('createAccountBtn');
    const openRegisterHero = document.getElementById('openRegisterHero');

    let isRegisterMode = false;

    const mostrarErrorAuth = (mensaje) => {
        if (!authErrorBox) return;
        authErrorBox.textContent = mensaje;
        authErrorBox.style.display = 'block';
    };

    const limpiarErrorAuth = () => {
        if (!authErrorBox) return;
        authErrorBox.textContent = '';
        authErrorBox.style.display = 'none';
    };

    const setAuthMode = (register) => {
        isRegisterMode = register;
        limpiarErrorAuth();
        if (isRegisterMode) {
            modalTitle.innerText = "Crear Cuenta";
            nameField.style.display = "block";
            submitBtn.innerText = "Registrarse";
        } else {
            modalTitle.innerText = "Iniciar Sesión";
            nameField.style.display = "none";
            submitBtn.innerText = "Entrar";
        }
    };

    const openModal = (mode) => {
        setAuthMode(mode);
        authModal.style.display = 'flex';
    };

    const closeModal = () => {
        authModal.style.display = 'none';
        limpiarErrorAuth();
    };

    if (openLoginBtn) openLoginBtn.onclick = () => openModal(false);
    if (createAccountBtn) createAccountBtn.onclick = () => openModal(true);
    if (openRegisterHero) openRegisterHero.onclick = () => openModal(true);
    document.querySelectorAll('.open-register-trigger').forEach((btn) => {
        btn.addEventListener('click', () => openModal(true));
    });
    if (closeBtn) closeBtn.onclick = closeModal;

    window.addEventListener('click', (e) => {
        if (e.target === authModal) closeModal();
    });

    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && authModal.style.display === 'flex') {
            closeModal();
        }
    });

    if (toggleAuth) {
        toggleAuth.onclick = (e) => {
            e.preventDefault();
            setAuthMode(!isRegisterMode);
        };
    }

    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            limpiarErrorAuth();

            submitBtn.disabled = true;
            submitBtn.innerText = "Procesando...";

            const email = document.getElementById('emailInput').value.trim();
            const password = document.getElementById('passwordInput').value;
            const name = document.getElementById('userName').value.trim();

            try {
                if (isRegisterMode) {
                    const userCredential = await createUserWithEmailAndPassword(auth, email, password);
                    const user = userCredential.user;

                    try {
                        await setDoc(doc(db, "usuarios", user.uid), {
                            nombre: name,
                            email: email,
                            fechaRegistro: new Date(),
                            plan: "Gratis (10GB)"
                        });
                    } catch (firestoreError) {
                        console.error("Error guardando en Firestore:", firestoreError);
                    }
                } else {
                    await signInWithEmailAndPassword(auth, email, password);
                }

                submitBtn.innerText = "¡Éxito! Redirigiendo...";
                window.location.replace('dashboard.html');
            } catch (error) {
                console.error("Error completo de Firebase:", error);

                submitBtn.disabled = false;
                submitBtn.innerText = isRegisterMode ? "Registrarse" : "Entrar";

                const mensajes = {
                    'auth/email-already-in-use': 'Este correo ya está registrado. Intenta iniciar sesión.',
                    'auth/weak-password': 'La contraseña debe tener al menos 6 caracteres.',
                    'auth/invalid-email': 'El formato del correo electrónico no es válido.',
                    'auth/invalid-credential': 'Correo o contraseña incorrectos.',
                    'auth/wrong-password': 'Correo o contraseña incorrectos.',
                    'auth/user-not-found': 'No existe una cuenta registrada con ese correo.'
                };

                mostrarErrorAuth(mensajes[error.code] || `Error: ${error.message}`);
            }
        });
    }
});
