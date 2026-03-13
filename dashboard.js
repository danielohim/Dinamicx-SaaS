import { auth, db } from './firebase-config.js';
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js";
import { doc, getDoc, collection, addDoc, query, where, onSnapshot, deleteDoc } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js";

const get = (id) => document.getElementById(id);
let archivosData = []; // Nuestra copia local de la base de datos

// 1. Mapeo de Iconos
const obtenerIcono = (name) => {
    const ext = name.split('.').pop().toLowerCase();
    const map = { 
        'pdf': 'ti-file-type-pdf', 
        'jpg': 'ti-photo', 
        'png': 'ti-photo', 
        'zip': 'ti-zip', 
        'docx': 'ti-file-type-docx',
        'mp4': 'ti-video',
        'txt': 'ti-file-text'
    };
    return map[ext] || 'ti-file';
};

// 2. Función de Renderizado (Dibuja las tarjetas)
const render = (lista) => {
    const container = get('fileContainer');
    if (!container) return;
    container.innerHTML = lista.length ? "" : '<div class="empty-state">No se encontraron archivos en esta categoría.</div>';
    
    lista.forEach(docData => {
        const html = `
            <div class="file-card">
                <div class="file-icon"><i class="ti ${obtenerIcono(docData.name)}"></i></div>
                <div class="file-info">
                    <span class="file-name">${docData.name}</span>
                    <span class="file-date">${(docData.size / (1024*1024)).toFixed(2)} MB</span>
                </div>
                <button class="delete-btn" onclick="eliminar('${docData.id}')">
                    <i class="ti ti-trash"></i>
                </button>
            </div>`;
        container.insertAdjacentHTML('beforeend', html);
    });
};

// 3. Función para eliminar (Global para que el onclick funcione)
window.eliminar = async (id) => {
    if (confirm("¿Estás seguro de que quieres eliminar este archivo de la base de datos?")) {
        await deleteDoc(doc(db, "archivos", id));
    }
};

// 4. Lógica de Navegación y Filtros
const resetActiveNav = () => {
    document.querySelectorAll('.nav-item').forEach(item => item.classList.remove('active'));
};

get('btnTodos')?.addEventListener('click', () => {
    resetActiveNav();
    get('btnTodos').classList.add('active');
    render(archivosData);
});

get('btnRecientes')?.addEventListener('click', () => {
    resetActiveNav();
    get('btnRecientes').classList.add('active');
    // Filtramos archivos de las últimas 24 horas
    const ayer = Date.now() - (24 * 60 * 60 * 1000);
    const recientes = archivosData.filter(f => f.date > ayer);
    render(recientes);
});

get('btnCompartidos')?.addEventListener('click', () => {
    resetActiveNav();
    get('btnCompartidos').classList.add('active');
    // Por ahora mostramos vacío ya que no hay lógica de compartir aún
    render([]);
    get('fileContainer').innerHTML = '<div class="empty-state">Funcionalidad de "Compartidos" próximamente.</div>';
});

// 5. Vigilante de Autenticación y Carga Realtime
onAuthStateChanged(auth, user => {
    if (user) {
        onSnapshot(query(collection(db, "archivos"), where("userId", "==", user.uid)), snap => {
            archivosData = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            
            // Si el botón "Todos" está activo, renderizamos todo
            if (get('btnTodos').classList.contains('active')) {
                render(archivosData);
            }
            
            // Actualizar estadísticas de almacenamiento
            const total = archivosData.reduce((a, b) => a + b.size, 0);
            const mb = (total / (1024*1024)).toFixed(2);
            if (get('storageText')) get('storageText').innerText = `${mb}MB de 10GB usados`;
            if (get('progressFill')) get('progressFill').style.width = `${(total / (10 * 1024 * 1024 * 1024)) * 100}%`;
        });
    } else {
        window.location.href = 'index.html';
    }
});

// 6. Buscador en tiempo real
get('searchInput')?.addEventListener('input', e => {
    const term = e.target.value.toLowerCase();
    const filtrados = archivosData.filter(f => f.name.toLowerCase().includes(term));
    render(filtrados);
});

// 7. Subida de archivos
get('fileUpload')?.addEventListener('change', async e => {
    const f = e.target.files[0];
    if (f && auth.currentUser) {
        get('fileNameDisplay').innerText = "Subiendo registro...";
        try {
            await addDoc(collection(db, "archivos"), { 
                name: f.name, 
                size: f.size, 
                userId: auth.currentUser.uid, 
                date: Date.now() 
            });
            get('fileNameDisplay').innerText = "¡Subido con éxito!";
            setTimeout(() => get('fileNameDisplay').innerText = "", 2000);
        } catch (error) {
            get('fileNameDisplay').innerText = "Error al subir.";
        }
    }
});

get('logoutBtn').onclick = () => signOut(auth);
