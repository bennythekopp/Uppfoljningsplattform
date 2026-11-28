-- Kör en gång efter 0050. Modulen Dokument är borttagen: dokument, versioner,
-- kommentarer, närvaro och dokumentmallar raderas permanent.
BEGIN;
DROP TABLE IF EXISTS panel_document_presence;
DROP TABLE IF EXISTS panel_document_comments;
DROP TABLE IF EXISTS panel_document_versions;
DROP TABLE IF EXISTS panel_documents;
DELETE FROM panel_items WHERE kind='document-template';
UPDATE panel_items SET data=data-'documentId' WHERE data ? 'documentId';
DELETE FROM panel_module_access WHERE kind='documents';
-- Personliga inställningar: ta bort modulen, dess ordning, dokumentfavoriter och snabbåtgärden.
UPDATE panel_preferences SET data=jsonb_set(data,'{layout}',COALESCE((SELECT jsonb_agg(m) FROM jsonb_array_elements(data->'layout') m WHERE m->>'kind'<>'documents'),'[]'::jsonb)),revision=revision+1 WHERE jsonb_typeof(data->'layout')='array' AND EXISTS(SELECT 1 FROM jsonb_array_elements(data->'layout') m WHERE m->>'kind'='documents');
UPDATE panel_preferences SET data=jsonb_set(data,'{favorites}',COALESCE((SELECT jsonb_agg(f) FROM jsonb_array_elements(data->'favorites') f WHERE NOT f ? 'documentId' AND COALESCE(f->>'view','')<>'documents'),'[]'::jsonb)),revision=revision+1 WHERE jsonb_typeof(data->'favorites')='array' AND EXISTS(SELECT 1 FROM jsonb_array_elements(data->'favorites') f WHERE f ? 'documentId' OR f->>'view'='documents');
UPDATE panel_preferences SET data=jsonb_set(data,'{shortcuts}',COALESCE((SELECT jsonb_agg(s) FROM jsonb_array_elements(data->'shortcuts') s WHERE s#>>'{}'<>'new-document'),'[]'::jsonb)),revision=revision+1 WHERE jsonb_typeof(data->'shortcuts')='array' AND data->'shortcuts' ? 'new-document';
UPDATE panel_preferences SET data=data #- '{orders,documents}',revision=revision+1 WHERE data->'orders' ? 'documents';
COMMIT;
