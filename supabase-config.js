// Configuración de Supabase Storage para Dinamicx (MVP sin tarjeta)
// Obtén tu URL y anon key en Supabase -> Project Settings -> API
export const SUPABASE_URL = "https://xjkkraupaflethmzfotb.supabase.co";
export const SUPABASE_ANON_KEY = "sb_publishable_t5mDPO5HuosOILd8D2J8Ig_C2MazA1D";
export const SUPABASE_BUCKET = "dinamicx-files";

export const isSupabaseConfigured = () => {
    return Boolean(
        SUPABASE_URL &&
        SUPABASE_ANON_KEY &&
        !SUPABASE_URL.includes("PEGA_AQUI") &&
        !SUPABASE_ANON_KEY.includes("PEGA_AQUI")
    );
};

const encodeStoragePath = (path) => {
    return path.split('/').map(encodeURIComponent).join('/');
};

export const obtenerUrlPublicaSupabase = (storagePath) => {
    const cleanUrl = SUPABASE_URL.replace(/\/+$/, '');
    return `${cleanUrl}/storage/v1/object/public/${SUPABASE_BUCKET}/${encodeStoragePath(storagePath)}`;
};

/**
 * Sube un archivo a Supabase Storage usando XMLHttpRequest para reportar progreso real (0-100%).
 */
export const subirArchivoSupabase = (file, storagePath, onProgress) => {
    return new Promise((resolve, reject) => {
        if (!isSupabaseConfigured()) {
            reject(new Error('SUPABASE_NOT_CONFIGURED'));
            return;
        }

        const cleanUrl = SUPABASE_URL.replace(/\/+$/, '');
        const endpoint = `${cleanUrl}/storage/v1/object/${SUPABASE_BUCKET}/${encodeStoragePath(storagePath)}`;

        const xhr = new XMLHttpRequest();
        xhr.open('POST', endpoint, true);
        xhr.setRequestHeader('apikey', SUPABASE_ANON_KEY);
        if (!SUPABASE_ANON_KEY.startsWith('sb_publishable_')) {
            xhr.setRequestHeader('Authorization', `Bearer ${SUPABASE_ANON_KEY}`);
        }
        xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
        xhr.setRequestHeader('x-upsert', 'false');

        xhr.upload.onprogress = (event) => {
            if (event.lengthComputable && typeof onProgress === 'function') {
                const porcentaje = Math.round((event.loaded / event.total) * 100);
                onProgress(porcentaje);
            }
        };

        xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
                resolve({
                    storagePath,
                    downloadUrl: obtenerUrlPublicaSupabase(storagePath)
                });
            } else {
                let detalle = xhr.statusText;
                try {
                    const parsed = JSON.parse(xhr.responseText);
                    detalle = parsed.message || parsed.error || detalle;
                } catch (_) {}
                reject(new Error(`Supabase Storage (${xhr.status}): ${detalle}`));
            }
        };

        xhr.onerror = () => {
            reject(new Error('Error de red al subir el archivo a Supabase Storage.'));
        };

        xhr.send(file);
    });
};

/**
 * Elimina un archivo físico de Supabase Storage.
 */
export const eliminarArchivoSupabase = async (storagePath) => {
    if (!storagePath || !isSupabaseConfigured()) return;

    const cleanUrl = SUPABASE_URL.replace(/\/+$/, '');
    const endpoint = `${cleanUrl}/storage/v1/object/${SUPABASE_BUCKET}/${encodeStoragePath(storagePath)}`;

    const headers = {
        'apikey': SUPABASE_ANON_KEY
    };
    if (!SUPABASE_ANON_KEY.startsWith('sb_publishable_')) {
        headers['Authorization'] = `Bearer ${SUPABASE_ANON_KEY}`;
    }

    const response = await fetch(endpoint, {
        method: 'DELETE',
        headers
    });

    // Si ya no existe (404), permitimos continuar para limpiar el registro en Firestore
    if (!response.ok && response.status !== 404) {
        let detalle = response.statusText;
        try {
            const parsed = JSON.parse(await response.text());
            detalle = parsed.message || parsed.error || detalle;
        } catch (_) {}
        throw new Error(`Supabase Storage (${response.status}): ${detalle}`);
    }
};
