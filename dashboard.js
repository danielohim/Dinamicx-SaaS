import { auth, db } from './firebase-config.js';
import {
    subirArchivoSupabase,
    eliminarArchivoSupabase,
    isSupabaseConfigured
} from './supabase-config.js';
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

const get = (id) => document.getElementById(id);

const QUOTAS_BY_PLAN = {
    free: 5 * 1024 * 1024 * 1024,       // 5 GB (MVP Personal Gratis)
    pro: 100 * 1024 * 1024 * 1024,     // 100 GB
    business: 500 * 1024 * 1024 * 1024 // 500 GB
};

let cuotaActualBytes = QUOTAS_BY_PLAN.free;
let planActual = 'free';
let autoFolderEnabled = true;
let customKeywordRules = [];

let archivosData = [];
let compartidosData = [];
let vistaActual = 'todos';
let carpetaSeleccionada = '__ALL__';
let unsubscribeArchivos = null;
let unsubscribeCompartidos = null;
let statusTimeout = null;
let archivoPendienteEliminar = null;
let archivoEnCompartirId = null;
let archivoEnMovimientoId = null;
let dragCounter = 0;
let qrLibPromise = null;

// Carga perezosa de la librería QRCode vía ESM para evitar 404 en script clásico y no bloquear el arranque si falla el CDN
const obtenerLibreriaQR = async () => {
    if (window.QRCode && typeof window.QRCode.toCanvas === 'function') {
        return window.QRCode;
    }
    if (!qrLibPromise) {
        qrLibPromise = import('https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm')
            .then((mod) => mod?.default || mod)
            .catch((err) => {
                qrLibPromise = null;
                console.warn('No se pudo cargar la librería QRCode:', err);
                return null;
            });
    }
    return qrLibPromise;
};

// 1. Utilidades de Formato, Nombres y Carpetas Inteligentes
const obtenerExtension = (name = '') => {
    const parts = name.split('.');
    return parts.length > 1 ? parts.pop().toLowerCase() : '';
};

const normalizarTexto = (text = '') => {
    return text
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9._-]+/g, ' ')
        .trim();
};

const sanitizarNombreArchivo = (name = 'archivo') => {
    return name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9._-]/g, '_');
};

const obtenerYearMonth = (timestampOrDate = Date.now()) => {
    const d = timestampOrDate instanceof Date ? timestampOrDate : new Date(timestampOrDate);
    if (Number.isNaN(d.getTime())) return 'sin-fecha';
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
};

const KEYWORD_RULES = [
    { keywords: ['factura', 'recibo', 'pago', 'invoice', 'comprobante'], folder: 'Finanzas y Recibos' },
    { keywords: ['presupuesto', 'cotizacion', 'propuesta'], folder: 'Cotizaciones y Propuestas' },
    { keywords: ['contrato', 'legal', 'acta', 'rif', 'documento'], folder: 'Documentos y Legal' },
    { keywords: ['arte', 'logo', 'banner', 'diseno', 'mockup', 'flyer'], folder: 'Diseno y Artes' },
    { keywords: ['entrega', 'cliente', 'final', 'proyecto'], folder: 'Entregas a Clientes' }
];

const MIME_RULES = [
    { prefix: 'image/', folder: 'Imagenes' },
    { prefix: 'video/', folder: 'Videos' },
    { prefix: 'audio/', folder: 'Audio' },
    { exact: ['application/pdf'], folder: 'PDFs' },
    {
        exact: [
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'text/plain'
        ],
        folder: 'Documentos de Texto'
    },
    {
        exact: [
            'application/vnd.ms-excel',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'text/csv'
        ],
        folder: 'Hojas de Calculo'
    }
];

