// Réglages partagés par tous les utilisateurs de l'appli (testeurs compris).
// voices : voix par défaut de chaque langue { id, name }.
// Le plan gratuit ElevenLabs n'autorise via l'API que les voix « premade » :
// choisies le 2026-12-15 par test aller-retour synthèse → reconnaissance (voix jeunes, meilleurs scores).
const CONFIG = { voices: {
  wo: { id: 'FGY2WhTYpPnrIDTdsKH5', name: 'Laura (Awa)' },
  ff: { id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah (Kumba)' }
} };
