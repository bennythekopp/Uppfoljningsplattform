-- Kör en gång efter 0052. Modulen Mallar är borttagen: alla Outlook-mallar raderas permanent.
-- Omkörbar.
BEGIN;
DELETE FROM panel_items WHERE kind IN ('email-template','document-template');
DELETE FROM panel_module_access WHERE kind='templates';
-- Personliga inställningar: ta bort modulen, dess ordning och favoriter till den.
UPDATE panel_preferences SET data=jsonb_set(data,'{layout}',COALESCE((SELECT jsonb_agg(m) FROM jsonb_array_elements(data->'layout') m WHERE m->>'kind'<>'templates'),'[]'::jsonb)),revision=revision+1 WHERE jsonb_typeof(data->'layout')='array' AND EXISTS(SELECT 1 FROM jsonb_array_elements(data->'layout') m WHERE m->>'kind'='templates');
UPDATE panel_preferences SET data=jsonb_set(data,'{favorites}',COALESCE((SELECT jsonb_agg(f) FROM jsonb_array_elements(data->'favorites') f WHERE COALESCE(f->>'view','')<>'templates'),'[]'::jsonb)),revision=revision+1 WHERE jsonb_typeof(data->'favorites')='array' AND EXISTS(SELECT 1 FROM jsonb_array_elements(data->'favorites') f WHERE f->>'view'='templates');
UPDATE panel_preferences SET data=data #- '{orders,templates}',revision=revision+1 WHERE data->'orders' ? 'templates';
COMMIT;