const resolverCarpetaInteligente = ({ fileName, mimeType = '', uploadedAt = Date.now() }) => {
    const ym = obtenerYearMonth(uploadedAt);

    if (!autoFolderEnabled) {
        return {
            folderPath: `General/${ym}`,
            autoAssigned: false,
            classificationReason: `manual-default:${ym}`
        };
    }

    const cleanName = normalizarTexto(fileName);
    const cleanMime = (mimeType || '').toLowerCase();
    const ext = obtenerExtension(fileName);

    // 1. Reglas personalizadas del usuario
    for (const rule of customKeywordRules) {
        const kw = normalizarTexto(rule?.keyword || '');
        const target = (rule?.folderPath || '').trim().replace(/^\/+|\/+$/g, '');
        if (kw && target && cleanName.includes(kw)) {
            return {
                folderPath: `${target}/${ym}`,
                autoAssigned: true,
                classificationReason: `custom:${kw} + ${ym}`
            };
        }
    }

    // 2. Palabras clave en el nombre del archivo
    for (const entry of KEYWORD_RULES) {
        const match = entry.keywords.find((kw) => cleanName.includes(kw));
        if (match) {
            return {
                folderPath: `${entry.folder}/${ym}`,
                autoAssigned: true,
                classificationReason: `keyword:${match} + ${ym}`
            };
        }
    }

    // 3. Tipo MIME o extensión
    for (const item of MIME_RULES) {
        if (item.prefix && cleanMime.startsWith(item.prefix)) {
            return {
                folderPath: `${item.folder}/${ym}`,
                autoAssigned: true,
                classificationReason: `mime:${item.prefix} + ${ym}`
            };
        }
        if (item.exact && item.exact.includes(cleanMime)) {
            return {
                folderPath: `${item.folder}/${ym}`,
                autoAssigned: true,
                classificationReason: `mime:${cleanMime} + ${ym}`
            };
        }
    }

    if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) {
        return {
            folderPath: `Comprimidos/${ym}`,
            autoAssigned: true,
            classificationReason: `ext:${ext} + ${ym}`
        };
    }

    return {
        folderPath: `Otros Archivos/${ym}`,
        autoAssigned: true,
        classificationReason: `fallback:${ext || 'bin'} + ${ym}`
    };
};

