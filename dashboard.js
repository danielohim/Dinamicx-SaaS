import { auth, db, storage } from './firebase-config.js';
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js";
import {
    doc,
    getDoc,
    setDoc,
    updateDoc,
    collection,
    addDoc,
    query,
    where,
    onSnapshot,
    deleteDoc,
    arrayUnion,
    arrayRemove
} from "https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js";
import { ref, uploadBytesResumable, getDownloadURL, deleteObject } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-storage.js";

const get = (id) => document.getElementById(id);

const MAX_STORAGE_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB
let archivosData = []; // Archivos propios
let compartidosData = []; // Archivos compartidos conmigo
let vistaActual = 'todos';
let unsubscribeArchivos = null;
let unsubscribeCompartidos = null;
let statusTimeout = null;
let archivoPendienteEliminar = null;
let archivoEnCompartirId = null;
let dragCounter = 0;

// 1. Mapeo de Iconos y Formato de Tamaño / Fecha
const obtenerExtension = (name = '') => {
    const parts = name.split('.');
    return parts.length > 1 ? parts.pop().toLowerCase() : '';
};

const obtenerIcono = (name) => {
    const ext = obtenerExtension(name);
    const map = {
        'pdf': 'ti-file-type-pdf',
        'jpg': 'ti-photo',
        'jpeg': 'ti-photo',
        'png': 'ti-photo',
        'webp': 'ti-photo',
        'gif': 'ti-photo',
        'svg': 'ti-photo',
        'zip': 'ti-file-zip',
        'rar': 'ti-file-zip',
        'doc': 'ti-file-type-doc',
        'docx': 'ti-file-type-docx',
        'xls': 'ti-file-type-xls',
        'xlsx': 'ti-file-type-xls',
        'mp4': 'ti-video',
        'webm': 'ti-video',
        'mp3': 'ti-music',
        'wav': 'ti-music',
        'ogg': 'ti-music',
        'txt': 'ti-file-text'
    };
    return map[ext] || 'ti-file';
};

const formatearTamano = (bytes = 0) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

const formatearFecha = (timestamp) => {
    if (!timestamp) return '';
    return new Date(timestamp).toLocaleDateString('es-ES', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    });
};

const generarShareId = () => {
    if (window.crypto?.randomUUID) {
        return window.crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    }
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
};

const construirEnlacePublico = (shareId) => {
    return new URL(`download.html?share=${encodeURIComponent(shareId)}`, window.location.href).href;
};

// 2. Sistema de Notificaciones Toast y Estado Inline
const mostrarToast = (mensaje, tipo = 'info', duracionMs = 3500) => {
    const container = get('toastContainer');
    if (!container) return;

    const iconMap = {
        success: 'ti-circle-check',
        error: 'ti-alert-circle',
        info: 'ti-info-circle'
    };

    const toast = document.createElement('div');
    toast.className = `toast ${tipo}`;

    const icon = document.createElement('i');
    icon.className = `ti ${iconMap[tipo] || iconMap.info}`;

    const text = document.createElement('span');
    text.className = 'toast-text';
    text.textContent = mensaje;

    toast.appendChild(icon);
    toast.appendChild(text);
    container.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(20px)';
        toast.style.transition = 'opacity 0.2s, transform 0.2s';
        setTimeout(() => toast.remove(), 220);
    }, duracionMs);
};

const mostrarEstado = (mensaje, tipo = 'info', autoLimpiarMs = 0) => {
    const statusEl = get('fileNameDisplay');
    if (!statusEl) return;

    if (statusTimeout) {
        clearTimeout(statusTimeout);
        statusTimeout = null;
    }

    statusEl.className = 'status-msg';
    if (tipo === 'error') statusEl.classList.add('error');
    if (tipo === 'success') statusEl.classList.add('success');
    statusEl.textContent = mensaje;

    if (autoLimpiarMs > 0) {
        statusTimeout = setTimeout(() => {
            statusEl.textContent = '';
            statusEl.className = 'status-msg';
        }, autoLimpiarMs);
    }
};

