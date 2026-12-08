// Configuración de Firebase para Dinamicx
// Importamos las herramientas que necesitamos desde la URL de Firebase
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-storage.js";

// Tu configuración (la que acabas de copiar)
const firebaseConfig = {
    apiKey: "AIzaSyBOD1GaL9kzRChYF738PBj2MOvcPmlZevI",
    authDomain: "dinamicx-bd4b6.firebaseapp.com",
    projectId: "dinamicx-bd4b6",
    storageBucket: "dinamicx-bd4b6.firebasestorage.app",
    messagingSenderId: "75319943492",
    appId: "1:75319943492:web:37108b65d8dde02e133711"
};

// Inicializamos la conexión
const app = initializeApp(firebaseConfig);

// Exportamos las herramientas para usarlas en otros archivos
export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);