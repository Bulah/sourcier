// Every piece of interface text lives here, in English and in French.
// Components never hard-code a user-facing string.

const en = {
  "app.tagline": "An evidence board for LLM answers",
  "app.open": "Open a run file…",
  "app.demo": "Back to the demo run",
  "app.language": "Language",
  "app.drop": "Drop a run file (.json) to replay it",
  "app.source.demo": "Demo run",
  "app.source.file": "File: {name}",

  "banner.text":
    "Sourcier shows what the model searched for and read, not its internal reasoning. Links between a sentence and a passage are declared by the model itself and have not been independently checked.",

  "load.error.title": "“{name}” is not a valid Sourcier run",
  "load.error.json": "The file is not valid JSON: {message}",
  "load.error.more": "…and {count} more.",
  "load.error.seq": "event {seq}",
  "load.error.dismiss": "Dismiss",

  "run.model": "{provider} · {model}",
  "run.status.running": "Run in progress",
  "run.status.ok": "Run completed",
  "run.status.error": "Run ended with an error",
  "run.status.aborted": "Run aborted",
  "run.usage": "{input} tokens in, {output} out",
  "run.error": "The run stopped: {message}",

  "ask.label": "Question to research",
  "ask.placeholder": "Ask a question to research on the web…",
  "ask.submit": "Research",
  "ask.failed": "The run could not be started: {message}",
  "ask.server":
    "Answers come from {model} ({provider}), running on your machine's Sourcier server.",
  "runs.label": "Earlier runs",
  "runs.choose": "Earlier runs…",
  "live.label": "Live run",
  "live.connecting": "Connecting…",
  "live.streaming": "Receiving events",
  "live.lost": "Connection to the server lost",
  "live.stop": "Stop",
  "live.export": "Export (.json)",
  "live.export.note":
    "The exported file contains the full text of every page that was read. Think before publishing it.",

  "replay.title": "Replay",
  "replay.restart": "Restart",
  "replay.back": "Step back",
  "replay.play": "Play",
  "replay.replay": "Replay",
  "replay.pause": "Pause",
  "replay.forward": "Step forward",
  "replay.end": "Jump to the end",
  "replay.speed": "Speed",
  "replay.position": "Position in the event log",
  "replay.counter": "Event {current} of {total}",
  "replay.none": "No event applied yet",

  "graph.title": "Evidence graph",
  "graph.column.question": "Question",
  "graph.column.query": "Queries",
  "graph.column.source": "Sources",
  "graph.column.passage": "Passages",
  "graph.column.claim": "Answer",
  "graph.kind.question": "Question",
  "graph.kind.query": "Query",
  "graph.kind.source": "Source",
  "graph.kind.passage": "Passage",
  "graph.kind.claim": "Sentence {n}",

  "source.state.listed": "Listed only",
  "source.state.opened": "Opened",
  "source.state.failed": "Read failed",

  "relation.derived_from": "derived from",
  "relation.supports": "supports",
  "relation.contradicts": "contradicts",

  "legend.title": "Legend",
  "legend.listed": "Source seen in results, never opened",
  "legend.opened": "Source opened and read",
  "legend.failed": "Source that could not be read",
  "legend.derived": "Derived from (recorded by the pipeline)",
  "legend.supports": "Supports (declared by the model)",
  "legend.contradicts": "Contradicts (declared by the model)",
  "legend.verified":
    "A solid coloured line is reserved for links checked by a verifier. None exist yet.",

  "answer.title": "Answer",
  "answer.question": "Question",
  "answer.empty": "The answer has not started yet.",
  "answer.hint": "Select a sentence to see the passages it cites.",
  "answer.unsourced": "No source cited",
  "answer.cites.one": "{count} passage",
  "answer.cites.other": "{count} passages",
  "answer.contradicted.one": "{count} contradicting",
  "answer.contradicted.other": "{count} contradicting",

  "inspector.title": "Source",
  "inspector.empty": "Select a sentence of the answer, or a source or passage in the graph.",
  "inspector.claim.unsourced":
    "The model cited no passage for this sentence. Nothing in this run backs it.",
  "inspector.claim.label": "Cited for “{text}”",
  "inspector.citation": "{relation} · {title}",
  "inspector.declared": "declared by the model, not checked",
  "inspector.url": "URL",
  "inspector.read": "Read on",
  "inspector.http": "HTTP status",
  "inspector.length": "Length",
  "inspector.chars": "{count} characters",
  "inspector.snapshot.note":
    "This is the text as it was recorded when the page was read. The live page may have changed since.",
  "inspector.listed.note":
    "This page appeared in search results but was never opened. Only the snippet below was seen.",
  "inspector.failed.note": "Reading this page was attempted and failed: {reason}",
  "inspector.snippet": "Snippet from the search results",
  "inspector.passages.one": "{count} passage retained",
  "inspector.passages.other": "{count} passages retained",
  "inspector.passages.none": "No passage retained from this source.",
  "inspector.snapshot.missing": "The snapshot of this source is not available.",
} as const;