// 3. Modales Personalizados (Confirmación, Vista Previa y Compartir)
const abrirModalConfirmacion = (docData) => {
    archivoPendienteEliminar = docData;
    const modal = get('confirmModal');
    const nameEl = get('confirmFileName');
    const confirmBtn = get('confirmDeleteBtn');
    const cancelBtn = get('cancelDeleteBtn');

    if (nameEl) nameEl.textContent = `"${docData.name}"`;
    if (confirmBtn) {
        confirmBtn.disabled = false;
        confirmBtn.textContent = 'Eliminar';
    }
    if (cancelBtn) cancelBtn.disabled = false;
    if (modal) modal.classList.add('open');
};

const cerrarModalConfirmacion = () => {
    archivoPendienteEliminar = null;
    get('confirmModal')?.classList.remove('open');
};

const crearResumenVistaPrevia = (docData, descripcion) => {
    const wrap = document.createElement('div');
    wrap.className = 'preview-fallback';

    const iconBox = document.createElement('div');
    iconBox.className = 'preview-fallback-icon';
    const icon = document.createElement('i');
    icon.className = `ti ${obtenerIcono(docData.name)}`;
    iconBox.appendChild(icon);

    const heading = document.createElement('h4');
    heading.textContent = docData.name;

    const text = document.createElement('p');
    text.textContent = descripcion;

    wrap.appendChild(iconBox);
    wrap.appendChild(heading);
    wrap.appendChild(text);
    return wrap;
};

const abrirVistaPrevia = (docData) => {
    const modal = get('previewModal');
    const titleEl = get('previewTitle');
    const metaEl = get('previewMeta');
    const bodyEl = get('previewBody');
    const downloadBtn = get('previewDownloadBtn');
    if (!modal || !bodyEl) return;

    if (titleEl) titleEl.textContent = docData.name || 'Archivo';
    if (metaEl) {
        const fecha = formatearFecha(docData.date);
        metaEl.textContent = fecha
            ? `${formatearTamano(docData.size || 0)} · ${fecha}`
            : formatearTamano(docData.size || 0);
    }

    if (downloadBtn) {
        if (docData.downloadUrl) {
            downloadBtn.style.display = 'inline-flex';
            downloadBtn.href = docData.downloadUrl;
            downloadBtn.download = docData.name || 'archivo';
        } else {
            downloadBtn.style.display = 'none';
        }
    }

    bodyEl.innerHTML = '';
    const ext = obtenerExtension(docData.name);

    if (!docData.downloadUrl) {
        bodyEl.appendChild(crearResumenVistaPrevia(
            docData,
            'Este registro se creó antes de integrar Firebase Storage y no contiene un archivo físico descargable.'
        ));
    } else if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg'].includes(ext)) {
        const img = document.createElement('img');
        img.className = 'preview-image';
        img.src = docData.downloadUrl;
        img.alt = docData.name;
        bodyEl.appendChild(img);
    } else if (ext === 'pdf') {
        const frame = document.createElement('iframe');
        frame.className = 'preview-pdf';
        frame.src = docData.downloadUrl;
        frame.title = docData.name;
        bodyEl.appendChild(frame);
    } else if (['mp4', 'webm'].includes(ext)) {
        const video = document.createElement('video');
        video.className = 'preview-media';
        video.src = docData.downloadUrl;
        video.controls = true;
        bodyEl.appendChild(video);
    } else if (['mp3', 'wav', 'ogg'].includes(ext)) {
        const audio = document.createElement('audio');
        audio.className = 'preview-audio';
        audio.src = docData.downloadUrl;
        audio.controls = true;
        bodyEl.appendChild(audio);
    } else {
        bodyEl.appendChild(crearResumenVistaPrevia(
            docData,
            'No hay vista previa integrada para este formato, pero puedes descargarlo directamente con el botón superior.'
        ));
    }

    modal.classList.add('open');
};

const cerrarVistaPrevia = () => {
    const modal = get('previewModal');
    const bodyEl = get('previewBody');
    if (modal) modal.classList.remove('open');
    if (bodyEl) bodyEl.innerHTML = '';
};

// 4. Modal y Lógica de Compartir (Enlaces Públicos + Colaboradores)
const obtenerArchivoEnCompartir = () => {
    return archivosData.find((item) => item.id === archivoEnCompartirId) || null;
};

