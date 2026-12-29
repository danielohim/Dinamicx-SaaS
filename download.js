import { db } from './firebase-config.js';
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js";

const get = (id) => document.getElementById(id);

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

const mostrarError = (mensaje) => {
    get('loadingState').style.display = 'none';
    get('fileState').style.display = 'none';
    get('errorState').style.display = 'flex';
    if (mensaje && get('errorDesc')) {
        get('errorDesc').textContent = mensaje;
    }
};

const renderPreviewPublico = (data) => {
    const previewBox = get('publicPreviewBox');
    if (!previewBox || !data.downloadUrl) return;

    const ext = obtenerExtension(data.name);
    previewBox.innerHTML = '';

    if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg'].includes(ext)) {
        const img = document.createElement('img');
        img.src = data.downloadUrl;
        img.alt = data.name;
        previewBox.appendChild(img);
        previewBox.style.display = 'flex';
    } else if (ext === 'pdf') {
        const frame = document.createElement('iframe');
        frame.src = data.downloadUrl;
        frame.title = data.name;
        previewBox.appendChild(frame);
        previewBox.style.display = 'flex';
    } else if (['mp4', 'webm'].includes(ext)) {
        const video = document.createElement('video');
        video.src = data.downloadUrl;
        video.controls = true;
        previewBox.appendChild(video);
        previewBox.style.display = 'flex';
    } else if (['mp3', 'wav', 'ogg'].includes(ext)) {
        const audio = document.createElement('audio');
        audio.src = data.downloadUrl;
        audio.controls = true;
        previewBox.appendChild(audio);
        previewBox.style.display = 'flex';
    }
};

const cargarArchivoCompartido = async () => {
    const params = new URLSearchParams(window.location.search);
    const shareId = params.get('share')?.trim();

    if (!shareId) {
        mostrarError('No se especificó ningún identificador de archivo en el enlace.');
        return;
    }

    try {
        const snap = await getDoc(doc(db, "enlacesPublicos", shareId));
        if (!snap.exists()) {
            mostrarError('Este enlace no existe o fue desactivado por su propietario.');
            return;
        }

        const data = snap.data();
        const expirado = typeof data.expiresAt === 'number' && Date.now() > data.expiresAt;
        if (data.isActive === false || expirado || !data.downloadUrl) {
            mostrarError('Este enlace ha sido desactivado, expiró o el archivo ya no está disponible.');
            return;
        }

        get('fileIcon').className = `ti ${obtenerIcono(data.name)}`;
        get('fileName').textContent = data.name || 'Archivo compartido';

        const fecha = formatearFecha(data.createdAt);
        get('fileMeta').textContent = fecha
            ? `${formatearTamano(data.size || 0)} · Compartido el ${fecha}`
            : formatearTamano(data.size || 0);

        get('fileOwner').textContent = data.ownerEmail
            ? `Compartido por ${data.ownerEmail}`
            : 'Compartido en Dinamicx';

        const downloadBtn = get('downloadActionBtn');
        downloadBtn.href = data.downloadUrl;
        downloadBtn.download = data.name || 'archivo';

        renderPreviewPublico(data);

        get('loadingState').style.display = 'none';
        get('fileState').style.display = 'flex';
    } catch (error) {
        console.error("Error cargando enlace compartido:", error);
        mostrarError('No se pudo consultar el archivo. Verifica las reglas de lectura en Firestore.');
    }
};

document.addEventListener('DOMContentLoaded', cargarArchivoCompartido);