export type StringKey = keyof typeof en;

const fr: Record<StringKey, string> = {
  "app.tagline": "Un tableau de preuves pour les réponses de LLM",
  "app.open": "Ouvrir un fichier de run…",
  "app.demo": "Revenir au run de démo",
  "app.language": "Langue",
  "app.drop": "Déposez un fichier de run (.json) pour le rejouer",
  "app.source.demo": "Run de démo",
  "app.source.file": "Fichier : {name}",

  "banner.text":
    "Sourcier montre ce que le modèle a cherché et lu, pas son raisonnement interne. Les liens entre une phrase et un passage sont déclarés par le modèle lui-même et n'ont pas été contrôlés indépendamment.",

  "load.error.title": "« {name} » n'est pas un run Sourcier valide",
  "load.error.json": "Le fichier n'est pas du JSON valide : {message}",
  "load.error.more": "…et {count} de plus.",
  "load.error.seq": "évènement {seq}",
  "load.error.dismiss": "Fermer",

  "run.model": "{provider} · {model}",
  "run.status.running": "Run en cours",
  "run.status.ok": "Run terminé",
  "run.status.error": "Run terminé sur une erreur",
  "run.status.aborted": "Run interrompu",
  "run.usage": "{input} tokens en entrée, {output} en sortie",
  "run.error": "Le run s'est arrêté : {message}",

  "ask.label": "Question à rechercher",
  "ask.placeholder": "Posez une question à rechercher sur le web…",
  "ask.submit": "Rechercher",
  "ask.failed": "Le run n'a pas pu démarrer : {message}",
  "ask.server":
    "Les réponses viennent de {model} ({provider}), via le serveur Sourcier de votre machine.",
  "runs.label": "Runs précédents",
  "runs.choose": "Runs précédents…",
  "live.label": "Run en direct",
  "live.connecting": "Connexion…",
  "live.streaming": "Réception des évènements",
  "live.lost": "Connexion au serveur perdue",
  "live.stop": "Arrêter",
  "live.export": "Exporter (.json)",
  "live.export.note":
    "Le fichier exporté contient le texte intégral de chaque page lue. À considérer avant de le publier.",

  "replay.title": "Rejeu",
  "replay.restart": "Revenir au début",
  "replay.back": "Reculer d'un pas",
  "replay.play": "Lecture",
  "replay.replay": "Rejouer",
  "replay.pause": "Pause",
  "replay.forward": "Avancer d'un pas",
  "replay.end": "Aller à la fin",
  "replay.speed": "Vitesse",
  "replay.position": "Position dans le journal d'évènements",
  "replay.counter": "Évènement {current} sur {total}",
  "replay.none": "Aucun évènement appliqué",

  "graph.title": "Graphe de preuves",
  "graph.column.question": "Question",
  "graph.column.query": "Requêtes",
  "graph.column.source": "Sources",
  "graph.column.passage": "Passages",
  "graph.column.claim": "Réponse",
  "graph.kind.question": "Question",
  "graph.kind.query": "Requête",
  "graph.kind.source": "Source",
  "graph.kind.passage": "Passage",
  "graph.kind.claim": "Phrase {n}",

  "source.state.listed": "Listée seulement",
  "source.state.opened": "Ouverte",
  "source.state.failed": "Lecture échouée",

  "relation.derived_from": "dérive de",
  "relation.supports": "soutient",
  "relation.contradicts": "contredit",

  "legend.title": "Légende",
  "legend.listed": "Source vue dans les résultats, jamais ouverte",
  "legend.opened": "Source ouverte et lue",
  "legend.failed": "Source qui n'a pas pu être lue",
  "legend.derived": "Dérive de (enregistré par le pipeline)",
  "legend.supports": "Soutient (déclaré par le modèle)",
  "legend.contradicts": "Contredit (déclaré par le modèle)",
  "legend.verified":
    "Le trait plein coloré est réservé aux liens contrôlés par un vérificateur. Il n'en existe pas encore.",

  "answer.title": "Réponse",
  "answer.question": "Question",
  "answer.empty": "La réponse n'a pas encore commencé.",
  "answer.hint": "Sélectionnez une phrase pour voir les passages qu'elle cite.",
  "answer.unsourced": "Sans source citée",
  "answer.cites.one": "{count} passage",
  "answer.cites.other": "{count} passages",
  "answer.contradicted.one": "{count} en contradiction",
  "answer.contradicted.other": "{count} en contradiction",

  "inspector.title": "Source",
  "inspector.empty":
    "Sélectionnez une phrase de la réponse, ou une source ou un passage dans le graphe.",
  "inspector.claim.unsourced":
    "Le modèle n'a cité aucun passage pour cette phrase. Rien dans ce run ne l'appuie.",
  "inspector.claim.label": "Cité pour « {text} »",
  "inspector.citation": "{relation} · {title}",
  "inspector.declared": "déclaré par le modèle, non contrôlé",
  "inspector.url": "URL",
  "inspector.read": "Lue le",
  "inspector.http": "Statut HTTP",
  "inspector.length": "Longueur",
  "inspector.chars": "{count} caractères",
  "inspector.snapshot.note":
    "Ceci est le texte tel qu'il a été enregistré au moment de la lecture. La page en ligne a pu changer depuis.",
  "inspector.listed.note":
    "Cette page est apparue dans des résultats de recherche mais n'a jamais été ouverte. Seul l'extrait ci-dessous a été vu.",
  "inspector.failed.note": "La lecture de cette page a été tentée et a échoué : {reason}",
  "inspector.snippet": "Extrait des résultats de recherche",
  "inspector.passages.one": "{count} passage retenu",
  "inspector.passages.other": "{count} passages retenus",
  "inspector.passages.none": "Aucun passage retenu dans cette source.",
  "inspector.snapshot.missing": "L'instantané de cette source n'est pas disponible.",
};

export const LOCALES = ["en", "fr"] as const;
export type Locale = (typeof LOCALES)[number];

export const strings: Record<Locale, Record<StringKey, string>> = { en, fr };

export type Vars = Record<string, string | number>;

export function translate(locale: Locale, key: StringKey, vars: Vars = {}): string {
  return strings[locale][key].replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

/** Keys that come in a `.one` / `.other` pair. */
export type PluralKey = {
  [K in StringKey]: K extends `${infer Stem}.one` ? Stem : never;
}[StringKey];

export function translatePlural(locale: Locale, stem: PluralKey, count: number): string {
  const category = new Intl.PluralRules(locale).select(count) === "one" ? "one" : "other";
  return translate(locale, `${stem}.${category}` as StringKey, {
    count: new Intl.NumberFormat(locale).format(count),
  });
}

export function detectLocale(languages: readonly string[]): Locale {
  for (const language of languages) {
    const base = language.toLowerCase().split("-")[0];
    const match = LOCALES.find((locale) => locale === base);
    if (match) return match;
  }
  return "en";
}