const renderContenidoModalCompartir = (docData) => {
    if (!docData) return;

    const fileNameEl = get('shareFileName');
    const toggleBtn = get('togglePublicLinkBtn');
    const linkBox = get('publicLinkBox');
    const linkInput = get('publicLinkInput');
    const usersList = get('sharedUsersList');

    if (fileNameEl) fileNameEl.textContent = `${docData.name} (${formatearTamano(docData.size || 0)})`;

    if (toggleBtn && linkBox && linkInput) {
        if (docData.isPublic && docData.shareId) {
            toggleBtn.textContent = 'Desactivar enlace';
            toggleBtn.classList.add('active');
            linkBox.style.display = 'flex';
            linkInput.value = construirEnlacePublico(docData.shareId);
        } else {
            toggleBtn.textContent = 'Activar enlace';
            toggleBtn.classList.remove('active');
            linkBox.style.display = 'none';
            linkInput.value = '';
        }
    }

    if (usersList) {
        usersList.innerHTML = '';
        const invitados = Array.isArray(docData.sharedWith) ? docData.sharedWith : [];

        if (!invitados.length) {
            const hint = document.createElement('span');
            hint.className = 'shared-empty-hint';
            hint.textContent = 'Aún no has compartido este archivo con usuarios específicos.';
            usersList.appendChild(hint);
        } else {
            invitados.forEach((email) => {
                const chip = document.createElement('span');
                chip.className = 'shared-user-chip';

                const emailSpan = document.createElement('span');
                emailSpan.textContent = email;

                const removeBtn = document.createElement('button');
                removeBtn.type = 'button';
                removeBtn.className = 'shared-user-remove';
                removeBtn.title = `Quitar acceso a ${email}`;
                removeBtn.innerHTML = '<i class="ti ti-x"></i>';
                removeBtn.addEventListener('click', () => quitarUsuarioCompartido(docData.id, email));

                chip.appendChild(emailSpan);
                chip.appendChild(removeBtn);
                usersList.appendChild(chip);
            });
        }
    }
};

const abrirModalCompartir = (docData) => {
    if (!docData.downloadUrl) {
        mostrarToast('Este registro antiguo no tiene archivo físico en Storage para compartir.', 'error');
        return;
    }

    archivoEnCompartirId = docData.id;
    renderContenidoModalCompartir(docData);
    get('shareEmailInput')?.focus();
    get('shareModal')?.classList.add('open');
};

const cerrarModalCompartir = () => {
    archivoEnCompartirId = null;
    get('shareModal')?.classList.remove('open');
    if (get('shareEmailInput')) get('shareEmailInput').value = '';
};

const alternarEnlacePublico = async () => {
    const docData = obtenerArchivoEnCompartir();
    const user = auth.currentUser;
    const toggleBtn = get('togglePublicLinkBtn');
    if (!docData || !user) return;

    if (toggleBtn) toggleBtn.disabled = true;

    try {
        if (docData.isPublic && docData.shareId) {
            await deleteDoc(doc(db, "enlacesPublicos", docData.shareId));
            await updateDoc(doc(db, "archivos", docData.id), {
                isPublic: false,
                shareId: ''
            });
            mostrarToast('Enlace público desactivado.', 'info');
        } else {
            const shareId = docData.shareId || generarShareId();
            await setDoc(doc(db, "enlacesPublicos", shareId), {
                fileId: docData.id,
                ownerId: user.uid,
                ownerEmail: (user.email || '').toLowerCase(),
                name: docData.name,
                size: docData.size || 0,
                type: docData.type || 'application/octet-stream',
                downloadUrl: docData.downloadUrl,
                createdAt: Date.now()
            });
            await updateDoc(doc(db, "archivos", docData.id), {
                isPublic: true,
                shareId
            });
            mostrarToast('¡Enlace público activado y listo para compartir!', 'success');
        }
    } catch (error) {
        console.error("Error cambiando enlace público:", error);
        mostrarToast('No se pudo actualizar el enlace público. Revisa las reglas de Firestore.', 'error');
    } finally {
        if (toggleBtn) toggleBtn.disabled = false;
    }
};

