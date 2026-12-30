import { auth, db } from './firebase-config.js';
import { PLANS, BETA_COHORT_CONFIG } from './config/plans.js';
import {
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    sendEmailVerification,
    signOut,
    deleteUser
} from "https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js";
import {
    doc,
    getDoc,
    addDoc,
    collection,
    runTransaction
} from "https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js";

auth.languageCode = 'es';

document.addEventListener('DOMContentLoaded', () => {
    const authModal = document.getElementById('authModal');
    const modalTitle = document.getElementById('modalTitle');
    const nameField = document.getElementById('nameField');
    const submitBtn = document.getElementById('submitBtn');
    const loginForm = document.getElementById('loginForm');
    const closeBtn = document.querySelector('.close-modal');
    const toggleAuth = document.getElementById('toggleAuth');
    const toggleText = document.getElementById('toggleText');
    const authErrorBox = document.getElementById('authErrorBox');
    const authSuccessBox = document.getElementById('authSuccessBox');
    const resendVerifyBtn = document.getElementById('resendVerifyBtn');
    const betaCohortBanner = document.getElementById('betaCohortBanner');
    const joinWaitlistBtn = document.getElementById('joinWaitlistBtn');

    const openLoginBtn = document.getElementById('openLogin');
    const createAccountBtn = document.getElementById('createAccountBtn');
    const openRegisterHero = document.getElementById('openRegisterHero');

    let isRegisterMode = false;
    let cohortEstado = {
        open: true,
        activeFreeUsers: 0,
        maxFreeUsers: BETA_COHORT_CONFIG.maxFreeUsers,
        full: false
    };

    const mostrarErrorAuth = (mensaje) => {
        if (authSuccessBox) authSuccessBox.style.display = 'none';
        if (!authErrorBox) return;
        authErrorBox.textContent = mensaje;
        authErrorBox.style.display = 'block';
    };

    const mostrarExitoAuth = (mensaje) => {
        if (authErrorBox) authErrorBox.style.display = 'none';
        if (!authSuccessBox) return;
        authSuccessBox.textContent = mensaje;
        authSuccessBox.style.display = 'block';
    };

    const limpiarMensajesAuth = () => {
        if (authErrorBox) {
            authErrorBox.textContent = '';
            authErrorBox.style.display = 'none';
        }
        if (authSuccessBox) {
            authSuccessBox.textContent = '';
            authSuccessBox.style.display = 'none';
        }
        if (resendVerifyBtn) {
            resendVerifyBtn.style.display = 'none';
            resendVerifyBtn.disabled = false;
            resendVerifyBtn.textContent = 'Reenviar correo de verificación';
        }
        if (joinWaitlistBtn) {
            joinWaitlistBtn.style.display = 'none';
            joinWaitlistBtn.disabled = false;
            joinWaitlistBtn.textContent = 'Unirme a la lista de espera';
        }
    };

    const consultarCohorteBeta = async () => {
        try {
            const cohortRef = doc(db, BETA_COHORT_CONFIG.collection, BETA_COHORT_CONFIG.docId);
            const snap = await getDoc(cohortRef);
            if (snap.exists()) {
                const data = snap.data();
                const max = Number(data.maxFreeUsers) || BETA_COHORT_CONFIG.maxFreeUsers;
                const active = Number(data.activeFreeUsers) || 0;
                const open = data.betaRegistrationOpen !== false;
                cohortEstado = {
                    open,
                    activeFreeUsers: active,
                    maxFreeUsers: max,
                    full: !open || active >= max
                };
            } else {
                cohortEstado = {
                    open: true,
                    activeFreeUsers: 0,
                    maxFreeUsers: BETA_COHORT_CONFIG.maxFreeUsers,
                    full: false
                };
            }
        } catch (err) {
            console.warn("No se pudo consultar cohorte beta:", err);
        }
        actualizarBannerCohorte();
        return cohortEstado;
    };

    const actualizarBannerCohorte = () => {
        if (!betaCohortBanner) return;
        if (!isRegisterMode) {
            betaCohortBanner.style.display = 'none';
            return;
        }

        betaCohortBanner.style.display = 'block';
        if (cohortEstado.full) {
            betaCohortBanner.classList.add('full');
            betaCohortBanner.textContent =
                `Cupo beta completo (${cohortEstado.activeFreeUsers}/${cohortEstado.maxFreeUsers} usuarios). Registro gratuito en lista de espera.`;
            if (joinWaitlistBtn) joinWaitlistBtn.style.display = 'block';
        } else {
            betaCohortBanner.classList.remove('full');
            const restantes = Math.max(0, cohortEstado.maxFreeUsers - cohortEstado.activeFreeUsers);
            betaCohortBanner.textContent =
                `Cohorte Beta Gratuita (${PLANS.free.badgeText}): ${restantes} de ${cohortEstado.maxFreeUsers} cupos disponibles.`;
            if (joinWaitlistBtn) joinWaitlistBtn.style.display = 'none';
        }
    };

        const setAuthMode = (register, preservarMensajes = false) => {
        isRegisterMode = register;
        if (!preservarMensajes) {
            limpiarMensajesAuth();
        }
        if (isRegisterMode) {
            modalTitle.innerText = "Crear Cuenta";
            nameField.style.display = "block";
            submitBtn.innerText = "Registrarse";
            if (toggleText) {
                toggleText.innerHTML = '¿Ya tienes cuenta? <a href="#" id="toggleAuth">Inicia sesión</a>';
            }
            consultarCohorteBeta();
        } else {
            modalTitle.innerText = "Iniciar Sesión";
            nameField.style.display = "none";
            submitBtn.innerText = "Entrar";
            if (toggleText) {
                toggleText.innerHTML = '¿No tienes cuenta? <a href="#" id="toggleAuth">Regístrate gratis</a>';
            }
            actualizarBannerCohorte();
        }
    };

    const openModal = (mode) => {
        setAuthMode(mode);
        authModal.style.display = 'flex';
    };

    const closeModal = () => {
        authModal.style.display = 'none';
        limpiarMensajesAuth();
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

        if (toggleText) {
        toggleText.addEventListener('click', (e) => {
            const link = e.target.closest('#toggleAuth');
            if (!link) return;
            e.preventDefault();
            setAuthMode(!isRegisterMode);
        });
    } else if (toggleAuth) {
        toggleAuth.onclick = (e) => {
            e.preventDefault();
            setAuthMode(!isRegisterMode);
        };
    }

    if (joinWaitlistBtn) {
        joinWaitlistBtn.addEventListener('click', async () => {
            const email = document.getElementById('emailInput')?.value.trim().toLowerCase();
            const nombre = document.getElementById('userName')?.value.trim() || '';

            if (!email) {
                mostrarErrorAuth('Ingresa tu correo electrónico en el formulario para anotarte en la lista de espera.');
                return;
            }

            joinWaitlistBtn.disabled = true;
            joinWaitlistBtn.textContent = 'Registrando en lista de espera...';

            try {
                await addDoc(collection(db, "listaEspera"), {
                    email,
                    nombre,
                    createdAt: Date.now(),
                    source: 'beta_full'
                });
                mostrarExitoAuth(`¡Listo! Anotamos a ${email} en la lista de espera para la siguiente cohorte.`);
                joinWaitlistBtn.textContent = 'En lista de espera';
            } catch (err) {
                console.error("Error guardando en lista de espera:", err);
                joinWaitlistBtn.disabled = false;
                joinWaitlistBtn.textContent = 'Unirme a la lista de espera';
                mostrarErrorAuth('No se pudo registrar en la lista de espera. Verifica el correo e intenta de nuevo.');
            }
        });
    }

    // Reenviar correo de verificación utilizando las credenciales actuales del formulario
    if (resendVerifyBtn) {
        resendVerifyBtn.addEventListener('click', async () => {
            const email = document.getElementById('emailInput')?.value.trim();
            const password = document.getElementById('passwordInput')?.value;

            if (!email || !password) {
                mostrarErrorAuth('Escribe tu correo y contraseña en el formulario para reenviar la verificación.');
                return;
            }

            resendVerifyBtn.disabled = true;
            resendVerifyBtn.textContent = 'Enviando correo...';

            try {
                const cred = await signInWithEmailAndPassword(auth, email, password);
                if (cred.user.emailVerified) {
                    mostrarExitoAuth('Tu correo ya está verificado. ¡Iniciando sesión!');
                    window.location.replace('dashboard.html');
                    return;
                }
                await sendEmailVerification(cred.user);
                await signOut(auth);
                mostrarExitoAuth(`Reenviamos el enlace de verificación a ${email}. Revisa tu bandeja de entrada o Spam.`);
                resendVerifyBtn.textContent = 'Correo reenviado';
            } catch (error) {
                console.error("Error reenviando verificación:", error);
                resendVerifyBtn.disabled = false;
                resendVerifyBtn.textContent = 'Reenviar correo de verificación';
                if (error.code === 'auth/too-many-requests') {
                    mostrarErrorAuth('Se enviaron demasiados correos seguidos. Espera unos minutos antes de reintentar.');
                } else {
                    mostrarErrorAuth('No se pudo reenviar el correo. Verifica tu correo y contraseña.');
                }
            }
        });
    }

    const registrarUsuarioEnCohorte = async (user, nombre, email) => {
        const cohortRef = doc(db, BETA_COHORT_CONFIG.collection, BETA_COHORT_CONFIG.docId);
        const userRef = doc(db, "usuarios", user.uid);

        await runTransaction(db, async (transaction) => {
            const cohortSnap = await transaction.get(cohortRef);

            if (!cohortSnap.exists()) {
                transaction.set(cohortRef, {
                    maxFreeUsers: BETA_COHORT_CONFIG.maxFreeUsers,
                    activeFreeUsers: 1,
                    freeQuotaBytes: PLANS.free.quotaBytes,
                    betaRegistrationOpen: true,
                    updatedAt: Date.now()
                });
            } else {
                const cData = cohortSnap.data();
                const max = Number(cData.maxFreeUsers) || BETA_COHORT_CONFIG.maxFreeUsers;
                const active = Number(cData.activeFreeUsers) || 0;
                const open = cData.betaRegistrationOpen !== false;

                if (!open || active >= max) {
                    throw new Error('COHORT_FULL');
                }

                transaction.update(cohortRef, {
                    activeFreeUsers: active + 1,
                    updatedAt: Date.now()
                });
            }

            transaction.set(userRef, {
                nombre,
                email: email.toLowerCase(),
                fechaRegistro: new Date(),
                plan: PLANS.free.badgeText,
                planTier: PLANS.free.tier,
                quotaBytes: PLANS.free.quotaBytes,
                maxFileSizeBytes: PLANS.free.maxFileSizeBytes,
                storageProvider: PLANS.free.storageProvider,
                billingStatus: PLANS.free.billingStatus,
                cohortTag: BETA_COHORT_CONFIG.cohortTag,
                autoFolderEnabled: true
            });
        });
    };

    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            limpiarMensajesAuth();

            submitBtn.disabled = true;
            submitBtn.innerText = "Procesando...";

            const email = document.getElementById('emailInput').value.trim();
            const password = document.getElementById('passwordInput').value;
            const name = document.getElementById('userName').value.trim();

            try {
                if (isRegisterMode) {
                    const estado = await consultarCohorteBeta();
                    if (estado.full) {
                        submitBtn.disabled = false;
                        submitBtn.innerText = "Registrarse";
                        mostrarErrorAuth(
                            `La cohorte gratuita alcanzó el límite de ${estado.maxFreeUsers} usuarios. Únete a la lista de espera para el próximo lote.`
                        );
                        if (joinWaitlistBtn) joinWaitlistBtn.style.display = 'block';
                        return;
                    }

                    const userCredential = await createUserWithEmailAndPassword(auth, email, password);
                    const user = userCredential.user;

                    try {
                        await registrarUsuarioEnCohorte(user, name, email);
                    } catch (cohortError) {
                        console.error("Registro bloqueado por control de cohorte:", cohortError);
                        // Limpia la cuenta Auth si la cohorte se llenó en el último instante
                        try {
                            await deleteUser(user);
                        } catch (_) {
                            await signOut(auth);
                        }
                        await consultarCohorteBeta();
                        submitBtn.disabled = false;
                        submitBtn.innerText = "Registrarse";
                        mostrarErrorAuth(
                            'El cupo gratuito de 50 usuarios está lleno en este momento. Puedes anotarte en la lista de espera abajo.'
                        );
                        if (joinWaitlistBtn) joinWaitlistBtn.style.display = 'block';
                        return;
                    }

                    await sendEmailVerification(user);
                    await signOut(auth);
                    await consultarCohorteBeta();

                    submitBtn.disabled = false;
                    setAuthMode(false, true);
                    mostrarExitoAuth(
                        `¡Cuenta creada! Enviamos un enlace de verificación a ${email}. Confirma tu correo (revisa Spam si no lo ves) y luego inicia sesión.`
                    );
                    if (resendVerifyBtn) resendVerifyBtn.style.display = 'block';
                    return;
                }

                const userCredential = await signInWithEmailAndPassword(auth, email, password);
                if (!userCredential.user.emailVerified) {
                    await signOut(auth);
                    submitBtn.disabled = false;
                    submitBtn.innerText = "Entrar";
                    mostrarErrorAuth(
                        'Debes verificar tu correo electrónico antes de ingresar. Revisa tu bandeja de entrada o Spam.'
                    );
                    if (resendVerifyBtn) resendVerifyBtn.style.display = 'block';
                    return;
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
                    'auth/user-not-found': 'No existe una cuenta registrada con ese correo.',
                    'auth/too-many-requests': 'Demasiados intentos seguidos. Espera unos minutos e inténtalo de nuevo.'
                };

                mostrarErrorAuth(mensajes[error.code] || `Error: ${error.message}`);
            }
        });
    }

    // Si fue redirigido desde dashboard.html sin verificar correo
    const params = new URLSearchParams(window.location.search);
    if (params.get('verify') === 'pending') {
        openModal(false);
        mostrarErrorAuth('Debes verificar tu correo electrónico para acceder al panel.');
        window.history.replaceState({}, document.title, window.location.pathname);
    }
});
