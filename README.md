# 🚀 Dinamicx - SaaS de Gestión de Archivos

**Dinamicx** es una plataforma de almacenamiento en la nube diseñada para ofrecer una gestión documental inteligente, segura y altamente visual. Este proyecto forma parte de mi camino hacia la certificación **CAPM**, aplicando metodologías de gestión profesional en el desarrollo de software.

## 🛠️ Stack Tecnológico
- **Frontend:** HTML5, CSS3 (Variables, Flexbox y Grid responsivo), JavaScript ES6+ modular.
- **Autenticación y Base de Datos:** Firebase Authentication (con verificación obligatoria de correo) y Cloud Firestore (Plan Spark).
- **Almacenamiento Desacoplado (`services/storage-provider.js`):**
  - **Beta Free:** Supabase Storage (bucket `dinamicx-files`, hasta 50 MB por archivo).
  - **Pro / Business (Blaze):** Adaptador preparado para Cloudflare R2 (`storageProvider: 'r2'`).
- **Configuración Centralizada:** `config/plans.js` (planes, cuotas, umbrales de alerta 80% / bloqueo 95% y cohorte beta de 50 usuarios).
- **Seguridad:** `firestore.rules` (bloqueo de escalación de plan/cuota, control atómico de cohorte `config_sistema/beta_cohort`, correos normalizados en `sharedWith`, `isActive`/`expiresAt` en enlaces públicos) y `supabase-storage-policies.sql`.
- **Iconografía y QR:** Tabler Icons y `qrcode` (ESM).

## 📌 Características Principales
- **Verificación de Correo Obligatoria:** Al registrarse se envía enlace de confirmación y se bloquea el acceso al dashboard hasta verificar.
- **Control de Cohorte Beta (50 usuarios):** Transacción atómica en `config_sistema/beta_cohort` + estado de lista de espera (`listaEspera`) al alcanzar 50 registros gratuitos.
- **Carpetas Inteligentes Automáticas:** Clasificación por reglas personalizadas, palabras clave, tipo MIME, extensión y `YYYY-MM`, con reclasificación manual.
- **Alerta y Bloqueo de Capacidad:** Aviso preventivo al 80% y bloqueo total de transferencias al 95% (más límite por archivo según plan).
- **Compartición Segura:** Enlaces públicos revocables (`download.html`), código QR descargable en PNG y compartición privada por correo.

## 📈 Estado del Proyecto
- [x] Maquetación responsiva (Landing, Dashboard y Descarga Pública).
- [x] Verificación de correo electrónico en registro, login y dashboard.
- [x] Control de cohorte gratuita (máx. 50 usuarios) con respaldo en `firestore.rules`.
- [x] Capa de almacenamiento desacoplada (`supabase` / `r2`) y control preventivo de capacidad.
- [x] Carpetas inteligentes, vista previa, compartición privada y enlaces públicos con QR.

## ✅ Verificación Post-Deploy
1. **Firebase Console → Firestore → Reglas:** Publicar `firestore.rules` actualizadas.
2. **Firebase Console → Firestore → Datos:** Verificar (o dejar crear al primer registro) el documento `config_sistema/beta_cohort` con `maxFreeUsers: 50`, `betaRegistrationOpen: true` y `freeQuotaBytes: 5368709120`.
3. **Firebase Console → Authentication → Settings → Authorized domains:** Confirmar dominio de GitHub Pages (`danielohim.github.io`) y `Correo electrónico/contraseña` habilitado.
4. **Supabase → Storage & SQL Editor:** Confirmar bucket `dinamicx-files` público y las 3 políticas de `supabase-storage-policies.sql`.
5. **Prueba en navegador (recarga `Ctrl + F5`):** Verificar en consola de DevTools que no haya errores 404/CORS y probar el checklist completo.

---
*Desarrollado por [Eleazar Daniel Robles] - Enfoque en Gestión de Proyectos (CAPM).*