const agregarUsuarioCompartido = async (emailRaw) => {
    const docData = obtenerArchivoEnCompartir();
    const user = auth.currentUser;
    if (!docData || !user) return;

    const email = emailRaw.trim().toLowerCase();
    if (!email) return;

    if (email === (user.email || '').toLowerCase()) {
        mostrarToast('No necesitas compartir el archivo contigo mismo.', 'info');
        return;
    }

    if (Array.isArray(docData.sharedWith) && docData.sharedWith.includes(email)) {
        mostrarToast(`El archivo ya está compartido con ${email}.`, 'info');
        return;
    }

    try {
        await updateDoc(doc(db, "archivos", docData.id), {
            sharedWith: arrayUnion(email),
            ownerEmail: (user.email || '').toLowerCase()
        });
        if (get('shareEmailInput')) get('shareEmailInput').value = '';
        mostrarToast(`Archivo compartido con ${email}.`, 'success');
    } catch (error) {
        console.error("Error compartiendo con usuario:", error);
        mostrarToast('No se pudo compartir con ese usuario.', 'error');
    }
};

const quitarUsuarioCompartido = async (fileId, email) => {
    try {
        await updateDoc(doc(db, "archivos", fileId), {
            sharedWith: arrayRemove(email)
        });
        mostrarToast(`Acceso removido para ${email}.`, 'info');
    } catch (error) {
        console.error("Error quitando acceso:", error);
        mostrarToast('No se pudo quitar el acceso.', 'error');
    }
};

get('closeShareBtn')?.addEventListener('click', cerrarModalCompartir);
get('togglePublicLinkBtn')?.addEventListener('click', alternarEnlacePublico);

get('copyPublicLinkBtn')?.addEventListener('click', async () => {
    const linkInput = get('publicLinkInput');
    if (!linkInput?.value) return;

    try {
        await navigator.clipboard.writeText(linkInput.value);
        mostrarToast('¡Enlace copiado al portapapeles!', 'success');
    } catch (_) {
        linkInput.select();
        document.execCommand('copy');
        mostrarToast('¡Enlace copiado!', 'success');
    }
});

get('shareEmailForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = get('shareEmailInput')?.value || '';
    agregarUsuarioCompartido(email);
});

get('cancelDeleteBtn')?.addEventListener('click', cerrarModalConfirmacion);
get('confirmDeleteBtn')?.addEventListener('click', () => {
    if (archivoPendienteEliminar) {
        ejecutarEliminacionArchivo(archivoPendienteEliminar);
    }
});

get('closePreviewBtn')?.addEventListener('click', cerrarVistaPrevia);

get('confirmModal')?.addEventListener('click', (e) => {
    if (e.target === get('confirmModal')) cerrarModalConfirmacion();
});

get('previewModal')?.addEventListener('click', (e) => {
    if (e.target === get('previewModal')) cerrarVistaPrevia();
});

get('shareModal')?.addEventListener('click', (e) => {
    if (e.target === get('shareModal')) cerrarModalCompartir();
});

window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        if (get('shareModal')?.classList.contains('open')) cerrarModalCompartir();
        if (get('previewModal')?.classList.contains('open')) cerrarVistaPrevia();
        if (get('confirmModal')?.classList.contains('open')) cerrarModalConfirmacion();
    }
});