// Carpeta efectiva para mostrar incluso en archivos subidos antes de tener folderPath
const obtenerCarpetaEfectiva = (docData) => {
    if (docData.folderPath && typeof docData.folderPath === 'string') {
        return docData.folderPath;
    }
    return resolverCarpetaInteligente({
        fileName: docData.name || 'archivo',
        mimeType: docData.type || '',
        uploadedAt: docData.date || Date.now()
    }).folderPath;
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

const formatearCuotaGB = (bytes) => {
    const gb = bytes / (1024 * 1024 * 1024);
    return Number.isInteger(gb) ? `${gb}GB` : `${gb.toFixed(1)}GB`;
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

// 2. Notificaciones Toast y Estado Inline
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

const actualizarIndicadorAlmacenamiento = () => {
    const total = archivosData.reduce((acc, item) => acc + (item.size || 0), 0);
    const mb = (total / (1024 * 1024)).toFixed(2);
    const porcentaje = Math.min((total / cuotaActualBytes) * 100, 100);
    const labelCuota = formatearCuotaGB(cuotaActualBytes);
    const labelPlan = planActual === 'pro' ? 'Pro' : planActual === 'business' ? 'Business' : 'Gratis';

    if (get('planBadgeText')) {
        get('planBadgeText').innerHTML = `Plan: <strong>${labelPlan} (${labelCuota})</strong>`;
    }
    if (get('storageText')) {
        get('storageText').textContent = `${mb}MB de ${labelCuota} usados`;
    }
    if (get('progressFill')) {
        get('progressFill').style.width = `${porcentaje}%`;
    }
};

const actualizarBotonAutoCarpeta = () => {
    const btn = get('toggleAutoFolderBtn');
    if (!btn) return;
    btn.textContent = autoFolderEnabled ? 'Auto-carpeta: Activa' : 'Auto-carpeta: Pausada';
    btn.classList.toggle('active', autoFolderEnabled);
};

// 3. Modales de Confirmación, Vista Previa, Compartir + QR y Reclasificación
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
        const carpeta = obtenerCarpetaEfectiva(docData);
        const partes = [formatearTamano(docData.size || 0), carpeta];
        if (fecha) partes.push(fecha);
        metaEl.textContent = partes.join(' · ');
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
            'Este registro no contiene un archivo físico descargable.'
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

// Renderizado de QR en el modal de compartir
const renderQrCode = async (url) => {
    const qrBox = get('qrShareBox');
    const container = get('qrCanvasContainer');
    if (!qrBox || !container) return;

    if (!url) {
        qrBox.style.display = 'none';
        container.innerHTML = '';
        return;
    }

    qrBox.style.display = 'flex';
    container.innerHTML = '';

    const qrLib = await obtenerLibreriaQR();
    if (qrLib && typeof qrLib.toCanvas === 'function') {
        const canvas = document.createElement('canvas');
        container.appendChild(canvas);
        try {
            await qrLib.toCanvas(canvas, url, {
                width: 176,
                margin: 2,
                errorCorrectionLevel: 'M'
            });
            return;
        } catch (err) {
            console.warn('Error generando QR con canvas:', err);
        }
    }

    // Respaldo si no cargó la librería QR
    const fallback = document.createElement('span');
    fallback.className = 'qr-fallback-text';
    fallback.textContent = 'No se pudo cargar la vista del QR; puedes copiar el enlace arriba.';
    container.appendChild(fallback);
};

const obtenerArchivoEnCompartir = () => {
    return archivosData.find((item) => item.id === archivoEnCompartirId) || null;
};

const renderContenidoModalCompartir = async (docData) => {
    if (!docData) return;

    const fileNameEl = get('shareFileName');
    const toggleBtn = get('togglePublicLinkBtn');
    const linkBox = get('publicLinkBox');
    const linkInput = get('publicLinkInput');
    const usersList = get('sharedUsersList');

    if (fileNameEl) fileNameEl.textContent = `${docData.name} (${formatearTamano(docData.size || 0)})`;

    if (toggleBtn && linkBox && linkInput) {
        if (docData.isPublic && docData.shareId) {
            const shareUrl = construirEnlacePublico(docData.shareId);
            toggleBtn.textContent = 'Desactivar enlace';
            toggleBtn.classList.add('active');
            linkBox.style.display = 'flex';
            linkInput.value = shareUrl;
            await renderQrCode(shareUrl);
        } else {
            toggleBtn.textContent = 'Activar enlace';
            toggleBtn.classList.remove('active');
            linkBox.style.display = 'none';
            linkInput.value = '';
            await renderQrCode('');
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

const abrirModalCompartir = async (docData) => {
    if (!docData.downloadUrl) {
        mostrarToast('Este registro no tiene archivo físico en Storage para compartir.', 'error');
        return;
    }

    archivoEnCompartirId = docData.id;
    await renderContenidoModalCompartir(docData);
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
            mostrarToast('Enlace público y QR desactivados.', 'info');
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
                isActive: true,
                createdAt: Date.now()
            });
            await updateDoc(doc(db, "archivos", docData.id), {
                isPublic: true,
                shareId
            });
            mostrarToast('¡Enlace público y QR listos para compartir!', 'success');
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

// Reclasificar / Mover archivo a otra carpeta en Firestore (sin re-subir)
const abrirModalMoverCarpeta = (docData) => {
    archivoEnMovimientoId = docData.id;
    const modal = get('moveFolderModal');
    const nameEl = get('moveTargetFileName');
    const selectEl = get('moveFolderSelect');
    const customInput = get('moveCustomFolderInput');

    if (nameEl) nameEl.textContent = docData.name;
    if (customInput) customInput.value = '';

    const carpetasSet = new Set(
        archivosData.map((item) => obtenerCarpetaEfectiva(item)).filter(Boolean)
    );
    const carpetaActual = obtenerCarpetaEfectiva(docData);
    carpetasSet.add(carpetaActual);

    if (selectEl) {
        selectEl.innerHTML = '';
        Array.from(carpetasSet).sort().forEach((path) => {
            const opt = document.createElement('option');
            opt.value = path;
            opt.textContent = path;
            if (path === carpetaActual) opt.selected = true;
            selectEl.appendChild(opt);
        });
    }

    if (modal) modal.classList.add('open');
};

const cerrarModalMoverCarpeta = () => {
    archivoEnMovimientoId = null;
    get('moveFolderModal')?.classList.remove('open');
};

const guardarNuevaCarpetaArchivo = async () => {
    const fileDoc = archivosData.find((item) => item.id === archivoEnMovimientoId);
    if (!fileDoc) return;

    const customRaw = (get('moveCustomFolderInput')?.value || '').trim().replace(/^\/+|\/+$/g, '');
    const selectedPath = get('moveFolderSelect')?.value || '';
    const destino = customRaw || selectedPath;

    if (!destino) {
        mostrarToast('Selecciona o escribe una carpeta destino.', 'error');
        return;
    }

    try {
        await updateDoc(doc(db, "archivos", fileDoc.id), {
            folderPath: destino,
            autoAssigned: false,
            classificationReason: 'moved-by-user'
        });
        cerrarModalMoverCarpeta();
        mostrarToast(`"${fileDoc.name}" movido a "${destino}".`, 'success');
    } catch (error) {
        console.error("Error moviendo archivo de carpeta:", error);
        mostrarToast('No se pudo mover el archivo de carpeta.', 'error');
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

get('downloadQrBtn')?.addEventListener('click', () => {
    const canvas = get('qrCanvasContainer')?.querySelector('canvas');
    if (!canvas) {
        mostrarToast('No hay código QR disponible para descargar.', 'error');
        return;
    }
    const link = document.createElement('a');
    link.download = 'dinamicx-qr.png';
    link.href = canvas.toDataURL('image/png');
    link.click();
    mostrarToast('Código QR descargado en PNG.', 'success');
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
get('cancelMoveFolderBtn')?.addEventListener('click', cerrarModalMoverCarpeta);
get('confirmMoveFolderBtn')?.addEventListener('click', guardarNuevaCarpetaArchivo);

get('toggleAutoFolderBtn')?.addEventListener('click', async () => {
    autoFolderEnabled = !autoFolderEnabled;
    actualizarBotonAutoCarpeta();
    const user = auth.currentUser;
    if (user) {
        try {
            await setDoc(doc(db, "usuarios", user.uid), { autoFolderEnabled }, { merge: true });
        } catch (_) {}
    }
    mostrarToast(
        autoFolderEnabled
            ? 'Organización automática en carpetas activada para nuevas subidas.'
            : 'Organización automática pausada (usará carpeta General/YYYY-MM).',
        'info'
    );
});

get('confirmModal')?.addEventListener('click', (e) => {
    if (e.target === get('confirmModal')) cerrarModalConfirmacion();
});
get('previewModal')?.addEventListener('click', (e) => {
    if (e.target === get('previewModal')) cerrarVistaPrevia();
});
get('shareModal')?.addEventListener('click', (e) => {
    if (e.target === get('shareModal')) cerrarModalCompartir();
});
get('moveFolderModal')?.addEventListener('click', (e) => {
    if (e.target === get('moveFolderModal')) cerrarModalMoverCarpeta();
});

window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        if (get('moveFolderModal')?.classList.contains('open')) cerrarModalMoverCarpeta();
        if (get('shareModal')?.classList.contains('open')) cerrarModalCompartir();
        if (get('previewModal')?.classList.contains('open')) cerrarVistaPrevia();
        if (get('confirmModal')?.classList.contains('open')) cerrarModalConfirmacion();
    }
});

// 4. Barra de Carpetas Automáticas y Renderizado de Archivos
const renderBarraCarpetas = () => {
    const section = get('foldersSection');
    const bar = get('foldersBar');
    if (!section || !bar) return;

    if (vistaActual === 'compartidos') {
        section.style.display = 'none';
        return;
    }

    section.style.display = 'block';
    bar.innerHTML = '';

    const conteoPorCarpeta = new Map();
    archivosData.forEach((item) => {
        const path = obtenerCarpetaEfectiva(item);
        conteoPorCarpeta.set(path, (conteoPorCarpeta.get(path) || 0) + 1);
    });

    if (carpetaSeleccionada !== '__ALL__' && !conteoPorCarpeta.has(carpetaSeleccionada)) {
        carpetaSeleccionada = '__ALL__';
    }

    const crearChip = (id, label, count) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `folder-chip${carpetaSeleccionada === id ? ' active' : ''}`;
        btn.textContent = `${label} (${count})`;
        btn.addEventListener('click', () => {
            carpetaSeleccionada = id;
            renderBarraCarpetas();
            aplicarFiltros();
        });
        return btn;
    };

    bar.appendChild(crearChip('__ALL__', 'Todas', archivosData.length));
    Array.from(conteoPorCarpeta.entries())
        .sort((a, b) => a[0].localeCompare(b[0], 'es'))
        .forEach(([path, count]) => {
            bar.appendChild(crearChip(path, path, count));
        });
};

const render = (lista, esVistaCompartidos = false) => {
    const container = get('fileContainer');
    if (!container) return;
    container.innerHTML = '';

    if (!lista.length) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = esVistaCompartidos
            ? 'Aún nadie ha compartido archivos contigo.'
            : 'No se encontraron archivos con los filtros actuales.';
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
        const carpeta = obtenerCarpetaEfectiva(docData);
        sizeSpan.textContent = `${formatearTamano(docData.size || 0)} · ${carpeta}`;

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
            badge.textContent = docData.isPublic ? 'Enlace público + QR' : 'Compartido';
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
            const moveBtn = document.createElement('button');
            moveBtn.type = 'button';
            moveBtn.className = 'action-btn move-btn';
            moveBtn.title = 'Mover de carpeta';
            moveBtn.innerHTML = '<i class="ti ti-folder-symlink"></i>';
            moveBtn.addEventListener('click', () => abrirModalMoverCarpeta(docData));
            actions.appendChild(moveBtn);

            const estaCompartido = Boolean(docData.isPublic || (Array.isArray(docData.sharedWith) && docData.sharedWith.length));
            const shareBtn = document.createElement('button');
            shareBtn.type = 'button';
            shareBtn.className = `action-btn share-btn${estaCompartido ? ' is-shared' : ''}`;
            shareBtn.title = 'Compartir y generar QR';
            shareBtn.innerHTML = '<i class="ti ti-qrcode"></i>';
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
            disabledBtn.title = 'Registro sin archivo físico';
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

// 5. Filtrado Combinado (Vista + Carpeta + Buscador)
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

    if (carpetaSeleccionada !== '__ALL__') {
        filtrados = filtrados.filter((f) => obtenerCarpetaEfectiva(f) === carpetaSeleccionada);
    }

    if (term) {
        filtrados = filtrados.filter((f) => {
            const nombre = (f.name || '').toLowerCase();
            const carpeta = obtenerCarpetaEfectiva(f).toLowerCase();
            return nombre.includes(term) || carpeta.includes(term);
        });
    }

    render(filtrados, false);
};

// 6. Eliminación Física en Supabase Storage + Enlace Público + Metadatos en Firestore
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
            await eliminarArchivoSupabase(docData.storagePath);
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
        mostrarToast("No se pudo eliminar el archivo. Revisa tu configuración de Supabase o conexión.", 'error');
    }
};

// 7. Navegación y Buscador
const resetActiveNav = () => {
    document.querySelectorAll('.nav-item').forEach((item) => item.classList.remove('active'));
};

get('btnTodos')?.addEventListener('click', () => {
    resetActiveNav();
    get('btnTodos').classList.add('active');
    vistaActual = 'todos';
    renderBarraCarpetas();
    aplicarFiltros();
});

get('btnRecientes')?.addEventListener('click', () => {
    resetActiveNav();
    get('btnRecientes').classList.add('active');
    vistaActual = 'recientes';
    renderBarraCarpetas();
    aplicarFiltros();
});

get('btnCompartidos')?.addEventListener('click', () => {
    resetActiveNav();
    get('btnCompartidos').classList.add('active');
    vistaActual = 'compartidos';
    renderBarraCarpetas();
    aplicarFiltros();
});

get('searchInput')?.addEventListener('input', () => {
    aplicarFiltros();
});

// 8. Subida a Supabase Storage + Carpeta Automática + Control de Cuota (5 GB base)
const subirArchivo = async (file) => {
    if (!file || !auth.currentUser) return;

    if (!isSupabaseConfigured()) {
        const msg = "Configura tu SUPABASE_URL y SUPABASE_ANON_KEY en supabase-config.js antes de subir archivos.";
        mostrarEstado(msg, 'error', 5000);
        mostrarToast(msg, 'error', 5000);
        return;
    }

    const totalUsado = archivosData.reduce((acc, item) => acc + (item.size || 0), 0);
    if (totalUsado + file.size > cuotaActualBytes) {
        const msg = `Has superado el límite de almacenamiento de tu plan (${formatearCuotaGB(cuotaActualBytes)}).`;
        mostrarEstado(msg, 'error', 4500);
        mostrarToast(msg, 'error');
        return;
    }

    const user = auth.currentUser;
    const nowMs = Date.now();
    const safeName = sanitizarNombreArchivo(file.name);
    const carpetaAuto = resolverCarpetaInteligente({
        fileName: file.name,
        mimeType: file.type,
        uploadedAt: nowMs
    });
    const storagePath = `usuarios/${user.uid}/${nowMs}_${safeName}`;

    const progressContainer = get('uploadProgressContainer');
    const progressFill = get('uploadProgressFill');
    const progressPercent = get('uploadPercent');

    if (progressContainer) progressContainer.style.display = 'flex';
    if (progressFill) progressFill.style.width = '0%';
    if (progressPercent) progressPercent.textContent = '0%';
    mostrarEstado(`Subiendo "${file.name}"...`, 'info');

    let uploadResult = null;
    try {
        uploadResult = await subirArchivoSupabase(file, storagePath, (progreso) => {
            if (progressFill) progressFill.style.width = `${progreso}%`;
            if (progressPercent) progressPercent.textContent = `${progreso}%`;
        });
    } catch (error) {
        console.error("Error subiendo a Supabase Storage:", error);
        if (progressContainer) progressContainer.style.display = 'none';
        const msg = "Error al subir el archivo a Supabase Storage. Revisa las políticas del bucket.";
        mostrarEstado(msg, 'error', 5000);
        mostrarToast(msg, 'error');
        return;
    }

    try {
        await addDoc(collection(db, "archivos"), {
            name: file.name,
            size: file.size,
            type: file.type || 'application/octet-stream',
            userId: user.uid,
            ownerEmail: (user.email || '').toLowerCase(),
            date: nowMs,
            storagePath: uploadResult.storagePath,
            downloadUrl: uploadResult.downloadUrl,
            folderPath: carpetaAuto.folderPath,
            autoAssigned: carpetaAuto.autoAssigned,
            classificationReason: carpetaAuto.classificationReason,
            isPublic: false,
            sharedWith: []
        });

        if (progressContainer) progressContainer.style.display = 'none';
        mostrarEstado(`Guardado en "${carpetaAuto.folderPath}"`, 'success', 4500);
        mostrarToast(`"${file.name}" organizado en "${carpetaAuto.folderPath}".`, 'success');
    } catch (firestoreError) {
        console.error("Error guardando metadatos en Firestore:", firestoreError);
        try {
            await eliminarArchivoSupabase(uploadResult.storagePath);
        } catch (_) {}
        if (progressContainer) progressContainer.style.display = 'none';
        const msg = "Se subió el archivo, pero falló al guardar en Firestore.";
        mostrarEstado(msg, 'error', 4500);
        mostrarToast(msg, 'error');
    }
};

get('fileUpload')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) {
        subirArchivo(file);
        e.target.value = '';
    }
});

