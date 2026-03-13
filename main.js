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

    const openLoginBtn = document.getElementById('openLogin');
    const createAccountBtn = document.getElementById('createAccountBtn');
    const openRegisterHero = document.getElementById('openRegisterHero');

    let isRegisterMode = false;

    const setAuthMode = (register) => {
        isRegisterMode = register;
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

    if (openLoginBtn) openLoginBtn.onclick = () => openModal(false);
    if (createAccountBtn) createAccountBtn.onclick = () => openModal(true);
    if (openRegisterHero) openRegisterHero.onclick = () => openModal(true);
    if (closeBtn) closeBtn.onclick = () => authModal.style.display = 'none';

    window.onclick = (e) => {
        if (e.target == authModal) authModal.style.display = 'none';
    };

    if (toggleAuth) {
        toggleAuth.onclick = (e) => {
            e.preventDefault();
            setAuthMode(!isRegisterMode);
        };
    }

    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            
            // 1. Estado visual de carga
            submitBtn.disabled = true;
            submitBtn.innerText = "Procesando...";
            
            const email = document.getElementById('emailInput').value;
            const password = document.getElementById('passwordInput').value;
            const name = document.getElementById('userName').value;

            try {
                if (isRegisterMode) {
                    // --- PASO 1: CREAR USUARIO EN AUTH ---
                    const userCredential = await createUserWithEmailAndPassword(auth, email, password);
                    const user = userCredential.user;

                    // --- PASO 2: GUARDAR EN FIRESTORE ---
                    // IMPORTANTE: Si las reglas de Firestore están mal, esto fallará y detendrá el código.
                    try {
                        await setDoc(doc(db, "usuarios", user.uid), {
                            nombre: name,
                            email: email,
                            fechaRegistro: new Date(),
                            plan: "Gratis (10GB)"
                        });
                    } catch (firestoreError) {
                        console.error("Error guardando en Firestore:", firestoreError);
                        // Aunque falle Firestore, permitimos que pase al dashboard para no bloquear al usuario
                    }
                } else {
                    // --- LOGIN ---
                    await signInWithEmailAndPassword(auth, email, password);
                }

                // --- PASO 3: REDIRECCIÓN FORZADA ---
                submitBtn.innerText = "¡Éxito! Redirigiendo...";
                console.log("Todo correcto, redirigiendo a dashboard...");
                
                // Usamos location.replace para asegurar que no pueda volver atrás al login
                window.location.replace('dashboard.html');

            } catch (error) {
                console.error("Error completo de Firebase:", error);
                
                // Restaurar botón
                submitBtn.disabled = false;
                submitBtn.innerText = isRegisterMode ? "Registrarse" : "Entrar";

                // Alertas de error
                if (error.code === 'auth/email-already-in-use') {
                    alert("Este correo ya está registrado. Intenta iniciar sesión.");
                } else if (error.code === 'auth/weak-password') {
                    alert("La contraseña debe tener al menos 6 caracteres.");
                } else {
                    alert("Error: " + error.message);
                }
            }
        });
    }
});