// 5. Renderizado seguro (DOM APIs para evitar XSS con nombres de archivo)
const render = (lista, esVistaCompartidos = false) => {
    const container = get('fileContainer');
    if (!container) return;
    container.innerHTML = '';

    if (!lista.length) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = esVistaCompartidos
            ? 'Aún nadie ha compartido archivos contigo.'
            : 'No se encontraron archivos en esta categoría.';
        container.appendChild(empty);
        return;
    }

    const fragment = document.createDocumentFragment();

    lista.forEach((docData) => {
        const card = document.createElement('div');
        card.className = 'file-card';

        const iconBox = document.createElement('div');
        iconBox.className = 'file-icon file-clickable';
        iconBox.title = 'Vista previa rápida';
        const icon = document.createElement('i');
        icon.className = `ti ${obtenerIcono(docData.name)}`;
        iconBox.appendChild(icon);
        iconBox.addEventListener('click', () => abrirVistaPrevia(docData));

        const info = document.createElement('div');
        info.className = 'file-info file-clickable';
        info.title = 'Vista previa rápida';
        info.addEventListener('click', () => abrirVistaPrevia(docData));

        const nameSpan = document.createElement('span');
        nameSpan.className = 'file-name';
        nameSpan.textContent = docData.name;

        const sizeSpan = document.createElement('span');
        sizeSpan.className = 'file-date';
        sizeSpan.textContent = formatearTamano(docData.size || 0);

        info.appendChild(nameSpan);
        info.appendChild(sizeSpan);

        if (esVistaCompartidos) {
            const badge = document.createElement('span');
            badge.className = 'file-badge';
            badge.textContent = `De: ${docData.ownerEmail || 'usuario'}`;
            info.appendChild(badge);
        } else if (docData.isPublic || (Array.isArray(docData.sharedWith) && docData.sharedWith.length > 0)) {
            const badge = document.createElement('span');
            badge.className = 'file-badge';
            badge.textContent = docData.isPublic ? 'Enlace público' : 'Compartido';
            info.appendChild(badge);
        }

        const actions = document.createElement('div');
        actions.className = 'file-actions';

        const previewBtn = document.createElement('button');
        previewBtn.type = 'button';
        previewBtn.className = 'action-btn preview-btn';
        previewBtn.title = 'Vista previa';
        previewBtn.innerHTML = '<i class="ti ti-eye"></i>';
        previewBtn.addEventListener('click', () => abrirVistaPrevia(docData));
        actions.appendChild(previewBtn);

        if (!esVistaCompartidos) {
            const estaCompartido = Boolean(docData.isPublic || (Array.isArray(docData.sharedWith) && docData.sharedWith.length));
            const shareBtn = document.createElement('button');
            shareBtn.type = 'button';
            shareBtn.className = `action-btn share-btn${estaCompartido ? ' is-shared' : ''}`;
            shareBtn.title = 'Compartir archivo';
            shareBtn.innerHTML = '<i class="ti ti-share"></i>';
            shareBtn.addEventListener('click', () => abrirModalCompartir(docData));
            actions.appendChild(shareBtn);
        }

        if (docData.downloadUrl) {
            const downloadLink = document.createElement('a');
            downloadLink.className = 'action-btn download-btn';
            downloadLink.href = docData.downloadUrl;
            downloadLink.target = '_blank';
            downloadLink.rel = 'noopener noreferrer';
            downloadLink.download = docData.name || 'archivo';
            downloadLink.title = 'Descargar archivo';
            downloadLink.innerHTML = '<i class="ti ti-download"></i>';
            actions.appendChild(downloadLink);
        } else {
            const disabledBtn = document.createElement('span');
            disabledBtn.className = 'action-btn disabled';
            disabledBtn.title = 'Registro antiguo sin archivo físico en Storage';
            disabledBtn.innerHTML = '<i class="ti ti-download-off"></i>';
            actions.appendChild(disabledBtn);
        }

        if (!esVistaCompartidos) {
            const deleteBtn = document.createElement('button');
            deleteBtn.type = 'button';
            deleteBtn.className = 'delete-btn';
            deleteBtn.title = 'Eliminar archivo';
            deleteBtn.innerHTML = '<i class="ti ti-trash"></i>';
            deleteBtn.addEventListener('click', () => abrirModalConfirmacion(docData));
            actions.appendChild(deleteBtn);
        }

        card.appendChild(iconBox);
        card.appendChild(info);
        card.appendChild(actions);
        fragment.appendChild(card);
    });

    container.appendChild(fragment);
};

// 6. Filtrado combinado (navegación + buscador)
const aplicarFiltros = () => {
    const term = (get('searchInput')?.value || '').trim().toLowerCase();

    if (vistaActual === 'compartidos') {
        let filtrados = [...compartidosData].sort((a, b) => (b.date || 0) - (a.date || 0));
        if (term) {
            filtrados = filtrados.filter((f) => (f.name || '').toLowerCase().includes(term));
        }
        render(filtrados, true);
        return;
    }

    let filtrados = [...archivosData].sort((a, b) => (b.date || 0) - (a.date || 0));

    if (vistaActual === 'recientes') {
        const ayer = Date.now() - (24 * 60 * 60 * 1000);
        filtrados = filtrados.filter((f) => (f.date || 0) > ayer);
    }

    if (term) {
        filtrados = filtrados.filter((f) => (f.name || '').toLowerCase().includes(term));
    }

    render(filtrados, false);
};

