// Configuración de Firebase para Dinamicx
// Importamos las herramientas que necesitamos desde la URL de Firebase
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-firestore.js";

// Configuración de tu proyecto Firebase (dinamicx-219e8)
const firebaseConfig = {
    apiKey: "AIzaSyDU91mKLL2PLfQpWObTpRAxAFeww4Mzi5g",
    authDomain: "dinamicx-219e8.firebaseapp.com",
    projectId: "dinamicx-219e8",
    storageBucket: "dinamicx-219e8.firebasestorage.app",
    messagingSenderId: "41571772826",
    appId: "1:41571772826:web:f07f36b45cdeba21617223",
    measurementId: "G-MS4K1S7NPY"
};

// Inicializamos la conexión
const app = initializeApp(firebaseConfig);

// Exportamos las herramientas de Firebase (Auth + Firestore)
export const auth = getAuth(app);
export const db = getFirestore(app);