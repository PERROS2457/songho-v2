# Songho v2 — Multijoueur en ligne

Jeu de graines camerounais (variante Ewondo/Bulu), deux joueurs sur deux navigateurs distants.

## Architecture

```
songho-v2/
├── server.js        ← Express + Socket.io (moteur côté serveur)
├── engine.js        ← Moteur pur JS (sans DOM ni réseau)
├── public/
│   └── index.html   ← Client HTML/CSS/JS
├── package.json
└── render.yaml      ← Config déploiement Render
```

## Lancer en local

```bash
npm install
npm start
# → http://localhost:3000
```

En développement avec rechargement automatique :

```bash
npm run dev
```

## Déployer sur Render

1. Pousser ce dossier sur un dépôt GitHub (ou GitLab).
2. Sur [render.com](https://render.com) → **New Web Service**.
3. Sélectionner le dépôt.
4. Render détecte automatiquement `render.yaml`.
5. Cliquer **Deploy**.
6. L'URL publique est du type `https://songho-v2.onrender.com`.

> **Note Render Free Tier :** le service s'endort après 15 min d'inactivité.
> Premier chargement après inactivité peut prendre ~30 s (spin-up).

## Comment jouer à deux

1. **Joueur 1** ouvre l'URL, choisit son rôle (Nord ou Sud), clique **Créer & inviter**.
2. Un **code de 4 lettres** s'affiche (ex. `K7MN`).
3. **Joueur 2** ouvre la même URL dans son propre navigateur, entre le code, clique **Rejoindre**.
4. La partie démarre automatiquement.

## Règles implémentées

- Semaille normale (1–13 graines) et grenier (14+ graines)
- Capture normale et prise à la chaîne
- Capture spéciale du grenier (dernière graine sur la première case adverse)
- Interdiction d'affamer l'adversaire
- Coups interdits depuis la case d'attaque (1 graine toujours, 2 graines sauf capture)
- Solidarité complète (≥7 graines → maximum → don forcé → fin)
- Invariant des 70 graines vérifié après chaque coup
- Fins : score 40, tablier < 10 graines, solidarité impossible

## Choix techniques

| Décision | Justification |
|---|---|
| Socket.io | Temps réel bidirectionnel, reconnexion automatique, fallback polling |
| Moteur côté serveur | Source de vérité unique → pas de désynchronisation |
| `engine.js` partagé | Même fichier utilisable en require (serveur) ou copie (client V1) |
| Salles par code | Simple, sans compte, adapté à un usage scolaire/local |
| Render | Déploiement Node.js gratuit, zéro config Docker |

## Invariant de sécurité

Chaque coup est validé côté **serveur** par `applyMove()`.
Le client ne fait que proposer un `pitIndex` — le serveur refuse tout coup illégal.

---

*Projet Songho · Variante Ewondo/Bulu · Cameroun*