// 7. Eliminación física en Firebase Storage + enlace público + metadatos en Firestore
const ejecutarEliminacionArchivo = async (docData) => {
    const confirmBtn = get('confirmDeleteBtn');
    const cancelBtn = get('cancelDeleteBtn');
    if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.textContent = 'Eliminando...';
    }
    if (cancelBtn) cancelBtn.disabled = true;

    try {
        if (docData.storagePath) {
            const fileRef = ref(storage, docData.storagePath);
            try {
                await deleteObject(fileRef);
            } catch (storageError) {
                if (storageError.code !== 'storage/object-not-found') {
                    throw storageError;
                }
            }
        }

        if (docData.shareId) {
            try {
                await deleteDoc(doc(db, "enlacesPublicos", docData.shareId));
            } catch (_) {}
        }

        await deleteDoc(doc(db, "archivos", docData.id));
        cerrarModalConfirmacion();
        mostrarToast(`"${docData.name}" eliminado correctamente.`, 'success');
    } catch (error) {
        console.error("Error al eliminar archivo:", error);
        cerrarModalConfirmacion();
        mostrarToast("No se pudo eliminar el archivo. Revisa tus permisos o conexión.", 'error');
    }
};

// 8. Lógica de Navegación
const resetActiveNav = () => {
    document.querySelectorAll('.nav-item').forEach((item) => item.classList.remove('active'));
};

get('btnTodos')?.addEventListener('click', () => {
    resetActiveNav();
    get('btnTodos').classList.add('active');
    vistaActual = 'todos';
    aplicarFiltros();
});

get('btnRecientes')?.addEventListener('click', () => {
    resetActiveNav();
    get('btnRecientes').classList.add('active');
    vistaActual = 'recientes';
    aplicarFiltros();
});

get('btnCompartidos')?.addEventListener('click', () => {
    resetActiveNav();
    get('btnCompartidos').classList.add('active');
    vistaActual = 'compartidos';
    aplicarFiltros();
});

// 9. Buscador en tiempo real
get('searchInput')?.addEventListener('input', () => {
    aplicarFiltros();
});

// 10. Subida real a Firebase Storage con progreso y control de cuota (10GB)
const subirArchivo = (file) => {
    if (!file || !auth.currentUser) return;

    const totalUsado = archivosData.reduce((acc, item) => acc + (item.size || 0), 0);
    if (totalUsado + file.size > MAX_STORAGE_BYTES) {
        const msg = "Has superado el límite de 10 GB de tu plan gratuito.";
        mostrarEstado(msg, 'error', 4500);
        mostrarToast(msg, 'error');
        return;
    }

    const user = auth.currentUser;
    const safeName = file.name.replace(/[/\\]/g, '_');
    const storagePath = `usuarios/${user.uid}/archivos/${Date.now()}_${safeName}`;
    const storageRef = ref(storage, storagePath);

    const progressContainer = get('uploadProgressContainer');
    const progressFill = get('uploadProgressFill');
    const progressPercent = get('uploadPercent');

    if (progressContainer) progressContainer.style.display = 'flex';
    if (progressFill) progressFill.style.width = '0%';
    if (progressPercent) progressPercent.textContent = '0%';
    mostrarEstado(`Subiendo "${file.name}"...`, 'info');

    const uploadTask = uploadBytesResumable(storageRef, file);

    uploadTask.on(
        'state_changed',
        (snapshot) => {
            const progreso = snapshot.totalBytes > 0
                ? Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
                : 0;
            if (progressFill) progressFill.style.width = `${progreso}%`;
            if (progressPercent) progressPercent.textContent = `${progreso}%`;
        },
        (error) => {
            console.error("Error subiendo a Firebase Storage:", error);
            if (progressContainer) progressContainer.style.display = 'none';
            const msg = error.code === 'storage/unauthorized'
                ? "Permiso denegado en Storage. Revisa las reglas de Firebase Storage."
                : "Error al subir el archivo a la nube.";
            mostrarEstado(msg, 'error', 5000);
            mostrarToast(msg, 'error');
        },
        async () => {
            try {
                const downloadUrl = await getDownloadURL(uploadTask.snapshot.ref);
                await addDoc(collection(db, "archivos"), {
                    name: file.name,
                    size: file.size,
                    type: file.type || 'application/octet-stream',
                    userId: user.uid,
                    ownerEmail: (user.email || '').toLowerCase(),
                    date: Date.now(),
                    storagePath,
                    downloadUrl,
                    isPublic: false,
                    sharedWith: []
                });

                if (progressContainer) progressContainer.style.display = 'none';
                mostrarEstado('', 'info');
                mostrarToast(`¡"${file.name}" subido con éxito!`, 'success');
            } catch (firestoreError) {
                console.error("Error guardando metadatos en Firestore:", firestoreError);
                try {
                    await deleteObject(storageRef);
                } catch (_) {}
                if (progressContainer) progressContainer.style.display = 'none';
                const msg = "Se subió el archivo, pero falló al guardar en la base de datos.";
                mostrarEstado(msg, 'error', 4500);
                mostrarToast(msg, 'error');
            }
        }
    );
};

