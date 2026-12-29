import {
    subirArchivoSupabase,
    eliminarArchivoSupabase,
    isSupabaseConfigured
} from '../supabase-config.js';

// Configuración placeholder para futura expansión hacia Cloudflare R2 (planes Pro / Blaze)
const R2_CONFIG = {
    presignEndpoint: '', // Ej: https://api.dinamicx.com/r2/presign
    deleteEndpoint: ''
};

export const STORAGE_PROVIDERS = {
    SUPABASE: 'supabase',
    R2: 'r2'
};

export const isStorageProviderConfigured = (provider = STORAGE_PROVIDERS.SUPABASE) => {
    if (provider === STORAGE_PROVIDERS.SUPABASE) {
        return isSupabaseConfigured();
    }
    if (provider === STORAGE_PROVIDERS.R2) {
        return Boolean(R2_CONFIG.presignEndpoint);
    }
    return false;
};

/**
 * Interfaz común de subida física de archivos.
 * Permite cambiar o enrutar proveedores por plan/región sin tocar dashboard.js.
 */
export const uploadToStorageProvider = async ({
    provider = STORAGE_PROVIDERS.SUPABASE,
    file,
    storagePath,
    onProgress
}) => {
    if (provider === STORAGE_PROVIDERS.SUPABASE) {
        const result = await subirArchivoSupabase(file, storagePath, onProgress);
        return { ...result, storageProvider: STORAGE_PROVIDERS.SUPABASE };
    }

    if (provider === STORAGE_PROVIDERS.R2) {
        if (!R2_CONFIG.presignEndpoint) {
            throw new Error('R2_NOT_CONFIGURED');
        }
        // Adaptador preparado para URLs prefirmadas de Cloudflare R2 en planes Pro / Blaze
        const presignRes = await fetch(R2_CONFIG.presignEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                storagePath,
                contentType: file.type || 'application/octet-stream',
                size: file.size
            })
        });
        if (!presignRes.ok) {
            throw new Error(`R2 presign (${presignRes.status})`);
        }
        const { uploadUrl, downloadUrl } = await presignRes.json();
        await new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('PUT', uploadUrl, true);
            xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
            xhr.upload.onprogress = (ev) => {
                if (ev.lengthComputable && typeof onProgress === 'function') {
                    onProgress(Math.round((ev.loaded / ev.total) * 100));
                }
            };
            xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`R2 PUT (${xhr.status})`)));
            xhr.onerror = () => reject(new Error('Error de red al subir a R2.'));
            xhr.send(file);
        });
        return {
            storagePath,
            downloadUrl,
            storageProvider: STORAGE_PROVIDERS.R2
        };
    }

    throw new Error(`Proveedor de almacenamiento no soportado: ${provider}`);
};

/**
 * Interfaz común de eliminación física de archivos.
 */
export const deleteFromStorageProvider = async ({
    provider = STORAGE_PROVIDERS.SUPABASE,
    storagePath
}) => {
    if (!storagePath) return;

    if (provider === STORAGE_PROVIDERS.SUPABASE) {
        await eliminarArchivoSupabase(storagePath);
        return;
    }

    if (provider === STORAGE_PROVIDERS.R2) {
        if (!R2_CONFIG.deleteEndpoint) {
            throw new Error('R2_NOT_CONFIGURED');
        }
        const res = await fetch(R2_CONFIG.deleteEndpoint, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ storagePath })
        });
        if (!res.ok && res.status !== 404) {
            throw new Error(`R2 DELETE (${res.status})`);
        }
        return;
    }

    throw new Error(`Proveedor de almacenamiento no soportado: ${provider}`);
};
