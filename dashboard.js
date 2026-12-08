import { auth, db, storage } from './firebase-config.js';
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js";
import { doc, getDoc, collection, addDoc, query, where, onSnapshot, deleteDoc } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js";
import { ref, uploadBytesResumable, getDownloadURL, deleteObject } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-storage.js";

const get = (id) => document.getElementById(id);

const MAX_STORAGE_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB
let archivosData = []; // Copia local sincronizada con Firestore
let vistaActual = 'todos';
let unsubscribeArchivos = null;
let statusTimeout = null;

// 1. Mapeo de Iconos y Formato de Tamaño
const obtenerIcono = (name) => {
    const ext = (name || '').split('.').pop().toLowerCase();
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
        'mp3': 'ti-music',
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

// 2. Renderizado seguro (DOM APIs para evitar XSS con nombres de archivo)
const render = (lista) => {
    const container = get('fileContainer');
    if (!container) return;
    container.innerHTML = '';

    if (vistaActual === 'compartidos') {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'Funcionalidad de "Compartidos" próximamente.';
        container.appendChild(empty);
        return;
    }

    if (!lista.length) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'No se encontraron archivos en esta categoría.';
        container.appendChild(empty);
        return;
    }

    const fragment = document.createDocumentFragment();

    lista.forEach((docData) => {
        const card = document.createElement('div');
        card.className = 'file-card';

        const iconBox = document.createElement('div');
        iconBox.className = 'file-icon';
        const icon = document.createElement('i');
        icon.className = `ti ${obtenerIcono(docData.name)}`;
        iconBox.appendChild(icon);

        const info = document.createElement('div');
        info.className = 'file-info';

        const nameSpan = document.createElement('span');
        nameSpan.className = 'file-name';
        nameSpan.title = docData.name;
        nameSpan.textContent = docData.name;

        const sizeSpan = document.createElement('span');
        sizeSpan.className = 'file-date';
        sizeSpan.textContent = formatearTamano(docData.size || 0);

        info.appendChild(nameSpan);
        info.appendChild(sizeSpan);

        const actions = document.createElement('div');
        actions.className = 'file-actions';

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

        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'delete-btn';
        deleteBtn.title = 'Eliminar archivo';
        deleteBtn.innerHTML = '<i class="ti ti-trash"></i>';
        deleteBtn.addEventListener('click', () => eliminarArchivo(docData));

        actions.appendChild(deleteBtn);

        card.appendChild(iconBox);
        card.appendChild(info);
        card.appendChild(actions);
        fragment.appendChild(card);
    });

    container.appendChild(fragment);
};

// 3. Filtrado combinado (navegación + buscador)
const aplicarFiltros = () => {
    if (vistaActual === 'compartidos') {
        render([]);
        return;
    }

    const term = (get('searchInput')?.value || '').trim().toLowerCase();
    let filtrados = [...archivosData].sort((a, b) => (b.date || 0) - (a.date || 0));

    if (vistaActual === 'recientes') {
        const ayer = Date.now() - (24 * 60 * 60 * 1000);
        filtrados = filtrados.filter((f) => (f.date || 0) > ayer);
    }

    if (term) {
        filtrados = filtrados.filter((f) => (f.name || '').toLowerCase().includes(term));
    }

    render(filtrados);
};

// 4. Eliminación física en Firebase Storage + metadatos en Firestore
const eliminarArchivo = async (docData) => {
    if (!confirm(`¿Estás seguro de que quieres eliminar "${docData.name}" permanentemente?`)) {
        return;
    }

    try {
        if (docData.storagePath) {
            const fileRef = ref(storage, docData.storagePath);
            try {
                await deleteObject(fileRef);
            } catch (storageError) {
                // Si el objeto ya no existe en Storage, continuamos limpiando el registro en Firestore
                if (storageError.code !== 'storage/object-not-found') {
                    throw storageError;
                }
            }
        }

        await deleteDoc(doc(db, "archivos", docData.id));
        mostrarEstado(`"${docData.name}" eliminado correctamente.`, 'success', 2500);
    } catch (error) {
        console.error("Error al eliminar archivo:", error);
        mostrarEstado("No se pudo eliminar el archivo. Revisa tus permisos o conexión.", 'error', 4000);
    }
};

// 5. Lógica de Navegación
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

// 6. Buscador en tiempo real
get('searchInput')?.addEventListener('input', () => {
    aplicarFiltros();
});

// 7. Subida real a Firebase Storage con progreso y control de cuota (10GB)
const subirArchivo = (file) => {
    if (!file || !auth.currentUser) return;

    const totalUsado = archivosData.reduce((acc, item) => acc + (item.size || 0), 0);
    if (totalUsado + file.size > MAX_STORAGE_BYTES) {
        mostrarEstado("Has superado el límite de 10 GB de tu plan gratuito.", 'error', 4500);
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
            if (error.code === 'storage/unauthorized') {
                mostrarEstado("Permiso denegado en Storage. Revisa las reglas de Firebase Storage.", 'error', 5000);
            } else {
                mostrarEstado("Error al subir el archivo a la nube.", 'error', 4000);
            }
        },
        async () => {
            try {
                const downloadUrl = await getDownloadURL(uploadTask.snapshot.ref);
                await addDoc(collection(db, "archivos"), {
                    name: file.name,
                    size: file.size,
                    type: file.type || 'application/octet-stream',
                    userId: user.uid,
                    date: Date.now(),
                    storagePath,
                    downloadUrl
                });

                if (progressContainer) progressContainer.style.display = 'none';
                mostrarEstado(`¡"${file.name}" subido con éxito!`, 'success', 3000);
            } catch (firestoreError) {
                console.error("Error guardando metadatos en Firestore:", firestoreError);
                // Intentamos limpiar el archivo huérfano si falló el guardado en Firestore
                try {
                    await deleteObject(storageRef);
                } catch (_) {}
                if (progressContainer) progressContainer.style.display = 'none';
                mostrarEstado("Se subió el archivo, pero falló al guardar en la base de datos.", 'error', 4500);
            }
        }
    );
};

get('fileUpload')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) {
        subirArchivo(file);
        e.target.value = ''; // Permite volver a subir el mismo archivo si se desea
    }
});

// Soporte de Drag & Drop en la zona de subida
const dropZone = get('dropZone');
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
        const file = e.dataTransfer?.files?.[0];
        if (file) {
            subirArchivo(file);
        }
    });
}

// 8. Vigilante de Autenticación y Carga Realtime
onAuthStateChanged(auth, async (user) => {
    if (unsubscribeArchivos) {
        unsubscribeArchivos();
        unsubscribeArchivos = null;
    }

    if (user) {
        // Personalizar saludo con el nombre guardado en Firestore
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

        const q = query(collection(db, "archivos"), where("userId", "==", user.uid));
        unsubscribeArchivos = onSnapshot(q, (snap) => {
            archivosData = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            aplicarFiltros();

            const total = archivosData.reduce((a, b) => a + (b.size || 0), 0);
            const mb = (total / (1024 * 1024)).toFixed(2);
            const porcentaje = Math.min((total / MAX_STORAGE_BYTES) * 100, 100);

            if (get('storageText')) get('storageText').textContent = `${mb}MB de 10GB usados`;
            if (get('progressFill')) get('progressFill').style.width = `${porcentaje}%`;
        });
    } else {
        window.location.href = 'index.html';
    }
});

get('logoutBtn')?.addEventListener('click', () => signOut(auth));