get('fileUpload')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) {
        subirArchivo(file);
        e.target.value = '';
    }
});

// Soporte de Drag & Drop en tarjeta de subida y overlay global de ventana
const dropZone = get('dropZone');
const globalOverlay = get('globalDropOverlay');

if (dropZone) {
    ['dragenter', 'dragover'].forEach((eventName) => {
        dropZone.addEventListener(eventName, (e) => {
            e.preventDefault();
            e.stopPropagation();
            dropZone.classList.add('drag-over');
        });
    });

    ['dragleave', 'drop'].forEach((eventName) => {
        dropZone.addEventListener(eventName, (e) => {
            e.preventDefault();
            e.stopPropagation();
            dropZone.classList.remove('drag-over');
        });
    });

    dropZone.addEventListener('drop', (e) => {
        if (globalOverlay) globalOverlay.classList.remove('active');
        dragCounter = 0;
        const file = e.dataTransfer?.files?.[0];
        if (file) subirArchivo(file);
    });
}

window.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragCounter++;
    if (globalOverlay) globalOverlay.classList.add('active');
});

window.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
});

window.addEventListener('dragleave', () => {
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0 && globalOverlay) {
        globalOverlay.classList.remove('active');
    }
});

window.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    dragCounter = 0;
    if (globalOverlay) globalOverlay.classList.remove('active');
    if (e.target !== dropZone && !dropZone?.contains(e.target)) {
        subirArchivo(e.dataTransfer.files[0]);
    }
});

// 11. Vigilante de Autenticación y Carga Realtime
onAuthStateChanged(auth, async (user) => {
    if (unsubscribeArchivos) {
        unsubscribeArchivos();
        unsubscribeArchivos = null;
    }
    if (unsubscribeCompartidos) {
        unsubscribeCompartidos();
        unsubscribeCompartidos = null;
    }

    if (user) {
        const welcomeEl = get('welcomeMessage');
        if (welcomeEl) {
            try {
                const userSnap = await getDoc(doc(db, "usuarios", user.uid));
                const nombre = userSnap.exists() ? userSnap.data().nombre : '';
                if (nombre) {
                    welcomeEl.textContent = `¡Hola, ${nombre}!`;
                } else if (user.email) {
                    welcomeEl.textContent = `¡Hola, ${user.email.split('@')[0]}!`;
                }
            } catch (err) {
                console.warn("No se pudo cargar el perfil del usuario:", err);
            }
        }

        const qPropios = query(collection(db, "archivos"), where("userId", "==", user.uid));
        unsubscribeArchivos = onSnapshot(qPropios, (snap) => {
            archivosData = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            aplicarFiltros();

            if (archivoEnCompartirId) {
                const actualizado = obtenerArchivoEnCompartir();
                if (actualizado) renderContenidoModalCompartir(actualizado);
            }

            const total = archivosData.reduce((a, b) => a + (b.size || 0), 0);
            const mb = (total / (1024 * 1024)).toFixed(2);
            const porcentaje = Math.min((total / MAX_STORAGE_BYTES) * 100, 100);

            if (get('storageText')) get('storageText').textContent = `${mb}MB de 10GB usados`;
            if (get('progressFill')) get('progressFill').style.width = `${porcentaje}%`;
        });

        const emailUsuario = (user.email || '').toLowerCase();
        if (emailUsuario) {
            const qCompartidos = query(
                collection(db, "archivos"),
                where("sharedWith", "array-contains", emailUsuario)
            );
            unsubscribeCompartidos = onSnapshot(qCompartidos, (snap) => {
                compartidosData = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
                if (vistaActual === 'compartidos') {
                    aplicarFiltros();
                }
            }, (err) => {
                console.warn("Error cargando compartidos:", err);
            });
        }
    } else {
        window.location.href = 'index.html';
    }
});

get('logoutBtn')?.addEventListener('click', () => signOut(auth));