// Soporte Drag & Drop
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

// 9. Vigilante de Autenticación y Carga Realtime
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
        try {
            const userSnap = await getDoc(doc(db, "usuarios", user.uid));
            if (userSnap.exists()) {
                const perfil = userSnap.data();
                if (welcomeEl) {
                    welcomeEl.textContent = perfil.nombre
                        ? `¡Hola, ${perfil.nombre}!`
                        : `¡Hola, ${(user.email || '').split('@')[0]}!`;
                }
                if (typeof perfil.autoFolderEnabled === 'boolean') {
                    autoFolderEnabled = perfil.autoFolderEnabled;
                }
                if (Array.isArray(perfil.customKeywordRules)) {
                    customKeywordRules = perfil.customKeywordRules;
                }
                const planKey = (perfil.plan || 'free').toLowerCase();
                if (planKey.includes('biz') || planKey.includes('business')) {
                    planActual = 'business';
                    cuotaActualBytes = QUOTAS_BY_PLAN.business;
                } else if (planKey.includes('pro')) {
                    planActual = 'pro';
                    cuotaActualBytes = QUOTAS_BY_PLAN.pro;
                } else {
                    planActual = 'free';
                    cuotaActualBytes = QUOTAS_BY_PLAN.free;
                }
            } else if (welcomeEl && user.email) {
                welcomeEl.textContent = `¡Hola, ${user.email.split('@')[0]}!`;
            }
        } catch (err) {
            console.warn("No se pudo cargar el perfil del usuario:", err);
        }

        actualizarBotonAutoCarpeta();
        actualizarIndicadorAlmacenamiento();

        const qPropios = query(collection(db, "archivos"), where("userId", "==", user.uid));
        unsubscribeArchivos = onSnapshot(qPropios, (snap) => {
            archivosData = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
            renderBarraCarpetas();
            aplicarFiltros();
            actualizarIndicadorAlmacenamiento();

            if (archivoEnCompartirId) {
                const actualizado = obtenerArchivoEnCompartir();
                if (actualizado) renderContenidoModalCompartir(actualizado);
            }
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
