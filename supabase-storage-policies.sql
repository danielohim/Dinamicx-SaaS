-- Políticas de Supabase Storage para el MVP de Dinamicx
-- 1. Crea primero un bucket llamado "dinamicx-files" marcado como Público (Public bucket)
-- 2. Luego ejecuta este script en Supabase -> SQL Editor -> New query

CREATE POLICY "Dinamicx MVP - Lectura publica"
ON storage.objects FOR SELECT
TO public
USING (bucket_id = 'dinamicx-files');

CREATE POLICY "Dinamicx MVP - Subida desde frontend"
ON storage.objects FOR INSERT
TO public
WITH CHECK (bucket_id = 'dinamicx-files');

CREATE POLICY "Dinamicx MVP - Eliminacion desde frontend"
ON storage.objects FOR DELETE
TO public
USING (bucket_id = 'dinamicx-files');
